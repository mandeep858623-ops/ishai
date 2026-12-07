import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { createRequire } from 'module';
import dotenv from 'dotenv';
import { extractTextFromPDF } from './studyGeniusService';

dotenv.config();

const PRIMARY_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;

function getAIClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY || '',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function loadMammoth(): Promise<any> {
  try {
    const mod: any = await import('mammoth');
    return mod?.default || mod;
  } catch {
    const req =
      typeof require === 'function'
        ? require
        : createRequire(
            typeof import.meta?.url === 'string' && import.meta.url
              ? import.meta.url
              : `${process.cwd()}/package.json`
          );
    return req('mammoth');
  }
}

export type ChatStyle = 'balanced' | 'creative' | 'precise' | 'coding';
export type ChatLanguage = 'auto' | 'english' | 'hindi' | 'hinglish';
export type ChatDetailLevel = 'concise' | 'balanced' | 'detailed';

export interface ChatPersonalization {
  style?: ChatStyle;
  language?: ChatLanguage;
  detailLevel?: ChatDetailLevel;
  customInstructions?: string;
}

export interface ChatAttachmentPayload {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'image' | 'pdf' | 'document' | 'code' | 'text';
  extractedText?: string;
  inlineBase64?: string;
  truncated?: boolean;
  pageCount?: number;
}

export interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
  attachments?: ChatAttachmentPayload[];
}

export interface GroundingSource {
  title: string;
  url: string;
  domain?: string;
}

export interface ExtractedAttachmentResult {
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'image' | 'pdf' | 'document' | 'code' | 'text';
  extractedText?: string;
  inlineBase64?: string;
  pageCount?: number;
  truncated?: boolean;
  charCount?: number;
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_EXTRACTED_CHARS = 38000;
const MAX_HISTORY_TURNS = 16;

const IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

const CODE_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'py',
  'java',
  'c',
  'cpp',
  'cc',
  'h',
  'hpp',
  'cs',
  'go',
  'rs',
  'rb',
  'php',
  'swift',
  'kt',
  'sql',
  'sh',
  'bash',
  'zsh',
  'ps1',
  'html',
  'htm',
  'css',
  'scss',
  'sass',
  'less',
  'vue',
  'svelte',
  'json',
  'yaml',
  'yml',
  'toml',
  'xml',
  'env',
  'dockerfile',
  'makefile',
]);

const TEXT_EXTENSIONS = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'log', 'ini', 'conf', 'rtf']);

function detectImageSignature(buffer: Buffer): string | null {
  if (buffer.length < 4) return null;
  // PNG: 89 50 4E 47
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // GIF: GIF8
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38
  ) {
    return 'image/gif';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function getFileExtension(name: string): string {
  const clean = (name || '').trim().toLowerCase();
  if (clean === 'dockerfile' || clean === 'makefile') return clean;
  const idx = clean.lastIndexOf('.');
  return idx >= 0 ? clean.slice(idx + 1) : '';
}

function looksLikeBinaryText(buffer: Buffer): boolean {
  const sampleLen = Math.min(buffer.length, 4096);
  let nulCount = 0;
  for (let i = 0; i < sampleLen; i++) {
    if (buffer[i] === 0) nulCount++;
  }
  return nulCount > Math.max(4, sampleLen * 0.02);
}

/**
 * Genuine backend file & image inspection/extraction.
 * Never fabricates file contents when extraction fails or yields empty output.
 */
export async function extractChatAttachment(params: {
  name: string;
  mimeType?: string;
  base64Data: string;
}): Promise<ExtractedAttachmentResult> {
  const safeName = String(params.name || 'attachment').trim().slice(0, 200) || 'attachment';
  const rawBase64 = String(params.base64Data || '').trim();
  if (!rawBase64) {
    throw new Error(`File "${safeName}" is empty.`);
  }

  const strippedBase64 = rawBase64.includes(',') && rawBase64.startsWith('data:')
    ? rawBase64.split(',', 2)[1]
    : rawBase64;

  const buffer = Buffer.from(strippedBase64, 'base64');
  if (!buffer || buffer.length === 0) {
    throw new Error(`File "${safeName}" could not be decoded.`);
  }
  if (buffer.length > MAX_ATTACHMENT_BYTES) {
    throw new Error(
      `File "${safeName}" is ${(buffer.length / (1024 * 1024)).toFixed(1)} MB. Maximum supported size is 10 MB.`
    );
  }

  const ext = getFileExtension(safeName);
  const declaredMime = String(params.mimeType || '').toLowerCase().split(';')[0].trim();

  // 1. Images (validated via real binary signatures)
  const detectedImageMime = detectImageSignature(buffer);
  if (detectedImageMime || IMAGE_MIME_TYPES.has(declaredMime)) {
    if (!detectedImageMime) {
      throw new Error(`Image "${safeName}" appears corrupted or uses an unsupported image encoding.`);
    }
    return {
      name: safeName,
      mimeType: detectedImageMime,
      sizeBytes: buffer.length,
      kind: 'image',
      inlineBase64: buffer.toString('base64'),
    };
  }

  // 2. PDF documents
  if (ext === 'pdf' || declaredMime === 'application/pdf') {
    const header = buffer.subarray(0, 5).toString('ascii');
    if (header !== '%PDF-') {
      throw new Error(`"${safeName}" is not a valid PDF document.`);
    }
    const parsed = await extractTextFromPDF(buffer);
    const cleanedText = (parsed.text || '').trim();
    if (!cleanedText) {
      throw new Error(
        `No extractable text was found in "${safeName}". If it is a scanned PDF, export pages as images and attach them instead.`
      );
    }
    const truncated = cleanedText.length > MAX_EXTRACTED_CHARS;
    return {
      name: safeName,
      mimeType: 'application/pdf',
      sizeBytes: buffer.length,
      kind: 'pdf',
      pageCount: parsed.numpages || 1,
      charCount: cleanedText.length,
      truncated,
      extractedText: truncated ? cleanedText.slice(0, MAX_EXTRACTED_CHARS) : cleanedText,
    };
  }

  // 3. Word DOCX documents
  if (
    ext === 'docx' ||
    declaredMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    try {
      const mammoth = await loadMammoth();
      const result = await mammoth.extractRawText({ buffer });
      const cleanedText = String(result?.value || '').trim();
      if (!cleanedText) {
        throw new Error(`"${safeName}" contains no readable text.`);
      }
      const truncated = cleanedText.length > MAX_EXTRACTED_CHARS;
      return {
        name: safeName,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        sizeBytes: buffer.length,
        kind: 'document',
        charCount: cleanedText.length,
        truncated,
        extractedText: truncated ? cleanedText.slice(0, MAX_EXTRACTED_CHARS) : cleanedText,
      };
    } catch (err: any) {
      throw new Error(
        `Failed to read DOCX "${safeName}": ${err?.message || 'Corrupted document archive.'}`
      );
    }
  }

  // 4. Plain text, Markdown, CSV, JSON, Source code files
  const isTextLikeMime =
    declaredMime.startsWith('text/') ||
    declaredMime === 'application/json' ||
    declaredMime === 'application/xml' ||
    declaredMime === 'application/javascript' ||
    declaredMime === 'application/typescript' ||
    declaredMime === 'application/x-yaml';

  if (CODE_EXTENSIONS.has(ext) || TEXT_EXTENSIONS.has(ext) || isTextLikeMime) {
    if (looksLikeBinaryText(buffer)) {
      throw new Error(`"${safeName}" appears to contain binary data and cannot be read as text.`);
    }
    const decoded = buffer.toString('utf8').replace(/\r\n/g, '\n').trim();
    if (!decoded) {
      throw new Error(`"${safeName}" is empty and contains no readable text.`);
    }
    const truncated = decoded.length > MAX_EXTRACTED_CHARS;
    const kind: ExtractedAttachmentResult['kind'] = CODE_EXTENSIONS.has(ext) ? 'code' : 'text';
    return {
      name: safeName,
      mimeType: declaredMime || 'text/plain',
      sizeBytes: buffer.length,
      kind,
      charCount: decoded.length,
      truncated,
      extractedText: truncated ? decoded.slice(0, MAX_EXTRACTED_CHARS) : decoded,
    };
  }

  throw new Error(
    `Unsupported file format for "${safeName}". Supported uploads: Images (PNG, JPG, WebP, GIF), PDF, DOCX, TXT, Markdown, CSV, JSON, and source code files.`
  );
}

function buildSystemInstruction(
  personalization: ChatPersonalization,
  olderContextSummary: string | null,
  webSearchRequested: boolean
): string {
  const style = personalization.style || 'balanced';
  const language = personalization.language || 'auto';
  const detailLevel = personalization.detailLevel || 'balanced';
  const customInstructions = (personalization.customInstructions || '').trim().slice(0, 1200);

  const styleRules: Record<ChatStyle, string> = {
    balanced:
      'Adopt a natural, clear, thoughtful, and helpful conversational tone. Balance clarity with thorough reasoning.',
    creative:
      'Be expressive, imaginative, and engaging while remaining coherent, grounded, and genuinely helpful.',
    precise:
      'Be analytical, structured, accurate, and objective. Distinguish verified facts from assumptions and check edge cases.',
    coding:
      'Think like a principal software engineer. Provide clean, idiomatic, production-ready code with clear architecture notes, edge-case handling, and runnable fenced code blocks.',
  };

  const languageRules: Record<ChatLanguage, string> = {
    auto: 'Detect and match the language and script of the user naturally. Fluently support English, Hindi (Devanagari script), and Hinglish (conversational Hindi written in Roman script, or mixed Hindi-English). If the user writes in Hinglish, respond naturally in Hinglish; if in Hindi, respond in clean Hindi; if in English, respond in English.',
    english: 'Respond in clear, natural English regardless of mixed phrasing, unless asked to translate.',
    hindi: 'Respond primarily in natural, well-written Hindi using Devanagari script (preserving technical terms/code in English where clearest).',
    hinglish: 'Respond in natural, conversational Hinglish (Roman Hindi + English, clear and helpful without forced awkwardness).',
  };

  const detailRules: Record<ChatDetailLevel, string> = {
    concise:
      'Keep answers focused, crisp, and direct while still covering every essential point completely.',
    balanced:
      'Match answer depth to the complexity of the question. Give concise answers for simple questions, and thorough, well-structured explanations with examples for deep or multi-part questions.',
    detailed:
      'Provide comprehensive, in-depth explanations with clear headings, step-by-step reasoning, concrete examples, and nuance where helpful.',
  };

  const parts: string[] = [
    'You are ISHAI AI Assistant, an advanced conversational AI built to deliver thoughtful, accurate, ChatGPT-quality assistance.',
    `Response Style: ${styleRules[style]}`,
    `Language & Script Handling: ${languageRules[language]}`,
    `Depth & Length: ${detailRules[detailLevel]}`,
    'Formatting Guidelines: Use clean Markdown whenever helpful — structured headings (##, ###), bullet or numbered lists, tables for comparisons, blockquotes for callouts, fenced code blocks with language identifiers (e.g. ```tsx, ```python), and LaTeX math ($...$ inline, $$...$$ block) for equations.',
    'Honesty & Reliability: Never fabricate facts, statistics, URLs, file contents, or tool outputs. If you are unsure or a file has missing/truncated information, state that transparently. Never pretend an unreadable file was parsed.',
  ];

  if (webSearchRequested) {
    parts.push(
      'Web Search Mode is ENABLED: Use Google Search grounding to verify current, live, or time-sensitive facts. Distinguish verified web-sourced facts from general knowledge, and do not invent or guess URLs beyond what is grounded.'
    );
  }

  if (customInstructions) {
    parts.push(`User Custom Instructions (follow safely unless conflicting with honesty rules):\n${customInstructions}`);
  }

  if (olderContextSummary) {
    parts.push(
      `Earlier Conversation Summary (context from turns prior to the active window):\n${olderContextSummary}`
    );
  }

  return parts.join('\n\n');
}

function buildCompactOlderSummary(olderTurns: ChatHistoryTurn[]): string | null {
  if (!olderTurns || olderTurns.length === 0) return null;
  const lines: string[] = [];
  let charBudget = 2400;
  for (const turn of olderTurns) {
    const label = turn.role === 'user' ? 'User' : 'Assistant';
    const attachNote =
      turn.attachments && turn.attachments.length > 0
        ? ` [Attachments: ${turn.attachments.map((a) => a.name).join(', ')}]`
        : '';
    const snippet = turn.content.replace(/\s+/g, ' ').trim().slice(0, 220);
    const line = `- ${label}${attachNote}: ${snippet}${turn.content.length > 220 ? '...' : ''}`;
    if (charBudget - line.length < 0) break;
    lines.push(line);
    charBudget -= line.length;
  }
  return lines.length > 0 ? lines.join('\n') : null;
}

function buildGeminiContents(recentTurns: ChatHistoryTurn[]): Array<{
  role: 'user' | 'model';
  parts: Array<any>;
}> {
  const contents: Array<{ role: 'user' | 'model'; parts: Array<any> }> = [];

  for (let idx = 0; idx < recentTurns.length; idx++) {
    const turn = recentTurns[idx];
    const parts: Array<any> = [];
    const textBlocks: string[] = [];

    if (turn.content && turn.content.trim()) {
      textBlocks.push(turn.content.trim());
    }

    if (Array.isArray(turn.attachments) && turn.attachments.length > 0) {
      for (const att of turn.attachments) {
        if (att.kind === 'image' && att.inlineBase64) {
          // Include actual image bytes for recent turns (especially the active user query)
          const isRecentImage = idx >= Math.max(0, recentTurns.length - 4);
          if (isRecentImage) {
            parts.push({
              inlineData: {
                mimeType: att.mimeType || 'image/png',
                data: att.inlineBase64,
              },
            });
          }
          textBlocks.push(`[Attached Image: ${att.name} (${att.mimeType})]`);
        } else if (att.extractedText) {
          const metaLine = [
            `File: ${att.name}`,
            `Type: ${att.kind}`,
            att.pageCount ? `Pages: ${att.pageCount}` : '',
            att.truncated ? 'Note: Content truncated to fit context window' : '',
          ]
            .filter(Boolean)
            .join(' | ');
          textBlocks.push(`--- BEGIN ATTACHED FILE (${metaLine}) ---\n${att.extractedText}\n--- END ATTACHED FILE ---`);
        } else {
          textBlocks.push(`[Attached File: ${att.name} (no text payload available)]`);
        }
      }
    }

    const combinedText = textBlocks.join('\n\n').trim() || ' ';
    parts.unshift({ text: combinedText });

    contents.push({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts,
    });
  }

  return contents;
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function extractGroundingSources(chunk: any, seen: Map<string, GroundingSource>): GroundingSource[] {
  const groundingChunks = chunk?.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(groundingChunks)) return [];
  const added: GroundingSource[] = [];
  for (const gc of groundingChunks) {
    const uri = gc?.web?.uri;
    const title = gc?.web?.title;
    if (typeof uri === 'string' && isSafeHttpUrl(uri) && !seen.has(uri)) {
      let domain = '';
      try {
        domain = new URL(uri).hostname.replace(/^www\./, '');
      } catch {
        domain = '';
      }
      const source: GroundingSource = {
        url: uri,
        title: (typeof title === 'string' && title.trim()) || domain || uri,
        domain,
      };
      seen.set(uri, source);
      added.push(source);
    }
  }
  return added;
}

export function classifyGeminiError(err: any): {
  statusCode: number;
  code: string;
  message: string;
} {
  const rawMsg = String(err?.message || err || 'Unknown AI error');
  const lower = rawMsg.toLowerCase();
  const status = Number(err?.status || err?.statusCode || 0);

  if (status === 429 || lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('rate limit') || lower.includes('quota')) {
    return {
      statusCode: 429,
      code: 'RATE_LIMIT',
      message: 'AI rate limit reached right now. Please wait a few seconds and try again.',
    };
  }
  if (status === 401 || status === 403 || lower.includes('api key') || lower.includes('permission_denied')) {
    return {
      statusCode: 403,
      code: 'AUTH_ERROR',
      message: 'Server AI configuration could not authorize this request. Please verify server Gemini API configuration.',
    };
  }
  if (lower.includes('timeout') || lower.includes('etimedout') || lower.includes('econnreset') || lower.includes('fetch failed') || lower.includes('network')) {
    return {
      statusCode: 503,
      code: 'NETWORK_ERROR',
      message: 'Network interruption while reaching the AI service. Please check your connection and retry.',
    };
  }
  if (lower.includes('safety') || lower.includes('blocked')) {
    return {
      statusCode: 400,
      code: 'CONTENT_FILTERED',
      message: 'This request could not be completed due to safety constraints. Try rephrasing your prompt.',
    };
  }
  return {
    statusCode: 500,
    code: 'AI_SERVICE_ERROR',
    message: 'The AI service is temporarily busy. Please try again in a moment.',
  };
}

export async function streamChatGPTResponse(params: {
  messages: ChatHistoryTurn[];
  personalization?: ChatPersonalization;
  webSearch?: boolean;
  signal?: AbortSignal;
  onEvent: (event: Record<string, any>) => void;
}): Promise<void> {
  const { messages, personalization = {}, webSearch = false, signal, onEvent } = params;

  const sanitized = (messages || []).filter(
    (m) => m && (m.role === 'user' || m.role === 'assistant') && (m.content?.trim() || (m.attachments && m.attachments.length > 0))
  );

  if (sanitized.length === 0) {
    onEvent({
      type: 'error',
      statusCode: 400,
      code: 'EMPTY_MESSAGES',
      message: 'Please enter a message or attach a file to start.',
    });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    onEvent({
      type: 'error',
      statusCode: 503,
      code: 'MISSING_API_KEY',
      message: 'Server Gemini API key is not configured.',
    });
    return;
  }

  // Split older context vs active turn window
  const splitIdx = Math.max(0, sanitized.length - MAX_HISTORY_TURNS);
  const olderTurns = sanitized.slice(0, splitIdx);
  const recentTurns = sanitized.slice(splitIdx);

  const olderSummary = buildCompactOlderSummary(olderTurns);
  const systemInstruction = buildSystemInstruction(personalization, olderSummary, webSearch);
  const contents = buildGeminiContents(recentTurns);

  const style = personalization.style || 'balanced';
  const detail = personalization.detailLevel || 'balanced';
  const aiClient = getAIClient();

  let activeModel = '';
  let streamedAnyChunk = false;
  let lastError: any = null;
  let searchUnavailableReason: string | null = null;
  const sourceMap = new Map<string, GroundingSource>();

  const runStreamAttempt = async (model: string, useSearchTool: boolean): Promise<boolean> => {
    const config: Record<string, any> = {
      systemInstruction,
      temperature: style === 'creative' ? 0.9 : style === 'precise' || style === 'coding' ? 0.35 : 0.7,
    };

    if (model.startsWith('gemini-4')) {
      config.thinkingConfig = {
        thinkingLevel:
          detail === 'detailed' || style === 'coding' || style === 'precise'
            ? ThinkingLevel.MEDIUM
            : ThinkingLevel.LOW,
      };
    }

    if (useSearchTool) {
      config.tools = [{ googleSearch: {} }];
    }

    const stream = await aiClient.models.generateContentStream({
      model,
      contents,
      config,
    });

    activeModel = model;
    onEvent({ type: 'meta', model });

    for await (const chunk of stream) {
      if (signal?.aborted) {
        return true;
      }
      extractGroundingSources(chunk, sourceMap);
      const chunkText = chunk?.text;
      if (chunkText) {
        streamedAnyChunk = true;
        onEvent({ type: 'chunk', text: chunkText });
      }
    }
    return true;
  };

  for (const model of PRIMARY_MODELS) {
    if (signal?.aborted) break;
    try {
      await runStreamAttempt(model, webSearch);
      lastError = null;
      break;
    } catch (err: any) {
      lastError = err;
      const errMsg = String(err?.message || '');
      console.warn(`[AIChatStream] Model ${model} failed (search=${webSearch}):`, errMsg);

      // If Google Search tool specifically failed before any chunks streamed, retry cleanly without search & notify honestly
      if (webSearch && !streamedAnyChunk) {
        try {
          searchUnavailableReason =
            'Live web search could not be reached for this turn. Answering from verified model knowledge instead.';
          onEvent({ type: 'search_unavailable', message: searchUnavailableReason });
          await runStreamAttempt(model, false);
          lastError = null;
          break;
        } catch (fallbackErr: any) {
          lastError = fallbackErr;
          console.warn(`[AIChatStream] Model ${model} non-search retry failed:`, fallbackErr?.message);
        }
      }

      if (streamedAnyChunk) {
        // Mid-stream interruption — do not restart with a different model and duplicate text
        break;
      }
    }
  }

  if (signal?.aborted) {
    onEvent({
      type: 'done',
      aborted: true,
      model: activeModel || PRIMARY_MODELS[0],
      sources: Array.from(sourceMap.values()),
    });
    return;
  }

  if (lastError && !streamedAnyChunk) {
    const classified = classifyGeminiError(lastError);
    onEvent({
      type: 'error',
      statusCode: classified.statusCode,
      code: classified.code,
      message: classified.message,
    });
    return;
  }

  if (!streamedAnyChunk) {
    onEvent({
      type: 'error',
      statusCode: 502,
      code: 'EMPTY_RESPONSE',
      message: 'No response was returned by the model. Please try again.',
    });
    return;
  }

  const finalSources = Array.from(sourceMap.values());
  if (finalSources.length > 0) {
    onEvent({ type: 'sources', sources: finalSources });
  }

  onEvent({
    type: 'done',
    model: activeModel || PRIMARY_MODELS[0],
    sources: finalSources,
    searchUsed: webSearch && !searchUnavailableReason,
    searchUnavailable: searchUnavailableReason || undefined,
  });
}

export async function generateConversationTitle(params: {
  firstUserMessage: string;
  firstAssistantReply?: string;
}): Promise<string> {
  const userSnippet = String(params.firstUserMessage || '').trim().slice(0, 400);
  const assistantSnippet = String(params.firstAssistantReply || '').trim().slice(0, 400);
  const deterministicFallback =
    userSnippet.replace(/\s+/g, ' ').slice(0, 48).trim() || 'New conversation';

  if (!process.env.GEMINI_API_KEY || !userSnippet) {
    return deterministicFallback;
  }

  try {
    const res = await getAIClient().models.generateContent({
      model: 'gemini-3.1-flash-lite',
      contents: `Generate a concise, descriptive 3 to 6 word chat title summarizing this conversation. Match the user's language (English, Hindi, or Hinglish). Return ONLY the plain title with no quotes, no markdown, and no trailing punctuation.\n\nUser: ${userSnippet}\nAssistant: ${assistantSnippet}`,
    });
    const cleanTitle = (res?.text || '')
      .replace(/["'`#*]/g, '')
      .replace(/[.!?]+$/, '')
      .trim()
      .slice(0, 80);
    return cleanTitle || deterministicFallback;
  } catch {
    return deterministicFallback;
  }
}
