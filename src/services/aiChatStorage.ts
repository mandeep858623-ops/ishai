import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebaseConfig';

export type ChatStyle = 'balanced' | 'creative' | 'precise' | 'coding';
export type ChatLanguage = 'auto' | 'english' | 'hindi' | 'hinglish';
export type ChatDetailLevel = 'concise' | 'balanced' | 'detailed';

export interface AiChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'image' | 'pdf' | 'document' | 'code' | 'text';
  extractedText?: string;
  inlineBase64?: string;
  previewDataUrl?: string;
  pageCount?: number;
  truncated?: boolean;
  charCount?: number;
}

export interface AiChatSource {
  title: string;
  url: string;
  domain?: string;
}

export interface AiChatMessage {
  id: string;
  conversationId: string;
  ownerUid: string;
  role: 'user' | 'assistant';
  content: string;
  attachments?: AiChatAttachment[];
  sources?: AiChatSource[];
  model?: string;
  error?: string;
  searchUsed?: boolean;
  searchUnavailable?: string;
  createdAt: string;
  editedAt?: string;
}

export interface AiChatConversation {
  id: string;
  ownerUid: string;
  title: string;
  archived: boolean;
  pinned?: boolean;
  messageCount: number;
  lastMessagePreview?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiChatPreferences {
  ownerUid: string;
  style: ChatStyle;
  language: ChatLanguage;
  detailLevel: ChatDetailLevel;
  theme: 'dark' | 'light';
  customInstructions: string;
  webSearchEnabled: boolean;
  voiceReadAloud: boolean;
  updatedAt: string;
}

export const DEFAULT_CHAT_PREFERENCES: Omit<AiChatPreferences, 'ownerUid' | 'updatedAt'> = {
  style: 'balanced',
  language: 'auto',
  detailLevel: 'balanced',
  theme: 'dark',
  customInstructions: '',
  webSearchEnabled: false,
  voiceReadAloud: false,
};

const CONVERSATIONS_COL = 'ai_chat_conversations';
const PREFERENCES_COL = 'ai_chat_preferences';

export function createChatId(prefix: 'conv' | 'msg' | 'att'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function getLocalStorageKey(uid: string | null): string {
  const safeUid = (uid || 'guest').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `ishai_aichat_v2_${safeUid}`;
}

interface LocalCacheShape {
  conversations: AiChatConversation[];
  messagesByConv: Record<string, AiChatMessage[]>;
  preferences?: AiChatPreferences;
}

function readLocalCache(uid: string | null): LocalCacheShape {
  try {
    const raw = localStorage.getItem(getLocalStorageKey(uid));
    if (!raw) return { conversations: [], messagesByConv: {} };
    const parsed = JSON.parse(raw);
    return {
      conversations: Array.isArray(parsed?.conversations) ? parsed.conversations : [],
      messagesByConv:
        parsed?.messagesByConv && typeof parsed.messagesByConv === 'object'
          ? parsed.messagesByConv
          : {},
      preferences: parsed?.preferences,
    };
  } catch {
    return { conversations: [], messagesByConv: {} };
  }
}

function writeLocalCache(uid: string | null, data: LocalCacheShape): void {
  try {
    // Strip heavy base64 payloads from localStorage so quota isn't exhausted
    const compactMessages: Record<string, AiChatMessage[]> = {};
    for (const [convId, msgs] of Object.entries(data.messagesByConv || {})) {
      compactMessages[convId] = msgs.slice(-120).map((m) => ({
        ...m,
        attachments: m.attachments?.map((att) => ({
          id: att.id,
          name: att.name,
          mimeType: att.mimeType,
          sizeBytes: att.sizeBytes,
          kind: att.kind,
          pageCount: att.pageCount,
          truncated: att.truncated,
          charCount: att.charCount,
          extractedText: att.extractedText ? att.extractedText.slice(0, 4000) : undefined,
        })),
      }));
    }
    localStorage.setItem(
      getLocalStorageKey(uid),
      JSON.stringify({
        conversations: (data.conversations || []).slice(0, 80),
        messagesByConv: compactMessages,
        preferences: data.preferences,
      })
    );
  } catch {
    // Ignore localStorage quota exceeded cleanly
  }
}

function sanitizeAttachmentsForFirestore(
  attachments?: AiChatAttachment[]
): Array<Record<string, any>> | undefined {
  if (!attachments || attachments.length === 0) return undefined;
  return attachments.slice(0, 6).map((att) => {
    const entry: Record<string, any> = {
      id: String(att.id || createChatId('att')).slice(0, 80),
      name: String(att.name || 'file').slice(0, 200),
      mimeType: String(att.mimeType || 'application/octet-stream').slice(0, 120),
      sizeBytes: Math.max(0, Number(att.sizeBytes) || 0),
      kind: att.kind,
    };
    if (typeof att.pageCount === 'number') entry.pageCount = att.pageCount;
    if (typeof att.truncated === 'boolean') entry.truncated = att.truncated;
    if (typeof att.charCount === 'number') entry.charCount = att.charCount;
    // Keep extracted text bounded so Firestore documents remain compact and quota-safe
    if (typeof att.extractedText === 'string' && att.extractedText.length > 0) {
      entry.extractedText = att.extractedText.slice(0, 5000);
    }
    return entry;
  });
}

function sanitizeSourcesForFirestore(sources?: AiChatSource[]): AiChatSource[] | undefined {
  if (!sources || sources.length === 0) return undefined;
  return sources.slice(0, 15).map((s) => ({
    title: String(s.title || s.url).slice(0, 200),
    url: String(s.url || '').slice(0, 1000),
    ...(s.domain ? { domain: String(s.domain).slice(0, 120) } : {}),
  }));
}

function getAuthenticatedUid(): string | null {
  return auth.currentUser?.uid || null;
}

export async function loadChatConversations(uid: string | null): Promise<AiChatConversation[]> {
  const local = readLocalCache(uid);
  const authUid = getAuthenticatedUid();
  if (!uid || !authUid || authUid !== uid) {
    return [...local.conversations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  try {
    const q = query(
      collection(db, CONVERSATIONS_COL),
      where('ownerUid', '==', authUid),
      limit(80)
    );
    const snap = await getDocs(q);
    const items: AiChatConversation[] = snap.docs.map((d) => d.data() as AiChatConversation);
    items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    writeLocalCache(uid, { ...local, conversations: items });
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, CONVERSATIONS_COL);
    return local.conversations;
  }
}

export async function loadConversationMessages(
  uid: string | null,
  conversationId: string
): Promise<AiChatMessage[]> {
  const local = readLocalCache(uid);
  const localMsgs = local.messagesByConv[conversationId] || [];
  const authUid = getAuthenticatedUid();
  if (!uid || !authUid || authUid !== uid) {
    return [...localMsgs].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  const colPath = `${CONVERSATIONS_COL}/${conversationId}/messages`;
  try {
    const q = query(collection(db, CONVERSATIONS_COL, conversationId, 'messages'), limit(200));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as AiChatMessage);
    items.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
    writeLocalCache(uid, {
      ...local,
      messagesByConv: { ...local.messagesByConv, [conversationId]: items },
    });
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
    return localMsgs;
  }
}

export async function createOrUpdateConversation(
  uid: string | null,
  conv: AiChatConversation,
  isNew: boolean
): Promise<void> {
  const local = readLocalCache(uid);
  const existingIdx = local.conversations.findIndex((c) => c.id === conv.id);
  const updatedList =
    existingIdx >= 0
      ? local.conversations.map((c) => (c.id === conv.id ? conv : c))
      : [conv, ...local.conversations];
  updatedList.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  writeLocalCache(uid, { ...local, conversations: updatedList });

  const authUid = getAuthenticatedUid();
  if (!uid || !authUid || authUid !== uid) return;

  const docPath = `${CONVERSATIONS_COL}/${conv.id}`;
  const docRef = doc(db, CONVERSATIONS_COL, conv.id);
  try {
    if (isNew) {
      const payload: Record<string, any> = {
        id: conv.id,
        ownerUid: authUid,
        title: conv.title.slice(0, 160),
        archived: Boolean(conv.archived),
        messageCount: Math.max(0, Math.min(5000, conv.messageCount)),
        createdAt: conv.createdAt,
        updatedAt: conv.updatedAt,
      };
      if (typeof conv.pinned === 'boolean') payload.pinned = conv.pinned;
      if (typeof conv.lastMessagePreview === 'string') {
        payload.lastMessagePreview = conv.lastMessagePreview.slice(0, 240);
      }
      await setDoc(docRef, payload);
    } else {
      const patch: Record<string, any> = {
        title: conv.title.slice(0, 160),
        archived: Boolean(conv.archived),
        messageCount: Math.max(0, Math.min(5000, conv.messageCount)),
        updatedAt: conv.updatedAt,
      };
      if (typeof conv.pinned === 'boolean') patch.pinned = conv.pinned;
      if (typeof conv.lastMessagePreview === 'string') {
        patch.lastMessagePreview = conv.lastMessagePreview.slice(0, 240);
      }
      await updateDoc(docRef, patch);
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, docPath);
  }
}

export async function saveChatMessage(
  uid: string | null,
  message: AiChatMessage,
  isNew: boolean
): Promise<void> {
  const local = readLocalCache(uid);
  const prevMsgs = local.messagesByConv[message.conversationId] || [];
  const exists = prevMsgs.some((m) => m.id === message.id);
  const nextMsgs = exists
    ? prevMsgs.map((m) => (m.id === message.id ? message : m))
    : [...prevMsgs, message];
  nextMsgs.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  writeLocalCache(uid, {
    ...local,
    messagesByConv: { ...local.messagesByConv, [message.conversationId]: nextMsgs },
  });

  const authUid = getAuthenticatedUid();
  if (!uid || !authUid || authUid !== uid) return;

  const docPath = `${CONVERSATIONS_COL}/${message.conversationId}/messages/${message.id}`;
  const docRef = doc(db, CONVERSATIONS_COL, message.conversationId, 'messages', message.id);

  try {
    const cleanAttachments = sanitizeAttachmentsForFirestore(message.attachments);
    const cleanSources = sanitizeSourcesForFirestore(message.sources);

    if (isNew) {
      const payload: Record<string, any> = {
        id: message.id,
        conversationId: message.conversationId,
        ownerUid: authUid,
        role: message.role,
        content: String(message.content || '').slice(0, 60000),
        createdAt: message.createdAt,
      };
      if (cleanAttachments) payload.attachments = cleanAttachments;
      if (cleanSources) payload.sources = cleanSources;
      if (message.model) payload.model = String(message.model).slice(0, 80);
      if (message.error) payload.error = String(message.error).slice(0, 500);
      if (typeof message.searchUsed === 'boolean') payload.searchUsed = message.searchUsed;
      if (message.searchUnavailable) {
        payload.searchUnavailable = String(message.searchUnavailable).slice(0, 300);
      }
      await setDoc(docRef, payload);
    } else {
      const patch: Record<string, any> = {
        content: String(message.content || '').slice(0, 60000),
      };
      if (cleanAttachments) patch.attachments = cleanAttachments;
      if (cleanSources) patch.sources = cleanSources;
      if (message.model) patch.model = String(message.model).slice(0, 80);
      if (message.error) patch.error = String(message.error).slice(0, 500);
      if (typeof message.searchUsed === 'boolean') patch.searchUsed = message.searchUsed;
      if (message.searchUnavailable) {
        patch.searchUnavailable = String(message.searchUnavailable).slice(0, 300);
      }
      if (message.editedAt) patch.editedAt = message.editedAt;
      await updateDoc(docRef, patch);
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, docPath);
  }
}

export async function deleteConversationMessages(
  uid: string | null,
  conversationId: string,
  messageIds: string[]
): Promise<void> {
  if (messageIds.length === 0) return;

  const local = readLocalCache(uid);
  const idSet = new Set(messageIds);
  const remaining = (local.messagesByConv[conversationId] || []).filter((m) => !idSet.has(m.id));
  writeLocalCache(uid, {
    ...local,
    messagesByConv: { ...local.messagesByConv, [conversationId]: remaining },
  });

  const authUid = getAuthenticatedUid();
  if (!uid || !authUid || authUid !== uid) return;

  try {
    const batch = writeBatch(db);
    for (const msgId of messageIds) {
      batch.delete(doc(db, CONVERSATIONS_COL, conversationId, 'messages', msgId));
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `${CONVERSATIONS_COL}/${conversationId}/messages`
    );
  }
}

export async function deleteChatConversation(
  uid: string | null,
  conversationId: string
): Promise<void> {
  const local = readLocalCache(uid);
  const nextConvs = local.conversations.filter((c) => c.id !== conversationId);
  const nextMsgsMap = { ...local.messagesByConv };
  delete nextMsgsMap[conversationId];
  writeLocalCache(uid, {
    ...local,
    conversations: nextConvs,
    messagesByConv: nextMsgsMap,
  });

  const authUid = getAuthenticatedUid();
  if (!uid || !authUid || authUid !== uid) return;

  const convPath = `${CONVERSATIONS_COL}/${conversationId}`;
  try {
    // Delete subcollection messages first so no orphaned records remain
    const snap = await getDocs(
      query(collection(db, CONVERSATIONS_COL, conversationId, 'messages'), limit(250))
    );
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    await deleteDoc(doc(db, CONVERSATIONS_COL, conversationId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, convPath);
  }
}

export async function loadChatPreferences(uid: string | null): Promise<AiChatPreferences> {
  const now = new Date().toISOString();
  const fallback: AiChatPreferences = {
    ownerUid: uid || 'guest',
    ...DEFAULT_CHAT_PREFERENCES,
    updatedAt: now,
  };

  const local = readLocalCache(uid);
  const mergedLocal: AiChatPreferences = local.preferences
    ? { ...fallback, ...local.preferences, ownerUid: uid || 'guest' }
    : fallback;

  const authUid = getAuthenticatedUid();
  if (!uid || !authUid || authUid !== uid) {
    return mergedLocal;
  }

  const docPath = `${PREFERENCES_COL}/${authUid}`;
  try {
    const snap = await getDoc(doc(db, PREFERENCES_COL, authUid));
    if (snap.exists()) {
      const data = snap.data() as AiChatPreferences;
      const merged: AiChatPreferences = { ...fallback, ...data, ownerUid: authUid };
      writeLocalCache(uid, { ...local, preferences: merged });
      return merged;
    }
    return mergedLocal;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, docPath);
    return mergedLocal;
  }
}

export async function saveChatPreferences(
  uid: string | null,
  prefs: AiChatPreferences
): Promise<void> {
  const now = new Date().toISOString();
  const clean: AiChatPreferences = {
    ownerUid: uid || 'guest',
    style: prefs.style,
    language: prefs.language,
    detailLevel: prefs.detailLevel,
    theme: prefs.theme,
    customInstructions: String(prefs.customInstructions || '').slice(0, 1200),
    webSearchEnabled: Boolean(prefs.webSearchEnabled),
    voiceReadAloud: Boolean(prefs.voiceReadAloud),
    updatedAt: now,
  };

  const local = readLocalCache(uid);
  writeLocalCache(uid, { ...local, preferences: clean });

  const authUid = getAuthenticatedUid();
  if (!uid || !authUid || authUid !== uid) return;

  const docPath = `${PREFERENCES_COL}/${authUid}`;
  try {
    await setDoc(doc(db, PREFERENCES_COL, authUid), {
      ...clean,
      ownerUid: authUid,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, docPath);
  }
}

export function saveCachedMessagesOnly(
  uid: string | null,
  conversationId: string,
  messages: AiChatMessage[]
): void {
  const local = readLocalCache(uid);
  writeLocalCache(uid, {
    ...local,
    messagesByConv: { ...local.messagesByConv, [conversationId]: messages },
  });
}
