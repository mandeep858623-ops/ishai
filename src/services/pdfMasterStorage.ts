import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebaseConfig';

export interface PdfMasterDocMeta {
  id: string;
  name: string;
  size: number;
  pageCount: number;
  folderId: string | null;
  isFavorite: boolean;
  isEditedCopy: boolean;
  parentId: string | null;
  lastAction?: string;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string;
}

export interface PdfMasterFolder {
  id: string;
  name: string;
  createdAt: string;
}

export interface PdfMasterLibraryState {
  documents: PdfMasterDocMeta[];
  folders: PdfMasterFolder[];
  theme: 'dark' | 'light';
}

const DB_NAME = 'ishai_pdf_master_private_v1';
const STORE_NAME = 'pdf_binaries';
const DB_VERSION = 1;

function getScopeUid(explicitUid?: string | null): string {
  return auth.currentUser?.uid || explicitUid || 'guest_local';
}

function getLocalMetaKey(uid: string): string {
  return `ishai_pdf_master_meta_${uid}`;
}

function getBinaryKey(uid: string, docId: string): string {
  return `${uid}::${docId}`;
}

// ============================================================================
// Private Per-User IndexedDB Binary Storage (strictly scoped by owner UID)
// ============================================================================

function openPdfDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'storageKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open local PDF storage.'));
  });
}

export async function savePrivatePdfBytes(
  docId: string,
  bytes: Uint8Array,
  explicitUid?: string | null
): Promise<void> {
  const uid = getScopeUid(explicitUid);
  const database = await openPdfDb();
  const copy = new Uint8Array(bytes.slice(0));
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({
      storageKey: getBinaryKey(uid, docId),
      ownerUid: uid,
      docId,
      buffer: copy.buffer,
      updatedAt: new Date().toISOString(),
    });
    tx.oncomplete = () => {
      database.close();
      resolve();
    };
    tx.onerror = () => {
      database.close();
      reject(tx.error || new Error('Failed to store PDF locally.'));
    };
  });
}

export async function loadPrivatePdfBytes(
  docId: string,
  explicitUid?: string | null
): Promise<Uint8Array | null> {
  const uid = getScopeUid(explicitUid);
  const database = await openPdfDb();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(getBinaryKey(uid, docId));
    req.onsuccess = () => {
      const row = req.result;
      database.close();
      if (!row || row.ownerUid !== uid || !row.buffer) {
        resolve(null);
        return;
      }
      resolve(new Uint8Array(row.buffer));
    };
    req.onerror = () => {
      database.close();
      reject(req.error || new Error('Failed to read PDF from local storage.'));
    };
  });
}

export async function deletePrivatePdfBytes(
  docId: string,
  explicitUid?: string | null
): Promise<void> {
  const uid = getScopeUid(explicitUid);
  const database = await openPdfDb();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(getBinaryKey(uid, docId));
    tx.oncomplete = () => {
      database.close();
      resolve();
    };
    tx.onerror = () => {
      database.close();
      reject(tx.error || new Error('Failed to delete PDF from local storage.'));
    };
  });
}

// ============================================================================
// Private Per-User Metadata Sync (Firestore + Scoped Local Cache)
// ============================================================================

function sanitizeDocumentMeta(d: PdfMasterDocMeta): Record<string, unknown> {
  const clean: Record<string, unknown> = {
    id: String(d.id).slice(0, 64),
    name: String(d.name || 'Untitled.pdf').slice(0, 200),
    size: Number(d.size) || 0,
    pageCount: Number(d.pageCount) || 0,
    folderId: d.folderId ? String(d.folderId).slice(0, 64) : null,
    isFavorite: Boolean(d.isFavorite),
    isEditedCopy: Boolean(d.isEditedCopy),
    parentId: d.parentId ? String(d.parentId).slice(0, 64) : null,
    createdAt: String(d.createdAt || new Date().toISOString()).slice(0, 64),
    updatedAt: String(d.updatedAt || new Date().toISOString()).slice(0, 64),
    lastOpenedAt: String(d.lastOpenedAt || new Date().toISOString()).slice(0, 64),
  };
  if (d.lastAction) {
    clean.lastAction = String(d.lastAction).slice(0, 80);
  }
  return clean;
}

function sanitizeFolder(f: PdfMasterFolder): Record<string, unknown> {
  return {
    id: String(f.id).slice(0, 64),
    name: String(f.name || 'Folder').slice(0, 80),
    createdAt: String(f.createdAt || new Date().toISOString()).slice(0, 64),
  };
}

export async function loadPrivatePdfLibrary(
  explicitUid?: string | null
): Promise<PdfMasterLibraryState> {
  const uid = getScopeUid(explicitUid);
  const fallback: PdfMasterLibraryState = {
    documents: [],
    folders: [],
    theme: 'dark',
  };

  let localState: PdfMasterLibraryState = fallback;
  try {
    const raw = localStorage.getItem(getLocalMetaKey(uid));
    if (raw) {
      const parsed = JSON.parse(raw);
      localState = {
        documents: Array.isArray(parsed.documents) ? parsed.documents : [],
        folders: Array.isArray(parsed.folders) ? parsed.folders : [],
        theme: parsed.theme === 'light' ? 'light' : 'dark',
      };
    }
  } catch {
    localState = fallback;
  }

  // Only read Firestore when authenticated with matching Firebase user
  const authedUid = auth.currentUser?.uid;
  if (!authedUid || authedUid !== uid) {
    return localState;
  }

  const docPath = `user_pdf_master_records/${authedUid}`;
  try {
    const snap = await getDoc(doc(db, 'user_pdf_master_records', authedUid));
    if (snap.exists()) {
      const data = snap.data();
      const merged: PdfMasterLibraryState = {
        documents: Array.isArray(data.documents) ? data.documents : localState.documents,
        folders: Array.isArray(data.folders) ? data.folders : localState.folders,
        theme: data.theme === 'light' ? 'light' : 'dark',
      };
      try {
        localStorage.setItem(getLocalMetaKey(uid), JSON.stringify(merged));
      } catch {
        // ignore quota errors
      }
      return merged;
    }
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.GET, docPath);
    } catch {
      // Fall back gracefully to private local cache if Firestore rules aren't deployed yet
    }
  }

  return localState;
}

export async function savePrivatePdfLibrary(
  state: PdfMasterLibraryState,
  explicitUid?: string | null
): Promise<void> {
  const uid = getScopeUid(explicitUid);
  const boundedState: PdfMasterLibraryState = {
    documents: state.documents.slice(0, 200),
    folders: state.folders.slice(0, 50),
    theme: state.theme === 'light' ? 'light' : 'dark',
  };

  try {
    localStorage.setItem(getLocalMetaKey(uid), JSON.stringify(boundedState));
  } catch {
    // ignore localStorage quota error
  }

  const authedUid = auth.currentUser?.uid;
  if (!authedUid || authedUid !== uid) return;

  const docPath = `user_pdf_master_records/${authedUid}`;
  try {
    await setDoc(doc(db, 'user_pdf_master_records', authedUid), {
      user_id: authedUid,
      documents: boundedState.documents.map(sanitizeDocumentMeta),
      folders: boundedState.folders.map(sanitizeFolder),
      theme: boundedState.theme,
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, docPath);
    } catch {
      // Keep local private library operational even if offline
    }
  }
}
