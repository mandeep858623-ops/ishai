import React, { useState, useRef } from 'react';
import {
  Upload,
  Search,
  Star,
  FolderPlus,
  Folder,
  FileText,
  Trash2,
  Edit3,
  Eye,
  Combine,
  Scissors,
  Minimize2,
  RotateCw,
  PenTool,
  Highlighter,
  RefreshCw,
  FileSearch,
  LayoutGrid,
  Download,
  Check,
  X,
  FolderInput,
  Clock,
  Sparkles,
} from 'lucide-react';
import { PdfMasterDocMeta, PdfMasterFolder } from '../../services/pdfMasterStorage';
import { formatFileSize } from '../../services/pdfMasterEngine';

export type PdfMasterToolId =
  | 'dashboard'
  | 'reader'
  | 'merge'
  | 'split'
  | 'compress'
  | 'rotate'
  | 'sign'
  | 'annotate'
  | 'convert'
  | 'extract'
  | 'organize';

interface PdfDashboardViewProps {
  isDark: boolean;
  documents: PdfMasterDocMeta[];
  folders: PdfMasterFolder[];
  activeDocId: string | null;
  onUploadFiles: (files: FileList | File[], folderId?: string | null) => Promise<void>;
  onOpenDocument: (docId: string, tool?: PdfMasterToolId) => void;
  onSelectTool: (tool: PdfMasterToolId) => void;
  onToggleFavorite: (docId: string) => void;
  onRenameDocument: (docId: string, newName: string) => void;
  onDeleteDocument: (docId: string) => void;
  onMoveToFolder: (docId: string, folderId: string | null) => void;
  onDownloadDocument: (docId: string) => void;
  onCreateFolder: (name: string) => void;
  onDeleteFolder: (folderId: string) => void;
}

const TOOL_CARDS: Array<{
  id: PdfMasterToolId;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}> = [
  { id: 'merge', label: 'Merge PDF', desc: 'Combine multiple PDFs in custom order', icon: Combine, accent: 'text-indigo-500' },
  { id: 'split', label: 'Split PDF', desc: 'Extract pages, ranges, or split every N pages', icon: Scissors, accent: 'text-rose-500' },
  { id: 'compress', label: 'Compress PDF', desc: 'Reduce file size with verified byte savings', icon: Minimize2, accent: 'text-emerald-500' },
  { id: 'rotate', label: 'Rotate PDF', desc: 'Rotate individual, selected, or all pages', icon: RotateCw, accent: 'text-amber-500' },
  { id: 'sign', label: 'Sign PDF', desc: 'Draw, type, or upload personal signatures', icon: PenTool, accent: 'text-blue-500' },
  { id: 'annotate', label: 'Annotate PDF', desc: 'Highlight, draw, comments, shapes & arrows', icon: Highlighter, accent: 'text-violet-500' },
  { id: 'convert', label: 'Convert PDF', desc: 'TXT, PNG/JPG, DOCX, HTML, Markdown & Images', icon: RefreshCw, accent: 'text-cyan-500' },
  { id: 'extract', label: 'Extract & OCR', desc: 'Extract searchable text or run browser OCR', icon: FileSearch, accent: 'text-teal-500' },
  { id: 'organize', label: 'Organize Pages', desc: 'Drag-reorder, delete, duplicate & insert pages', icon: LayoutGrid, accent: 'text-orange-500' },
];

export const PdfDashboardView: React.FC<PdfDashboardViewProps> = ({
  isDark,
  documents,
  folders,
  activeDocId,
  onUploadFiles,
  onOpenDocument,
  onSelectTool,
  onToggleFavorite,
  onRenameDocument,
  onDeleteDocument,
  onMoveToFolder,
  onDownloadDocument,
  onCreateFolder,
  onDeleteFolder,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'recent' | 'edited' | 'favorites'>('all');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [showNewFolderInput, setShowNewFolderInput] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [movingDocId, setMovingDocId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const surface = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const subSurface = isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-slate-50 border-slate-200';
  const textPrimary = isDark ? 'text-slate-100' : 'text-slate-900';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';

  const filteredDocs = documents
    .filter((doc) => {
      if (selectedFolderId && doc.folderId !== selectedFolderId) return false;
      if (activeFilter === 'favorites' && !doc.isFavorite) return false;
      if (activeFilter === 'edited' && !doc.isEditedCopy) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        if (!doc.name.toLowerCase().includes(q) && !(doc.lastAction || '').toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => {
      if (activeFilter === 'edited') {
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      }
      return new Date(b.lastOpenedAt || b.updatedAt).getTime() - new Date(a.lastOpenedAt || a.updatedAt).getTime();
    });

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await onUploadFiles(e.dataTransfer.files, selectedFolderId);
    }
  };

  const handleCreateFolderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFolderName.trim();
    if (!clean) return;
    onCreateFolder(clean);
    setNewFolderName('');
    setShowNewFolderInput(false);
  };

  const startRename = (doc: PdfMasterDocMeta) => {
    setRenamingId(doc.id);
    setRenameValue(doc.name);
  };

  const commitRename = () => {
    if (renamingId && renameValue.trim()) {
      onRenameDocument(renamingId, renameValue.trim());
    }
    setRenamingId(null);
    setRenameValue('');
  };

  const totalBytes = documents.reduce((acc, d) => acc + (d.size || 0), 0);
  const totalPages = documents.reduce((acc, d) => acc + (d.pageCount || 0), 0);
  const editedCount = documents.filter((d) => d.isEditedCopy).length;
  const favCount = documents.filter((d) => d.isFavorite).length;

  return (
    <div className="p-5 sm:p-6 max-w-6xl mx-auto space-y-6">
      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`rounded-xl border-2 border-dashed transition-colors p-6 sm:p-8 text-center ${
          isDragging
            ? 'border-blue-500 bg-blue-500/10'
            : isDark
              ? 'border-slate-700 bg-slate-900/70 hover:border-slate-600'
              : 'border-slate-300 bg-white hover:border-slate-400'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onUploadFiles(e.target.files, selectedFolderId);
              e.target.value = '';
            }
          }}
        />
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 max-w-3xl mx-auto">
          <div className="flex items-center gap-4 text-left">
            <div
              className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                isDark ? 'bg-blue-500/15 text-blue-400' : 'bg-blue-50 text-blue-600'
              }`}
            >
              <Upload className="w-6 h-6" />
            </div>
            <div>
              <h2 className={`text-base sm:text-lg font-semibold ${textPrimary}`}>
                Drop PDF files here to start working
              </h2>
              <p className={`text-xs sm:text-sm mt-0.5 ${textMuted}`}>
                Processed locally in your browser · Private to your account · Multi-file upload supported
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Browse PDF Files
          </button>
        </div>
      </div>

      {/* Quick Summary Strip */}
      <div className={`grid grid-cols-2 sm:grid-cols-4 divide-x rounded-xl border ${surface} ${isDark ? 'divide-slate-800' : 'divide-slate-200'}`}>
        <div className="p-4">
          <p className={`text-xs ${textMuted}`}>Library Documents</p>
          <p className={`text-xl font-semibold mt-1 tabular-nums ${textPrimary}`}>{documents.length}</p>
        </div>
        <div className="p-4">
          <p className={`text-xs ${textMuted}`}>Total Pages</p>
          <p className={`text-xl font-semibold mt-1 tabular-nums ${textPrimary}`}>{totalPages}</p>
        </div>
        <div className="p-4">
          <p className={`text-xs ${textMuted}`}>Edited Copies</p>
          <p className={`text-xl font-semibold mt-1 tabular-nums ${textPrimary}`}>{editedCount}</p>
        </div>
        <div className="p-4">
          <p className={`text-xs ${textMuted}`}>Local Storage Used</p>
          <p className={`text-xl font-semibold mt-1 tabular-nums ${textPrimary}`}>{formatFileSize(totalBytes)}</p>
        </div>
      </div>

      {/* Tool Cards Grid */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h3 className={`text-sm font-semibold ${textPrimary}`}>PDF Workspace Tools</h3>
          <span className={`text-xs ${textMuted}`}>All operations run locally in-browser</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {TOOL_CARDS.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onSelectTool(tool.id)}
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer flex items-start gap-3.5 ${
                  isDark
                    ? 'bg-slate-900 border-slate-800 hover:border-slate-600 hover:bg-slate-800/80'
                    : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    isDark ? 'bg-slate-800' : 'bg-slate-100'
                  }`}
                >
                  <Icon className={`w-4.5 h-4.5 ${tool.accent}`} />
                </div>
                <div className="min-w-0">
                  <div className={`text-sm font-semibold ${textPrimary}`}>{tool.label}</div>
                  <div className={`text-xs mt-0.5 leading-relaxed ${textMuted}`}>{tool.desc}</div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Private Document Library */}
      <section className={`rounded-xl border ${surface}`}>
        <div className={`p-4 border-b flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          {/* Filter Tabs */}
          <div className={`flex items-center gap-1 p-1 rounded-lg self-start ${isDark ? 'bg-slate-950' : 'bg-slate-100'}`}>
            {(
              [
                { id: 'all', label: `All (${documents.length})` },
                { id: 'recent', label: 'Recent' },
                { id: 'edited', label: `Edited (${editedCount})` },
                { id: 'favorites', label: `Favourites (${favCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  activeFilter === tab.id
                    ? isDark
                      ? 'bg-slate-800 text-white'
                      : 'bg-white text-slate-900 shadow-sm'
                    : isDark
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Search & New Folder */}
          <div className="flex items-center gap-2 flex-1 lg:max-w-md">
            <div className="relative flex-1">
              <Search className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${textMuted}`} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search your private PDFs..."
                className={`w-full pl-9 pr-3 py-2 rounded-lg text-xs border outline-none transition-colors ${
                  isDark
                    ? 'bg-slate-950 border-slate-800 text-slate-100 placeholder:text-slate-500 focus:border-blue-500'
                    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-blue-500'
                }`}
              />
            </div>
            <button
              type="button"
              onClick={() => setShowNewFolderInput((v) => !v)}
              className={`px-3 py-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                isDark
                  ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>New Folder</span>
            </button>
          </div>
        </div>

        {/* Folder Bar */}
        {(folders.length > 0 || showNewFolderInput) && (
          <div className={`px-4 py-2.5 border-b flex flex-wrap items-center gap-2 ${subSurface}`}>
            <button
              type="button"
              onClick={() => setSelectedFolderId(null)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                selectedFolderId === null
                  ? 'bg-blue-600 text-white'
                  : isDark
                    ? 'text-slate-300 hover:bg-slate-800'
                    : 'text-slate-700 hover:bg-slate-200'
              }`}
            >
              All Folders
            </button>
            {folders.map((folder) => (
              <div key={folder.id} className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedFolderId(folder.id)}
                  className={`px-2.5 py-1 rounded-l-md text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                    selectedFolderId === folder.id
                      ? 'bg-blue-600 text-white'
                      : isDark
                        ? 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Folder className="w-3 h-3" />
                  <span>{folder.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedFolderId === folder.id) setSelectedFolderId(null);
                    onDeleteFolder(folder.id);
                  }}
                  title="Delete folder (keeps documents)"
                  className={`px-1.5 py-1 rounded-r-md text-xs cursor-pointer ${
                    isDark
                      ? 'bg-slate-800 text-slate-400 hover:text-rose-400'
                      : 'bg-white border border-l-0 border-slate-200 text-slate-400 hover:text-rose-600'
                  }`}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}

            {showNewFolderInput && (
              <form onSubmit={handleCreateFolderSubmit} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Folder name..."
                  autoFocus
                  className={`px-2.5 py-1 rounded-md text-xs border outline-none ${
                    isDark
                      ? 'bg-slate-900 border-slate-700 text-white'
                      : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
                <button
                  type="submit"
                  className="px-2.5 py-1 rounded-md bg-blue-600 text-white text-xs font-medium cursor-pointer"
                >
                  Create
                </button>
              </form>
            )}
          </div>
        )}

        {/* Document List */}
        {filteredDocs.length === 0 ? (
          <div className="p-10 text-center">
            <FileText className={`w-10 h-10 mx-auto mb-3 opacity-40 ${textMuted}`} />
            <p className={`text-sm font-medium ${textPrimary}`}>
              {documents.length === 0 ? 'Your private PDF library is empty' : 'No documents match your filter'}
            </p>
            <p className={`text-xs mt-1 ${textMuted}`}>
              {documents.length === 0
                ? 'Upload one or more PDF files above to read, edit, merge, sign, or convert them.'
                : 'Try clearing your search query or switching folders.'}
            </p>
          </div>
        ) : (
          <div className={`divide-y ${isDark ? 'divide-slate-800' : 'divide-slate-200'}`}>
            {filteredDocs.map((doc) => {
              const folderName = folders.find((f) => f.id === doc.folderId)?.name;
              const isSelected = doc.id === activeDocId;
              return (
                <div
                  key={doc.id}
                  className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    isSelected
                      ? isDark
                        ? 'bg-blue-500/10'
                        : 'bg-blue-50/70'
                      : isDark
                        ? 'hover:bg-slate-800/50'
                        : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(doc.id)}
                      title={doc.isFavorite ? 'Remove from favourites' : 'Add to favourites'}
                      className="mt-0.5 sm:mt-0 cursor-pointer shrink-0"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          doc.isFavorite ? 'fill-amber-400 text-amber-400' : textMuted
                        }`}
                      />
                    </button>
                    <div
                      className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                        isDark ? 'bg-rose-500/15 text-rose-400' : 'bg-rose-50 text-rose-600'
                      }`}
                    >
                      <FileText className="w-4.5 h-4.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      {renamingId === doc.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={renameValue}
                            onChange={(e) => setRenameValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitRename();
                              if (e.key === 'Escape') setRenamingId(null);
                            }}
                            autoFocus
                            className={`px-2 py-1 text-xs rounded border outline-none flex-1 max-w-xs ${
                              isDark
                                ? 'bg-slate-950 border-slate-700 text-white'
                                : 'bg-white border-slate-300 text-slate-900'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={commitRename}
                            className="p-1 text-emerald-500 hover:opacity-80 cursor-pointer"
                            title="Save name"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingId(null)}
                            className="p-1 text-slate-400 hover:opacity-80 cursor-pointer"
                            title="Cancel"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenDocument(doc.id, 'reader')}
                          className={`text-sm font-medium truncate block max-w-full text-left hover:underline cursor-pointer ${textPrimary}`}
                        >
                          {doc.name}
                        </button>
                      )}
                      <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs mt-0.5 tabular-nums ${textMuted}`}>
                        <span>{formatFileSize(doc.size)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{doc.pageCount} {doc.pageCount === 1 ? 'page' : 'pages'}</span>
                        {doc.isEditedCopy && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-blue-500 inline-flex items-center gap-1">
                              <Sparkles className="w-3 h-3" />
                              {doc.lastAction || 'Edited copy'}
                            </span>
                          </>
                        )}
                        {folderName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{folderName}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {new Date(doc.updatedAt).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Row Actions */}
                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenDocument(doc.id, 'reader')}
                      className="px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Open</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenDocument(doc.id, 'annotate')}
                      className={`px-2 py-1.5 rounded-md text-xs font-medium border cursor-pointer ${
                        isDark
                          ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => onDownloadDocument(doc.id)}
                      title="Download PDF"
                      className={`p-1.5 rounded-md border cursor-pointer ${
                        isDark
                          ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => startRename(doc)}
                      title="Rename"
                      className={`p-1.5 rounded-md border cursor-pointer ${
                        isDark
                          ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {folders.length > 0 && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setMovingDocId(movingDocId === doc.id ? null : doc.id)}
                          title="Move to folder"
                          className={`p-1.5 rounded-md border cursor-pointer ${
                            isDark
                              ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <FolderInput className="w-3.5 h-3.5" />
                        </button>
                        {movingDocId === doc.id && (
                          <div
                            className={`absolute right-0 mt-1 w-40 rounded-lg border shadow-lg z-20 py-1 ${
                              isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onMoveToFolder(doc.id, null);
                                setMovingDocId(null);
                              }}
                              className={`w-full text-left px-3 py-1.5 text-xs cursor-pointer ${
                                isDark ? 'text-slate-200 hover:bg-slate-800' : 'text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              No Folder
                            </button>
                            {folders.map((f) => (
                              <button
                                key={f.id}
                                type="button"
                                onClick={() => {
                                  onMoveToFolder(doc.id, f.id);
                                  setMovingDocId(null);
                                }}
                                className={`w-full text-left px-3 py-1.5 text-xs cursor-pointer truncate ${
                                  isDark ? 'text-slate-200 hover:bg-slate-800' : 'text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                {f.name}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    {confirmDeleteId === doc.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteDocument(doc.id);
                            setConfirmDeleteId(null);
                          }}
                          className="px-2 py-1 rounded bg-rose-600 text-white text-xs font-medium cursor-pointer"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className={`px-2 py-1 rounded text-xs cursor-pointer ${
                            isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(doc.id)}
                        title="Delete document"
                        className={`p-1.5 rounded-md border cursor-pointer ${
                          isDark
                            ? 'border-slate-700 text-slate-400 hover:text-rose-400 hover:border-rose-500/40'
                            : 'border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-300'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
