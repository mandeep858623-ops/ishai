import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebaseConfig';
import { QrContentType, QrCustomization } from './qrStudioEngine';

export interface SavedQrItem {
  id: string;
  name: string;
  contentType: QrContentType;
  payload: string;
  description: string;
  tags: string[];
  folderId: string | null;
  isFavorite: boolean;
  customization: QrCustomization;
  createdAt: string;
  updatedAt: string;
}

export interface QrFolder {
  id: string;
  name: string;
  createdAt: string;
}

export interface QrDownloadHistoryItem {
  id: string;
  qrName: string;
  contentType: string;
  format: 'PNG' | 'SVG' | 'JPEG' | 'PDF' | 'PRINT' | 'BULK_ZIP';
  dimensions: string;
  exportedAt: string;
}

export interface QrStudioLibraryState {
  items: SavedQrItem[];
  folders: QrFolder[];
  downloads: QrDownloadHistoryItem[];
  theme: 'dark' | 'light';
}

function getScopeUid(explicitUid?: string | null): string {
  return auth.currentUser?.uid || explicitUid || 'guest_local';
}

function getLocalStorageKey(uid: string): string {
  return `ishai_qr_studio_library_${uid}`;
}

function sanitizeCustomization(c: QrCustomization): Record<string, unknown> {
  // Keep Firestore documents well under 1MB by avoiding huge embedded logo base64 strings > 80KB in cloud sync
  const safeLogo =
    c.logoDataUrl && c.logoDataUrl.length <= 80000 ? c.logoDataUrl : null;
  return {
    fgColor: String(c.fgColor || '#0f172a').slice(0, 20),
    fgGradientEnabled: Boolean(c.fgGradientEnabled),
    fgGradientColor: String(c.fgGradientColor || '#2563eb').slice(0, 20),
    bgColor: String(c.bgColor || '#ffffff').slice(0, 20),
    bgTransparent: Boolean(c.bgTransparent),
    size: Number(c.size) || 512,
    margin: Number(c.margin) || 4,
    cornerStyle: c.cornerStyle || 'square',
    eyeStyle: c.eyeStyle || 'square',
    errorCorrection: c.errorCorrection || 'M',
    logoDataUrl: safeLogo,
    logoScale: Number(c.logoScale) || 0.2,
    title: String(c.title || '').slice(0, 80),
    description: String(c.description || '').slice(0, 140),
  };
}

function sanitizeQrItem(item: SavedQrItem): Record<string, unknown> {
  return {
    id: String(item.id).slice(0, 64),
    name: String(item.name || 'Untitled QR').slice(0, 140),
    contentType: String(item.contentType || 'text').slice(0, 30),
    payload: String(item.payload || '').slice(0, 2500),
    description: String(item.description || '').slice(0, 300),
    tags: Array.isArray(item.tags) ? item.tags.slice(0, 12).map((t) => String(t).slice(0, 32)) : [],
    folderId: item.folderId ? String(item.folderId).slice(0, 64) : null,
    isFavorite: Boolean(item.isFavorite),
    customization: sanitizeCustomization(item.customization),
    createdAt: String(item.createdAt || new Date().toISOString()).slice(0, 64),
    updatedAt: String(item.updatedAt || new Date().toISOString()).slice(0, 64),
  };
}

export async function loadPrivateQrLibrary(
  explicitUid?: string | null
): Promise<QrStudioLibraryState> {
  const uid = getScopeUid(explicitUid);
  const fallback: QrStudioLibraryState = {
    items: [],
    folders: [],
    downloads: [],
    theme: 'dark',
  };

  let localState = fallback;
  try {
    const raw = localStorage.getItem(getLocalStorageKey(uid));
    if (raw) {
      const parsed = JSON.parse(raw);
      localState = {
        items: Array.isArray(parsed.items) ? parsed.items : [],
        folders: Array.isArray(parsed.folders) ? parsed.folders : [],
        downloads: Array.isArray(parsed.downloads) ? parsed.downloads : [],
        theme: parsed.theme === 'light' ? 'light' : 'dark',
      };
    }
  } catch {
    localState = fallback;
  }

  const authedUid = auth.currentUser?.uid;
  if (!authedUid || authedUid !== uid) {
    return localState;
  }

  const docPath = `user_qr_studio_records/${authedUid}`;
  try {
    const snap = await getDoc(doc(db, 'user_qr_studio_records', authedUid));
    if (snap.exists()) {
      const data = snap.data();
      const cloudState: QrStudioLibraryState = {
        items: Array.isArray(data.items) ? data.items : localState.items,
        folders: Array.isArray(data.folders) ? data.folders : localState.folders,
        downloads: Array.isArray(data.downloads) ? data.downloads : localState.downloads,
        theme: data.theme === 'light' ? 'light' : 'dark',
      };
      try {
        localStorage.setItem(getLocalStorageKey(uid), JSON.stringify(cloudState));
      } catch {
        // ignore quota errors
      }
      return cloudState;
    }
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.GET, docPath);
    } catch {
      // Fallback safely to scoped local cache
    }
  }

  return localState;
}

export async function savePrivateQrLibrary(
  state: QrStudioLibraryState,
  explicitUid?: string | null
): Promise<void> {
  const uid = getScopeUid(explicitUid);
  const bounded: QrStudioLibraryState = {
    items: state.items.slice(0, 200),
    folders: state.folders.slice(0, 50),
    downloads: state.downloads.slice(0, 100),
    theme: state.theme === 'light' ? 'light' : 'dark',
  };

  try {
    localStorage.setItem(getLocalStorageKey(uid), JSON.stringify(bounded));
  } catch {
    // ignore quota errors
  }

  const authedUid = auth.currentUser?.uid;
  if (!authedUid || authedUid !== uid) return;

  const docPath = `user_qr_studio_records/${authedUid}`;
  try {
    await setDoc(doc(db, 'user_qr_studio_records', authedUid), {
      user_id: authedUid,
      items: bounded.items.map(sanitizeQrItem),
      folders: bounded.folders.map((f) => ({
        id: String(f.id).slice(0, 64),
        name: String(f.name || 'Folder').slice(0, 80),
        createdAt: String(f.createdAt || new Date().toISOString()).slice(0, 64),
      })),
      downloads: bounded.downloads.map((d) => ({
        id: String(d.id).slice(0, 64),
        qrName: String(d.qrName || 'QR Code').slice(0, 120),
        contentType: String(d.contentType || 'url').slice(0, 32),
        format: d.format,
        dimensions: String(d.dimensions || '').slice(0, 32),
        exportedAt: String(d.exportedAt || new Date().toISOString()).slice(0, 64),
      })),
      theme: bounded.theme,
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, docPath);
    } catch {
      // Keep local library functional if offline
    }
  }
}
