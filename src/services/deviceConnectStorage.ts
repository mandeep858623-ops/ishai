import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebaseConfig';
import type {
  DeviceConnectSession,
  DeviceConnectTransferRecordDoc,
  DeviceConnectUserRecord,
  DeviceRole,
  LocalDeviceProfile,
  TransferHistoryEntry,
  TurnConfigInput,
} from '../types/deviceConnect';
import {
  computeRouteDirection,
  detectDefaultDeviceName,
  detectLocalDeviceRole,
  generatePairingToken,
  generateSafeDocId,
  PAIRING_CODE_TTL_MS,
  PAIRING_SESSION_TTL_MS,
} from './deviceConnectEngine';

const RECORDS_COLLECTION = 'user_device_connect_records';
const SESSIONS_COLLECTION = 'device_connect_sessions';
const TRANSFERS_COLLECTION = 'device_connect_transfers';
const LOCAL_DEVICE_ID_KEY = 'ishai_device_connect_device_id';
const LOCAL_DEVICE_NAME_KEY = 'ishai_device_connect_device_name';
const CUSTOM_TURN_KEY = 'ishai_device_connect_custom_turn_v1';

async function requireAuthenticatedUser() {
  if (typeof (auth as any).authStateReady === 'function') {
    await (auth as any).authStateReady();
  }
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in with your ISHAI account first.');
  }
  return user;
}

export function getOrCreateLocalDeviceId(): string {
  try {
    const existing = localStorage.getItem(LOCAL_DEVICE_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{6,120}$/.test(existing)) {
      return existing;
    }
    const created = generateSafeDocId('dev');
    localStorage.setItem(LOCAL_DEVICE_ID_KEY, created);
    return created;
  } catch {
    return generateSafeDocId('dev');
  }
}

export function getInitialLocalDeviceProfile(savedName?: string): LocalDeviceProfile {
  const role = detectLocalDeviceRole();
  let customName = (savedName || '').trim();
  if (!customName) {
    try {
      customName = (localStorage.getItem(LOCAL_DEVICE_NAME_KEY) || '').trim();
    } catch {}
  }
  const deviceName = (customName || detectDefaultDeviceName(role)).slice(0, 80);
  return {
    deviceId: getOrCreateLocalDeviceId(),
    deviceName,
    role,
  };
}

export function persistLocalDeviceName(name: string) {
  const clean = (name || '').trim().slice(0, 80);
  if (!clean) return;
  try {
    localStorage.setItem(LOCAL_DEVICE_NAME_KEY, clean);
  } catch {}
}

export function loadSavedTurnConfig(): TurnConfigInput | null {
  try {
    const raw = localStorage.getItem(CUSTOM_TURN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.urls === 'string' && parsed.urls.trim()) {
      return {
        urls: parsed.urls.trim(),
        username: String(parsed.username || '').trim(),
        credential: String(parsed.credential || ''),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCustomTurnConfig(cfg: TurnConfigInput | null) {
  try {
    if (!cfg || !cfg.urls.trim()) {
      localStorage.removeItem(CUSTOM_TURN_KEY);
    } else {
      localStorage.setItem(
        CUSTOM_TURN_KEY,
        JSON.stringify({
          urls: cfg.urls.trim(),
          username: cfg.username.trim(),
          credential: cfg.credential,
        })
      );
    }
  } catch {}
}

export async function fetchIceServersConfig(): Promise<{
  iceServers: RTCIceServer[];
  turnConfigured: boolean;
  source: 'server' | 'custom' | 'stun_only';
}> {
  const custom = loadSavedTurnConfig();
  const baseStun: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' },
  ];

  let serverIceServers = baseStun;
  let serverHasTurn = false;

  try {
    const user = auth.currentUser;
    if (user) {
      const token = await user.getIdToken();
      const res = await fetch('/api/device-connect/ice-config', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
          serverIceServers = data.iceServers;
          serverHasTurn = Boolean(data.turnConfigured);
        }
      }
    }
  } catch {
    // Fall back gracefully to STUN / custom TURN
  }

  if (custom && custom.urls) {
    const urls = custom.urls
      .split(',')
      .map((u) => u.trim())
      .filter((u) => /^turns?:[a-zA-Z0-9.-]+(:\d+)?(\?transport=(udp|tcp))?$/i.test(u));
    if (urls.length > 0) {
      const customEntry: RTCIceServer = { urls };
      if (custom.username) customEntry.username = custom.username;
      if (custom.credential) customEntry.credential = custom.credential;
      return {
        iceServers: [...serverIceServers, customEntry],
        turnConfigured: true,
        source: 'custom',
      };
    }
  }

  return {
    iceServers: serverIceServers,
    turnConfigured: serverHasTurn,
    source: serverHasTurn ? 'server' : 'stun_only',
  };
}

export async function loadDeviceProfileName(uid: string): Promise<string | null> {
  try {
    await requireAuthenticatedUser();
    const snap = await getDoc(doc(db, RECORDS_COLLECTION, uid));
    if (!snap.exists()) return null;
    const data = snap.data() as DeviceConnectUserRecord;
    return typeof data.device_name === 'string' && data.device_name.trim() ? data.device_name.trim() : null;
  } catch {
    return null;
  }
}

export async function saveDeviceProfileName(uid: string, deviceName: string): Promise<void> {
  const user = await requireAuthenticatedUser();
  if (user.uid !== uid) throw new Error('Account mismatch.');
  const cleanName = deviceName.trim().slice(0, 80) || 'ISHAI Device';
  persistLocalDeviceName(cleanName);
  const docPath = `${RECORDS_COLLECTION}/${uid}`;
  try {
    await setDoc(doc(db, RECORDS_COLLECTION, uid), {
      user_id: uid,
      device_name: cleanName,
      history: [],
      updated_at: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

function docToHistoryEntry(d: DeviceConnectTransferRecordDoc): TransferHistoryEntry {
  return {
    id: d.transfer_id,
    recordId: d.record_id,
    sessionId: d.session_id,
    kind: d.kind,
    name: d.filename,
    previewText: d.preview_text,
    url: d.url,
    sizeBytes: d.size_bytes,
    mimeType: d.mime_type,
    transportMode: d.transport_mode,
    sha256: d.sha256,
    direction: d.direction,
    routeDirection: computeRouteDirection(d.sender_role, d.receiver_role),
    status: d.status,
    sourceDeviceName: d.sender_name,
    sourceRole: d.sender_role,
    targetDeviceName: d.receiver_name,
    targetRole: d.receiver_role,
    timestamp: d.created_at,
    errorMessage: d.error_message,
  };
}

export async function loadTransferHistoryRecords(uid: string): Promise<TransferHistoryEntry[]> {
  const user = await requireAuthenticatedUser();
  if (user.uid !== uid) {
    throw new Error('Unauthorized transfer history read.');
  }
  try {
    const q = query(
      collection(db, TRANSFERS_COLLECTION),
      where('user_id', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => docToHistoryEntry(d.data() as DeviceConnectTransferRecordDoc));
    items.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, TRANSFERS_COLLECTION);
    throw error;
  }
}

export async function saveTransferHistoryRecord(entry: Omit<TransferHistoryEntry, 'recordId'>): Promise<TransferHistoryEntry> {
  const user = await requireAuthenticatedUser();
  const recordId = generateSafeDocId('txrec');
  const payload: DeviceConnectTransferRecordDoc = {
    user_id: user.uid,
    record_id: recordId,
    transfer_id: String(entry.id || recordId).slice(0, 128),
    session_id: String(entry.sessionId || 'unknown_session').slice(0, 128),
    kind: entry.kind,
    filename: String(entry.name || 'Item').slice(0, 200),
    size_bytes: Math.max(0, Math.min(104857600, Math.floor(entry.sizeBytes || 0))),
    ...(entry.mimeType ? { mime_type: entry.mimeType.slice(0, 120) } : {}),
    transport_mode: entry.transportMode,
    ...(entry.sha256 ? { sha256: entry.sha256.slice(0, 128) } : {}),
    sender_name: String(entry.sourceDeviceName || 'Source Device').slice(0, 80),
    sender_role: entry.sourceRole,
    receiver_name: String(entry.targetDeviceName || 'Target Device').slice(0, 80),
    receiver_role: entry.targetRole,
    direction: entry.direction,
    status: entry.status,
    ...(entry.previewText ? { preview_text: entry.previewText.slice(0, 300) } : {}),
    ...(entry.url ? { url: entry.url.slice(0, 1000) } : {}),
    ...(entry.errorMessage ? { error_message: entry.errorMessage.slice(0, 300) } : {}),
    created_at: (entry.timestamp || new Date().toISOString()).slice(0, 64),
  };

  const docPath = `${TRANSFERS_COLLECTION}/${recordId}`;
  try {
    await setDoc(doc(db, TRANSFERS_COLLECTION, recordId), payload);
    return docToHistoryEntry(payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
    throw error;
  }
}

export async function clearTransferHistoryRecords(uid: string): Promise<void> {
  const user = await requireAuthenticatedUser();
  if (user.uid !== uid) {
    throw new Error('Unauthorized clear history attempt.');
  }
  try {
    const q = query(
      collection(db, TRANSFERS_COLLECTION),
      where('user_id', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    for (const d of snap.docs) {
      batch.delete(d.ref);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, TRANSFERS_COLLECTION);
    throw error;
  }
}

export function generatePairingCode(): string {
  const arr = new Uint32Array(1);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(arr);
  } else {
    arr[0] = Math.floor(Math.random() * 900_000) + 100_000;
  }
  const num = (arr[0] % 900_000) + 100_000;
  return String(num);
}

export async function createPairingSession(host: LocalDeviceProfile): Promise<DeviceConnectSession> {
  const user = await requireAuthenticatedUser();
  const sessionId = generateSafeDocId('dc_sess');
  const pairingCode = generatePairingCode();
  const pairingToken = generatePairingToken();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const session: DeviceConnectSession = {
    user_id: user.uid,
    session_id: sessionId,
    pairing_code: pairingCode,
    pairing_token: pairingToken,
    token_used: false,
    host_device_id: host.deviceId,
    host_device_name: host.deviceName.trim().slice(0, 80) || 'Host Computer',
    host_role: host.role,
    host_approved: false,
    peer_approved: false,
    status: 'awaiting_peer',
    code_expires_at: nowMs + PAIRING_CODE_TTL_MS,
    session_expires_at: nowMs + PAIRING_SESSION_TTL_MS,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const docPath = `${SESSIONS_COLLECTION}/${sessionId}`;
  try {
    await setDoc(doc(db, SESSIONS_COLLECTION, sessionId), session);
    return session;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
    throw error;
  }
}

export function validateSessionLookupResult(
  data: DeviceConnectSession,
  uid: string,
  cleanCode: string,
  expectedToken?: string | null,
  nowMs = Date.now()
): void {
  if (data.user_id !== uid) {
    throw new Error('Account mismatch: sign in with the same ISHAI account shown on the host device.');
  }
  if (data.pairing_code !== cleanCode) {
    throw new Error('Invalid pairing code for this session.');
  }
  if (expectedToken && data.pairing_token !== expectedToken) {
    throw new Error('Invalid or tampered QR pairing token.');
  }
  if (data.token_used || data.status !== 'awaiting_peer') {
    throw new Error('This pairing code/token has already been used or closed. Generate a new code on the host device.');
  }
  if (nowMs > data.code_expires_at) {
    throw new Error('Pairing code expired after 5 minutes. Generate a fresh QR code or pairing code.');
  }
}

export async function lookupSessionForPairing(
  rawCode: string,
  optionalSessionId?: string | null,
  optionalToken?: string | null
): Promise<DeviceConnectSession> {
  const user = await requireAuthenticatedUser();
  const cleanCode = (rawCode || '').replace(/\s+/g, '').trim();
  if (!/^[a-zA-Z0-9]{6,16}$/.test(cleanCode)) {
    throw new Error('Enter a valid 6-digit pairing code.');
  }

  const nowMs = Date.now();

  if (optionalSessionId && /^[a-zA-Z0-9_-]{6,128}$/.test(optionalSessionId)) {
    const docPath = `${SESSIONS_COLLECTION}/${optionalSessionId}`;
    try {
      const snap = await getDoc(doc(db, SESSIONS_COLLECTION, optionalSessionId));
      if (snap.exists()) {
        const data = snap.data() as DeviceConnectSession;
        validateSessionLookupResult(data, user.uid, cleanCode, optionalToken, nowMs);
        return data;
      }
    } catch (error: any) {
      if (error?.message && !String(error.message).includes('Missing or insufficient permissions')) {
        throw error;
      }
      handleFirestoreError(error, OperationType.GET, docPath);
      throw error;
    }
  }

  try {
    const q = query(
      collection(db, SESSIONS_COLLECTION),
      where('user_id', '==', user.uid),
      where('pairing_code', '==', cleanCode),
      limit(5)
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      throw new Error('Incorrect pairing code, or this session belongs to a different ISHAI account.');
    }
    const candidates = snap.docs
      .map((d) => d.data() as DeviceConnectSession)
      .sort((a, b) => b.code_expires_at - a.code_expires_at);

    const newest = candidates[0];
    validateSessionLookupResult(newest, user.uid, cleanCode, optionalToken, nowMs);
    return newest;
  } catch (error: any) {
    if (error?.message && !String(error.message).includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.LIST, SESSIONS_COLLECTION);
    throw error;
  }
}

export async function joinPairingSession(
  sessionId: string,
  peer: LocalDeviceProfile
): Promise<void> {
  await requireAuthenticatedUser();
  const docPath = `${SESSIONS_COLLECTION}/${sessionId}`;
  try {
    await updateDoc(doc(db, SESSIONS_COLLECTION, sessionId), {
      peer_device_id: peer.deviceId,
      peer_device_name: peer.deviceName.trim().slice(0, 80) || 'Mobile Phone',
      peer_role: peer.role,
      peer_approved: false,
      token_used: true,
      status: 'pending_approval',
      updated_at: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
    throw error;
  }
}

export async function submitDeviceApproval(
  session: DeviceConnectSession,
  actorRole: 'host' | 'peer',
  approved: boolean
): Promise<void> {
  await requireAuthenticatedUser();

  if (!approved) {
    await revokePairingSession(session.session_id, 'revoked');
    return;
  }

  if (Date.now() > session.session_expires_at) {
    await revokePairingSession(session.session_id, 'expired');
    throw new Error('Session expired before approval completed.');
  }

  const docPath = `${SESSIONS_COLLECTION}/${session.session_id}`;
  const nowIso = new Date().toISOString();

  try {
    if (actorRole === 'host') {
      const nextStatus = session.peer_approved ? 'connected' : 'pending_approval';
      await updateDoc(doc(db, SESSIONS_COLLECTION, session.session_id), {
        host_approved: true,
        status: nextStatus,
        updated_at: nowIso,
      });
    } else {
      const nextStatus = session.host_approved ? 'connected' : 'pending_approval';
      await updateDoc(doc(db, SESSIONS_COLLECTION, session.session_id), {
        peer_approved: true,
        status: nextStatus,
        updated_at: nowIso,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
    throw error;
  }
}

export async function publishOfferSdp(sessionId: string, offerSdp: string): Promise<void> {
  if (!auth.currentUser?.uid) return;
  const docPath = `${SESSIONS_COLLECTION}/${sessionId}`;
  try {
    await updateDoc(doc(db, SESSIONS_COLLECTION, sessionId), {
      offer_sdp: offerSdp.slice(0, 32768),
      status: 'connected',
      updated_at: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
    throw error;
  }
}

export async function publishAnswerSdp(sessionId: string, answerSdp: string): Promise<void> {
  if (!auth.currentUser?.uid) return;
  const docPath = `${SESSIONS_COLLECTION}/${sessionId}`;
  try {
    await updateDoc(doc(db, SESSIONS_COLLECTION, sessionId), {
      answer_sdp: answerSdp.slice(0, 32768),
      status: 'connected',
      updated_at: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
    throw error;
  }
}

export async function publishTransportFallbackFlag(sessionId: string, enabled: boolean): Promise<void> {
  if (!auth.currentUser?.uid) return;
  const docPath = `${SESSIONS_COLLECTION}/${sessionId}`;
  try {
    await updateDoc(doc(db, SESSIONS_COLLECTION, sessionId), {
      transport_fallback: enabled,
      status: 'connected',
      updated_at: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function publishIceCandidates(
  sessionId: string,
  actorRole: 'host' | 'peer',
  candidates: string[]
): Promise<void> {
  if (!auth.currentUser?.uid || candidates.length === 0) return;
  const bounded = candidates.slice(0, 50);
  const docPath = `${SESSIONS_COLLECTION}/${sessionId}`;
  try {
    if (actorRole === 'host') {
      await updateDoc(doc(db, SESSIONS_COLLECTION, sessionId), {
        host_ice_candidates: bounded,
        updated_at: new Date().toISOString(),
      });
    } else {
      await updateDoc(doc(db, SESSIONS_COLLECTION, sessionId), {
        peer_ice_candidates: bounded,
        updated_at: new Date().toISOString(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
    throw error;
  }
}

export async function revokePairingSession(
  sessionId: string,
  terminalStatus: 'revoked' | 'disconnected' | 'expired' = 'revoked'
): Promise<void> {
  if (!auth.currentUser?.uid || !sessionId) return;
  const docPath = `${SESSIONS_COLLECTION}/${sessionId}`;
  try {
    await updateDoc(doc(db, SESSIONS_COLLECTION, sessionId), {
      status: terminalStatus,
      host_approved: false,
      peer_approved: false,
      offer_sdp: deleteField(),
      answer_sdp: deleteField(),
      host_ice_candidates: deleteField(),
      peer_ice_candidates: deleteField(),
      updated_at: new Date().toISOString(),
    });
  } catch (error: any) {
    const msg = String(error?.message || '');
    if (
      msg.includes('No document to update') ||
      msg.includes('Missing or insufficient permissions')
    ) {
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export function subscribePairingSession(
  sessionId: string,
  onUpdate: (session: DeviceConnectSession | null) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const docPath = `${SESSIONS_COLLECTION}/${sessionId}`;
  return onSnapshot(
    doc(db, SESSIONS_COLLECTION, sessionId),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(snap.data() as DeviceConnectSession);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, docPath);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

export function formatRemainingSeconds(targetMs: number, nowMs = Date.now()): string {
  const diff = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const mins = Math.floor(diff / 60);
  const secs = diff % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getRoleDisplayLabel(role: DeviceRole): string {
  return role === 'phone' ? 'Phone' : 'Computer';
}
