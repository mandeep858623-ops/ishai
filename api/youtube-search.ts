import type { IncomingMessage, ServerResponse } from 'http';

// ============================================================================
// ISHAI YouTube Search Serverless Function (/api/youtube-search)
// 100% self-contained for Vercel Node.js ESM/CJS runtimes:
// - Zero relative imports (eliminates ERR_MODULE_NOT_FOUND)
// - Zero API-key environment variables required
// - Structured JSON logging for Vercel Runtime Logs
// - HTTP 400 for invalid/empty `q` parameter
// - HTTP 503 for upstream YouTube search failures (not 500)
// - HTTP 500 with clean error object only on actual internal server failures
// ============================================================================

export interface YouTubeSearchVideoItem {
  id: string;
  title: string;
  description: string;
  channelId: string;
  channelTitle: string;
  thumbnail: string;
  publishedAt: string;
  duration: string;
  viewCount: string;
  embeddable: boolean;
  privacyStatus: string;
}

type SearchOrder = 'relevance' | 'date' | 'viewCount' | 'rating';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class UpstreamSearchError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 503, code = 'YOUTUBE_SEARCH_UNAVAILABLE') {
    super(message);
    this.name = 'UpstreamSearchError';
    this.status = status;
    this.code = code;
  }
}

const VALID_ORDERS = new Set<SearchOrder>(['relevance', 'date', 'viewCount', 'rating']);
const MAX_QUERY_LENGTH = 200;
const MAX_CACHE_ENTRIES = 150;
const CACHE_TTL_MS = 5 * 60 * 1000;
const responseCache = new Map<string, CacheEntry<YouTubeSearchVideoItem[]>>();

const YT_CONSENT_COOKIE =
  'SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg; CONSENT=YES+cb.20210328-17-p0.en+FX+100';
const YT_BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function logJson(
  level: 'info' | 'warn' | 'error',
  event: string,
  reqId: string,
  meta: Record<string, unknown> = {}
): void {
  const payload = JSON.stringify({
    timestamp: new Date().toISOString(),
    level,
    service: 'api/youtube-search',
    requestId: reqId,
    event,
    ...meta,
  });
  if (level === 'error') {
    console.error(payload);
  } else if (level === 'warn') {
    console.warn(payload);
  } else {
    console.log(payload);
  }
}

function getCached(key: string): YouTubeSearchVideoItem[] | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    responseCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key: string, value: YouTubeSearchVideoItem[]): void {
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = responseCache.keys().next().value;
    if (firstKey) responseCache.delete(firstKey);
  }
  responseCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

function sendJson(res: ServerResponse, status: number, body: Record<string, unknown>): void {
  if (res.headersSent || res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.end(JSON.stringify(body));
}

function readParam(
  searchParams: URLSearchParams,
  queryObj: Record<string, unknown> | undefined,
  key: string
): string {
  const fromUrl = searchParams.get(key);
  if (fromUrl !== null) return fromUrl;
  const raw = queryObj?.[key];
  if (Array.isArray(raw)) return typeof raw[0] === 'string' ? raw[0] : '';
  return typeof raw === 'string' ? raw : '';
}

function collectVideoRenderers(
  node: any,
  out: Array<{ kind: string; node: any }>,
  depth = 0
): void {
  if (!node || typeof node !== 'object' || depth > 16 || out.length >= 40) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectVideoRenderers(item, out, depth + 1);
      if (out.length >= 40) break;
    }
    return;
  }
  if (node.videoRenderer && typeof node.videoRenderer === 'object' && node.videoRenderer.videoId) {
    out.push({ kind: 'videoRenderer', node: node.videoRenderer });
    return;
  }
  if (
    node.lockupViewModel &&
    typeof node.lockupViewModel === 'object' &&
    typeof node.lockupViewModel.contentId === 'string' &&
    /^[a-zA-Z0-9_-]{11}$/.test(node.lockupViewModel.contentId)
  ) {
    out.push({ kind: 'lockupViewModel', node: node.lockupViewModel });
    return;
  }
  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') {
      collectVideoRenderers(val, out, depth + 1);
      if (out.length >= 40) break;
    }
  }
}

function readRunsText(obj: any): string {
  if (!obj) return '';
  if (typeof obj === 'string') return obj;
  if (typeof obj.content === 'string') return obj.content;
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (Array.isArray(obj.runs)) {
    return obj.runs.map((r: any) => r?.text || '').join('').trim();
  }
  return '';
}

function extractVideosFromYtData(rootData: any, maxResults: number): YouTubeSearchVideoItem[] {
  const renderers: Array<{ kind: string; node: any }> = [];
  collectVideoRenderers(rootData?.contents ?? rootData, renderers);

  const videos: YouTubeSearchVideoItem[] = [];
  const seen = new Set<string>();

  for (const entry of renderers) {
    if (entry.kind === 'lockupViewModel') {
      const vm = entry.node;
      const id = vm.contentId;
      if (!id || !/^[a-zA-Z0-9_-]{11}$/.test(id) || seen.has(id)) continue;
      seen.add(id);

      const meta = vm.metadata?.lockupMetadataViewModel || {};
      const title = readRunsText(meta.title) || 'YouTube Video';
      const rows = meta.metadata?.contentMetadataViewModel?.metadataRows || [];
      const channelTitle = readRunsText(rows?.[0]?.metadataParts?.[0]?.text) || 'YouTube Creator';
      const viewCount = readRunsText(rows?.[1]?.metadataParts?.[0]?.text) || '';
      const publishedAt = readRunsText(rows?.[1]?.metadataParts?.[1]?.text) || '';
      const thumbs = vm.contentImage?.thumbnailViewModel?.image?.sources;
      const thumbnail =
        (Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url : '') ||
        `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

      videos.push({
        id,
        title,
        description: '',
        channelId: '',
        channelTitle,
        thumbnail: thumbnail.startsWith('//') ? `https:${thumbnail}` : thumbnail,
        publishedAt,
        duration: '',
        viewCount,
        embeddable: true,
        privacyStatus: 'public',
      });
    } else {
      const v = entry.node;
      const id = v?.videoId;
      if (!id || !/^[a-zA-Z0-9_-]{11}$/.test(id) || seen.has(id)) continue;
      seen.add(id);

      const title = readRunsText(v.title) || 'YouTube Video';
      const channelTitle =
        readRunsText(v.ownerText) || readRunsText(v.longBylineText) || 'YouTube Creator';
      const channelId = v.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || '';
      const duration = readRunsText(v.lengthText) || '';
      const viewCount = readRunsText(v.viewCountText) || readRunsText(v.shortViewCountText) || '';
      const publishedAt = readRunsText(v.publishedTimeText) || '';
      const snippetFromDetailed = Array.isArray(v.detailedMetadataSnippets)
        ? readRunsText(v.detailedMetadataSnippets[0]?.snippetText)
        : '';
      const description = snippetFromDetailed || readRunsText(v.descriptionSnippet) || '';
      const thumbs = v.thumbnail?.thumbnails;
      const thumbnail =
        (Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url : '') ||
        `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

      videos.push({
        id,
        title,
        description,
        channelId,
        channelTitle,
        thumbnail: thumbnail.startsWith('//') ? `https:${thumbnail}` : thumbnail,
        publishedAt,
        duration:
          duration ||
          (v.badges?.some((b: any) => b?.metadataBadgeRenderer?.style?.includes('LIVE'))
            ? 'LIVE'
            : ''),
        viewCount,
        embeddable: true,
        privacyStatus: 'public',
      });
    }

    if (videos.length >= maxResults) break;
  }

  return videos;
}

async function searchYouTubeInnertube(
  query: string,
  maxResults: number,
  order: SearchOrder
): Promise<YouTubeSearchVideoItem[]> {
  const spMap: Record<SearchOrder, string | undefined> = {
    relevance: undefined,
    date: 'CAI%3D',
    viewCount: 'CAM%3D',
    rating: 'CAE%3D',
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': YT_BROWSER_UA,
        'Accept-Language': 'en-US,en;q=0.9',
        'Origin': 'https://www.youtube.com',
        'Referer': 'https://www.youtube.com/',
        'Cookie': YT_CONSENT_COOKIE,
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: '2.20240726.00.00',
            hl: 'en',
            gl: 'US',
          },
        },
        query,
        ...(spMap[order] ? { params: decodeURIComponent(spMap[order]!) } : {}),
      }),
    });

    if (!res.ok) {
      throw new UpstreamSearchError(
        `Public YouTube search returned HTTP ${res.status}.`,
        503,
        'YOUTUBE_SEARCH_UNAVAILABLE'
      );
    }

    const data = await res.json();
    return extractVideosFromYtData(data, maxResults);
  } finally {
    clearTimeout(timer);
  }
}

async function searchYouTubeResultsHtml(
  query: string,
  maxResults: number,
  order: SearchOrder
): Promise<{ videos: YouTubeSearchVideoItem[]; parsedInitialData: boolean }> {
  const sortParams: Record<SearchOrder, string> = {
    relevance: '',
    date: '&sp=CAI%253D',
    viewCount: '&sp=CAM%253D',
    rating: '&sp=CAE%253D',
  };
  const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}${sortParams[order]}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8500);
  try {
    const res = await fetch(searchUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': YT_BROWSER_UA,
        'Accept-Language': 'en-US,en;q=0.9',
        'Cookie': YT_CONSENT_COOKIE,
      },
    });
    if (!res.ok) {
      throw new UpstreamSearchError(
        `Public YouTube HTML search returned HTTP ${res.status}.`,
        503,
        'YOUTUBE_SEARCH_UNAVAILABLE'
      );
    }

    const html = await res.text();
    const jsonMatch = html.match(/var ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
    if (!jsonMatch) {
      return { videos: [], parsedInitialData: false };
    }

    const data = JSON.parse(jsonMatch[1]);
    return { videos: extractVideosFromYtData(data, maxResults), parsedInitialData: true };
  } finally {
    clearTimeout(timer);
  }
}

async function performKeylessYouTubeSearch(
  query: string,
  maxResults: number,
  order: SearchOrder,
  reqId: string
): Promise<YouTubeSearchVideoItem[]> {
  const cacheKey = `${query.toLowerCase()}:${maxResults}:${order}`;
  const cached = getCached(cacheKey);
  if (cached) {
    logJson('info', 'search_cache_hit', reqId, { query, count: cached.length });
    return cached;
  }

  let upstreamError: unknown = null;
  try {
    const videos = await searchYouTubeInnertube(query, maxResults, order);
    if (videos.length > 0) {
      setCached(cacheKey, videos);
      return videos;
    }
  } catch (err: any) {
    upstreamError = err;
    logJson('warn', 'innertube_search_failed', reqId, {
      query,
      errorName: err?.name || 'Error',
      errorMessage: err?.message || String(err),
    });
  }

  let parsedHtmlData = false;
  try {
    const htmlResult = await searchYouTubeResultsHtml(query, maxResults, order);
    parsedHtmlData = htmlResult.parsedInitialData;
    if (htmlResult.videos.length > 0 || parsedHtmlData) {
      setCached(cacheKey, htmlResult.videos);
      return htmlResult.videos;
    }
  } catch (htmlErr: any) {
    logJson('warn', 'html_search_fallback_failed', reqId, {
      query,
      errorName: htmlErr?.name || 'Error',
      errorMessage: htmlErr?.message || String(htmlErr),
    });
    if (!upstreamError) upstreamError = htmlErr;
  }

  if (upstreamError || !parsedHtmlData) {
    throw new UpstreamSearchError(
      'Public YouTube keyword search is currently restricted by YouTube for this server. Open YouTube Search in a new tab or paste a YouTube URL / Video ID to watch inside ISHAI.',
      503,
      'YOUTUBE_SEARCH_UNAVAILABLE'
    );
  }

  return [];
}

export default async function handler(
  req: IncomingMessage & { query?: Record<string, unknown> },
  res: ServerResponse
) {
  const reqId = `yt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const startedAt = Date.now();

  try {
    if (req.method === 'OPTIONS') {
      if (!res.headersSent && !res.writableEnded) {
        res.statusCode = 204;
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.end();
      }
      return;
    }

    if (req.method !== 'GET') {
      logJson('warn', 'method_not_allowed', reqId, { method: req.method });
      sendJson(res, 405, {
        success: false,
        error: 'Method not allowed. Use GET.',
        code: 'METHOD_NOT_ALLOWED',
        requestId: reqId,
      });
      return;
    }

    const parsedUrl = new URL(req.url || '/api/youtube-search', 'http://localhost');
    const searchParams = parsedUrl.searchParams;

    const rawQ = readParam(searchParams, req.query, 'q');
    const q = rawQ.trim();

    if (!q) {
      logJson('warn', 'validation_failed_empty_query', reqId, {
        pathname: parsedUrl.pathname,
      });
      sendJson(res, 400, {
        success: false,
        error: 'Search query parameter "q" is required and cannot be empty.',
        code: 'QUERY_REQUIRED',
        requestId: reqId,
      });
      return;
    }

    if (q.length > MAX_QUERY_LENGTH) {
      logJson('warn', 'validation_failed_query_too_long', reqId, {
        queryLength: q.length,
        maxLength: MAX_QUERY_LENGTH,
      });
      sendJson(res, 400, {
        success: false,
        error: `Search query exceeds maximum length of ${MAX_QUERY_LENGTH} characters.`,
        code: 'QUERY_TOO_LONG',
        requestId: reqId,
      });
      return;
    }

    const rawMax = Number(readParam(searchParams, req.query, 'maxResults') || 16);
    const maxResults = Number.isFinite(rawMax) ? Math.min(Math.max(Math.trunc(rawMax), 1), 25) : 16;

    const rawOrder = readParam(searchParams, req.query, 'order') as SearchOrder;
    const order: SearchOrder = VALID_ORDERS.has(rawOrder) ? rawOrder : 'relevance';

    logJson('info', 'search_request_started', reqId, {
      query: q,
      maxResults,
      order,
    });

    try {
      const videos = await performKeylessYouTubeSearch(q, maxResults, order, reqId);
      const durationMs = Date.now() - startedAt;

      logJson('info', 'search_request_succeeded', reqId, {
        query: q,
        resultCount: videos.length,
        durationMs,
      });

      sendJson(res, 200, {
        success: true,
        configured: true,
        query: q,
        videos,
        totalResults: videos.length,
        nextPageToken: null,
        mode: 'keyless_iframe_player',
        requestId: reqId,
      });
      return;
    } catch (searchErr: any) {
      if (searchErr instanceof UpstreamSearchError) {
        const durationMs = Date.now() - startedAt;
        logJson('warn', 'upstream_search_unavailable', reqId, {
          query: q,
          status: searchErr.status,
          code: searchErr.code,
          message: searchErr.message,
          durationMs,
        });

        sendJson(res, searchErr.status, {
          success: false,
          configured: true,
          query: q,
          videos: [],
          totalResults: 0,
          error: searchErr.message,
          code: searchErr.code,
          fallbackSearchUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
          requestId: reqId,
        });
        return;
      }

      throw searchErr;
    }
  } catch (err: any) {
    const durationMs = Date.now() - startedAt;
    logJson('error', 'internal_server_error', reqId, {
      errorName: err?.name || 'Error',
      errorMessage: err?.message || String(err),
      stack: err?.stack,
      cause: err?.cause ? String(err.cause) : undefined,
      durationMs,
    });

    sendJson(res, 500, {
      success: false,
      error: 'Internal server error while processing YouTube search.',
      code: 'INTERNAL_SERVER_ERROR',
      requestId: reqId,
    });
  }
}
