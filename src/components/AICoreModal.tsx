import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  Copy,
  FileCode,
  FileText,
  Globe,
  Image as ImageIcon,
  Loader2,
  Mic,
  MicOff,
  Moon,
  PanelLeft,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  User as UserIcon,
  Volume2,
  VolumeX,
  X,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import type { UserProfile } from '../../server/authService';
import { soundEngine } from '../utils/audio';
import {
  createChatId,
  createOrUpdateConversation,
  DEFAULT_CHAT_PREFERENCES,
  deleteChatConversation,
  deleteConversationMessages,
  loadChatConversations,
  loadChatPreferences,
  loadConversationMessages,
  saveChatMessage,
  saveChatPreferences,
  type AiChatAttachment,
  type AiChatConversation,
  type AiChatMessage,
  type AiChatPreferences,
  type AiChatSource,
} from '../services/aiChatStorage';
import { ChatMarkdownRenderer } from './aiChat/ChatMarkdownRenderer';
import { ChatSidebar } from './aiChat/ChatSidebar';
import { ChatSettingsModal } from './aiChat/ChatSettingsModal';

export interface ChatMessage {
  id: string;
  sender: 'USER' | 'AI';
  text: string;
  timestamp: string;
}

interface AICoreModalProps {
  onClose: () => void;
  onLog: (text: string, tag: string) => void;
  audioActive: boolean;
  onVocalize: (text: string) => void;
  currentUser?: UserProfile | null;
  authToken?: string | null;
  onRequestAuth?: (mode?: 'signin' | 'signup') => void;
  voiceGender?: 'female' | 'male' | 'Female' | 'Male';
}

interface PendingAttachmentItem {
  localId: string;
  name: string;
  sizeBytes: number;
  status: 'reading' | 'ready' | 'error';
  error?: string;
  attachment?: AiChatAttachment;
}

const SUGGESTED_PROMPTS = [
  {
    title: 'Deep Concept Breakdown',
    prompt: 'Explain how transformers and attention mechanisms work in LLMs, with a clear step-by-step mental model and math intuition.',
  },
  {
    title: 'Hindi / Hinglish Help',
    prompt: 'Mera daily productivity aur deep work routine design karo — simple Hinglish mein actionable morning-to-night plan batao.',
  },
  {
    title: 'Code Architecture & Debug',
    prompt: 'Write a production-ready React custom hook for debounced search with AbortController cleanup and TypeScript generics.',
  },
  {
    title: 'Web Search Verification',
    prompt: 'What are the most notable recent developments in solid-state EV batteries this year? Search the web and cite sources.',
    useWebSearch: true,
  },
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatMessageTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Failed to read file "${file.name}"`));
    reader.readAsDataURL(file);
  });
}

function stripMarkdownForSpeech(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' Equation. ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#*_`>~|-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const AICoreModal: React.FC<AICoreModalProps> = ({
  onClose,
  onLog,
  currentUser = null,
  authToken = null,
  onRequestAuth,
  voiceGender = 'female',
}) => {
  const userId = currentUser?.uid || null;

  const [preferences, setPreferences] = useState<AiChatPreferences>({
    ownerUid: userId || 'guest',
    ...DEFAULT_CHAT_PREFERENCES,
    updatedAt: new Date().toISOString(),
  });
  const [conversations, setConversations] = useState<AiChatConversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(true);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [composerText, setComposerText] = useState('');
  const [webSearch, setWebSearch] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachmentItem[]>([]);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');

  // Voice input & TTS playback
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isNearBottomRef = useRef(true);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const isDark = preferences.theme !== 'light';

  // Auto-resize composer textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [composerText]);

  // Stop speech synthesis or recognition cleanly on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      try {
        recognitionRef.current?.stop();
      } catch {}
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Load conversations & preferences whenever authenticated user changes
  useEffect(() => {
    let active = true;
    const init = async () => {
      setLoadingHistory(true);
      setStorageWarning(null);
      try {
        const [loadedPrefs, loadedConvs] = await Promise.all([
          loadChatPreferences(userId),
          loadChatConversations(userId),
        ]);
        if (!active) return;
        setPreferences(loadedPrefs);
        setWebSearch(Boolean(loadedPrefs.webSearchEnabled));
        setConversations(loadedConvs);
        setActiveConversationId(null);
        setMessages([]);
      } catch (err: any) {
        if (!active) return;
        setStorageWarning('Could not sync cloud chat history right now; using local storage.');
        console.warn('[AICoreModal] History load fallback:', err?.message);
      } finally {
        if (active) setLoadingHistory(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [userId]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  useEffect(() => {
    if (isNearBottomRef.current) {
      scrollToBottom(isStreaming ? 'auto' : 'smooth');
    }
  }, [messages, isStreaming, scrollToBottom]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 110;
    isNearBottomRef.current = nearBottom;
    setShowScrollBottom(!nearBottom && messages.length > 2);
  };

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMsgId(null);
  }, []);

  const speakMessage = useCallback(
    (msgId: string, rawText: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setVoiceError('Text-to-speech playback is not supported in this browser.');
        return;
      }

      if (speakingMsgId === msgId) {
        stopSpeaking();
        return;
      }

      window.speechSynthesis.cancel();
      const plain = stripMarkdownForSpeech(rawText);
      if (!plain) return;

      const utterance = new SpeechSynthesisUtterance(plain.slice(0, 4000));
      const hasDevanagari = /[\u0900-\u097F]/.test(plain);
      const voices = window.speechSynthesis.getVoices();
      const targetLang = hasDevanagari ? 'hi' : 'en';
      const matchingVoices = voices.filter((v) => v.lang.toLowerCase().startsWith(targetLang));

      if (matchingVoices.length > 0) {
        const isMale = String(voiceGender).toLowerCase() === 'male';
        const gendered = matchingVoices.find((v) =>
          isMale
            ? /male|david|rishi|daniel|alex/i.test(v.name)
            : /female|samantha|lekha|google|zira|victoria/i.test(v.name)
        );
        utterance.voice = gendered || matchingVoices[0];
      }
      utterance.lang = hasDevanagari ? 'hi-IN' : 'en-US';
      utterance.rate = 1.02;

      utterance.onend = () => setSpeakingMsgId(null);
      utterance.onerror = () => setSpeakingMsgId(null);

      setSpeakingMsgId(msgId);
      window.speechSynthesis.speak(utterance);
    },
    [speakingMsgId, stopSpeaking, voiceGender]
  );

  const toggleVoiceInput = () => {
    setVoiceError(null);
    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {}
      setIsListening(false);
      return;
    }

    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceError('Voice input is not supported in this browser. Please type your message.');
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang =
        preferences.language === 'hindi'
          ? 'hi-IN'
          : preferences.language === 'hinglish'
            ? 'en-IN'
            : 'en-US';

      const baseText = composerText.trim() ? `${composerText.trim()} ` : '';
      recognition.onresult = (event: any) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        setComposerText(baseText + transcript);
      };
      recognition.onerror = (event: any) => {
        setIsListening(false);
        if (event.error !== 'aborted') {
          setVoiceError(
            event.error === 'not-allowed'
              ? 'Microphone access was denied. Enable mic permissions to use voice input.'
              : `Voice input error: ${event.error}`
          );
        }
      };
      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      setIsListening(true);
      recognition.start();
    } catch {
      setIsListening(false);
      setVoiceError('Could not start microphone capture.');
    }
  };

  const processSelectedFiles = async (files: FileList | File[]) => {
    const fileArray = Array.from(files || []).slice(0, 6);
    if (fileArray.length === 0) return;

    for (const file of fileArray) {
      const localId = createChatId('att');
      setPendingAttachments((prev) => [
        ...prev.slice(0, 5),
        {
          localId,
          name: file.name,
          sizeBytes: file.size,
          status: 'reading',
        },
      ]);

      try {
        if (file.size > 10 * 1024 * 1024) {
          throw new Error(`"${file.name}" exceeds the 10 MB upload limit.`);
        }
        const dataUrl = await readFileAsDataUrl(file);
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (authToken) headers.Authorization = `Bearer ${authToken}`;

        const res = await fetch('/api/ai/chatgpt/extract-file', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: file.name,
            mimeType: file.type,
            base64Data: dataUrl,
          }),
        });

        const payload = await res.json().catch(() => ({}));
        if (!res.ok || !payload?.attachment) {
          throw new Error(payload?.error || `Failed to process "${file.name}".`);
        }

        const extracted = payload.attachment;
        const attObj: AiChatAttachment = {
          id: localId,
          name: extracted.name,
          mimeType: extracted.mimeType,
          sizeBytes: extracted.sizeBytes,
          kind: extracted.kind,
          extractedText: extracted.extractedText,
          inlineBase64: extracted.inlineBase64,
          previewDataUrl: extracted.kind === 'image' ? dataUrl : undefined,
          pageCount: extracted.pageCount,
          truncated: extracted.truncated,
          charCount: extracted.charCount,
        };

        setPendingAttachments((prev) =>
          prev.map((item) =>
            item.localId === localId ? { ...item, status: 'ready', attachment: attObj } : item
          )
        );
      } catch (err: any) {
        setPendingAttachments((prev) =>
          prev.map((item) =>
            item.localId === localId
              ? { ...item, status: 'error', error: err?.message || 'File read failed.' }
              : item
          )
        );
      }
    }
  };

  const handleSelectConversation = async (convId: string) => {
    if (isStreaming) {
      abortControllerRef.current?.abort();
      setIsStreaming(false);
      setStreamingMsgId(null);
    }
    stopSpeaking();
    setEditingMsgId(null);
    setActiveConversationId(convId);
    setLoadingHistory(true);
    try {
      const loaded = await loadConversationMessages(userId, convId);
      setMessages(loaded);
      isNearBottomRef.current = true;
    } catch {
      setStorageWarning('Could not load conversation messages from cloud.');
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleNewChat = () => {
    if (isStreaming) {
      abortControllerRef.current?.abort();
      setIsStreaming(false);
      setStreamingMsgId(null);
    }
    stopSpeaking();
    setEditingMsgId(null);
    setActiveConversationId(null);
    setMessages([]);
    setPendingAttachments([]);
    setComposerText('');
    textareaRef.current?.focus();
  };

  const handleRenameConversation = async (id: string, newTitle: string) => {
    const target = conversations.find((c) => c.id === id);
    if (!target) return;
    const updated: AiChatConversation = {
      ...target,
      title: newTitle,
      updatedAt: new Date().toISOString(),
    };
    setConversations((prev) => prev.map((c) => (c.id === id ? updated : c)));
    try {
      await createOrUpdateConversation(userId, updated, false);
    } catch {
      setStorageWarning('Rename saved locally; cloud sync failed.');
    }
  };

  const handleToggleArchive = async (id: string, archived: boolean) => {
    const target = conversations.find((c) => c.id === id);
    if (!target) return;
    const updated: AiChatConversation = {
      ...target,
      archived,
      updatedAt: new Date().toISOString(),
    };
    setConversations((prev) => prev.map((c) => (c.id === id ? updated : c)));
    if (archived && activeConversationId === id) {
      handleNewChat();
    }
    try {
      await createOrUpdateConversation(userId, updated, false);
    } catch {
      setStorageWarning('Archive status saved locally; cloud sync failed.');
    }
  };

  const handleTogglePin = async (id: string, pinned: boolean) => {
    const target = conversations.find((c) => c.id === id);
    if (!target) return;
    const updated: AiChatConversation = {
      ...target,
      pinned,
      updatedAt: new Date().toISOString(),
    };
    setConversations((prev) => prev.map((c) => (c.id === id ? updated : c)));
    try {
      await createOrUpdateConversation(userId, updated, false);
    } catch {
      setStorageWarning('Pin status saved locally; cloud sync failed.');
    }
  };

  const handleDeleteConversation = async (id: string) => {
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConversationId === id) {
      handleNewChat();
    }
    try {
      await deleteChatConversation(userId, id);
    } catch {
      setStorageWarning('Removed locally; cloud delete failed.');
    }
  };

  const handleSavePreferences = async (nextPrefs: AiChatPreferences) => {
    setPreferences(nextPrefs);
    setWebSearch(nextPrefs.webSearchEnabled);
    try {
      await saveChatPreferences(userId, nextPrefs);
    } catch {
      setStorageWarning('Preferences saved locally; cloud sync failed.');
    }
  };

  const handleToggleThemeQuick = async () => {
    const nextPrefs: AiChatPreferences = {
      ...preferences,
      theme: isDark ? 'light' : 'dark',
      updatedAt: new Date().toISOString(),
    };
    setPreferences(nextPrefs);
    try {
      await saveChatPreferences(userId, nextPrefs);
    } catch {
      // Non-blocking
    }
  };

  const streamAssistantTurn = async (params: {
    conv: AiChatConversation;
    isNewConv: boolean;
    turnHistory: AiChatMessage[];
    useSearch: boolean;
  }) => {
    const { conv, isNewConv, turnHistory, useSearch } = params;
    const assistantMsgId = createChatId('msg');
    const assistantCreatedAt = new Date().toISOString();

    const placeholderAssistantMsg: AiChatMessage = {
      id: assistantMsgId,
      conversationId: conv.id,
      ownerUid: userId || 'guest',
      role: 'assistant',
      content: '',
      createdAt: assistantCreatedAt,
      searchUsed: useSearch,
    };

    const nextMessagesWithPlaceholder = [...turnHistory, placeholderAssistantMsg];
    setMessages(nextMessagesWithPlaceholder);
    setIsStreaming(true);
    setStreamingMsgId(assistantMsgId);
    isNearBottomRef.current = true;

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let accumulatedText = '';
    let collectedSources: AiChatSource[] = [];
    let activeModel = '';
    let searchUsedFinal = useSearch;
    let searchUnavailableMsg: string | undefined;
    let streamError: string | undefined;

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;

      const res = await fetch('/api/ai/chatgpt/stream', {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          messages: turnHistory.map((m) => ({
            role: m.role,
            content: m.content,
            attachments: m.attachments?.map((att) => ({
              id: att.id,
              name: att.name,
              mimeType: att.mimeType,
              sizeBytes: att.sizeBytes,
              kind: att.kind,
              extractedText: att.extractedText,
              inlineBase64: att.inlineBase64,
              truncated: att.truncated,
              pageCount: att.pageCount,
            })),
          })),
          personalization: {
            style: preferences.style,
            language: preferences.language,
            detailLevel: preferences.detailLevel,
            customInstructions: preferences.customInstructions,
          },
          webSearch: useSearch,
        }),
      });

      if (!res.ok || !res.body) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(
          errPayload?.error || `Server responded with status ${res.status}. Please try again.`
        );
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const rawEvent of events) {
          const line = rawEvent.trim();
          if (!line.startsWith('data: ')) continue;
          try {
            const evt = JSON.parse(line.slice(6));
            if (evt.type === 'meta' && evt.model) {
              activeModel = evt.model;
            } else if (evt.type === 'chunk' && typeof evt.text === 'string') {
              accumulatedText += evt.text;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, content: accumulatedText, model: activeModel } : m
                )
              );
            } else if (evt.type === 'sources' && Array.isArray(evt.sources)) {
              collectedSources = evt.sources;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, sources: collectedSources } : m
                )
              );
            } else if (evt.type === 'search_unavailable' && evt.message) {
              searchUnavailableMsg = evt.message;
              searchUsedFinal = false;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, searchUnavailable: evt.message, searchUsed: false }
                    : m
                )
              );
            } else if (evt.type === 'done') {
              if (evt.model) activeModel = evt.model;
              if (Array.isArray(evt.sources) && evt.sources.length > 0) {
                collectedSources = evt.sources;
              }
              if (typeof evt.searchUsed === 'boolean') searchUsedFinal = evt.searchUsed;
              if (evt.searchUnavailable) searchUnavailableMsg = evt.searchUnavailable;
            } else if (evt.type === 'error') {
              streamError = evt.message || 'AI response failed.';
            }
          } catch {
            // Ignore partial JSON frames
          }
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        if (!accumulatedText.trim()) {
          accumulatedText = '_Generation stopped._';
        }
      } else {
        streamError = err?.message || 'Network interruption while streaming response.';
      }
    } finally {
      setIsStreaming(false);
      setStreamingMsgId(null);
      abortControllerRef.current = null;
    }

    const finalAssistantMsg: AiChatMessage = {
      ...placeholderAssistantMsg,
      content: accumulatedText,
      sources: collectedSources.length > 0 ? collectedSources : undefined,
      model: activeModel || undefined,
      error: streamError,
      searchUsed: searchUsedFinal,
      searchUnavailable: searchUnavailableMsg,
    };

    setMessages((prev) =>
      prev.map((m) => (m.id === assistantMsgId ? finalAssistantMsg : m))
    );

    const nowIso = new Date().toISOString();
    const previewSource =
      accumulatedText.trim() ||
      turnHistory[turnHistory.length - 1]?.content ||
      conv.lastMessagePreview ||
      '';
    const updatedConv: AiChatConversation = {
      ...conv,
      messageCount: turnHistory.length + 1,
      lastMessagePreview: previewSource.replace(/\s+/g, ' ').slice(0, 220),
      updatedAt: nowIso,
    };

    setConversations((prev) => {
      const exists = prev.some((c) => c.id === updatedConv.id);
      const list = exists
        ? prev.map((c) => (c.id === updatedConv.id ? updatedConv : c))
        : [updatedConv, ...prev];
      return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    });

    try {
      await saveChatMessage(userId, finalAssistantMsg, true);
      await createOrUpdateConversation(userId, updatedConv, false);
    } catch {
      setStorageWarning('Conversation saved locally; cloud sync encountered an issue.');
    }

    if (streamError) {
      soundEngine.playAlertBeep();
      onLog(`[AI Chat Error]: ${streamError}`, 'ERROR');
    } else if (accumulatedText.trim()) {
      soundEngine.playSuccess();
      onLog(`[AI Chat]: Response completed (${accumulatedText.length} chars)`, 'INTELLIGENCE');

      if (preferences.voiceReadAloud) {
        speakMessage(assistantMsgId, accumulatedText);
      }

      // Auto-generate descriptive title on first completed turn
      if (isNewConv || conv.title === 'New chat') {
        const firstUserText = turnHistory.find((m) => m.role === 'user')?.content || '';
        if (firstUserText) {
          try {
            const titleHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
            if (authToken) titleHeaders.Authorization = `Bearer ${authToken}`;
            const titleRes = await fetch('/api/ai/chatgpt/title', {
              method: 'POST',
              headers: titleHeaders,
              body: JSON.stringify({
                firstUserMessage: firstUserText,
                firstAssistantReply: accumulatedText.slice(0, 400),
              }),
            });
            const titleJson = await titleRes.json().catch(() => ({}));
            if (titleJson?.title) {
              const renamedConv: AiChatConversation = {
                ...updatedConv,
                title: String(titleJson.title).slice(0, 140),
              };
              setConversations((prev) =>
                prev.map((c) => (c.id === renamedConv.id ? renamedConv : c))
              );
              await createOrUpdateConversation(userId, renamedConv, false);
            }
          } catch {
            // Title generation is best-effort
          }
        }
      }
    }
  };

  const handleSendMessage = async (overridePrompt?: string, overrideSearch?: boolean) => {
    if (isStreaming) return;
    const text = (overridePrompt !== undefined ? overridePrompt : composerText).trim();
    const readyAttachments = pendingAttachments
      .filter((p) => p.status === 'ready' && p.attachment)
      .map((p) => p.attachment!);
    const stillReading = pendingAttachments.some((p) => p.status === 'reading');

    if (stillReading) return;
    if (!text && readyAttachments.length === 0) return;

    const useSearch = overrideSearch !== undefined ? overrideSearch : webSearch;
    if (overrideSearch !== undefined) setWebSearch(overrideSearch);

    soundEngine.playClick();
    if (overridePrompt === undefined) {
      setComposerText('');
      setPendingAttachments([]);
    }

    const nowIso = new Date().toISOString();
    let targetConv = conversations.find((c) => c.id === activeConversationId) || null;
    let isNewConv = false;

    if (!targetConv) {
      isNewConv = true;
      const newConvId = createChatId('conv');
      const provisionalTitle =
        (text || readyAttachments[0]?.name || 'New chat').replace(/\s+/g, ' ').slice(0, 52) ||
        'New chat';
      targetConv = {
        id: newConvId,
        ownerUid: userId || 'guest',
        title: provisionalTitle,
        archived: false,
        messageCount: 0,
        lastMessagePreview: provisionalTitle,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setActiveConversationId(newConvId);
      setConversations((prev) => [targetConv!, ...prev]);
    }

    const userMsg: AiChatMessage = {
      id: createChatId('msg'),
      conversationId: targetConv.id,
      ownerUid: userId || 'guest',
      role: 'user',
      content: text,
      attachments: readyAttachments.length > 0 ? readyAttachments : undefined,
      createdAt: nowIso,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    onLog(`[AI Query]: ${text || `[${readyAttachments.length} attachment(s)]`}`, 'INTELLIGENCE');

    try {
      if (isNewConv) {
        await createOrUpdateConversation(
          userId,
          { ...targetConv, messageCount: nextHistory.length },
          true
        );
      }
      await saveChatMessage(userId, userMsg, true);
    } catch {
      setStorageWarning('Saved locally; cloud sync failed.');
    }

    await streamAssistantTurn({
      conv: targetConv,
      isNewConv,
      turnHistory: nextHistory,
      useSearch,
    });
  };

  const handleStopStreaming = () => {
    abortControllerRef.current?.abort();
  };

  const handleRegenerate = async (assistantMsgIndex: number) => {
    if (isStreaming || !activeConversationId) return;
    const conv = conversations.find((c) => c.id === activeConversationId);
    if (!conv) return;

    const toDelete = messages.slice(assistantMsgIndex).map((m) => m.id);
    const keptMessages = messages.slice(0, assistantMsgIndex);
    if (keptMessages.length === 0) return;

    setMessages(keptMessages);
    try {
      await deleteConversationMessages(userId, conv.id, toDelete);
    } catch {
      // Local cache already updated
    }

    await streamAssistantTurn({
      conv,
      isNewConv: false,
      turnHistory: keptMessages,
      useSearch: webSearch,
    });
  };

  const handleSaveEditAndResend = async (userMsgIndex: number) => {
    if (isStreaming || !activeConversationId) return;
    const trimmed = editDraft.trim();
    if (!trimmed) return;
    const conv = conversations.find((c) => c.id === activeConversationId);
    if (!conv) return;

    const originalMsg = messages[userMsgIndex];
    if (!originalMsg || originalMsg.role !== 'user') return;

    const updatedUserMsg: AiChatMessage = {
      ...originalMsg,
      content: trimmed,
      editedAt: new Date().toISOString(),
    };

    const deletedAfterIds = messages.slice(userMsgIndex + 1).map((m) => m.id);
    const nextHistory = [...messages.slice(0, userMsgIndex), updatedUserMsg];

    setEditingMsgId(null);
    setMessages(nextHistory);

    try {
      await saveChatMessage(userId, updatedUserMsg, false);
      if (deletedAfterIds.length > 0) {
        await deleteConversationMessages(userId, conv.id, deletedAfterIds);
      }
    } catch {
      // Local state still proceeds cleanly
    }

    await streamAssistantTurn({
      conv,
      isNewConv: false,
      turnHistory: nextHistory,
      useSearch: webSearch,
    });
  };

  const handleCopyMessage = async (msgId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(msgId);
      setTimeout(() => setCopiedMsgId(null), 1800);
    } catch {
      // Ignore clipboard deny
    }
  };

  const activeConversation = conversations.find((c) => c.id === activeConversationId) || null;
  const hasReadyOrPendingFiles = pendingAttachments.length > 0;
  const stillReadingAttachments = pendingAttachments.some((p) => p.status === 'reading');

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 backdrop-blur-xs sm:p-3 md:p-5"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        if (e.dataTransfer.files?.length) {
          void processSelectedFiles(e.dataTransfer.files);
        }
      }}
    >
      <div
        className={`relative w-full h-full max-w-[1440px] sm:rounded-2xl border shadow-2xl overflow-hidden flex ${
          isDark
            ? 'bg-[#0b1120] border-slate-800 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Drag-and-drop overlay */}
        {isDraggingOver && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-sky-950/75 backdrop-blur-xs border-2 border-dashed border-sky-400 rounded-2xl pointer-events-none">
            <div className="text-center px-6 py-5 rounded-xl bg-slate-900/90 border border-sky-500/40 text-white">
              <Paperclip className="w-8 h-8 mx-auto mb-2 text-sky-400" />
              <div className="text-base font-semibold">Drop files or images to attach</div>
              <div className="text-xs text-slate-300 mt-1">
                Supports Images, PDF, DOCX, TXT, Markdown, CSV, JSON & source code
              </div>
            </div>
          </div>
        )}

        {/* Mobile sidebar backdrop */}
        {sidebarOpen && (
          <div
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 z-20 bg-black/50 md:hidden"
          />
        )}

        {/* Sidebar */}
        <ChatSidebar
          isDark={isDark}
          isOpen={sidebarOpen}
          onCloseMobile={() => setSidebarOpen(false)}
          conversations={conversations}
          activeConversationId={activeConversationId}
          onSelectConversation={(id) => void handleSelectConversation(id)}
          onNewChat={handleNewChat}
          onRenameConversation={handleRenameConversation}
          onToggleArchive={handleToggleArchive}
          onTogglePin={handleTogglePin}
          onDeleteConversation={handleDeleteConversation}
          onOpenSettings={() => setSettingsOpen(true)}
          userDisplayName={currentUser?.fullName || currentUser?.email || null}
          isSignedIn={Boolean(userId)}
          onRequestAuth={onRequestAuth ? () => onRequestAuth('signin') : undefined}
        />

        {/* Main Chat Area */}
        <div className="flex-1 min-w-0 flex flex-col relative">
          {/* Header */}
          <header
            className={`h-14 shrink-0 px-3 sm:px-4 border-b flex items-center justify-between gap-2 ${
              isDark ? 'border-slate-800/90 bg-[#0b1120]' : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen((v) => !v)}
                aria-label="Toggle sidebar"
                title="Toggle conversation history"
                className={`p-2 rounded-lg transition-colors cursor-pointer ${
                  isDark
                    ? 'hover:bg-slate-800 text-slate-300'
                    : 'hover:bg-slate-100 text-slate-700'
                }`}
              >
                <PanelLeft className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                    isDark ? 'bg-sky-500/15 text-sky-400' : 'bg-blue-50 text-blue-600'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">
                    {activeConversation ? activeConversation.title : 'ISHAI AI Assistant'}
                  </div>
                  <div className={`text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {preferences.style === 'coding'
                      ? 'Coding & Technical'
                      : preferences.style === 'precise'
                        ? 'Precise Mode'
                        : preferences.style === 'creative'
                          ? 'Creative Mode'
                          : 'Conversational AI'}
                    {webSearch ? ' · Web Search On' : ''}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleNewChat}
                title="New chat"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  isDark
                    ? 'border-slate-800 hover:bg-slate-800 text-slate-200'
                    : 'border-slate-200 hover:bg-slate-100 text-slate-700'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">New chat</span>
              </button>

              <button
                type="button"
                onClick={() => void handleToggleThemeQuick()}
                title={isDark ? 'Switch to Light theme' : 'Switch to Dark theme'}
                className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                  isDark
                    ? 'border-slate-800 hover:bg-slate-800 text-slate-300'
                    : 'border-slate-200 hover:bg-slate-100 text-slate-700'
                }`}
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                title="Personalization & Settings"
                className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                  isDark
                    ? 'border-slate-800 hover:bg-slate-800 text-slate-300'
                    : 'border-slate-200 hover:bg-slate-100 text-slate-700'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close AI Chat"
                title="Return to ISHAI OS"
                className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                  isDark
                    ? 'border-slate-800 hover:bg-red-950/50 hover:border-red-800 text-slate-300 hover:text-red-300'
                    : 'border-slate-200 hover:bg-red-50 hover:border-red-200 text-slate-700 hover:text-red-600'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Storage / Sync Notice if any */}
          {storageWarning && (
            <div
              className={`px-4 py-2 text-xs flex items-center justify-between border-b ${
                isDark
                  ? 'bg-amber-950/30 border-amber-800/50 text-amber-300'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              <span>{storageWarning}</span>
              <button
                type="button"
                onClick={() => setStorageWarning(null)}
                className="underline ml-3 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Message Feed */}
          <div
            ref={scrollContainerRef}
            onScroll={handleScroll}
            className="flex-1 overflow-y-auto px-3 sm:px-6 py-5"
          >
            {loadingHistory && messages.length === 0 ? (
              <div className="max-w-3xl mx-auto py-12 space-y-4">
                <div className={`h-14 rounded-xl animate-pulse ${isDark ? 'bg-slate-900' : 'bg-slate-100'}`} />
                <div className={`h-28 rounded-xl animate-pulse ${isDark ? 'bg-slate-900' : 'bg-slate-100'}`} />
              </div>
            ) : messages.length === 0 ? (
              /* Welcome Screen */
              <div className="max-w-3xl mx-auto min-h-full flex flex-col justify-center py-6">
                <div className="text-center mb-8">
                  <div
                    className={`w-12 h-12 mx-auto mb-4 rounded-2xl flex items-center justify-center border ${
                      isDark
                        ? 'bg-slate-900 border-slate-800 text-sky-400'
                        : 'bg-blue-50 border-blue-100 text-blue-600'
                    }`}
                  >
                    <Bot className="w-6 h-6" />
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
                    {currentUser?.fullName
                      ? `How can I help, ${currentUser.fullName.split(' ')[0]}?`
                      : 'How can I help you today?'}
                  </h1>
                  <p className={`text-sm mt-2 max-w-lg mx-auto ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                    Ask anything in English, Hindi, or Hinglish — analyze PDFs, images, and code, or enable web search for grounded answers.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {SUGGESTED_PROMPTS.map((item, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => void handleSendMessage(item.prompt, Boolean(item.useWebSearch))}
                      className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        isDark
                          ? 'bg-slate-900/60 border-slate-800 hover:bg-slate-900 hover:border-slate-700'
                          : 'bg-slate-50 border-slate-200 hover:bg-slate-100 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-xs font-semibold">{item.title}</span>
                        {item.useWebSearch && (
                          <Globe className={`w-3.5 h-3.5 ${isDark ? 'text-sky-400' : 'text-blue-600'}`} />
                        )}
                      </div>
                      <p className={`text-xs line-clamp-2 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                        {item.prompt}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              /* Active Conversation Turns */
              <div className="max-w-3xl mx-auto space-y-6 pb-4">
                {messages.map((msg, idx) => {
                  const isUser = msg.role === 'user';
                  const isThisStreaming = isStreaming && streamingMsgId === msg.id;
                  const isEditing = editingMsgId === msg.id;

                  if (isUser) {
                    return (
                      <div key={msg.id} className="flex flex-col items-end gap-1.5 group">
                        {/* Attachments on user message */}
                        {msg.attachments && msg.attachments.length > 0 && (
                          <div className="flex flex-wrap justify-end gap-2 max-w-[85%]">
                            {msg.attachments.map((att) => (
                              <div
                                key={att.id}
                                className={`rounded-lg border overflow-hidden ${
                                  isDark
                                    ? 'bg-slate-900 border-slate-800'
                                    : 'bg-slate-100 border-slate-200'
                                }`}
                              >
                                {att.kind === 'image' && att.previewDataUrl ? (
                                  <div className="max-w-[220px]">
                                    <img
                                      src={att.previewDataUrl}
                                      alt={att.name}
                                      className="max-h-44 w-auto object-cover"
                                    />
                                    <div className="px-2.5 py-1 text-[11px] truncate opacity-80">
                                      {att.name}
                                    </div>
                                  </div>
                                ) : (
                                  <div className="px-3 py-2 flex items-center gap-2 text-xs">
                                    {att.kind === 'image' ? (
                                      <ImageIcon className="w-4 h-4 text-sky-400 shrink-0" />
                                    ) : att.kind === 'code' ? (
                                      <FileCode className="w-4 h-4 text-violet-400 shrink-0" />
                                    ) : (
                                      <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                                    )}
                                    <div className="min-w-0">
                                      <div className="font-medium truncate max-w-[180px]">{att.name}</div>
                                      <div className="text-[10px] opacity-70 tabular-nums">
                                        {formatBytes(att.sizeBytes)}
                                        {att.pageCount ? ` · ${att.pageCount} pages` : ''}
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {isEditing ? (
                          <div
                            className={`w-full max-w-[90%] rounded-xl border p-3 ${
                              isDark ? 'bg-slate-900 border-slate-700' : 'bg-slate-50 border-slate-300'
                            }`}
                          >
                            <textarea
                              rows={3}
                              autoFocus
                              value={editDraft}
                              onChange={(e) => setEditDraft(e.target.value)}
                              className={`w-full bg-transparent text-sm focus:outline-none resize-y ${
                                isDark ? 'text-slate-100' : 'text-slate-900'
                              }`}
                            />
                            <div className="flex justify-end gap-2 mt-2">
                              <button
                                type="button"
                                onClick={() => setEditingMsgId(null)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                                  isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-200 text-slate-700'
                                }`}
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSaveEditAndResend(idx)}
                                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
                              >
                                Save & Resend
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            {msg.content && (
                              <div
                                className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap break-words ${
                                  isDark
                                    ? 'bg-slate-800 text-slate-100'
                                    : 'bg-slate-900 text-white'
                                }`}
                              >
                                {msg.content}
                              </div>
                            )}

                            <div className="flex items-center gap-2 px-1 text-[11px] opacity-70">
                              <span className="inline-flex items-center gap-1 tabular-nums">
                                <UserIcon className="w-3 h-3" />
                                {formatMessageTime(msg.createdAt)}
                                {msg.editedAt ? ' (edited)' : ''}
                              </span>
                              {!isStreaming && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyMessage(msg.id, msg.content)}
                                    title="Copy message"
                                    className="p-1 rounded hover:bg-slate-500/20 cursor-pointer"
                                  >
                                    {copiedMsgId === msg.id ? (
                                      <Check className="w-3 h-3 text-emerald-400" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMsgId(msg.id);
                                      setEditDraft(msg.content);
                                    }}
                                    title="Edit and resend"
                                    className="p-1 rounded hover:bg-slate-500/20 cursor-pointer"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                </>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  }

                  // Assistant turn
                  return (
                    <div key={msg.id} className="flex items-start gap-3 sm:gap-4 group">
                      <div
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${
                          isDark
                            ? 'bg-slate-900 border-slate-800 text-sky-400'
                            : 'bg-blue-50 border-blue-200 text-blue-600'
                        }`}
                      >
                        <Bot className="w-4 h-4" />
                      </div>

                      <div className="flex-1 min-w-0 space-y-2.5">
                        {/* Search unavailable honest banner */}
                        {msg.searchUnavailable && (
                          <div
                            className={`px-3 py-2 rounded-lg border text-xs flex items-center gap-2 ${
                              isDark
                                ? 'bg-amber-950/30 border-amber-800/60 text-amber-300'
                                : 'bg-amber-50 border-amber-200 text-amber-800'
                            }`}
                          >
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>{msg.searchUnavailable}</span>
                          </div>
                        )}

                        {/* Verified Web Sources */}
                        {msg.sources && msg.sources.length > 0 && (
                          <div
                            className={`p-3 rounded-xl border ${
                              isDark
                                ? 'bg-slate-900/70 border-slate-800'
                                : 'bg-slate-50 border-slate-200'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider mb-2 opacity-80">
                              <Globe className="w-3.5 h-3.5 text-sky-400" />
                              <span>Verified Web Sources</span>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {msg.sources.map((src, sIdx) => (
                                <a
                                  key={`${msg.id}-src-${sIdx}`}
                                  href={src.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition-colors max-w-[260px] ${
                                    isDark
                                      ? 'bg-slate-950 border-slate-800 hover:border-sky-500/60 text-slate-200'
                                      : 'bg-white border-slate-200 hover:border-blue-400 text-slate-800'
                                  }`}
                                >
                                  <span className="truncate font-medium">{src.title}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                                </a>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Assistant Markdown Body */}
                        {msg.content ? (
                          <ChatMarkdownRenderer content={msg.content} isDark={isDark} />
                        ) : isThisStreaming ? (
                          <div
                            className={`inline-flex items-center gap-2 py-2 text-sm ${
                              isDark ? 'text-slate-400' : 'text-slate-500'
                            }`}
                          >
                            <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                            <span>
                              {msg.searchUsed ? 'Searching web & thinking...' : 'Thinking...'}
                            </span>
                          </div>
                        ) : null}

                        {/* Error banner with retry */}
                        {msg.error && (
                          <div
                            className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
                              isDark
                                ? 'bg-red-950/35 border-red-800/70 text-red-200'
                                : 'bg-red-50 border-red-200 text-red-800'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                              <span>{msg.error}</span>
                            </div>
                            {!isStreaming && (
                              <button
                                type="button"
                                onClick={() => void handleRegenerate(idx)}
                                className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-500 text-white font-semibold shrink-0 cursor-pointer"
                              >
                                Retry
                              </button>
                            )}
                          </div>
                        )}

                        {/* Footer Actions & Metadata */}
                        {!isThisStreaming && (msg.content || msg.error) && (
                          <div
                            className={`flex flex-wrap items-center gap-1 pt-0.5 text-xs ${
                              isDark ? 'text-slate-400' : 'text-slate-500'
                            }`}
                          >
                            {msg.content && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyMessage(msg.id, msg.content)}
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors cursor-pointer ${
                                    isDark ? 'hover:bg-slate-800 hover:text-slate-200' : 'hover:bg-slate-100 hover:text-slate-900'
                                  }`}
                                >
                                  {copiedMsgId === msg.id ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                                      <span className="text-emerald-400">Copied</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      <span>Copy</span>
                                    </>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => speakMessage(msg.id, msg.content)}
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors cursor-pointer ${
                                    speakingMsgId === msg.id
                                      ? 'text-sky-400 bg-sky-500/10'
                                      : isDark
                                        ? 'hover:bg-slate-800 hover:text-slate-200'
                                        : 'hover:bg-slate-100 hover:text-slate-900'
                                  }`}
                                >
                                  {speakingMsgId === msg.id ? (
                                    <>
                                      <VolumeX className="w-3.5 h-3.5" />
                                      <span>Stop reading</span>
                                    </>
                                  ) : (
                                    <>
                                      <Volume2 className="w-3.5 h-3.5" />
                                      <span>Read aloud</span>
                                    </>
                                  )}
                                </button>
                              </>
                            )}

                            {!isStreaming && (
                              <button
                                type="button"
                                onClick={() => void handleRegenerate(idx)}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors cursor-pointer ${
                                  isDark ? 'hover:bg-slate-800 hover:text-slate-200' : 'hover:bg-slate-100 hover:text-slate-900'
                                }`}
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Regenerate</span>
                              </button>
                            )}

                            <span className="ml-auto text-[11px] tabular-nums opacity-70">
                              {formatMessageTime(msg.createdAt)}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Jump to bottom button */}
          {showScrollBottom && (
            <div className="absolute bottom-36 right-6 z-10">
              <button
                type="button"
                onClick={() => {
                  isNearBottomRef.current = true;
                  scrollToBottom('smooth');
                }}
                aria-label="Scroll to latest"
                className={`p-2 rounded-full border shadow-lg cursor-pointer ${
                  isDark
                    ? 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <ArrowDown className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Composer Footer */}
          <div className="shrink-0 px-3 sm:px-6 pb-3 sm:pb-4 pt-2">
            <div className="max-w-3xl mx-auto">
              {/* Voice feedback error */}
              {voiceError && (
                <div
                  className={`mb-2 px-3 py-1.5 rounded-lg border text-xs flex items-center justify-between ${
                    isDark
                      ? 'bg-amber-950/40 border-amber-800/60 text-amber-200'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  <span>{voiceError}</span>
                  <button type="button" onClick={() => setVoiceError(null)} className="ml-2 cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Pending File Attachments */}
              {hasReadyOrPendingFiles && (
                <div className="flex flex-wrap gap-2 mb-2">
                  {pendingAttachments.map((item) => (
                    <div
                      key={item.localId}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs max-w-[260px] ${
                        item.status === 'error'
                          ? isDark
                            ? 'bg-red-950/40 border-red-800 text-red-200'
                            : 'bg-red-50 border-red-200 text-red-800'
                          : isDark
                            ? 'bg-slate-900 border-slate-800 text-slate-200'
                            : 'bg-slate-100 border-slate-200 text-slate-800'
                      }`}
                    >
                      {item.status === 'reading' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
                      ) : item.attachment?.kind === 'image' && item.attachment.previewDataUrl ? (
                        <img
                          src={item.attachment.previewDataUrl}
                          alt={item.name}
                          className="w-6 h-6 rounded object-cover shrink-0"
                        />
                      ) : item.status === 'error' ? (
                        <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{item.name}</div>
                        {item.status === 'error' ? (
                          <div className="text-[10px] text-red-400 truncate" title={item.error}>
                            {item.error}
                          </div>
                        ) : item.status === 'reading' ? (
                          <div className="text-[10px] opacity-70">Reading file...</div>
                        ) : (
                          <div className="text-[10px] opacity-70 tabular-nums">
                            {formatBytes(item.sizeBytes)}
                            {item.attachment?.pageCount ? ` · ${item.attachment.pageCount}p` : ''}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setPendingAttachments((prev) =>
                            prev.filter((p) => p.localId !== item.localId)
                          )
                        }
                        aria-label="Remove attachment"
                        className="p-0.5 rounded hover:bg-slate-500/20 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Composer Input Card */}
              <div
                className={`rounded-2xl border transition-colors ${
                  isDark
                    ? 'bg-[#111827] border-slate-700/90 focus-within:border-slate-500'
                    : 'bg-slate-50 border-slate-300 focus-within:border-slate-500'
                }`}
              >
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={composerText}
                  onChange={(e) => setComposerText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendMessage();
                    }
                  }}
                  placeholder={
                    isListening
                      ? 'Listening... speak now'
                      : 'Message ISHAI AI (English, Hindi, Hinglish · attach PDFs, images, or code)...'
                  }
                  className={`w-full px-4 pt-3 pb-2 bg-transparent text-sm sm:text-[15px] leading-relaxed focus:outline-none resize-none max-h-[180px] ${
                    isDark
                      ? 'text-slate-100 placeholder:text-slate-500'
                      : 'text-slate-900 placeholder:text-slate-400'
                  }`}
                />

                <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5">
                  <div className="flex items-center gap-1">
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept="image/*,.pdf,.docx,.txt,.md,.csv,.tsv,.json,.yaml,.yml,.xml,.html,.css,.js,.jsx,.ts,.tsx,.py,.java,.c,.cpp,.go,.rs,.sql,.sh"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files?.length) {
                          void processSelectedFiles(e.target.files);
                        }
                        e.target.value = '';
                      }}
                    />

                    <button
                      type="button"
                      disabled={isStreaming}
                      onClick={() => fileInputRef.current?.click()}
                      title="Attach PDF, DOCX, image, or code file"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 ${
                        isDark
                          ? 'hover:bg-slate-800 text-slate-300'
                          : 'hover:bg-slate-200 text-slate-700'
                      }`}
                    >
                      <Paperclip className="w-4 h-4" />
                      <span className="hidden sm:inline">Attach</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setWebSearch((v) => !v)}
                      title="Toggle live web search grounding"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        webSearch
                          ? isDark
                            ? 'bg-sky-500/15 border-sky-500/60 text-sky-300'
                            : 'bg-blue-50 border-blue-400 text-blue-700'
                          : isDark
                            ? 'border-transparent hover:bg-slate-800 text-slate-400'
                            : 'border-transparent hover:bg-slate-200 text-slate-600'
                      }`}
                    >
                      <Globe className="w-4 h-4" />
                      <span>Web search</span>
                    </button>

                    <button
                      type="button"
                      disabled={isStreaming}
                      onClick={toggleVoiceInput}
                      title={isListening ? 'Stop voice dictation' : 'Voice dictation'}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 ${
                        isListening
                          ? 'bg-red-500/15 text-red-400 border border-red-500/50'
                          : isDark
                            ? 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
                            : 'hover:bg-slate-200 text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                      <span className="hidden sm:inline">{isListening ? 'Listening' : 'Voice'}</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    {isStreaming ? (
                      <button
                        type="button"
                        onClick={handleStopStreaming}
                        title="Stop generating"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600 hover:bg-red-500 text-white transition-colors cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>Stop</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={
                          stillReadingAttachments ||
                          (!composerText.trim() &&
                            !pendingAttachments.some((p) => p.status === 'ready'))
                        }
                        onClick={() => void handleSendMessage()}
                        title="Send message (Enter)"
                        className={`p-2 rounded-xl transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                          isDark
                            ? 'bg-white text-slate-950 hover:bg-slate-200'
                            : 'bg-slate-900 text-white hover:bg-slate-800'
                        }`}
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className={`text-[11px] text-center mt-2 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                Enter to send · Shift+Enter for new line · Verify critical outputs carefully.
              </div>
            </div>
          </div>
        </div>

        {/* Settings Modal */}
        {settingsOpen && (
          <ChatSettingsModal
            preferences={preferences}
            isDark={isDark}
            onSave={handleSavePreferences}
            onClose={() => setSettingsOpen(false)}
          />
        )}
      </div>
    </div>
  );
};
