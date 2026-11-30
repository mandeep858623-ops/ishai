import React, { useEffect, useRef, useState } from 'react';
import {
  QrCode,
  ScanLine,
  FileSpreadsheet,
  Search,
  Star,
  FolderPlus,
  Folder,
  Download,
  Edit3,
  Trash2,
  FolderInput,
  Check,
  X,
  Plus,
  Clock,
  Tag,
  Sparkles,
} from 'lucide-react';
import {
  QR_TEMPLATES,
  QrTemplatePreset,
  renderQrToSvgString,
} from '../../services/qrStudioEngine';
import {
  QrDownloadHistoryItem,
  QrFolder,
  SavedQrItem,
} from '../../services/qrStudioStorage';

export type QrStudioTab = 'dashboard' | 'generator' | 'scanner' | 'bulk';

interface QrDashboardViewProps {
  isDark: boolean;
  items: SavedQrItem[];
  folders: QrFolder[];
  downloads: QrDownloadHistoryItem[];
  onNavigate: (tab: QrStudioTab) => void;
  onApplyTemplate: (template: QrTemplatePreset) => void;
  onOpenSavedItem: (item: SavedQrItem) => void;
  onToggleFavorite: (id: string) => void;
  onUpdateItemMeta: (id: string, patch: { name?: string; description?: string; tags?: string[] }) => void;
  onMoveToFolder: (id: string, folderId: string | null) => void;
  onDeleteItem: (id: string) => void;
  onRedownloadItem: (item: SavedQrItem, format: 'png' | 'svg') => void;
  onCreateFolder: (name: string) => void;
  onDeleteFolder: (folderId: string) => void;
}

const QrMiniThumbnail: React.FC<{ item: SavedQrItem }> = ({ item }) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const svg = renderQrToSvgString(item.payload, {
        ...item.customization,
        size: 160,
      }, { exportSize: 160, includeCaption: false });
      if (containerRef.current) {
        containerRef.current.innerHTML = svg;
        const svgEl = containerRef.current.querySelector('svg');
        if (svgEl) {
          svgEl.setAttribute('width', '100%');
          svgEl.setAttribute('height', '100%');
        }
      }
    } catch {
      // ignore invalid
    }
  }, [item.payload, item.customization]);

  return (
    <div
      ref={containerRef}
      className="w-20 h-20 rounded-lg overflow-hidden border border-slate-500/20 bg-white shrink-0 flex items-center justify-center p-1"
    />
  );
};

export const QrDashboardView: React.FC<QrDashboardViewProps> = ({
  isDark,
  items,
  folders,
  downloads,
  onNavigate,
  onApplyTemplate,
  onOpenSavedItem,
  onToggleFavorite,
  onUpdateItemMeta,
  onMoveToFolder,
  onDeleteItem,
  onRedownloadItem,
  onCreateFolder,
  onDeleteFolder,
}) => {
  const [viewFilter, setViewFilter] = useState<'all' | 'recent' | 'favorites' | 'downloads'>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [showFolderInput, setShowFolderInput] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editTags, setEditTags] = useState('');
  const [movingId, setMovingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const surface = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const subSurface = isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-slate-50 border-slate-200';
  const textPrimary = isDark ? 'text-slate-100' : 'text-slate-900';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';

  const filteredItems = items
    .filter((it) => {
      if (selectedFolderId && it.folderId !== selectedFolderId) return false;
      if (viewFilter === 'favorites' && !it.isFavorite) return false;
      if (typeFilter !== 'all' && it.contentType !== typeFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hit =
          it.name.toLowerCase().includes(q) ||
          it.payload.toLowerCase().includes(q) ||
          it.description.toLowerCase().includes(q) ||
          it.tags.some((t) => t.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    })
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  const startEdit = (item: SavedQrItem) => {
    setEditingId(item.id);
    setEditName(item.name);
    setEditDesc(item.description);
    setEditTags(item.tags.join(', '));
  };

  const commitEdit = () => {
    if (!editingId || !editName.trim()) return;
    onUpdateItemMeta(editingId, {
      name: editName.trim(),
      description: editDesc.trim(),
      tags: editTags
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10),
    });
    setEditingId(null);
  };

  const favCount = items.filter((i) => i.isFavorite).length;

  return (
    <div className="p-5 sm:p-6 max-w-6xl mx-auto space-y-6">
      {/* Primary Action Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('generator')}
          className={`text-left p-5 rounded-xl border transition-colors cursor-pointer flex items-start gap-4 ${
            isDark
              ? 'bg-slate-900 border-slate-800 hover:border-blue-500'
              : 'bg-white border-slate-200 hover:border-blue-500'
          }`}
        >
          <div className="w-11 h-11 rounded-xl bg-blue-600/15 text-blue-500 flex items-center justify-center shrink-0">
            <QrCode className="w-5 h-5" />
          </div>
          <div>
            <div className={`text-sm font-semibold ${textPrimary}`}>Create QR Code</div>
            <p className={`text-xs mt-1 leading-relaxed ${textMuted}`}>
              12 QR formats, gradients, custom eyes, centre logo, and readability verification.
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('scanner')}
          className={`text-left p-5 rounded-xl border transition-colors cursor-pointer flex items-start gap-4 ${
            isDark
              ? 'bg-slate-900 border-slate-800 hover:border-emerald-500'
              : 'bg-white border-slate-200 hover:border-emerald-500'
          }`}
        >
          <div className="w-11 h-11 rounded-xl bg-emerald-600/15 text-emerald-500 flex items-center justify-center shrink-0">
            <ScanLine className="w-5 h-5" />
          </div>
          <div>
            <div className={`text-sm font-semibold ${textPrimary}`}>Scan QR Code</div>
            <p className={`text-xs mt-1 leading-relaxed ${textMuted}`}>
              Live rear/front camera scanner with torch control or scan any uploaded QR image.
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('bulk')}
          className={`text-left p-5 rounded-xl border transition-colors cursor-pointer flex items-start gap-4 ${
            isDark
              ? 'bg-slate-900 border-slate-800 hover:border-violet-500'
              : 'bg-white border-slate-200 hover:border-violet-500'
          }`}
        >
          <div className="w-11 h-11 rounded-xl bg-violet-600/15 text-violet-500 flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div>
            <div className={`text-sm font-semibold ${textPrimary}`}>Bulk CSV Generator</div>
            <p className={`text-xs mt-1 leading-relaxed ${textMuted}`}>
              Preview and batch-generate QR codes from CSV spreadsheets into a single ZIP.
            </p>
          </div>
        </button>
      </div>

      {/* Ready-Made QR Templates */}
      <section className={`rounded-xl border p-5 ${surface}`}>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className={`text-sm font-semibold flex items-center gap-2 ${textPrimary}`}>
              <Sparkles className="w-4 h-4 text-blue-500" />
              Ready-Made QR Templates
            </h3>
            <p className={`text-xs mt-0.5 ${textMuted}`}>
              Click any template to open the studio pre-configured with its styling and format.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {QR_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => onApplyTemplate(tpl)}
              className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                isDark
                  ? 'bg-slate-950 border-slate-800 hover:border-blue-500'
                  : 'bg-slate-50 border-slate-200 hover:border-blue-500'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-xs font-semibold ${textPrimary}`}>{tpl.name}</span>
                  <span
                    className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/20"
                    style={{
                      background: tpl.customization.fgGradientEnabled
                        ? `linear-gradient(135deg, ${tpl.customization.fgColor}, ${tpl.customization.fgGradientColor})`
                        : tpl.customization.fgColor,
                    }}
                  />
                </div>
                <div className={`text-[11px] mt-1 leading-relaxed ${textMuted}`}>{tpl.description}</div>
              </div>
              <div className={`text-[11px] font-medium text-blue-500`}>{tpl.category} · Use Template</div>
            </button>
          ))}
        </div>
      </section>

      {/* Personal Private QR Library */}
      <section className={`rounded-xl border ${surface}`}>
        <div
          className={`p-4 border-b flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
            isDark ? 'border-slate-800' : 'border-slate-200'
          }`}
        >
          {/* Filter Tabs */}
          <div className={`flex flex-wrap items-center gap-1 p-1 rounded-lg self-start ${isDark ? 'bg-slate-950' : 'bg-slate-100'}`}>
            {(
              [
                { id: 'all', label: `My QR Codes (${items.length})` },
                { id: 'recent', label: 'Recent' },
                { id: 'favorites', label: `Favourites (${favCount})` },
                { id: 'downloads', label: `Download History (${downloads.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  viewFilter === tab.id
                    ? isDark
                      ? 'bg-slate-800 text-white'
                      : 'bg-white text-slate-900 shadow-sm'
                    : textMuted
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {viewFilter !== 'downloads' && (
            <div className="flex flex-wrap items-center gap-2 flex-1 lg:max-w-lg">
              <div className="relative flex-1 min-w-[160px]">
                <Search className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 ${textMuted}`} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search saved QR codes or tags..."
                  className={`w-full pl-8 pr-3 py-1.5 rounded-lg border text-xs outline-none ${
                    isDark
                      ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-500'
                      : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400'
                  }`}
                />
              </div>

              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className={`px-2.5 py-1.5 rounded-lg border text-xs outline-none ${
                  isDark ? 'bg-slate-950 border-slate-800 text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <option value="all">All Types</option>
                <option value="url">URL</option>
                <option value="wifi">Wi-Fi</option>
                <option value="vcard">vCard</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="email">Email</option>
                <option value="phone">Phone</option>
                <option value="sms">SMS</option>
                <option value="location">Location</option>
                <option value="calendar">Calendar</option>
                <option value="social">Social</option>
                <option value="pdf">PDF Link</option>
                <option value="text">Text</option>
              </select>

              <button
                type="button"
                onClick={() => setShowFolderInput((v) => !v)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>Folder</span>
              </button>
            </div>
          )}
        </div>

        {/* Folders Strip */}
        {viewFilter !== 'downloads' && (folders.length > 0 || showFolderInput) && (
          <div className={`px-4 py-2.5 border-b flex flex-wrap items-center gap-2 ${subSurface}`}>
            <button
              type="button"
              onClick={() => setSelectedFolderId(null)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                selectedFolderId === null
                  ? 'bg-blue-600 text-white'
                  : isDark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-700 hover:bg-slate-200'
              }`}
            >
              All Folders
            </button>
            {folders.map((fld) => (
              <div key={fld.id} className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedFolderId(fld.id)}
                  className={`px-2.5 py-1 rounded-l-md text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                    selectedFolderId === fld.id
                      ? 'bg-blue-600 text-white'
                      : isDark ? 'bg-slate-800 text-slate-200' : 'bg-white border border-slate-200 text-slate-700'
                  }`}
                >
                  <Folder className="w-3 h-3" />
                  <span>{fld.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedFolderId === fld.id) setSelectedFolderId(null);
                    onDeleteFolder(fld.id);
                  }}
                  title="Delete folder"
                  className={`px-1.5 py-1 rounded-r-md text-xs cursor-pointer ${
                    isDark ? 'bg-slate-800 text-slate-400 hover:text-rose-400' : 'bg-white border border-l-0 border-slate-200 text-slate-400 hover:text-rose-600'
                  }`}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}

            {showFolderInput && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newFolderName.trim()) return;
                  onCreateFolder(newFolderName.trim());
                  setNewFolderName('');
                  setShowFolderInput(false);
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Folder name..."
                  autoFocus
                  className={`px-2.5 py-1 rounded-md border text-xs outline-none ${
                    isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
                <button type="submit" className="px-2.5 py-1 rounded-md bg-blue-600 text-white text-xs cursor-pointer">
                  Add
                </button>
              </form>
            )}
          </div>
        )}

        {/* Download History View */}
        {viewFilter === 'downloads' ? (
          downloads.length === 0 ? (
            <div className="p-10 text-center">
              <Download className={`w-9 h-9 mx-auto mb-2 opacity-40 ${textMuted}`} />
              <p className={`text-sm font-medium ${textPrimary}`}>No downloads yet</p>
              <p className={`text-xs mt-1 ${textMuted}`}>
                Exported PNG, SVG, JPEG, PDF, or Bulk ZIP files will be recorded here.
              </p>
            </div>
          ) : (
            <div className={`divide-y ${isDark ? 'divide-slate-800' : 'divide-slate-200'}`}>
              {downloads.map((d) => (
                <div key={d.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className={`text-xs font-semibold ${textPrimary}`}>{d.qrName}</div>
                    <div className={`text-[11px] mt-0.5 tabular-nums ${textMuted}`}>
                      {d.format} · {d.dimensions} · {d.contentType.toUpperCase()}
                    </div>
                  </div>
                  <div className={`text-[11px] tabular-nums ${textMuted}`}>
                    {new Date(d.exportedAt).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : filteredItems.length === 0 ? (
          <div className="p-10 text-center">
            <QrCode className={`w-10 h-10 mx-auto mb-3 opacity-40 ${textMuted}`} />
            <p className={`text-sm font-medium ${textPrimary}`}>
              {items.length === 0 ? 'No saved QR codes yet' : 'No matching QR codes'}
            </p>
            <p className={`text-xs mt-1 ${textMuted}`}>
              Create and customize a QR code, then save it privately to your library.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('generator')}
              className="mt-4 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create First QR Code</span>
            </button>
          </div>
        ) : (
          <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredItems.map((item) => {
              const folderName = folders.find((f) => f.id === item.folderId)?.name;
              const isEditing = editingId === item.id;

              return (
                <div
                  key={item.id}
                  className={`p-3.5 rounded-xl border flex gap-3.5 items-start ${
                    isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <QrMiniThumbnail item={item} />

                  <div className="flex-1 min-w-0 space-y-1.5">
                    {isEditing ? (
                      <div className="space-y-1.5">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          placeholder="QR Name"
                          className={`w-full px-2 py-1 rounded border text-xs outline-none ${
                            isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                          }`}
                        />
                        <input
                          type="text"
                          value={editDesc}
                          onChange={(e) => setEditDesc(e.target.value)}
                          placeholder="Description..."
                          className={`w-full px-2 py-1 rounded border text-xs outline-none ${
                            isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                          }`}
                        />
                        <input
                          type="text"
                          value={editTags}
                          onChange={(e) => setEditTags(e.target.value)}
                          placeholder="Tags (comma-separated)..."
                          className={`w-full px-2 py-1 rounded border text-xs outline-none ${
                            isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                          }`}
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={commitEdit}
                            className="px-2.5 py-1 rounded bg-emerald-600 text-white text-[11px] flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3 h-3" /> Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-2.5 py-1 rounded bg-slate-700 text-white text-[11px] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenSavedItem(item)}
                            className={`text-sm font-semibold truncate text-left hover:underline cursor-pointer ${textPrimary}`}
                          >
                            {item.name}
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleFavorite(item.id)}
                            className="cursor-pointer shrink-0"
                            title={item.isFavorite ? 'Remove favourite' : 'Add to favourites'}
                          >
                            <Star
                              className={`w-4 h-4 ${
                                item.isFavorite ? 'fill-amber-400 text-amber-400' : textMuted
                              }`}
                            />
                          </button>
                        </div>

                        <div className={`text-xs truncate ${textMuted}`}>{item.payload}</div>
                        {item.description && (
                          <div className={`text-[11px] truncate ${textMuted}`}>{item.description}</div>
                        )}

                        <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums ${textMuted}`}>
                          <span>{item.contentType.toUpperCase()}</span>
                          {folderName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{folderName}</span>
                            </>
                          )}
                          {item.tags.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1">
                                <Tag className="w-2.5 h-2.5" />
                                {item.tags.join(', ')}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-2.5 h-2.5" />
                            {new Date(item.updatedAt).toLocaleDateString()}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => onOpenSavedItem(item)}
                            className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium cursor-pointer"
                          >
                            Open & Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => onRedownloadItem(item, 'png')}
                            className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                              isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            PNG
                          </button>
                          <button
                            type="button"
                            onClick={() => onRedownloadItem(item, 'svg')}
                            className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                              isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            SVG
                          </button>
                          <button
                            type="button"
                            onClick={() => startEdit(item)}
                            title="Rename & edit tags"
                            className={`p-1 rounded border cursor-pointer ${
                              isDark ? 'border-slate-700 text-slate-300' : 'border-slate-200 text-slate-600'
                            }`}
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          {folders.length > 0 && (
                            <div className="relative">
                              <button
                                type="button"
                                onClick={() => setMovingId(movingId === item.id ? null : item.id)}
                                title="Move to folder"
                                className={`p-1 rounded border cursor-pointer ${
                                  isDark ? 'border-slate-700 text-slate-300' : 'border-slate-200 text-slate-600'
                                }`}
                              >
                                <FolderInput className="w-3 h-3" />
                              </button>
                              {movingId === item.id && (
                                <div
                                  className={`absolute left-0 mt-1 w-36 rounded-lg border shadow-lg z-20 py-1 ${
                                    isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onMoveToFolder(item.id, null);
                                      setMovingId(null);
                                    }}
                                    className={`w-full text-left px-3 py-1 text-xs cursor-pointer ${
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
                                        onMoveToFolder(item.id, f.id);
                                        setMovingId(null);
                                      }}
                                      className={`w-full text-left px-3 py-1 text-xs truncate cursor-pointer ${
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
                          {confirmDeleteId === item.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteItem(item.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="px-2 py-0.5 rounded bg-rose-600 text-white text-[11px] cursor-pointer"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-1.5 py-0.5 rounded bg-slate-700 text-white text-[11px] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              title="Delete QR code"
                              className={`p-1 rounded border cursor-pointer ${
                                isDark ? 'border-slate-700 text-slate-400 hover:text-rose-400' : 'border-slate-200 text-slate-500 hover:text-rose-600'
                              }`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </>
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
