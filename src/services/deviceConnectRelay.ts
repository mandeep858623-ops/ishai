import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  getBlob,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { auth, db, handleFirestoreError, OperationType, storage } from '../firebaseConfig';
import type {
  ActiveFileTransfer,
  DeviceConnectRelayItem,
  DeviceRole,
  QuickShareMessage,
  ReceivedFileItem,
} from '../types/deviceConnect';
import {
  computeRouteDirection,
  computeSha256Hex,
  generateFixedUuid,
  generateSafeDocId,
  sanitizeFileName,
  validateQuickShareInput,
  validateTransferFile,
} from './deviceConnectEngine';

const SESSIONS_COLLECTION = 'device_connect_sessions';
const RELAY_SUBCOLLECTION = 'relay_items';
const RELAY_ACK_TIMEOUT_MS = 60_000;

export interface RelayUploadHandle {
  cancel: () => void;
}

export interface StorageRelayAdapter {
  uploadFile(opts: {
    path: string;
    file: Blob | ArrayBuffer | Uint8Array;
    mimeType: string;
    onProgress: (bytesTransferred: number, totalBytes: number) => void;
    registerCancel: (cancelFn: () => void) => void;
  }): Promise<{ downloadUrl: string }>;
  downloadBytes(path: string, fallbackUrl?: string): Promise<ArrayBuffer>;
}

export interface RelayDocAdapter {
  createRelayItem(sessionId: string, item: DeviceConnectRelayItem): Promise<void>;
  updateRelayItem(
    sessionId: string,
    itemId: string,
    patch: Partial<Pick<DeviceConnectRelayItem, 'status' | 'verified_sha256' | 'error_message' | 'verified_at' | 'updated_at'>>
  ): Promise<void>;
  subscribeRelayItem(
    sessionId: string,
    itemId: string,
    onUpdate: (item: DeviceConnectRelayItem) => void,
    onError: (err: unknown) => void
  ): () => void;
}

export const defaultFirebaseStorageAdapter: StorageRelayAdapter = {
  uploadFile({ path, file, mimeType, onProgress, registerCancel }) {
    return new Promise((resolve, reject) => {
      const storageRef = ref(storage, path);
      const blobInput =
        file instanceof Blob
          ? file
          : file instanceof Uint8Array
          ? new Blob([new Uint8Array(file)], { type: mimeType })
          : new Blob([file], { type: mimeType });

      const task = uploadBytesResumable(storageRef, blobInput, { contentType: mimeType });
      registerCancel(() => {
        try {
          task.cancel();
        } catch {}
      });

      task.on(
        'state_changed',
        (snap) => {
          onProgress(snap.bytesTransferred, snap.totalBytes);
        },
        (err: any) => {
          if (err?.code === 'storage/canceled') {
            reject(new Error('Transfer cancelled by user.'));
          } else {
            reject(
              new Error(
                err?.code === 'storage/unauthorized'
                  ? 'Firebase Storage permission denied. Deploy storage.rules for /device_connect/{userId}/**.'
                  : err?.message || 'Firebase Storage upload failed.'
              )
            );
          }
        },
        async () => {
          try {
            const downloadUrl = await getDownloadURL(task.snapshot.ref);
            resolve({ downloadUrl });
          } catch (err: any) {
            reject(new Error(err?.message || 'Could not obtain download URL after upload.'));
          }
        }
      );
    });
  },

  async downloadBytes(storagePath: string, fallbackUrl?: string): Promise<ArrayBuffer> {
    try {
      const blob = await getBlob(ref(storage, storagePath));
      return await blob.arrayBuffer();
    } catch (err) {
      if (fallbackUrl) {
        const res = await fetch(fallbackUrl);
        if (!res.ok) {
          throw new Error(`Storage download failed (HTTP ${res.status}).`);
        }
        return await res.arrayBuffer();
      }
      throw err;
    }
  },
};

export const defaultFirestoreRelayDocAdapter: RelayDocAdapter = {
  async createRelayItem(sessionId, item) {
    const docPath = `${SESSIONS_COLLECTION}/${sessionId}/${RELAY_SUBCOLLECTION}/${item.item_id}`;
    try {
      await setDoc(doc(db, SESSIONS_COLLECTION, sessionId, RELAY_SUBCOLLECTION, item.item_id), item);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, docPath);
      throw error;
    }
  },

  async updateRelayItem(sessionId, itemId, patch) {
    const docPath = `${SESSIONS_COLLECTION}/${sessionId}/${RELAY_SUBCOLLECTION}/${itemId}`;
    try {
      await updateDoc(doc(db, SESSIONS_COLLECTION, sessionId, RELAY_SUBCOLLECTION, itemId), patch);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
      throw error;
    }
  },

  subscribeRelayItem(sessionId, itemId, onUpdate, onError) {
    const docPath = `${SESSIONS_COLLECTION}/${sessionId}/${RELAY_SUBCOLLECTION}/${itemId}`;
    return onSnapshot(
      doc(db, SESSIONS_COLLECTION, sessionId, RELAY_SUBCOLLECTION, itemId),
      (snap) => {
        if (snap.exists()) onUpdate(snap.data() as DeviceConnectRelayItem);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, docPath);
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    );
  },
};

export function subscribeSessionRelayItems(
  sessionId: string,
  userId: string,
  onItems: (items: DeviceConnectRelayItem[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = `${SESSIONS_COLLECTION}/${sessionId}/${RELAY_SUBCOLLECTION}`;
  const q = query(
    collection(db, SESSIONS_COLLECTION, sessionId, RELAY_SUBCOLLECTION),
    where('user_id', '==', userId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      onItems(snap.docs.map((d) => d.data() as DeviceConnectRelayItem));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

export async function sendFileViaFirebaseStorageFallback(opts: {
  uid: string;
  sessionId: string;
  sourceDeviceId: string;
  sourceDeviceName: string;
  sourceRole: DeviceRole;
  targetDeviceName: string;
  targetRole: DeviceRole;
  file: { name: string; size: number; type?: string; arrayBuffer: () => Promise<ArrayBuffer> } & Partial<Blob>;
  transferId?: string;
  onUpdate: (transfer: ActiveFileTransfer) => void;
  registerCancel: (cancelFn: () => void) => void;
  storageAdapter?: StorageRelayAdapter;
  relayDocAdapter?: RelayDocAdapter;
  ackTimeoutMs?: number;
}): Promise<ActiveFileTransfer> {
  const storageAdapter = opts.storageAdapter || defaultFirebaseStorageAdapter;
  const relayDocAdapter = opts.relayDocAdapter || defaultFirestoreRelayDocAdapter;
  const transferId = opts.transferId || generateFixedUuid();
  const validation = validateTransferFile(opts.file);
  const routeDirection = computeRouteDirection(opts.sourceRole, opts.targetRole);
  const startedAt = Date.now();

  const base: ActiveFileTransfer = {
    transferId,
    name: validation.sanitizedName,
    sizeBytes: opts.file.size,
    mimeType: opts.file.type || 'application/octet-stream',
    sha256: '',
    direction: 'sent',
    routeDirection,
    transportMode: 'firebase_storage',
    bytesTransferred: 0,
    speedBytesPerSec: 0,
    totalChunks: 1,
    chunksCompleted: 0,
    status: 'hashing',
    sourceDeviceName: opts.sourceDeviceName,
    targetDeviceName: opts.targetDeviceName,
    startedAt,
    canRetry: validation.valid,
  };

  if (!validation.valid) {
    const failed: ActiveFileTransfer = {
      ...base,
      status: 'failed',
      errorMessage: validation.reason,
      completedAt: Date.now(),
      canRetry: false,
    };
    opts.onUpdate(failed);
    throw new Error(validation.reason);
  }

  let cancelled = false;
  let cancelUploadFn: (() => void) | null = null;
  const itemId = generateSafeDocId('rfile');

  opts.registerCancel(() => {
    cancelled = true;
    cancelUploadFn?.();
  });

  try {
    opts.onUpdate(base);
    const buffer = await opts.file.arrayBuffer();
    if (cancelled) throw new Error('Transfer cancelled by user.');

    const sha256 = await computeSha256Hex(buffer);
    if (cancelled) throw new Error('Transfer cancelled by user.');

    const uploadStart = Date.now();
    opts.onUpdate({ ...base, sha256, status: 'sending', startedAt: uploadStart });

    const safeName = sanitizeFileName(opts.file.name);
    const storagePath = `device_connect/${opts.uid}/${opts.sessionId}/${transferId}_${safeName}`;
    const blobForUpload =
      typeof Blob !== 'undefined' && opts.file instanceof Blob
        ? opts.file
        : new Uint8Array(buffer);

    const { downloadUrl } = await storageAdapter.uploadFile({
      path: storagePath,
      file: blobForUpload,
      mimeType: base.mimeType,
      registerCancel: (fn) => {
        cancelUploadFn = fn;
        if (cancelled) fn();
      },
      onProgress: (bytesTransferred, totalBytes) => {
        const elapsed = Math.max(0.05, (Date.now() - uploadStart) / 1000);
        opts.onUpdate({
          ...base,
          sha256,
          status: bytesTransferred >= totalBytes ? 'verifying' : 'sending',
          bytesTransferred,
          speedBytesPerSec: Math.round(bytesTransferred / elapsed),
        });
      },
    });

    if (cancelled) {
      throw new Error('Transfer cancelled by user.');
    }

    const nowIso = new Date().toISOString();
    const relayItem: DeviceConnectRelayItem = {
      user_id: opts.uid,
      item_id: itemId,
      session_id: opts.sessionId,
      item_type: 'file',
      transfer_id: transferId,
      filename: safeName,
      size_bytes: opts.file.size,
      mime_type: base.mimeType,
      sha256,
      storage_path: storagePath,
      download_url: downloadUrl,
      source_device_id: opts.sourceDeviceId,
      source_device_name: opts.sourceDeviceName,
      source_role: opts.sourceRole,
      target_role: opts.targetRole,
      status: 'awaiting_verification',
      created_at: nowIso,
      updated_at: nowIso,
    };

    opts.onUpdate({
      ...base,
      sha256,
      bytesTransferred: opts.file.size,
      status: 'verifying',
    });

    await relayDocAdapter.createRelayItem(opts.sessionId, relayItem);

    // Wait strictly for receiving device SHA-256 checksum verification!
    const verifiedItem = await new Promise<DeviceConnectRelayItem>((resolve, reject) => {
      const timeout = setTimeout(() => {
        unsub();
        reject(new Error('Receiver did not verify the uploaded file within timeout.'));
      }, opts.ackTimeoutMs ?? RELAY_ACK_TIMEOUT_MS);

      const checkCancelled = setInterval(() => {
        if (cancelled) {
          clearInterval(checkCancelled);
          clearTimeout(timeout);
          unsub();
          void relayDocAdapter.updateRelayItem(opts.sessionId, itemId, {
            status: 'cancelled',
            updated_at: new Date().toISOString(),
          });
          reject(new Error('Transfer cancelled by user.'));
        }
      }, 150);

      const unsub = relayDocAdapter.subscribeRelayItem(
        opts.sessionId,
        itemId,
        (updated) => {
          if (updated.status === 'verified') {
            clearInterval(checkCancelled);
            clearTimeout(timeout);
            unsub();
            resolve(updated);
          } else if (updated.status === 'checksum_failed' || updated.status === 'failed' || updated.status === 'cancelled') {
            clearInterval(checkCancelled);
            clearTimeout(timeout);
            unsub();
            reject(new Error(updated.error_message || `Receiver reported ${updated.status}.`));
          }
        },
        (err) => {
          clearInterval(checkCancelled);
          clearTimeout(timeout);
          unsub();
          reject(err instanceof Error ? err : new Error('Relay verification listener error.'));
        }
      );
    });

    if (verifiedItem.verified_sha256 !== sha256) {
      throw new Error('Receiver SHA-256 verification mismatch.');
    }

    const totalElapsed = Math.max(0.05, (Date.now() - uploadStart) / 1000);
    const completed: ActiveFileTransfer = {
      ...base,
      sha256,
      bytesTransferred: opts.file.size,
      speedBytesPerSec: Math.round(opts.file.size / totalElapsed),
      chunksCompleted: 1,
      status: 'completed',
      completedAt: Date.now(),
    };
    opts.onUpdate(completed);
    return completed;
  } catch (err: any) {
    const isCancel = cancelled || /cancel/i.test(String(err?.message || ''));
    const result: ActiveFileTransfer = {
      ...base,
      status: isCancel ? 'cancelled' : 'failed',
      speedBytesPerSec: 0,
      errorMessage: err?.message || 'Firebase Storage transfer failed.',
      completedAt: Date.now(),
      canRetry: true,
    };
    opts.onUpdate(result);
    throw err;
  }
}

export async function receiveAndVerifyStorageRelayFile(opts: {
  item: DeviceConnectRelayItem;
  localDeviceName: string;
  onUpdate: (transfer: ActiveFileTransfer) => void;
  storageAdapter?: StorageRelayAdapter;
  relayDocAdapter?: RelayDocAdapter;
}): Promise<ReceivedFileItem> {
  const storageAdapter = opts.storageAdapter || defaultFirebaseStorageAdapter;
  const relayDocAdapter = opts.relayDocAdapter || defaultFirestoreRelayDocAdapter;
  const { item } = opts;

  const transferId = item.transfer_id || item.item_id;
  const filename = sanitizeFileName(item.filename || 'received_file');
  const expectedSize = item.size_bytes || 0;
  const mimeType = item.mime_type || 'application/octet-stream';
  const routeDirection = computeRouteDirection(item.source_role, item.target_role);
  const startedAt = Date.now();

  const base: ActiveFileTransfer = {
    transferId,
    name: filename,
    sizeBytes: expectedSize,
    mimeType,
    sha256: item.sha256 || '',
    direction: 'received',
    routeDirection,
    transportMode: 'firebase_storage',
    bytesTransferred: 0,
    speedBytesPerSec: 0,
    totalChunks: 1,
    chunksCompleted: 0,
    status: 'receiving',
    sourceDeviceName: item.source_device_name,
    targetDeviceName: opts.localDeviceName,
    startedAt,
  };

  opts.onUpdate(base);

  try {
    if (!item.storage_path || !item.sha256) {
      throw new Error('Missing Firebase Storage path or expected SHA-256 checksum.');
    }
    const validation = validateTransferFile({ name: filename, size: expectedSize, type: mimeType });
    if (!validation.valid) {
      throw new Error(validation.reason || 'Blocked file rejected by receiver.');
    }

    const buffer = await storageAdapter.downloadBytes(item.storage_path, item.download_url);
    if (buffer.byteLength !== expectedSize) {
      throw new Error(`Size mismatch (${buffer.byteLength} vs expected ${expectedSize}).`);
    }

    opts.onUpdate({
      ...base,
      bytesTransferred: buffer.byteLength,
      status: 'verifying',
    });

    const actualSha = await computeSha256Hex(buffer);
    if (actualSha !== item.sha256) {
      throw new Error('SHA-256 checksum verification failed.');
    }

    const blob = new Blob([buffer], { type: mimeType });
    const downloadUrl =
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(blob)
        : '';

    const nowIso = new Date().toISOString();
    await relayDocAdapter.updateRelayItem(item.session_id, item.item_id, {
      status: 'verified',
      verified_sha256: actualSha,
      verified_at: nowIso,
      updated_at: nowIso,
    });

    const elapsed = Math.max(0.05, (Date.now() - startedAt) / 1000);
    opts.onUpdate({
      ...base,
      bytesTransferred: buffer.byteLength,
      speedBytesPerSec: Math.round(buffer.byteLength / elapsed),
      chunksCompleted: 1,
      status: 'completed',
      completedAt: Date.now(),
      downloadUrl,
      blob,
    });

    return {
      transferId,
      name: filename,
      sizeBytes: buffer.byteLength,
      mimeType,
      sha256: actualSha,
      transportMode: 'firebase_storage',
      receivedAt: nowIso,
      sourceDeviceName: item.source_device_name,
      routeDirection,
      downloadUrl,
      blob,
    };
  } catch (err: any) {
    const errMsg = err?.message || 'Storage relay verification failed.';
    try {
      await relayDocAdapter.updateRelayItem(item.session_id, item.item_id, {
        status: 'checksum_failed',
        error_message: errMsg.slice(0, 380),
        updated_at: new Date().toISOString(),
      });
    } catch {}
    opts.onUpdate({
      ...base,
      status: 'failed',
      speedBytesPerSec: 0,
      errorMessage: errMsg,
      completedAt: Date.now(),
    });
    throw err;
  }
}

export async function sendQuickShareViaFirestoreRelay(opts: {
  uid: string;
  sessionId: string;
  sourceDeviceId: string;
  sourceDeviceName: string;
  sourceRole: DeviceRole;
  targetDeviceName: string;
  targetRole: DeviceRole;
  text: string;
  url?: string;
  relayDocAdapter?: RelayDocAdapter;
}): Promise<QuickShareMessage> {
  const relayDocAdapter = opts.relayDocAdapter || defaultFirestoreRelayDocAdapter;
  const checked = validateQuickShareInput(opts.text, opts.url);
  if (!checked.valid) {
    throw new Error(checked.reason || 'Invalid quick share message.');
  }

  const itemId = generateSafeDocId('rqs');
  const nowIso = new Date().toISOString();
  const relayItem: DeviceConnectRelayItem = {
    user_id: opts.uid,
    item_id: itemId,
    session_id: opts.sessionId,
    item_type: checked.kind,
    text_content: checked.text,
    ...(checked.url ? { url: checked.url } : {}),
    source_device_id: opts.sourceDeviceId,
    source_device_name: opts.sourceDeviceName,
    source_role: opts.sourceRole,
    target_role: opts.targetRole,
    status: 'awaiting_verification',
    created_at: nowIso,
    updated_at: nowIso,
  };

  await relayDocAdapter.createRelayItem(opts.sessionId, relayItem);

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      unsub();
      reject(new Error('Remote device did not acknowledge message delivery.'));
    }, 15_000);

    const unsub = relayDocAdapter.subscribeRelayItem(
      opts.sessionId,
      itemId,
      (updated) => {
        if (updated.status === 'delivered' || updated.status === 'verified') {
          clearTimeout(timeout);
          unsub();
          resolve();
        } else if (updated.status === 'failed' || updated.status === 'cancelled') {
          clearTimeout(timeout);
          unsub();
          reject(new Error(updated.error_message || 'Remote delivery failed.'));
        }
      },
      (err) => {
        clearTimeout(timeout);
        unsub();
        reject(err instanceof Error ? err : new Error('Relay delivery listener failed.'));
      }
    );
  });

  return {
    id: itemId,
    kind: checked.kind,
    text: checked.text,
    url: checked.url,
    direction: 'sent',
    routeDirection: computeRouteDirection(opts.sourceRole, opts.targetRole),
    transportMode: 'firestore_relay',
    targetRole: opts.targetRole,
    sourceRole: opts.sourceRole,
    sourceDeviceName: opts.sourceDeviceName,
    targetDeviceName: opts.targetDeviceName,
    timestamp: nowIso,
    verifiedAck: true,
    deliveryStatus: 'delivered',
  };
}

export async function acknowledgeQuickShareRelayItem(
  item: DeviceConnectRelayItem,
  relayDocAdapter: RelayDocAdapter = defaultFirestoreRelayDocAdapter
): Promise<void> {
  const nowIso = new Date().toISOString();
  await relayDocAdapter.updateRelayItem(item.session_id, item.item_id, {
    status: 'delivered',
    verified_at: nowIso,
    updated_at: nowIso,
  });
}

export function getSignedInUidOrThrow(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Firebase authentication required.');
  return uid;
}
