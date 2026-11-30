import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  Home,
  BookOpen,
  Combine,
  Scissors,
  Minimize2,
  RotateCw,
  PenTool,
  Highlighter,
  RefreshCw,
  FileSearch,
  LayoutGrid,
  Upload,
  Sun,
  Moon,
  X,
  Menu,
  Lock,
  CheckCircle2,
  AlertCircle,
  Info,
} from 'lucide-react';
import {
  inspectPdf,
  triggerBlobDownload,
} from '../../services/pdfMasterEngine';
import {
  PdfMasterDocMeta,
  PdfMasterFolder,
  loadPrivatePdfLibrary,
  savePrivatePdfLibrary,
  savePrivatePdfBytes,
  loadPrivatePdfBytes,
  deletePrivatePdfBytes,
} from '../../services/pdfMasterStorage';
import { PdfDashboardView, PdfMasterToolId } from './PdfDashboardView';
import { PdfReaderView } from './PdfReaderView';
import { PdfOrganizeAndRotateView } from './PdfOrganizeAndRotateView';
import { PdfMergeSplitCompressView } from './PdfMergeSplitCompressView';
import { PdfSignAndAnnotateView } from './PdfSignAndAnnotateView';
import { PdfConvertAndExtractView } from './PdfConvertAndExtractView';

interface PdfMasterModalProps {
  onClose: () => void;
  onLog?: (msg: string, level?: 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR' | 'INTELLIGENCE' | 'AI' | 'USER') => void;
  currentUserId?: string | null;
  userEmail?: string | null;
}

const NAV_ITEMS: Array<{
  id: PdfMasterToolId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'workspace' | 'tools';
}> = [
  { id: 'dashboard', label: 'Dashboard & Library', icon: Home, group: 'workspace' },
  { id: 'reader', label: 'PDF Reader', icon: BookOpen, group: 'workspace' },
  { id: 'merge', label: 'Merge PDF', icon: Combine, group: 'tools' },
  { id: 'split', label: 'Split PDF', icon: Scissors, group: 'tools' },
  { id: 'compress', label: 'Compress PDF', icon: Minimize2, group: 'tools' },
  { id: 'rotate', label: 'Rotate PDF', icon: RotateCw, group: 'tools' },
  { id: 'sign', label: 'Sign PDF', icon: PenTool, group: 'tools' },
  { id: 'annotate', label: 'Annotate PDF', icon: Highlighter, group: 'tools' },
  { id: 'convert', label: 'Convert PDF', icon: RefreshCw, group: 'tools' },
  { id: 'extract', label: 'Extract & OCR', icon: FileSearch, group: 'tools' },
  { id: 'organize', label: 'Organize Pages', icon: LayoutGrid, group: 'tools' },
];

export const PdfMasterModal: React.FC<PdfMasterModalProps> = ({
  onClose,
  onLog,
  currentUserId,
  userEmail,
}) => {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [activeTool, setActiveTool] = useState<PdfMasterToolId>('dashboard');
  const [documents, setDocuments] = useState<PdfMasterDocMeta[]>([]);
  const [folders, setFolders] = useState<PdfMasterFolder[]>([]);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [activeBytes, setActiveBytes] = useState<Uint8Array | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [uploading, setUploading] = useState(false);

  const globalFileInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const isDark = theme === 'dark';

  const notify = (type: 'success' | 'error' | 'info', message: string) => {
    setToast({ type, message });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 5000);
  };

  // Load private per-user library on mount or user switch
  useEffect(() => {
    let active = true;
    (async () => {
      const lib = await loadPrivatePdfLibrary(currentUserId);
      if (!active) return;
      setDocuments(lib.documents);
      setFolders(lib.folders);
      setTheme(lib.theme);
      setActiveDocId(null);
      setActiveBytes(null);
    })();
    return () => {
      active = false;
    };
  }, [currentUserId]);

  const persistLibrary = (
    nextDocs: PdfMasterDocMeta[],
    nextFolders: PdfMasterFolder[],
    nextTheme: 'dark' | 'light' = theme
  ) => {
    setDocuments(nextDocs);
    setFolders(nextFolders);
    setTheme(nextTheme);
    void savePrivatePdfLibrary(
      { documents: nextDocs, folders: nextFolders, theme: nextTheme },
      currentUserId
    );
  };

  const handleUploadFiles = async (files: FileList | File[], folderId: string | null = null) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setUploading(true);
    let currentDocs = [...documents];
    let lastAddedId: string | null = null;
    let lastAddedBytes: Uint8Array | null = null;
    let addedCount = 0;

    for (const file of arr) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const info = await inspectPdf(bytes, file.name);
        const id = `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const now = new Date().toISOString();
        await savePrivatePdfBytes(id, bytes, currentUserId);

        const meta: PdfMasterDocMeta = {
          id,
          name: file.name.toLowerCase().endsWith('.pdf') ? file.name : `${file.name}.pdf`,
          size: bytes.byteLength,
          pageCount: info.pageCount,
          folderId,
          isFavorite: false,
          isEditedCopy: false,
          parentId: null,
          createdAt: now,
          updatedAt: now,
          lastOpenedAt: now,
        };
        currentDocs = [meta, ...currentDocs];
        lastAddedId = id;
        lastAddedBytes = bytes;
        addedCount++;
      } catch (err: any) {
        notify('error', err?.message || `Could not open "${file.name}".`);
      }
    }

    setUploading(false);
    if (addedCount > 0) {
      persistLibrary(currentDocs, folders);
      if (lastAddedId && lastAddedBytes) {
        setActiveDocId(lastAddedId);
        setActiveBytes(lastAddedBytes);
      }
      notify('success', `Uploaded ${addedCount} PDF ${addedCount === 1 ? 'file' : 'files'} to your private library.`);
      onLog?.(`PDF Master: Uploaded ${addedCount} PDF document(s) locally.`, 'SUCCESS');
    }
  };

  const handleOpenDocument = async (docId: string, targetTool?: PdfMasterToolId) => {
    const bytes = await loadPrivatePdfBytes(docId, currentUserId);
    if (!bytes) {
      notify(
        'error',
        'This document metadata synced from your account, but its local PDF bytes are stored only on the browser where it was uploaded. Re-upload the file to edit it here.'
      );
      return;
    }
    const now = new Date().toISOString();
    const updated = documents.map((d) => (d.id === docId ? { ...d, lastOpenedAt: now } : d));
    persistLibrary(updated, folders);
    setActiveDocId(docId);
    setActiveBytes(bytes);
    if (targetTool) setActiveTool(targetTool);
  };

  const handleSaveEditedCopy = async (
    newBytes: Uint8Array,
    suggestedName: string,
    actionLabel: string
  ) => {
    const info = await inspectPdf(newBytes, suggestedName);
    const id = `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const now = new Date().toISOString();
    await savePrivatePdfBytes(id, newBytes, currentUserId);

    const parentDoc = documents.find((d) => d.id === activeDocId);
    const meta: PdfMasterDocMeta = {
      id,
      name: suggestedName.toLowerCase().endsWith('.pdf') ? suggestedName : `${suggestedName}.pdf`,
      size: newBytes.byteLength,
      pageCount: info.pageCount,
      folderId: parentDoc?.folderId ?? null,
      isFavorite: false,
      isEditedCopy: true,
      parentId: activeDocId,
      lastAction: actionLabel,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
    };

    const nextDocs = [meta, ...documents];
    persistLibrary(nextDocs, folders);
    setActiveDocId(id);
    setActiveBytes(newBytes);
    notify('success', `Saved "${meta.name}" (${actionLabel}) to your library. Original preserved.`);
    onLog?.(`PDF Master: Saved edited copy "${meta.name}" (${actionLabel}).`, 'SUCCESS');
  };

  const handleDownloadDocument = async (docId: string) => {
    const meta = documents.find((d) => d.id === docId);
    const bytes = await loadPrivatePdfBytes(docId, currentUserId);
    if (!meta || !bytes) {
      notify('error', 'Local PDF file bytes not found on this device.');
      return;
    }
    triggerBlobDownload(bytes, meta.name);
  };

  const handleDeleteDocument = async (docId: string) => {
    await deletePrivatePdfBytes(docId, currentUserId);
    const nextDocs = documents.filter((d) => d.id !== docId);
    persistLibrary(nextDocs, folders);
    if (activeDocId === docId) {
      setActiveDocId(null);
      setActiveBytes(null);
    }
    notify('info', 'Document permanently deleted from your private library.');
  };

  const activeDoc = documents.find((d) => d.id === activeDocId) || null;
  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeTool)?.label || 'Dashboard';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-3">
      <div
        className={`w-full h-full sm:rounded-2xl border overflow-hidden flex flex-col shadow-2xl transition-colors ${
          isDark
            ? 'bg-slate-950 border-slate-800 text-slate-100'
            : 'bg-slate-50 border-slate-200 text-slate-900'
        }`}
      >
        {/* Top Workspace Bar */}
        <header
          className={`h-14 px-4 border-b flex items-center justify-between gap-4 shrink-0 ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              className={`lg:hidden p-1.5 rounded-lg cursor-pointer ${
                isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
              }`}
              aria-label="Toggle navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
              <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center">
                <FileText className="w-4 h-4" />
              </div>
              <span className="text-sm font-bold tracking-tight">ISHAI PDF Master</span>
            </div>
            <span className={`hidden sm:inline text-xs ${isDark ? 'text-slate-600' : 'text-slate-300'}`}>/</span>
            <span className={`hidden sm:inline text-xs font-medium truncate ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
              {activeNavLabel}
            </span>
          </div>

          {/* Active Document Selector + Actions */}
          <div className="flex items-center gap-2 shrink-0">
            {documents.length > 0 && (
              <select
                value={activeDocId || ''}
                onChange={(e) => {
                  if (e.target.value) handleOpenDocument(e.target.value);
                }}
                aria-label="Active PDF document"
                className={`hidden md:block max-w-[200px] px-2.5 py-1.5 rounded-lg border text-xs outline-none truncate ${
                  isDark
                    ? 'bg-slate-950 border-slate-700 text-slate-200'
                    : 'bg-slate-50 border-slate-300 text-slate-800'
                }`}
              >
                <option value="" disabled>
                  Select active PDF...
                </option>
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.pageCount}p)
                  </option>
                ))}
              </select>
            )}

            <input
              ref={globalFileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) {
                  handleUploadFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => globalFileInputRef.current?.click()}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? 'Loading...' : 'Upload PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => persistLibrary(documents, folders, isDark ? 'light' : 'dark')}
              title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className={`p-2 rounded-lg border cursor-pointer ${
                isDark
                  ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onClose}
              title="Close PDF Master"
              className={`p-2 rounded-lg border cursor-pointer ${
                isDark
                  ? 'border-slate-700 text-slate-300 hover:bg-rose-500/20 hover:text-rose-400'
                  : 'border-slate-200 text-slate-600 hover:bg-rose-50 hover:text-rose-600'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Body: Left Sidebar + Main Workspace */}
        <div className="flex-1 flex min-h-0 relative overflow-hidden">
          {/* Left Navigation Sidebar */}
          <aside
            className={`${
              mobileNavOpen ? 'fixed inset-y-14 left-0 z-40 shadow-2xl' : 'hidden'
            } lg:static lg:flex w-60 shrink-0 flex-col border-r overflow-y-auto ${
              isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <div className="p-3 space-y-5 flex-1">
              <div>
                <div className={`px-2.5 mb-1.5 text-[11px] font-semibold ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                  Workspace
                </div>
                <nav className="space-y-0.5">
                  {NAV_ITEMS.filter((i) => i.group === 'workspace').map((item) => {
                    const Icon = item.icon;
                    const active = activeTool === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTool(item.id);
                          setMobileNavOpen(false);
                        }}
                        className={`w-full px-2.5 py-2 rounded-lg text-xs font-medium flex items-center gap-2.5 transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-blue-600 text-white'
                            : isDark
                              ? 'text-slate-300 hover:bg-slate-800'
                              : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div>
                <div className={`px-2.5 mb-1.5 text-[11px] font-semibold ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                  PDF Tools
                </div>
                <nav className="space-y-0.5">
                  {NAV_ITEMS.filter((i) => i.group === 'tools').map((item) => {
                    const Icon = item.icon;
                    const active = activeTool === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTool(item.id);
                          setMobileNavOpen(false);
                        }}
                        className={`w-full px-2.5 py-2 rounded-lg text-xs font-medium flex items-center gap-2.5 transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-blue-600 text-white'
                            : isDark
                              ? 'text-slate-300 hover:bg-slate-800'
                              : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>
            </div>

            {/* Private Account Footer */}
            <div className={`p-3 border-t text-[11px] flex items-center gap-2 ${isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
              <Lock className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="truncate">
                {userEmail ? `Private: ${userEmail}` : 'Private Local Session'}
              </span>
            </div>
          </aside>

          {/* Main Workspace Canvas */}
          <main className="flex-1 min-w-0 overflow-y-auto relative">
            {activeTool === 'dashboard' && (
              <PdfDashboardView
                isDark={isDark}
                documents={documents}
                folders={folders}
                activeDocId={activeDocId}
                onUploadFiles={handleUploadFiles}
                onOpenDocument={handleOpenDocument}
                onSelectTool={(t) => setActiveTool(t)}
                onToggleFavorite={(id) => {
                  const next = documents.map((d) =>
                    d.id === id ? { ...d, isFavorite: !d.isFavorite } : d
                  );
                  persistLibrary(next, folders);
                }}
                onRenameDocument={(id, newName) => {
                  const clean = newName.toLowerCase().endsWith('.pdf') ? newName : `${newName}.pdf`;
                  const next = documents.map((d) =>
                    d.id === id ? { ...d, name: clean, updatedAt: new Date().toISOString() } : d
                  );
                  persistLibrary(next, folders);
                  notify('success', `Renamed document to "${clean}".`);
                }}
                onDeleteDocument={handleDeleteDocument}
                onMoveToFolder={(docId, folderId) => {
                  const next = documents.map((d) => (d.id === docId ? { ...d, folderId } : d));
                  persistLibrary(next, folders);
                  notify('info', 'Document folder updated.');
                }}
                onDownloadDocument={handleDownloadDocument}
                onCreateFolder={(name) => {
                  const folder: PdfMasterFolder = {
                    id: `fld_${Date.now()}`,
                    name,
                    createdAt: new Date().toISOString(),
                  };
                  persistLibrary(documents, [...folders, folder]);
                  notify('success', `Created folder "${name}".`);
                }}
                onDeleteFolder={(folderId) => {
                  const nextFolders = folders.filter((f) => f.id !== folderId);
                  const nextDocs = documents.map((d) =>
                    d.folderId === folderId ? { ...d, folderId: null } : d
                  );
                  persistLibrary(nextDocs, nextFolders);
                  notify('info', 'Folder deleted (documents kept in library).');
                }}
              />
            )}

            {activeTool === 'reader' && (
              <PdfReaderView
                isDark={isDark}
                docName={activeDoc?.name || 'document.pdf'}
                pdfBytes={activeBytes}
                onRequestUpload={() => globalFileInputRef.current?.click()}
              />
            )}

            {(activeTool === 'merge' || activeTool === 'split' || activeTool === 'compress') && (
              <PdfMergeSplitCompressView
                isDark={isDark}
                mode={activeTool}
                docName={activeDoc?.name || 'document.pdf'}
                pageCount={activeDoc?.pageCount || 0}
                pdfBytes={activeBytes}
                libraryDocs={documents}
                userId={currentUserId}
                onSaveEditedCopy={handleSaveEditedCopy}
                onRequestUpload={() => globalFileInputRef.current?.click()}
                onNotify={notify}
              />
            )}

            {(activeTool === 'rotate' || activeTool === 'organize') && (
              <PdfOrganizeAndRotateView
                isDark={isDark}
                mode={activeTool}
                docId={activeDocId}
                docName={activeDoc?.name || 'document.pdf'}
                pdfBytes={activeBytes}
                onSaveEditedCopy={handleSaveEditedCopy}
                onRequestUpload={() => globalFileInputRef.current?.click()}
                onNotify={notify}
              />
            )}

            {(activeTool === 'sign' || activeTool === 'annotate') && (
              <PdfSignAndAnnotateView
                isDark={isDark}
                mode={activeTool}
                docName={activeDoc?.name || 'document.pdf'}
                pdfBytes={activeBytes}
                onSaveEditedCopy={handleSaveEditedCopy}
                onRequestUpload={() => globalFileInputRef.current?.click()}
                onNotify={notify}
              />
            )}

            {(activeTool === 'convert' || activeTool === 'extract') && (
              <PdfConvertAndExtractView
                isDark={isDark}
                mode={activeTool}
                docName={activeDoc?.name || 'document.pdf'}
                pageCount={activeDoc?.pageCount || 0}
                pdfBytes={activeBytes}
                onSaveEditedCopy={handleSaveEditedCopy}
                onRequestUpload={() => globalFileInputRef.current?.click()}
                onNotify={notify}
              />
            )}
          </main>
        </div>

        {/* Toast Notification */}
        {toast && (
          <div className="fixed bottom-5 right-5 z-[120] max-w-md">
            <div
              className={`px-4 py-3 rounded-xl border shadow-xl flex items-start gap-2.5 text-xs ${
                toast.type === 'success'
                  ? 'bg-emerald-950/95 border-emerald-500/40 text-emerald-100'
                  : toast.type === 'error'
                    ? 'bg-rose-950/95 border-rose-500/40 text-rose-100'
                    : 'bg-slate-900/95 border-slate-700 text-slate-100'
              }`}
            >
              {toast.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : toast.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              ) : (
                <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed">{toast.message}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="ml-2 opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
