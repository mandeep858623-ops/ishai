import React, { useEffect, useRef, useState } from 'react';
import {
  RotateCw,
  RotateCcw,
  Trash2,
  Copy,
  FilePlus2,
  Download,
  Save,
  Scissors,
  CheckSquare,
  Square,
  GripVertical,
  FileText,
  Eye,
} from 'lucide-react';
import {
  loadPdfJsDocument,
  destroyPdfJsDocument,
  renderPdfPageThumbnailDataUrl,
  organizePdfPages,
  inspectPdf,
  triggerBlobDownload,
  OrganizePageSpec,
} from '../../services/pdfMasterEngine';

interface PdfOrganizeAndRotateViewProps {
  isDark: boolean;
  mode: 'organize' | 'rotate';
  docId: string | null;
  docName: string;
  pdfBytes: Uint8Array | null;
  onSaveEditedCopy: (newBytes: Uint8Array, suggestedName: string, actionLabel: string) => Promise<void>;
  onRequestUpload: () => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

interface VisualPageCard extends OrganizePageSpec {
  thumbUrl: string;
}

export const PdfOrganizeAndRotateView: React.FC<PdfOrganizeAndRotateViewProps> = ({
  isDark,
  mode,
  docId,
  docName,
  pdfBytes,
  onSaveEditedCopy,
  onRequestUpload,
  onNotify,
}) => {
  const [pages, setPages] = useState<VisualPageCard[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const insertInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    setSelectedIds(new Set());
    setPreviewUrl(null);

    if (!pdfBytes || !docId) {
      setPages([]);
      return;
    }

    (async () => {
      setLoading(true);
      try {
        const pdfDoc = await loadPdfJsDocument(pdfBytes);
        const cards: VisualPageCard[] = [];
        for (let p = 1; p <= pdfDoc.numPages; p++) {
          if (cancelled) break;
          const thumbUrl = await renderPdfPageThumbnailDataUrl(pdfDoc, p, 200);
          cards.push({
            id: `${docId}_p${p}_${Math.random().toString(36).slice(2, 6)}`,
            sourceDocId: docId,
            sourceBytes: pdfBytes,
            sourcePageIndex: p - 1,
            rotationDelta: 0,
            label: `Page ${p}`,
            thumbUrl,
          });
        }
        await destroyPdfJsDocument(pdfDoc);
        if (!cancelled) setPages(cards);
      } catch (err: any) {
        if (!cancelled) onNotify('error', err?.message || 'Failed to load PDF pages.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfBytes, docId]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => {
    if (selectedIds.size === pages.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(pages.map((p) => p.id)));
    }
  };

  const rotateByIds = (ids: Set<string> | 'all', delta: number) => {
    setPages((prev) =>
      prev.map((p) => {
        if (ids === 'all' || ids.has(p.id)) {
          return {
            ...p,
            rotationDelta: ((p.rotationDelta + delta) % 360 + 360) % 360,
          };
        }
        return p;
      })
    );
  };

  const duplicatePage = (idx: number) => {
    setPages((prev) => {
      const target = prev[idx];
      if (!target) return prev;
      const clone: VisualPageCard = {
        ...target,
        id: `${target.sourceDocId}_dup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        label: `${target.label} (Copy)`,
      };
      const copy = [...prev];
      copy.splice(idx + 1, 0, clone);
      return copy;
    });
  };

  const deletePage = (id: string) => {
    if (pages.length <= 1) {
      onNotify('error', 'A PDF must contain at least 1 page.');
      return;
    }
    setPages((prev) => prev.filter((p) => p.id !== id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const handleInsertFromPdf = async (file: File) => {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await inspectPdf(bytes, file.name);
      const pdfDoc = await loadPdfJsDocument(bytes);
      const insertedSourceId = `ins_${Date.now()}`;
      const newCards: VisualPageCard[] = [];
      for (let p = 1; p <= pdfDoc.numPages; p++) {
        const thumbUrl = await renderPdfPageThumbnailDataUrl(pdfDoc, p, 200);
        newCards.push({
          id: `${insertedSourceId}_p${p}_${Math.random().toString(36).slice(2, 5)}`,
          sourceDocId: insertedSourceId,
          sourceBytes: bytes,
          sourcePageIndex: p - 1,
          rotationDelta: 0,
          label: `${file.name.replace(/\.pdf$/i, '')} p.${p}`,
          thumbUrl,
        });
      }
      await destroyPdfJsDocument(pdfDoc);
      setPages((prev) => [...prev, ...newCards]);
      onNotify('success', `Inserted ${newCards.length} pages from "${file.name}".`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Could not insert pages from that PDF.');
    }
  };

  const handleDropReorder = (targetIdx: number) => {
    if (dragIdx === null || dragIdx === targetIdx) return;
    setPages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(dragIdx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
    setDragIdx(null);
  };

  const buildAndSave = async (onlySelected: boolean, downloadDirectly: boolean) => {
    const specs = onlySelected ? pages.filter((p) => selectedIds.has(p.id)) : pages;
    if (specs.length === 0) {
      onNotify('error', onlySelected ? 'Select at least one page to extract.' : 'No pages to save.');
      return;
    }
    setSaving(true);
    try {
      const outBytes = await organizePdfPages(specs);
      const cleanBase = docName.replace(/\.pdf$/i, '');
      const suffix = onlySelected ? 'extracted' : mode === 'rotate' ? 'rotated' : 'organized';
      const outName = `${cleanBase}_${suffix}.pdf`;

      if (downloadDirectly) {
        triggerBlobDownload(outBytes, outName);
        onNotify('success', `Downloaded "${outName}" (${specs.length} pages).`);
      } else {
        await onSaveEditedCopy(
          outBytes,
          outName,
          onlySelected ? 'Extracted pages' : mode === 'rotate' ? 'Rotated pages' : 'Organized pages'
        );
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to build updated PDF.');
    } finally {
      setSaving(false);
    }
  };

  const handlePreviewFinal = async () => {
    if (pages.length === 0) return;
    setSaving(true);
    try {
      const outBytes = await organizePdfPages(pages);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      const blob = new Blob([outBytes as BlobPart], { type: 'application/pdf' });
      setPreviewUrl(URL.createObjectURL(blob));
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to generate preview.');
    } finally {
      setSaving(false);
    }
  };

  if (!pdfBytes) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center">
        <FileText className={`w-12 h-12 mb-3 opacity-40 ${isDark ? 'text-slate-400' : 'text-slate-500'}`} />
        <h3 className={`text-base font-semibold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
          {mode === 'rotate' ? 'Select a PDF to rotate pages' : 'Select a PDF to organize pages'}
        </h3>
        <p className={`text-xs mt-1 max-w-sm ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          Upload a PDF or open one from your library to visually rotate, reorder, duplicate, delete, or insert pages.
        </p>
        <button
          type="button"
          onClick={onRequestUpload}
          className="mt-4 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
        >
          Upload PDF
        </button>
      </div>
    );
  }

  const barBg = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const btnOutline = isDark
    ? 'px-2.5 py-1.5 rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap'
    : 'px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap';

  return (
    <div className="h-full flex flex-col">
      {/* Toolbar */}
      <div className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${barBg}`}>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={selectAll} className={btnOutline}>
            {selectedIds.size === pages.length && pages.length > 0 ? (
              <CheckSquare className="w-3.5 h-3.5 text-blue-500" />
            ) : (
              <Square className="w-3.5 h-3.5" />
            )}
            <span>{selectedIds.size > 0 ? `${selectedIds.size} Selected` : 'Select All'}</span>
          </button>

          <button
            type="button"
            onClick={() => rotateByIds(selectedIds.size > 0 ? selectedIds : 'all', -90)}
            className={btnOutline}
            title="Rotate anticlockwise 90 degrees"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{selectedIds.size > 0 ? 'Rotate Selected CCW' : 'Rotate All CCW'}</span>
          </button>

          <button
            type="button"
            onClick={() => rotateByIds(selectedIds.size > 0 ? selectedIds : 'all', 90)}
            className={btnOutline}
            title="Rotate clockwise 90 degrees"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>{selectedIds.size > 0 ? 'Rotate Selected CW' : 'Rotate All CW'}</span>
          </button>

          {mode === 'organize' && (
            <>
              <input
                ref={insertInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    handleInsertFromPdf(file);
                    e.target.value = '';
                  }
                }}
              />
              <button
                type="button"
                onClick={() => insertInputRef.current?.click()}
                className={btnOutline}
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>Insert PDF</span>
              </button>

              {selectedIds.size > 0 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => buildAndSave(true, false)}
                  className={btnOutline}
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span>Extract Selected ({selectedIds.size})</span>
                </button>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button type="button" disabled={saving} onClick={handlePreviewFinal} className={btnOutline}>
            <Eye className="w-3.5 h-3.5" />
            <span>Preview</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => buildAndSave(false, false)}
            className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Building...' : 'Save Edited Copy'}</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => buildAndSave(false, true)}
            className={btnOutline}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download</span>
          </button>
        </div>
      </div>

      {/* Preview Drawer */}
      {previewUrl && (
        <div className={`p-3 border-b ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-100 border-slate-200'}`}>
          <div className="flex items-center justify-between mb-2">
            <span className={`text-xs font-medium ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
              Live Export Preview ({pages.length} pages)
            </span>
            <button
              type="button"
              onClick={() => {
                URL.revokeObjectURL(previewUrl);
                setPreviewUrl(null);
              }}
              className="text-xs text-blue-500 hover:underline cursor-pointer"
            >
              Close Preview
            </button>
          </div>
          <iframe src={previewUrl} title="PDF Preview" className="w-full h-72 rounded-lg border border-slate-700 bg-white" />
        </div>
      )}

      {/* Thumbnail Grid */}
      <div className="flex-1 overflow-y-auto p-5">
        {loading ? (
          <div className={`text-sm text-center py-12 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Rendering page thumbnails...
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {pages.map((card, idx) => {
              const isSelected = selectedIds.has(card.id);
              return (
                <div
                  key={card.id}
                  draggable={mode === 'organize'}
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleDropReorder(idx)}
                  className={`rounded-xl border p-2.5 flex flex-col transition-colors ${
                    isSelected
                      ? 'border-blue-500 bg-blue-500/10'
                      : isDark
                        ? 'bg-slate-900 border-slate-800 hover:border-slate-700'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <button
                      type="button"
                      onClick={() => toggleSelect(card.id)}
                      className="flex items-center gap-1.5 text-xs font-medium cursor-pointer"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-4 h-4 text-blue-500" />
                      ) : (
                        <Square className={`w-4 h-4 ${isDark ? 'text-slate-500' : 'text-slate-400'}`} />
                      )}
                      <span className={`tabular-nums ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>
                        #{idx + 1}
                      </span>
                    </button>
                    <div className="flex items-center gap-1">
                      {card.rotationDelta !== 0 && (
                        <span className="text-[10px] font-mono text-amber-500 tabular-nums">
                          {card.rotationDelta}°
                        </span>
                      )}
                      {mode === 'organize' && (
                        <GripVertical className={`w-3.5 h-3.5 cursor-grab ${isDark ? 'text-slate-500' : 'text-slate-400'}`} />
                      )}
                    </div>
                  </div>

                  {/* Page Thumbnail with Live Rotation Preview */}
                  <div
                    onClick={() => toggleSelect(card.id)}
                    className="aspect-[3/4] rounded-lg bg-slate-100 overflow-hidden flex items-center justify-center cursor-pointer"
                  >
                    <img
                      src={card.thumbUrl}
                      alt={card.label}
                      style={{ transform: `rotate(${card.rotationDelta}deg)` }}
                      className="max-w-full max-h-full object-contain transition-transform duration-150"
                    />
                  </div>

                  <div className={`text-[11px] truncate mt-2 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {card.label}
                  </div>

                  {/* Per-page actions */}
                  <div className="flex items-center justify-between gap-1 mt-2 pt-2 border-t border-slate-500/15">
                    <button
                      type="button"
                      onClick={() => rotateByIds(new Set([card.id]), -90)}
                      title="Rotate anticlockwise"
                      className={`p-1 rounded hover:bg-slate-500/15 cursor-pointer ${isDark ? 'text-slate-300' : 'text-slate-600'}`}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => rotateByIds(new Set([card.id]), 90)}
                      title="Rotate clockwise"
                      className={`p-1 rounded hover:bg-slate-500/15 cursor-pointer ${isDark ? 'text-slate-300' : 'text-slate-600'}`}
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    {mode === 'organize' && (
                      <>
                        <button
                          type="button"
                          onClick={() => duplicatePage(idx)}
                          title="Duplicate page"
                          className={`p-1 rounded hover:bg-slate-500/15 cursor-pointer ${isDark ? 'text-slate-300' : 'text-slate-600'}`}
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deletePage(card.id)}
                          title="Delete page"
                          className="p-1 rounded hover:bg-rose-500/15 text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
