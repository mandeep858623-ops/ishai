import type {
  ActiveFileTransfer,
  DeviceRole,
  FileValidationResult,
  ParsedQrPairingPayload,
  QuickShareMessage,
  QuickShareValidationResult,
  ReceivedFileItem,
  RouteDirection,
} from '../types/deviceConnect';

export const MAX_TRANSFER_FILE_BYTES = 100 * 1024 * 1024; // 100 MB per file
export const CHUNK_SIZE_BYTES = 32 * 1024; // 32 KB per WebRTC SCTP frame
export const MAX_QUICK_SHARE_CHARS = 50_000;
export const PAIRING_CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const PAIRING_SESSION_TTL_MS = 60 * 60 * 1000; // 60 minutes
export const FILE_ACK_TIMEOUT_MS = 25_000;
export const BLOCKED_EXECUTABLE_EXTENSIONS = [
  '.exe',
  '.bat',
  '.cmd',
  '.msi',
  '.sh',
  '.ps1',
  '.vbs',
  '.scr',
  '.dll',
  '.com',
  '.pif',
  '.jar',
  '.hta',
];

const TRANSFER_ID_HEADER_LEN = 36;
const BINARY_HEADER_BYTES = 40; // 36 bytes ASCII UUID + 4 bytes uint32 chunk index

export const DEFAULT_STUN_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
];

export function buildRtcConfiguration(iceServers?: RTCIceServer[]): RTCConfiguration {
  return {
    iceServers: iceServers && iceServers.length > 0 ? iceServers : DEFAULT_STUN_ICE_SERVERS,
    iceCandidatePoolSize: 4,
  };
}

export function generatePairingToken(): string {
  const bytes = new Uint8Array(24);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function parseScannedPairingPayload(raw: string): ParsedQrPairingPayload {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    throw new Error('Empty pairing QR code.');
  }

  // Try URL format: https://.../?dc_pair=123456&dc_sid=...&dc_tok=...
  try {
    const parsed = new URL(trimmed);
    const code = (parsed.searchParams.get('dc_pair') || '').trim();
    const sessionId = parsed.searchParams.get('dc_sid')?.trim() || null;
    const token = parsed.searchParams.get('dc_tok')?.trim() || null;
    if (/^[a-zA-Z0-9]{6,16}$/.test(code)) {
      return { code, sessionId, token };
    }
  } catch {
    // Not a full URL
  }

  // Try JSON format
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed);
      const code = String(obj.dc_pair || obj.code || '').trim();
      if (/^[a-zA-Z0-9]{6,16}$/.test(code)) {
        return {
          code,
          sessionId: typeof obj.dc_sid === 'string' ? obj.dc_sid : null,
          token: typeof obj.dc_tok === 'string' ? obj.dc_tok : null,
        };
      }
    } catch {}
  }

  // Raw 6-digit code fallback
  const rawDigits = trimmed.replace(/\s+/g, '');
  if (/^[a-zA-Z0-9]{6,16}$/.test(rawDigits)) {
    return { code: rawDigits, sessionId: null, token: null };
  }

  throw new Error('QR code does not contain a valid ISHAI Device Connect pairing token.');
}

export function generateFixedUuid(): string {
  const raw =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : (() => {
          const bytes = new Uint8Array(16);
          if (globalThis.crypto?.getRandomValues) {
            globalThis.crypto.getRandomValues(bytes);
          } else {
            for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
          }
          bytes[6] = (bytes[6] & 0x0f) | 0x40;
          bytes[8] = (bytes[8] & 0x3f) | 0x80;
          const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
          return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
        })();
  return raw.slice(0, TRANSFER_ID_HEADER_LEN).padEnd(TRANSFER_ID_HEADER_LEN, '0');
}

export function generateSafeDocId(prefix = 'dc'): string {
  const bytes = new Uint8Array(12);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now()}_${hex}`;
}

export function detectLocalDeviceRole(): DeviceRole {
  if (typeof navigator === 'undefined') return 'computer';
  const ua = navigator.userAgent || '';
  const isMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua);
  const narrowScreen = typeof window !== 'undefined' ? window.innerWidth <= 768 && navigator.maxTouchPoints > 0 : false;
  return isMobileUa || narrowScreen ? 'phone' : 'computer';
}

export function detectDefaultDeviceName(role: DeviceRole): string {
  if (typeof navigator === 'undefined') return role === 'phone' ? 'Mobile Phone' : 'Workstation';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android Phone';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'Mac Computer';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Linux/i.test(ua)) return 'Linux Computer';
  return role === 'phone' ? 'Mobile Device' : 'Desktop Browser';
}

export function sanitizeFileName(rawName: string): string {
  const base = (rawName || 'untitled_file')
    .replace(/\0/g, '')
    .replace(/[/\\]+/g, '_')
    .replace(/\.\.+/g, '.')
    .replace(/[\r\n\t<>:"|?*]+/g, '_')
    .trim();
  const clean = base.replace(/^\.+/, '').slice(0, 180);
  return clean || 'transferred_file';
}

export function validateTransferFile(file: { name: string; size: number; type?: string }): FileValidationResult {
  const sanitizedName = sanitizeFileName(file.name);
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      valid: false,
      sanitizedName,
      reason: `"${sanitizedName}" is empty (0 bytes) and cannot be transferred.`,
    };
  }
  if (file.size > MAX_TRANSFER_FILE_BYTES) {
    return {
      valid: false,
      sanitizedName,
      reason: `"${sanitizedName}" (${formatBytes(file.size)}) exceeds the 100 MB transfer limit.`,
    };
  }
  const lower = sanitizedName.toLowerCase();
  const blockedExt = BLOCKED_EXECUTABLE_EXTENSIONS.find((ext) => lower.endsWith(ext));
  if (blockedExt) {
    return {
      valid: false,
      sanitizedName,
      reason: `Executable file "${sanitizedName}" (${blockedExt}) is blocked for device safety.`,
    };
  }
  return { valid: true, sanitizedName };
}

export function validateQuickShareInput(rawText: string, explicitUrl?: string): QuickShareValidationResult {
  const trimmed = (rawText || '').trim();
  const candidateUrl = (explicitUrl || '').trim();
  if (!trimmed && !candidateUrl) {
    return {
      valid: false,
      kind: 'text',
      text: '',
      reason: 'Enter text or a website link before sending.',
    };
  }
  const combined = candidateUrl || trimmed;
  if (combined.length > MAX_QUICK_SHARE_CHARS) {
    return {
      valid: false,
      kind: 'text',
      text: '',
      reason: `Quick share content exceeds ${MAX_QUICK_SHARE_CHARS.toLocaleString()} characters.`,
    };
  }

  const looksLikeScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const looksLikeBareDomain = !/\s/.test(trimmed) && /^(www\.|[a-zA-Z0-9-]+\.[a-zA-Z]{2,})(\/|$)/.test(trimmed);

  if (candidateUrl || looksLikeScheme || looksLikeBareDomain) {
    const rawTarget = candidateUrl || trimmed;
    if (/^(javascript|data|vbscript|file):/i.test(rawTarget)) {
      return {
        valid: false,
        kind: 'link',
        text: trimmed,
        reason: 'Unsafe URL protocol blocked. Only http:// and https:// links are allowed.',
      };
    }
    const normalizedUrl = /^https?:\/\//i.test(rawTarget) ? rawTarget : `https://${rawTarget}`;
    try {
      const parsed = new URL(normalizedUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return {
          valid: false,
          kind: 'link',
          text: trimmed,
          reason: 'Only http:// and https:// links are permitted.',
        };
      }
      return {
        valid: true,
        kind: 'link',
        text: trimmed || parsed.toString(),
        url: parsed.toString(),
      };
    } catch {
      if (candidateUrl) {
        return {
          valid: false,
          kind: 'link',
          text: trimmed,
          reason: 'Invalid website URL format.',
        };
      }
    }
  }

  return {
    valid: true,
    kind: 'text',
    text: trimmed,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '—';
  return `${formatBytes(bytesPerSec)}/s`;
}

export function computeRouteDirection(sourceRole: DeviceRole, targetRole: DeviceRole): RouteDirection {
  if (sourceRole === 'computer' && targetRole === 'phone') return 'computer_to_phone';
  if (sourceRole === 'phone' && targetRole === 'computer') return 'phone_to_computer';
  return 'device_to_device';
}

export function formatRouteDirectionLabel(route: RouteDirection, sourceName?: string, targetName?: string): string {
  if (route === 'computer_to_phone') return 'Computer → Phone';
  if (route === 'phone_to_computer') return 'Phone → Computer';
  if (sourceName && targetName) return `${sourceName} → ${targetName}`;
  return 'Device → Device';
}

export async function computeSha256Hex(input: ArrayBuffer | Uint8Array): Promise<string> {
  const view = input instanceof Uint8Array ? input : new Uint8Array(input);
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function encodeChunkFrame(transferId: string, chunkIndex: number, payload: Uint8Array): ArrayBuffer {
  const paddedId = transferId.slice(0, TRANSFER_ID_HEADER_LEN).padEnd(TRANSFER_ID_HEADER_LEN, '0');
  const frame = new Uint8Array(BINARY_HEADER_BYTES + payload.byteLength);
  const idBytes = new TextEncoder().encode(paddedId);
  frame.set(idBytes.slice(0, TRANSFER_ID_HEADER_LEN), 0);
  new DataView(frame.buffer).setUint32(TRANSFER_ID_HEADER_LEN, chunkIndex >>> 0, false);
  frame.set(payload, BINARY_HEADER_BYTES);
  return frame.buffer;
}

export function decodeChunkFrame(buffer: ArrayBuffer): { transferId: string; chunkIndex: number; payload: Uint8Array } | null {
  if (buffer.byteLength < BINARY_HEADER_BYTES) return null;
  const bytes = new Uint8Array(buffer);
  const transferId = new TextDecoder().decode(bytes.slice(0, TRANSFER_ID_HEADER_LEN));
  const chunkIndex = new DataView(buffer).getUint32(TRANSFER_ID_HEADER_LEN, false);
  const payload = bytes.slice(BINARY_HEADER_BYTES);
  return { transferId, chunkIndex, payload };
}

export interface DataChannelLike {
  readyState: string;
  bufferedAmount: number;
  bufferedAmountLowThreshold?: number;
  binaryType?: BinaryType;
  send(data: string | ArrayBuffer | ArrayBufferView): void;
  close(): void;
  onopen: ((ev: any) => any) | null;
  onclose: ((ev: any) => any) | null;
  onerror: ((ev: any) => any) | null;
  onmessage: ((ev: any) => any) | null;
  onbufferedamountlow?: ((ev: any) => any) | null;
}

type ControlFrame =
  | {
      type: 'file-offer';
      transferId: string;
      name: string;
      size: number;
      mimeType: string;
      sha256: string;
      sourceRole: DeviceRole;
      targetRole: DeviceRole;
      sourceDeviceName: string;
      targetDeviceName: string;
      totalChunks: number;
    }
  | {
      type: 'file-complete';
      transferId: string;
      sha256: string;
      totalChunks: number;
    }
  | {
      type: 'file-ack';
      transferId: string;
      status: 'verified' | 'error';
      sha256?: string;
      reason?: string;
    }
  | {
      type: 'file-cancel';
      transferId: string;
      reason?: string;
    }
  | {
      type: 'quick-share';
      id: string;
      kind: 'text' | 'link';
      text: string;
      url?: string;
      sourceRole: DeviceRole;
      targetRole: DeviceRole;
      sourceDeviceName: string;
      targetDeviceName: string;
      timestamp: string;
    }
  | {
      type: 'quick-share-ack';
      id: string;
      receivedAt: string;
    }
  | {
      type: 'session-revoke';
      reason: string;
    };

export interface TransportCallbacks {
  onChannelOpen?: () => void;
  onChannelClose?: (reason?: string) => void;
  onTransferUpdate?: (transfer: ActiveFileTransfer) => void;
  onFileReceived?: (item: ReceivedFileItem) => void;
  onQuickShareReceived?: (msg: QuickShareMessage) => void;
  onRemoteRevoke?: (reason: string) => void;
  onError?: (message: string) => void;
}

interface OutgoingAckWaiter {
  resolve: (ack: { status: 'verified' | 'error'; sha256?: string; reason?: string }) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface QuickShareAckWaiter {
  resolve: () => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface IncomingAssembly {
  transfer: ActiveFileTransfer;
  chunks: Uint8Array[];
  receivedBytes: number;
  receivedChunkCount: number;
  cancelled: boolean;
}

export class DeviceConnectTransport {
  private channel: DataChannelLike | null = null;
  private localRole: DeviceRole;
  private localDeviceName: string;
  private callbacks: TransportCallbacks;
  private outgoingWaiters = new Map<string, OutgoingAckWaiter>();
  private quickShareWaiters = new Map<string, QuickShareAckWaiter>();
  private incomingAssemblies = new Map<string, IncomingAssembly>();
  private cancelledOutgoing = new Set<string>();
  private sendQueuePromise: Promise<void> = Promise.resolve();
  private disposed = false;

  constructor(opts: {
    localRole: DeviceRole;
    localDeviceName: string;
    callbacks: TransportCallbacks;
  }) {
    this.localRole = opts.localRole;
    this.localDeviceName = opts.localDeviceName;
    this.callbacks = opts.callbacks;
  }

  public updateIdentity(localRole: DeviceRole, localDeviceName: string) {
    this.localRole = localRole;
    this.localDeviceName = localDeviceName;
  }

  public attachChannel(channel: DataChannelLike) {
    this.detachChannel('replaced');
    this.channel = channel;
    try {
      channel.binaryType = 'arraybuffer';
    } catch {}
    try {
      channel.bufferedAmountLowThreshold = 128 * 1024;
    } catch {}

    channel.onopen = () => {
      if (!this.disposed) this.callbacks.onChannelOpen?.();
    };
    channel.onclose = () => {
      this.failPendingWaiters('WebRTC connection closed before transfer confirmation.');
      if (!this.disposed) this.callbacks.onChannelClose?.('Peer connection closed.');
    };
    channel.onerror = () => {
      if (!this.disposed) this.callbacks.onError?.('WebRTC data channel transport error.');
    };
    channel.onmessage = (ev) => {
      void this.handleMessage(ev.data);
    };

    if (channel.readyState === 'open' && !this.disposed) {
      this.callbacks.onChannelOpen?.();
    }
  }

  public isOpen(): boolean {
    return !!this.channel && this.channel.readyState === 'open';
  }

  public detachChannel(reason = 'disconnected') {
    if (this.channel) {
      const ch = this.channel;
      this.channel = null;
      ch.onopen = null;
      ch.onclose = null;
      ch.onerror = null;
      ch.onmessage = null;
      try {
        if (ch.readyState === 'open' || ch.readyState === 'connecting') {
          ch.close();
        }
      } catch {}
    }
    this.failPendingWaiters(`Channel ${reason}.`);
    this.incomingAssemblies.clear();
  }

  public dispose() {
    this.disposed = true;
    this.detachChannel('disposed');
  }

  public notifyRevoke(reason = 'Session revoked by paired device') {
    if (this.isOpen()) {
      this.sendControl({ type: 'session-revoke', reason });
    }
  }

  public cancelTransfer(transferId: string, reason = 'Cancelled by user') {
    this.cancelledOutgoing.add(transferId);
    const waiter = this.outgoingWaiters.get(transferId);
    if (waiter) {
      clearTimeout(waiter.timer);
      this.outgoingWaiters.delete(transferId);
      waiter.reject(new Error(reason));
    }
    const incoming = this.incomingAssemblies.get(transferId);
    if (incoming) {
      incoming.cancelled = true;
      this.incomingAssemblies.delete(transferId);
      this.callbacks.onTransferUpdate?.({
        ...incoming.transfer,
        status: 'cancelled',
        speedBytesPerSec: 0,
        errorMessage: reason,
        completedAt: Date.now(),
      });
    }
    if (this.isOpen()) {
      try {
        this.sendControl({ type: 'file-cancel', transferId, reason });
      } catch {}
    }
  }

  public async sendQuickShare(opts: {
    text: string;
    url?: string;
    targetRole: DeviceRole;
    targetDeviceName: string;
  }): Promise<QuickShareMessage> {
    if (!this.isOpen()) {
      throw new Error('WebRTC DataChannel is not open.');
    }
    const validation = validateQuickShareInput(opts.text, opts.url);
    if (!validation.valid) {
      throw new Error(validation.reason || 'Invalid quick share payload.');
    }

    const id = generateSafeDocId('qs');
    const timestamp = new Date().toISOString();
    const msg: ControlFrame = {
      type: 'quick-share',
      id,
      kind: validation.kind,
      text: validation.text,
      url: validation.url,
      sourceRole: this.localRole,
      targetRole: opts.targetRole,
      sourceDeviceName: this.localDeviceName,
      targetDeviceName: opts.targetDeviceName,
      timestamp,
    };

    const ackPromise = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.quickShareWaiters.delete(id);
        reject(new Error('Paired device did not confirm message delivery over WebRTC.'));
      }, 10_000);
      this.quickShareWaiters.set(id, { resolve, reject, timer });
    });

    this.sendControl(msg);
    await ackPromise;

    return {
      id,
      kind: validation.kind,
      text: validation.text,
      url: validation.url,
      direction: 'sent',
      routeDirection: computeRouteDirection(this.localRole, opts.targetRole),
      transportMode: 'webrtc',
      targetRole: opts.targetRole,
      sourceRole: this.localRole,
      sourceDeviceName: this.localDeviceName,
      targetDeviceName: opts.targetDeviceName,
      timestamp,
      verifiedAck: true,
      deliveryStatus: 'delivered',
    };
  }

  public queueFileTransfer(
    file: { name: string; size: number; type?: string; arrayBuffer: () => Promise<ArrayBuffer> },
    opts: { targetRole: DeviceRole; targetDeviceName: string; transferId?: string }
  ): { transferId: string; promise: Promise<ActiveFileTransfer> } {
    const validation = validateTransferFile(file);
    const transferId = (opts.transferId || generateFixedUuid())
      .slice(0, TRANSFER_ID_HEADER_LEN)
      .padEnd(TRANSFER_ID_HEADER_LEN, '0');
    const totalChunks = Math.max(1, Math.ceil(Math.max(1, file.size) / CHUNK_SIZE_BYTES));
    const routeDirection = computeRouteDirection(this.localRole, opts.targetRole);

    const baseTransfer: ActiveFileTransfer = {
      transferId,
      name: validation.sanitizedName,
      sizeBytes: file.size,
      mimeType: file.type || 'application/octet-stream',
      sha256: '',
      direction: 'sent',
      routeDirection,
      transportMode: 'webrtc',
      bytesTransferred: 0,
      speedBytesPerSec: 0,
      totalChunks,
      chunksCompleted: 0,
      status: 'queued',
      sourceDeviceName: this.localDeviceName,
      targetDeviceName: opts.targetDeviceName,
      startedAt: Date.now(),
      canRetry: true,
    };

    if (!validation.valid) {
      const failed: ActiveFileTransfer = {
        ...baseTransfer,
        status: 'failed',
        errorMessage: validation.reason,
        completedAt: Date.now(),
        canRetry: false,
      };
      this.callbacks.onTransferUpdate?.(failed);
      return { transferId, promise: Promise.reject(new Error(validation.reason)) };
    }

    this.callbacks.onTransferUpdate?.(baseTransfer);

    const task = async (): Promise<ActiveFileTransfer> => {
      return this.executeOutgoingFileTransfer(file, baseTransfer, opts.targetRole);
    };

    const runPromise = this.sendQueuePromise.then(task, task);
    this.sendQueuePromise = runPromise.then(
      () => undefined,
      () => undefined
    );

    return { transferId, promise: runPromise };
  }

  private async executeOutgoingFileTransfer(
    file: { name: string; size: number; type?: string; arrayBuffer: () => Promise<ArrayBuffer> },
    base: ActiveFileTransfer,
    targetRole: DeviceRole
  ): Promise<ActiveFileTransfer> {
    const { transferId } = base;
    try {
      if (this.cancelledOutgoing.has(transferId)) {
        throw new Error('Transfer cancelled by user.');
      }
      if (!this.isOpen()) {
        throw new Error('Direct WebRTC DataChannel is not connected.');
      }

      this.callbacks.onTransferUpdate?.({ ...base, status: 'hashing' });
      const rawBuffer = await file.arrayBuffer();
      const sha256 = await computeSha256Hex(rawBuffer);

      if (this.cancelledOutgoing.has(transferId)) {
        throw new Error('Transfer cancelled by user.');
      }
      if (!this.isOpen()) {
        throw new Error('WebRTC connection dropped while preparing file.');
      }

      const bytes = new Uint8Array(rawBuffer);
      const totalChunks = Math.max(1, Math.ceil(bytes.byteLength / CHUNK_SIZE_BYTES));
      const txStartedAt = Date.now();

      const updatedBase: ActiveFileTransfer = {
        ...base,
        sha256,
        totalChunks,
        status: 'sending',
        startedAt: txStartedAt,
      };
      this.callbacks.onTransferUpdate?.(updatedBase);

      this.sendControl({
        type: 'file-offer',
        transferId,
        name: base.name,
        size: bytes.byteLength,
        mimeType: base.mimeType,
        sha256,
        sourceRole: this.localRole,
        targetRole,
        sourceDeviceName: this.localDeviceName,
        targetDeviceName: base.targetDeviceName,
        totalChunks,
      });

      let sentBytes = 0;
      for (let idx = 0; idx < totalChunks; idx += 1) {
        if (this.cancelledOutgoing.has(transferId)) {
          throw new Error('Transfer cancelled by user.');
        }
        if (!this.isOpen()) {
          throw new Error('WebRTC connection lost mid-transfer. Delivery could not be verified.');
        }

        await this.waitForBufferDrain();

        const start = idx * CHUNK_SIZE_BYTES;
        const end = Math.min(bytes.byteLength, start + CHUNK_SIZE_BYTES);
        const slice = bytes.subarray(start, end);
        const frame = encodeChunkFrame(transferId, idx, slice);
        this.channel!.send(frame);

        sentBytes = end;
        if (idx % 4 === 0 || idx === totalChunks - 1) {
          const elapsedSec = Math.max(0.05, (Date.now() - txStartedAt) / 1000);
          this.callbacks.onTransferUpdate?.({
            ...updatedBase,
            bytesTransferred: sentBytes,
            speedBytesPerSec: Math.round(sentBytes / elapsedSec),
            chunksCompleted: idx + 1,
            status: idx === totalChunks - 1 ? 'verifying' : 'sending',
          });
        }
      }

      const ackPromise = new Promise<{ status: 'verified' | 'error'; sha256?: string; reason?: string }>(
        (resolve, reject) => {
          const timer = setTimeout(() => {
            this.outgoingWaiters.delete(transferId);
            reject(new Error('Receiver SHA-256 verification timed out. Delivery not confirmed.'));
          }, FILE_ACK_TIMEOUT_MS);
          this.outgoingWaiters.set(transferId, { resolve, reject, timer });
        }
      );

      this.sendControl({
        type: 'file-complete',
        transferId,
        sha256,
        totalChunks,
      });

      const ack = await ackPromise;
      if (ack.status !== 'verified' || ack.sha256 !== sha256) {
        throw new Error(ack.reason || 'Receiver SHA-256 verification failed.');
      }

      const elapsedSec = Math.max(0.05, (Date.now() - txStartedAt) / 1000);
      const completed: ActiveFileTransfer = {
        ...updatedBase,
        bytesTransferred: bytes.byteLength,
        speedBytesPerSec: Math.round(bytes.byteLength / elapsedSec),
        chunksCompleted: totalChunks,
        status: 'completed',
        completedAt: Date.now(),
      };
      this.callbacks.onTransferUpdate?.(completed);
      return completed;
    } catch (err: any) {
      const wasCancelled =
        this.cancelledOutgoing.has(transferId) || /cancel/i.test(String(err?.message || ''));
      const result: ActiveFileTransfer = {
        ...base,
        status: wasCancelled ? 'cancelled' : 'failed',
        speedBytesPerSec: 0,
        errorMessage: err?.message || 'Transfer failed',
        completedAt: Date.now(),
        canRetry: true,
      };
      this.callbacks.onTransferUpdate?.(result);
      throw err;
    } finally {
      this.cancelledOutgoing.delete(transferId);
    }
  }

  private async waitForBufferDrain(): Promise<void> {
    const ch = this.channel;
    if (!ch || ch.bufferedAmount <= 512 * 1024) return;
    await new Promise<void>((resolve) => {
      let resolved = false;
      const done = () => {
        if (resolved) return;
        resolved = true;
        clearInterval(poll);
        clearTimeout(safety);
        if (ch.onbufferedamountlow === onLow) ch.onbufferedamountlow = null;
        resolve();
      };
      const onLow = () => done();
      ch.onbufferedamountlow = onLow;
      const poll = setInterval(() => {
        if (!this.channel || this.channel.readyState !== 'open' || ch.bufferedAmount <= 256 * 1024) {
          done();
        }
      }, 25);
      const safety = setTimeout(done, 4000);
    });
  }

  private sendControl(frame: ControlFrame) {
    if (!this.isOpen()) {
      throw new Error('Encrypted peer channel is not open.');
    }
    this.channel!.send(JSON.stringify(frame));
  }

  private failPendingWaiters(reason: string) {
    for (const [id, waiter] of this.outgoingWaiters.entries()) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error(reason));
      this.outgoingWaiters.delete(id);
    }
    for (const [id, waiter] of this.quickShareWaiters.entries()) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error(reason));
      this.quickShareWaiters.delete(id);
    }
  }

  private async handleMessage(data: any) {
    if (this.disposed) return;

    if (typeof data === 'string') {
      let frame: ControlFrame | null = null;
      try {
        frame = JSON.parse(data) as ControlFrame;
      } catch {
        return;
      }
      if (!frame || typeof frame.type !== 'string') return;

      switch (frame.type) {
        case 'file-offer': {
          const check = validateTransferFile({
            name: frame.name,
            size: frame.size,
            type: frame.mimeType,
          });
          if (!check.valid) {
            try {
              this.sendControl({
                type: 'file-ack',
                transferId: frame.transferId,
                status: 'error',
                reason: check.reason || 'Rejected by receiver validation policy',
              });
            } catch {}
            return;
          }

          const transfer: ActiveFileTransfer = {
            transferId: frame.transferId,
            name: check.sanitizedName,
            sizeBytes: frame.size,
            mimeType: frame.mimeType || 'application/octet-stream',
            sha256: frame.sha256,
            direction: 'received',
            routeDirection: computeRouteDirection(frame.sourceRole, frame.targetRole),
            transportMode: 'webrtc',
            bytesTransferred: 0,
            speedBytesPerSec: 0,
            totalChunks: frame.totalChunks,
            chunksCompleted: 0,
            status: 'receiving',
            sourceDeviceName: frame.sourceDeviceName,
            targetDeviceName: this.localDeviceName,
            startedAt: Date.now(),
          };
          this.incomingAssemblies.set(frame.transferId, {
            transfer,
            chunks: new Array(frame.totalChunks),
            receivedBytes: 0,
            receivedChunkCount: 0,
            cancelled: false,
          });
          this.callbacks.onTransferUpdate?.(transfer);
          break;
        }

        case 'file-complete': {
          const assembly = this.incomingAssemblies.get(frame.transferId);
          if (!assembly || assembly.cancelled) return;

          try {
            if (assembly.receivedChunkCount !== assembly.transfer.totalChunks) {
              throw new Error(
                `Incomplete chunks received (${assembly.receivedChunkCount}/${assembly.transfer.totalChunks}).`
              );
            }
            const totalSize = assembly.chunks.reduce((acc, c) => acc + (c?.byteLength || 0), 0);
            if (totalSize !== assembly.transfer.sizeBytes) {
              throw new Error(
                `Byte count mismatch (${totalSize} vs expected ${assembly.transfer.sizeBytes}).`
              );
            }

            const combined = new Uint8Array(totalSize);
            let offset = 0;
            for (const chunk of assembly.chunks) {
              if (!chunk) throw new Error('Missing chunk segment during assembly.');
              combined.set(chunk, offset);
              offset += chunk.byteLength;
            }

            const actualSha = await computeSha256Hex(combined);
            if (actualSha !== assembly.transfer.sha256 || actualSha !== frame.sha256) {
              throw new Error('Cryptographic SHA-256 verification failed.');
            }

            const blob = new Blob([combined], { type: assembly.transfer.mimeType });
            const downloadUrl =
              typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
                ? URL.createObjectURL(blob)
                : '';

            const elapsedSec = Math.max(0.05, (Date.now() - assembly.transfer.startedAt) / 1000);
            this.incomingAssemblies.delete(frame.transferId);
            const completedTransfer: ActiveFileTransfer = {
              ...assembly.transfer,
              bytesTransferred: totalSize,
              speedBytesPerSec: Math.round(totalSize / elapsedSec),
              chunksCompleted: assembly.transfer.totalChunks,
              status: 'completed',
              completedAt: Date.now(),
              downloadUrl,
              blob,
            };
            this.callbacks.onTransferUpdate?.(completedTransfer);
            this.callbacks.onFileReceived?.({
              transferId: assembly.transfer.transferId,
              name: assembly.transfer.name,
              sizeBytes: totalSize,
              mimeType: assembly.transfer.mimeType,
              sha256: actualSha,
              transportMode: 'webrtc',
              receivedAt: new Date().toISOString(),
              sourceDeviceName: assembly.transfer.sourceDeviceName,
              routeDirection: assembly.transfer.routeDirection,
              downloadUrl,
              blob,
            });
            this.sendControl({
              type: 'file-ack',
              transferId: frame.transferId,
              status: 'verified',
              sha256: actualSha,
            });
          } catch (err: any) {
            this.incomingAssemblies.delete(frame.transferId);
            const failed: ActiveFileTransfer = {
              ...assembly.transfer,
              status: 'failed',
              speedBytesPerSec: 0,
              errorMessage: err?.message || 'Verification failed on receiving device.',
              completedAt: Date.now(),
            };
            this.callbacks.onTransferUpdate?.(failed);
            try {
              this.sendControl({
                type: 'file-ack',
                transferId: frame.transferId,
                status: 'error',
                reason: failed.errorMessage,
              });
            } catch {}
          }
          break;
        }

        case 'file-ack': {
          const waiter = this.outgoingWaiters.get(frame.transferId);
          if (waiter) {
            clearTimeout(waiter.timer);
            this.outgoingWaiters.delete(frame.transferId);
            waiter.resolve({
              status: frame.status,
              sha256: frame.sha256,
              reason: frame.reason,
            });
          }
          break;
        }

        case 'file-cancel': {
          const waiter = this.outgoingWaiters.get(frame.transferId);
          if (waiter) {
            clearTimeout(waiter.timer);
            this.outgoingWaiters.delete(frame.transferId);
            waiter.reject(new Error(frame.reason || 'Transfer cancelled by remote device.'));
          }
          const assembly = this.incomingAssemblies.get(frame.transferId);
          if (assembly) {
            assembly.cancelled = true;
            this.incomingAssemblies.delete(frame.transferId);
            this.callbacks.onTransferUpdate?.({
              ...assembly.transfer,
              status: 'cancelled',
              speedBytesPerSec: 0,
              errorMessage: frame.reason || 'Cancelled by sender',
              completedAt: Date.now(),
            });
          }
          break;
        }

        case 'quick-share': {
          const checked = validateQuickShareInput(frame.text, frame.url);
          if (!checked.valid) return;
          const received: QuickShareMessage = {
            id: frame.id,
            kind: checked.kind,
            text: checked.text,
            url: checked.url,
            direction: 'received',
            routeDirection: computeRouteDirection(frame.sourceRole, frame.targetRole),
            transportMode: 'webrtc',
            targetRole: frame.targetRole,
            sourceRole: frame.sourceRole,
            sourceDeviceName: frame.sourceDeviceName,
            targetDeviceName: this.localDeviceName,
            timestamp: frame.timestamp || new Date().toISOString(),
            verifiedAck: true,
            deliveryStatus: 'delivered',
          };
          this.callbacks.onQuickShareReceived?.(received);
          try {
            this.sendControl({
              type: 'quick-share-ack',
              id: frame.id,
              receivedAt: new Date().toISOString(),
            });
          } catch {}
          break;
        }

        case 'quick-share-ack': {
          const waiter = this.quickShareWaiters.get(frame.id);
          if (waiter) {
            clearTimeout(waiter.timer);
            this.quickShareWaiters.delete(frame.id);
            waiter.resolve();
          }
          break;
        }

        case 'session-revoke': {
          this.failPendingWaiters(frame.reason || 'Session revoked by remote device');
          this.callbacks.onRemoteRevoke?.(frame.reason || 'Session revoked by paired device');
          break;
        }
      }
      return;
    }

    // Binary frame
    let buffer: ArrayBuffer | null = null;
    if (data instanceof ArrayBuffer) {
      buffer = data;
    } else if (ArrayBuffer.isView(data)) {
      const copy = new Uint8Array(data.byteLength);
      copy.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
      buffer = copy.buffer;
    } else if (typeof Blob !== 'undefined' && data instanceof Blob) {
      buffer = await data.arrayBuffer();
    }
    if (!buffer) return;

    const decoded = decodeChunkFrame(buffer);
    if (!decoded) return;

    const assembly = this.incomingAssemblies.get(decoded.transferId);
    if (!assembly || assembly.cancelled) return;
    if (decoded.chunkIndex >= assembly.transfer.totalChunks) return;

    if (!assembly.chunks[decoded.chunkIndex]) {
      assembly.chunks[decoded.chunkIndex] = decoded.payload;
      assembly.receivedBytes += decoded.payload.byteLength;
      assembly.receivedChunkCount += 1;
      if (
        assembly.receivedChunkCount % 4 === 0 ||
        assembly.receivedChunkCount === assembly.transfer.totalChunks
      ) {
        const elapsedSec = Math.max(0.05, (Date.now() - assembly.transfer.startedAt) / 1000);
        this.callbacks.onTransferUpdate?.({
          ...assembly.transfer,
          bytesTransferred: assembly.receivedBytes,
          speedBytesPerSec: Math.round(assembly.receivedBytes / elapsedSec),
          chunksCompleted: assembly.receivedChunkCount,
          status:
            assembly.receivedChunkCount === assembly.transfer.totalChunks
              ? 'verifying'
              : 'receiving',
        });
      }
    }
  }
}
