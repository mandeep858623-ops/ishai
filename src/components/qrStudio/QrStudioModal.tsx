import React, { useEffect, useRef, useState } from 'react';
import {
  QrCode,
  Home,
  PlusSquare,
  ScanLine,
  FileSpreadsheet,
  Sun,
  Moon,
  X,
  Menu,
  Lock,
  CheckCircle2,
  AlertCircle,
  Info,
  Plus,
} from 'lucide-react';
import {
  DEFAULT_QR_CUSTOMIZATION,
  DEFAULT_QR_FORM,
  QrContentType,
  QrCustomization,
  QrFormValues,
  QrTemplatePreset,
  exportQrFile,
  parsePayloadToFormValues,
} from '../../services/qrStudioEngine';
import {
  QrDownloadHistoryItem,
  QrFolder,
  QrStudioLibraryState,
  SavedQrItem,
  loadPrivateQrLibrary,
  savePrivateQrLibrary,
} from '../../services/qrStudioStorage';
import { QrDashboardView, QrStudioTab } from './QrDashboardView';
import { QrGeneratorView } from './QrGeneratorView';
import { QrScannerView } from './QrScannerView';
import { QrBulkCsvView } from './QrBulkCsvView';

interface QrStudioModalProps {
  onClose: () => void;
  onLog?: (
    msg: string,
    level?: 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR' | 'INTELLIGENCE' | 'AI' | 'USER'
  ) => void;
  currentUserId?: string | null;
  userEmail?: string | null;
}

const NAV_ITEMS: Array<{
  id: QrStudioTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard & Library', icon: Home },
  { id: 'generator', label: 'Create QR Code', icon: PlusSquare },
  { id: 'scanner', label: 'Scan QR Code', icon: ScanLine },
  { id: 'bulk', label: 'Bulk CSV Generator', icon: FileSpreadsheet },
];

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export const QrStudioModal: React.FC<QrStudioModalProps> = ({
  onClose,
  onLog,
  currentUserId,
  userEmail,
}) => {
  const [activeTab, setActiveTab] = useState<QrStudioTab>('dashboard');
  const [library, setLibrary] = useState<QrStudioLibraryState>({
    items: [],
    folders: [],
    downloads: [],
    theme: 'dark',
  });

  // Generator editor state
  const [contentType, setContentType] = useState<QrContentType>('url');
  const [formValues, setFormValues] = useState<QrFormValues>({ ...DEFAULT_QR_FORM });
  const [customization, setCustomization] = useState<QrCustomization>({
    ...DEFAULT_QR_CUSTOMIZATION,
  });
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [initialRawPayload, setInitialRawPayload] = useState<string | null>(null);

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toast, setToast] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const isDark = library.theme === 'dark';

  const notify = (type: 'success' | 'error' | 'info', message: string) => {
    setToast({ type, message });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 5000);
  };

  useEffect(() => {
    let active = true;
    (async () => {
      const loaded = await loadPrivateQrLibrary(currentUserId);
      if (!active) return;
      setLibrary(loaded);
    })();
    return () => {
      active = false;
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [currentUserId]);

  const persistLibrary = (next: QrStudioLibraryState) => {
    setLibrary(next);
    void savePrivateQrLibrary(next, currentUserId);
  };

  const toggleTheme = () => {
    const nextTheme = library.theme === 'dark' ? 'light' : 'dark';
    persistLibrary({ ...library, theme: nextTheme });
  };

  const handleStartFreshQr = () => {
    setEditingItemId(null);
    setInitialRawPayload(null);
    setContentType('url');
    setFormValues({ ...DEFAULT_QR_FORM });
    setCustomization({ ...DEFAULT_QR_CUSTOMIZATION });
    setActiveTab('generator');
    setMobileNavOpen(false);
  };

  const handleApplyTemplate = (tpl: QrTemplatePreset) => {
    setEditingItemId(null);
    setInitialRawPayload(null);
    setContentType(tpl.contentType);
    setFormValues({ ...DEFAULT_QR_FORM, ...tpl.defaultForm });
    setCustomization({ ...DEFAULT_QR_CUSTOMIZATION, ...tpl.customization });
    setActiveTab('generator');
    setMobileNavOpen(false);
    notify('info', `Template applied: ${tpl.name}`);
  };

  const handleOpenSavedItem = (item: SavedQrItem) => {
    setEditingItemId(item.id);
    setInitialRawPayload(item.payload);
    setContentType(item.contentType);
    const parsedForm = parsePayloadToFormValues(item.contentType, item.payload);
    setFormValues({ ...DEFAULT_QR_FORM, ...parsedForm });
    setCustomization({ ...DEFAULT_QR_CUSTOMIZATION, ...item.customization });
    setActiveTab('generator');
    setMobileNavOpen(false);
    notify('info', `Opened "${item.name}" for editing.`);
  };

  const handleSaveToLibrary = (data: {
    name: string;
    contentType: QrContentType;
    payload: string;
    description: string;
    tags: string[];
    folderId: string | null;
    customization: QrCustomization;
  }) => {
    const now = new Date().toISOString();
    let nextItems: SavedQrItem[];
    let savedId = editingItemId;

    if (editingItemId && library.items.some((i) => i.id === editingItemId)) {
      nextItems = library.items.map((item) =>
        item.id === editingItemId
          ? {
              ...item,
              name: data.name,
              contentType: data.contentType,
              payload: data.payload,
              description: data.description,
              tags: data.tags,
              folderId: data.folderId,
              customization: { ...data.customization },
              updatedAt: now,
            }
          : item
      );
      notify('success', `Updated "${data.name}" in My QR Codes.`);
      onLog?.(`QR Studio updated "${data.name}" (${data.contentType}).`, 'SUCCESS');
    } else {
      const newId = makeId('qr');
      savedId = newId;
      const newItem: SavedQrItem = {
        id: newId,
        name: data.name,
        contentType: data.contentType,
        payload: data.payload,
        description: data.description,
        tags: data.tags,
        folderId: data.folderId,
        isFavorite: false,
        customization: { ...data.customization },
        createdAt: now,
        updatedAt: now,
      };
      nextItems = [newItem, ...library.items];
      setEditingItemId(newId);
      setInitialRawPayload(data.payload);
      notify('success', `Saved "${data.name}" to My QR Codes.`);
      onLog?.(`QR Studio saved "${data.name}" (${data.contentType}).`, 'SUCCESS');
    }

    if (savedId) {
      persistLibrary({ ...library, items: nextItems });
    }
  };

  const handleSaveScannedQr = (payload: string, detectedType: QrContentType) => {
    const now = new Date().toISOString();
    const label = payload.slice(0, 40) + (payload.length > 40 ? '...' : '');
    const newItem: SavedQrItem = {
      id: makeId('qr'),
      name: `Scanned: ${label}`,
      contentType: detectedType,
      payload,
      description: 'Saved from QR Studio Scanner',
      tags: ['scanned'],
      folderId: null,
      isFavorite: false,
      customization: { ...DEFAULT_QR_CUSTOMIZATION },
      createdAt: now,
      updatedAt: now,
    };
    persistLibrary({
      ...library,
      items: [newItem, ...library.items],
    });
    notify('success', 'Scanned QR saved to your private library.');
    onLog?.(`QR Studio saved scanned QR (${detectedType}).`, 'SUCCESS');
  };

  const handleToggleFavorite = (id: string) => {
    const nextItems = library.items.map((item) =>
      item.id === id ? { ...item, isFavorite: !item.isFavorite } : item
    );
    persistLibrary({ ...library, items: nextItems });
  };

  const handleUpdateItemMeta = (
    id: string,
    patch: { name?: string; description?: string; tags?: string[] }
  ) => {
    const now = new Date().toISOString();
    const nextItems = library.items.map((item) =>
      item.id === id
        ? {
            ...item,
            name: patch.name !== undefined ? patch.name : item.name,
            description: patch.description !== undefined ? patch.description : item.description,
            tags: patch.tags !== undefined ? patch.tags : item.tags,
            updatedAt: now,
          }
        : item
    );
    persistLibrary({ ...library, items: nextItems });
    notify('success', 'QR details updated.');
  };

  const handleMoveToFolder = (id: string, folderId: string | null) => {
    const now = new Date().toISOString();
    const nextItems = library.items.map((item) =>
      item.id === id ? { ...item, folderId, updatedAt: now } : item
    );
    persistLibrary({ ...library, items: nextItems });
    notify('info', folderId ? 'Moved QR code to folder.' : 'Removed QR code from folder.');
  };

  const handleDeleteItem = (id: string) => {
    const nextItems = library.items.filter((item) => item.id !== id);
    if (editingItemId === id) {
      setEditingItemId(null);
      setInitialRawPayload(null);
    }
    persistLibrary({ ...library, items: nextItems });
    notify('info', 'QR code deleted from your library.');
  };

  const handleCreateFolder = (name: string) => {
    const newFolder: QrFolder = {
      id: makeId('folder'),
      name,
      createdAt: new Date().toISOString(),
    };
    persistLibrary({ ...library, folders: [...library.folders, newFolder] });
    notify('success', `Folder "${name}" created.`);
  };

  const handleDeleteFolder = (folderId: string) => {
    const nextFolders = library.folders.filter((f) => f.id !== folderId);
    const nextItems = library.items.map((item) =>
      item.folderId === folderId ? { ...item, folderId: null } : item
    );
    persistLibrary({ ...library, folders: nextFolders, items: nextItems });
    notify('info', 'Folder deleted (QR codes kept in All QR Codes).');
  };

  const handleRecordDownload = (
    qrName: string,
    itemContentType: string,
    format: 'PNG' | 'SVG' | 'JPEG' | 'PDF' | 'PRINT',
    dimensions: string
  ) => {
    const entry: QrDownloadHistoryItem = {
      id: makeId('dl'),
      qrName,
      contentType: itemContentType,
      format,
      dimensions,
      exportedAt: new Date().toISOString(),
    };
    persistLibrary({
      ...library,
      downloads: [entry, ...library.downloads].slice(0, 100),
    });
  };

  const handleRecordBulkDownload = (count: number, format: 'PNG' | 'SVG') => {
    const entry: QrDownloadHistoryItem = {
      id: makeId('dl'),
      qrName: `Bulk Batch (${count} QRs)`,
      contentType: 'bulk_csv',
      format: 'BULK_ZIP',
      dimensions: `${format} ZIP`,
      exportedAt: new Date().toISOString(),
    };
    persistLibrary({
      ...library,
      downloads: [entry, ...library.downloads].slice(0, 100),
    });
  };

  const handleRedownloadItem = async (item: SavedQrItem, format: 'png' | 'svg') => {
    try {
      await exportQrFile(item.payload, item.customization, format, item.name, true);
      handleRecordDownload(
        item.name,
        item.contentType,
        format.toUpperCase() as 'PNG' | 'SVG',
        `${item.customization.size}x${item.customization.size}px`
      );
      notify('success', `Downloaded "${item.name}" as ${format.toUpperCase()}.`);
    } catch (err: any) {
      notify('error', err?.message || 'Failed to download QR code.');
    }
  };

  const editingItem = editingItemId
    ? library.items.find((i) => i.id === editingItemId) || null
    : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-4">
      <div
        className={`relative w-full max-w-[1440px] h-[94vh] rounded-2xl border shadow-2xl overflow-hidden flex flex-col ${
          isDark
            ? 'bg-slate-950 border-slate-800 text-slate-100'
            : 'bg-slate-50 border-slate-200 text-slate-900'
        }`}
      >
        {/* Top Bar */}
        <header
          className={`h-14 px-4 border-b flex items-center justify-between gap-3 shrink-0 ${
            isDark ? 'bg-slate-900/95 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(!mobileNavOpen)}
              className={`lg:hidden p-1.5 rounded-lg border cursor-pointer ${
                isDark ? 'border-slate-700 text-slate-300' : 'border-slate-200 text-slate-700'
              }`}
              title="Menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-sm shrink-0">
              <QrCode className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-semibold tracking-tight truncate">
                  ISHAI QR Studio
                </h2>
                <span
                  className={`hidden sm:inline-block text-[10px] font-medium px-2 py-0.5 rounded border ${
                    isDark
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  }`}
                >
                  100% Local & Private
                </span>
              </div>
              <p className={`text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Generator · Customizer · Live Camera Scanner · Bulk CSV
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleStartFreshQr}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">New QR Code</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className={`p-2 rounded-lg border cursor-pointer ${
                isDark
                  ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
              title={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onClose}
              className={`p-2 rounded-lg border cursor-pointer ${
                isDark
                  ? 'border-slate-700 text-slate-300 hover:bg-rose-500/20 hover:text-rose-300'
                  : 'border-slate-200 text-slate-700 hover:bg-rose-50 hover:text-rose-600'
              }`}
              title="Close QR Studio"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Body: Sidebar + Active View */}
        <div className="flex-1 min-h-0 flex relative overflow-hidden">
          {mobileNavOpen && (
            <div
              className="fixed inset-0 bg-black/50 z-20 lg:hidden"
              onClick={() => setMobileNavOpen(false)}
            />
          )}

          <aside
            className={`${
              mobileNavOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
            } fixed lg:static inset-y-0 left-0 z-30 w-60 border-r flex flex-col justify-between transition-transform duration-200 shrink-0 ${
              isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <div className="p-3 space-y-1.5 overflow-y-auto">
              <div
                className={`px-2 py-1 text-[10px] font-semibold uppercase tracking-wider ${
                  isDark ? 'text-slate-500' : 'text-slate-400'
                }`}
              >
                Workspace
              </div>
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-2.5 cursor-pointer transition-colors ${
                      active
                        ? 'bg-blue-600 text-white shadow-sm'
                        : isDark
                          ? 'text-slate-300 hover:bg-slate-800'
                          : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}

              <div className="pt-3 mt-3 border-t border-slate-500/15 px-2 space-y-1 text-[11px]">
                <div className={isDark ? 'text-slate-400' : 'text-slate-600'}>
                  Saved QRs: <span className="font-semibold">{library.items.length}</span>
                </div>
                <div className={isDark ? 'text-slate-400' : 'text-slate-600'}>
                  Folders: <span className="font-semibold">{library.folders.length}</span>
                </div>
                <div className={isDark ? 'text-slate-400' : 'text-slate-600'}>
                  Exports: <span className="font-semibold">{library.downloads.length}</span>
                </div>
              </div>
            </div>

            <div
              className={`p-3 border-t text-[11px] flex items-center gap-2 ${
                isDark
                  ? 'border-slate-800 text-slate-400 bg-slate-950/60'
                  : 'border-slate-200 text-slate-500 bg-slate-50'
              }`}
            >
              <Lock className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <div className="min-w-0">
                <div className="font-medium truncate">
                  {userEmail ? userEmail : 'Local Guest Vault'}
                </div>
                <div className="text-[10px] opacity-75 truncate">
                  {currentUserId ? 'Synced to your private account' : 'Stored locally in browser'}
                </div>
              </div>
            </div>
          </aside>

          {/* Main Content Scroll Area */}
          <main className="flex-1 min-w-0 overflow-y-auto">
            {activeTab === 'dashboard' && (
              <QrDashboardView
                isDark={isDark}
                items={library.items}
                folders={library.folders}
                downloads={library.downloads}
                onNavigate={(tab) => {
                  if (tab === 'generator') {
                    handleStartFreshQr();
                  } else {
                    setActiveTab(tab);
                  }
                }}
                onApplyTemplate={handleApplyTemplate}
                onOpenSavedItem={handleOpenSavedItem}
                onToggleFavorite={handleToggleFavorite}
                onUpdateItemMeta={handleUpdateItemMeta}
                onMoveToFolder={handleMoveToFolder}
                onDeleteItem={handleDeleteItem}
                onRedownloadItem={handleRedownloadItem}
                onCreateFolder={handleCreateFolder}
                onDeleteFolder={handleDeleteFolder}
              />
            )}

            {activeTab === 'generator' && (
              <QrGeneratorView
                isDark={isDark}
                contentType={contentType}
                setContentType={(t) => {
                  setContentType(t);
                  setInitialRawPayload(null);
                }}
                formValues={formValues}
                setFormValues={setFormValues}
                customization={customization}
                setCustomization={setCustomization}
                editingItemId={editingItemId}
                editingName={editingItem?.name}
                editingDescription={editingItem?.description}
                editingTags={editingItem?.tags}
                editingFolderId={editingItem?.folderId}
                editingCreatedAt={editingItem?.createdAt}
                editingUpdatedAt={editingItem?.updatedAt}
                initialRawPayload={initialRawPayload}
                folders={library.folders}
                onApplyTemplate={handleApplyTemplate}
                onSaveToLibrary={handleSaveToLibrary}
                onRecordDownload={handleRecordDownload}
                onNotify={notify}
              />
            )}

            {activeTab === 'scanner' && (
              <QrScannerView
                isDark={isDark}
                onSaveScannedQr={handleSaveScannedQr}
                onNotify={notify}
              />
            )}

            {activeTab === 'bulk' && (
              <QrBulkCsvView
                isDark={isDark}
                customization={customization}
                onRecordBulkDownload={handleRecordBulkDownload}
                onNotify={notify}
              />
            )}
          </main>

          {/* Toast Banner */}
          {toast && (
            <div
              className={`fixed bottom-6 right-6 z-50 max-w-sm px-3.5 py-2.5 rounded-xl border shadow-lg text-xs font-medium flex items-center gap-2 ${
                toast.type === 'success'
                  ? isDark
                    ? 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : toast.type === 'error'
                    ? isDark
                      ? 'bg-rose-950/95 border-rose-500/40 text-rose-200'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                    : isDark
                      ? 'bg-slate-900/95 border-blue-500/40 text-blue-200'
                      : 'bg-blue-50 border-blue-200 text-blue-900'
              }`}
            >
              {toast.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              ) : toast.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
              ) : (
                <Info className="w-4 h-4 text-blue-500 shrink-0" />
              )}
              <span>{toast.message}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
