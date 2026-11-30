import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  PenTool,
  Type,
  Image as ImageIcon,
  Highlighter,
  Underline,
  Strikethrough,
  MessageSquare,
  Square,
  Circle,
  ArrowRight,
  Pencil,
  Undo2,
  Redo2,
  Trash2,
  Save,
  Download,
  FileText,
  Info,
} from 'lucide-react';
import type * as pdfjsLib from 'pdfjs-dist';
import {
  loadPdfJsDocument,
  destroyPdfJsDocument,
  renderPdfPageToCanvas,
  applySignaturesToPdf,
  applyAnnotationsToPdf,
  triggerBlobDownload,
  AnnotationToolType,
  PdfAnnotationItem,
  SignaturePlacement,
} from '../../services/pdfMasterEngine';

interface PdfSignAndAnnotateViewProps {
  isDark: boolean;
  mode: 'sign' | 'annotate';
  docName: string;
  pdfBytes: Uint8Array | null;
  onSaveEditedCopy: (newBytes: Uint8Array, suggestedName: string, actionLabel: string) => Promise<void>;
  onRequestUpload: () => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

const COLORS = ['#facc15', '#ef4444', '#3b82f6', '#10b981', '#a855f7', '#0f172a'];

const TYPED_FONTS = [
  { label: 'Classic Script', css: 'italic 44px Georgia, serif' },
  { label: 'Cursive Signature', css: 'italic 48px "Brush Script MT", "Segoe Script", cursive' },
  { label: 'Modern Ink', css: '600 40px "Plus Jakarta Sans", sans-serif' },
];

export const PdfSignAndAnnotateView: React.FC<PdfSignAndAnnotateViewProps> = ({
  isDark,
  mode,
  docName,
  pdfBytes,
  onSaveEditedCopy,
  onRequestUpload,
  onNotify,
}) => {
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [canvasDims, setCanvasDims] = useState({ width: 0, height: 0 });
  const [saving, setSaving] = useState(false);

  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  // ---- SIGN STATE ----
  const [sigTab, setSigTab] = useState<'draw' | 'type' | 'upload'>('draw');
  const [typedName, setTypedName] = useState('');
  const [typedFontIdx, setTypedFontIdx] = useState(1);
  const [sigInkColor, setSigInkColor] = useState('#0f172a');
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const [sigBox, setSigBox] = useState({ x: 0.58, y: 0.78, w: 0.28, h: 0.1 });
  const [sigApplyScope, setSigApplyScope] = useState<'current' | 'all' | 'selected'>('current');
  const [sigSelectedPages, setSigSelectedPages] = useState<Set<number>>(new Set([1]));
  const [dragSigAction, setDragSigAction] = useState<null | { type: 'move' | 'resize'; startX: number; startY: number; origBox: typeof sigBox }>(null);
  const sigDrawCanvasRef = useRef<HTMLCanvasElement>(null);
  const isDrawingSigRef = useRef(false);

  // ---- ANNOTATE STATE ----
  const [annTool, setAnnTool] = useState<AnnotationToolType>('highlight');
  const [annColor, setAnnColor] = useState('#facc15');
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [annotations, setAnnotations] = useState<PdfAnnotationItem[]>([]);
  const [redoStack, setRedoStack] = useState<PdfAnnotationItem[][]>([]);
  const [undoStack, setUndoStack] = useState<PdfAnnotationItem[][]>([]);
  const [draftAnn, setDraftAnn] = useState<PdfAnnotationItem | null>(null);
  const [pendingTextPrompt, setPendingTextPrompt] = useState<{ x: number; y: number; type: 'textbox' | 'comment' } | null>(null);
  const [pendingTextValue, setPendingTextValue] = useState('');

  useEffect(() => {
    let active = true;
    let loaded: pdfjsLib.PDFDocumentProxy | null = null;
    setCurrentPage(1);
    setAnnotations([]);
    setUndoStack([]);
    setRedoStack([]);
    setSigSelectedPages(new Set([1]));

    if (!pdfBytes) {
      setPdfDoc(null);
      setNumPages(0);
      return;
    }

    (async () => {
      try {
        const doc = await loadPdfJsDocument(pdfBytes);
        if (!active) {
          await destroyPdfJsDocument(doc);
          return;
        }
        loaded = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
      } catch (err: any) {
        if (active) onNotify('error', err?.message || 'Failed to load PDF.');
      }
    })();

    return () => {
      active = false;
      if (loaded) void destroyPdfJsDocument(loaded);
    };
  }, [pdfBytes]);

  useEffect(() => {
    if (!pdfDoc || !pdfCanvasRef.current || currentPage < 1 || currentPage > numPages) return;
    let cancelled = false;
    (async () => {
      try {
        const dims = await renderPdfPageToCanvas(pdfDoc, currentPage, pdfCanvasRef.current!, 1.2);
        if (!cancelled) setCanvasDims({ width: dims.width, height: dims.height });
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, currentPage, numPages]);

  // Signature draw pad handlers
  const getPadPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * e.currentTarget.width,
      y: ((e.clientY - rect.top) / rect.height) * e.currentTarget.height,
    };
  };

  const handleSigPadDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = sigDrawCanvasRef.current?.getContext('2d');
    if (!ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingSigRef.current = true;
    const pt = getPadPoint(e);
    ctx.strokeStyle = sigInkColor;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
  };

  const handleSigPadMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingSigRef.current) return;
    const ctx = sigDrawCanvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pt = getPadPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handleSigPadUp = () => {
    if (!isDrawingSigRef.current) return;
    isDrawingSigRef.current = false;
    if (sigDrawCanvasRef.current) {
      setSignatureDataUrl(sigDrawCanvasRef.current.toDataURL('image/png'));
    }
  };

  const clearSigPad = () => {
    const canvas = sigDrawCanvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    setSignatureDataUrl(null);
  };

  const generateTypedSignature = (text: string, fontIdx: number, color: string) => {
    const clean = text.trim();
    if (!clean) {
      setSignatureDataUrl(null);
      return;
    }
    const c = document.createElement('canvas');
    c.width = 520;
    c.height = 140;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = color;
    ctx.font = TYPED_FONTS[fontIdx]?.css || TYPED_FONTS[0].css;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(clean, c.width / 2, c.height / 2);
    setSignatureDataUrl(c.toDataURL('image/png'));
  };

  // Drag / Resize signature on PDF page
  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mode === 'sign' && dragSigAction && overlayRef.current) {
      const rect = overlayRef.current.getBoundingClientRect();
      const dx = (e.clientX - dragSigAction.startX) / rect.width;
      const dy = (e.clientY - dragSigAction.startY) / rect.height;
      if (dragSigAction.type === 'move') {
        setSigBox({
          ...dragSigAction.origBox,
          x: Math.max(0, Math.min(1 - dragSigAction.origBox.w, dragSigAction.origBox.x + dx)),
          y: Math.max(0, Math.min(1 - dragSigAction.origBox.h, dragSigAction.origBox.y + dy)),
        });
      } else {
        setSigBox({
          ...dragSigAction.origBox,
          w: Math.max(0.08, Math.min(1 - dragSigAction.origBox.x, dragSigAction.origBox.w + dx)),
          h: Math.max(0.04, Math.min(1 - dragSigAction.origBox.y, dragSigAction.origBox.h + dy)),
        });
      }
      return;
    }

    if (mode === 'annotate' && draftAnn && overlayRef.current) {
      const rect = overlayRef.current.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

      if (draftAnn.type === 'pen') {
        setDraftAnn((prev) =>
          prev ? { ...prev, points: [...(prev.points || []), { x: nx, y: ny }] } : null
        );
      } else if (draftAnn.type === 'arrow') {
        setDraftAnn((prev) => (prev ? { ...prev, endX: nx, endY: ny } : null));
      } else {
        setDraftAnn((prev) =>
          prev
            ? {
                ...prev,
                width: Math.max(0.01, nx - prev.x),
                height: Math.max(0.015, ny - prev.y),
              }
            : null
        );
      }
    }
  };

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mode !== 'annotate' || !overlayRef.current) return;
    const rect = overlayRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    if (annTool === 'textbox' || annTool === 'comment') {
      setPendingTextPrompt({ x: nx, y: ny, type: annTool });
      setPendingTextValue('');
      return;
    }

    const newItem: PdfAnnotationItem = {
      id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      pageNumber: currentPage,
      type: annTool,
      color: annColor,
      strokeWidth,
      x: nx,
      y: ny,
      width: 0.02,
      height: 0.025,
      endX: nx,
      endY: ny,
      points: annTool === 'pen' ? [{ x: nx, y: ny }] : undefined,
    };
    setDraftAnn(newItem);
  };

  const commitAnnotation = (item: PdfAnnotationItem) => {
    setUndoStack((prev) => [...prev, annotations]);
    setRedoStack([]);
    setAnnotations((prev) => [...prev, item]);
  };

  const handleOverlayPointerUp = () => {
    if (dragSigAction) setDragSigAction(null);
    if (draftAnn) {
      commitAnnotation(draftAnn);
      setDraftAnn(null);
    }
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, annotations]);
    setUndoStack((u) => u.slice(0, -1));
    setAnnotations(prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, annotations]);
    setRedoStack((r) => r.slice(0, -1));
    setAnnotations(next);
  };

  const handleSaveSigned = async (downloadDirectly: boolean) => {
    if (!pdfBytes || !signatureDataUrl) {
      onNotify('error', 'Create or upload a signature first.');
      return;
    }
    const targetPages =
      sigApplyScope === 'all'
        ? Array.from({ length: numPages }, (_, i) => i + 1)
        : sigApplyScope === 'selected'
          ? Array.from(sigSelectedPages).filter((p) => p >= 1 && p <= numPages)
          : [currentPage];

    if (targetPages.length === 0) {
      onNotify('error', 'Select at least one page to apply your signature.');
      return;
    }

    setSaving(true);
    try {
      const placements: SignaturePlacement[] = targetPages.map((pageNumber) => ({
        pageNumber,
        imageDataUrl: signatureDataUrl,
        xNorm: sigBox.x,
        yNorm: sigBox.y,
        widthNorm: sigBox.w,
        heightNorm: sigBox.h,
      }));
      const outBytes = await applySignaturesToPdf(pdfBytes, placements);
      const outName = `${docName.replace(/\.pdf$/i, '')}_signed.pdf`;
      if (downloadDirectly) {
        triggerBlobDownload(outBytes, outName);
        onNotify('success', `Downloaded signed PDF "${outName}".`);
      } else {
        await onSaveEditedCopy(outBytes, outName, `Signed (${targetPages.length}p)`);
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to save signed PDF.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAnnotated = async (downloadDirectly: boolean) => {
    if (!pdfBytes || annotations.length === 0) {
      onNotify('error', 'Add at least one annotation before saving.');
      return;
    }
    setSaving(true);
    try {
      const outBytes = await applyAnnotationsToPdf(pdfBytes, annotations);
      const outName = `${docName.replace(/\.pdf$/i, '')}_annotated.pdf`;
      if (downloadDirectly) {
        triggerBlobDownload(outBytes, outName);
        onNotify('success', `Downloaded annotated PDF "${outName}".`);
      } else {
        await onSaveEditedCopy(outBytes, outName, `Annotated (${annotations.length} items)`);
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to export annotated PDF.');
    } finally {
      setSaving(false);
    }
  };

  if (!pdfBytes) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center">
        <FileText className={`w-12 h-12 mb-3 opacity-40 ${isDark ? 'text-slate-400' : 'text-slate-500'}`} />
        <h3 className={`text-base font-semibold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
          {mode === 'sign' ? 'Select a PDF to sign' : 'Select a PDF to annotate'}
        </h3>
        <p className={`text-xs mt-1 max-w-sm ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          Upload a PDF or open one from your library to place signatures or draw permanent annotations.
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

  const pageAnns = [...annotations, ...(draftAnn ? [draftAnn] : [])].filter(
    (a) => a.pageNumber === currentPage
  );
  const panelBg = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const textPrimary = isDark ? 'text-slate-100' : 'text-slate-900';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className="h-full flex flex-col lg:flex-row min-h-0">
      {/* Left Tool Controls Panel */}
      <aside className={`w-full lg:w-80 shrink-0 border-b lg:border-b-0 lg:border-r p-4 overflow-y-auto space-y-4 ${panelBg}`}>
        {mode === 'sign' ? (
          <>
            <div>
              <h3 className={`text-sm font-semibold ${textPrimary}`}>Sign PDF</h3>
              <p className={`text-[11px] mt-1 leading-relaxed flex items-start gap-1.5 ${textMuted}`}>
                <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-blue-500" />
                <span>
                  Personal signature placement only. Does not attach a legally certified cryptographic digital certificate.
                </span>
              </p>
            </div>

            {/* Mode Tabs */}
            <div className={`grid grid-cols-3 gap-1 p-1 rounded-lg ${isDark ? 'bg-slate-950' : 'bg-slate-100'}`}>
              {(
                [
                  { id: 'draw', label: 'Draw', icon: PenTool },
                  { id: 'type', label: 'Type', icon: Type },
                  { id: 'upload', label: 'Upload', icon: ImageIcon },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSigTab(t.id)}
                    className={`py-1.5 rounded-md text-xs font-medium flex items-center justify-center gap-1 cursor-pointer ${
                      sigTab === t.id
                        ? isDark
                          ? 'bg-slate-800 text-white'
                          : 'bg-white text-slate-900 shadow-sm'
                        : textMuted
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Ink Color */}
            <div className="flex items-center justify-between">
              <span className={`text-xs ${textMuted}`}>Ink Color</span>
              <div className="flex items-center gap-1.5">
                {['#0f172a', '#1d4ed8', '#be123c', '#047857'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      setSigInkColor(c);
                      if (sigTab === 'type' && typedName) generateTypedSignature(typedName, typedFontIdx, c);
                    }}
                    style={{ backgroundColor: c }}
                    className={`w-5 h-5 rounded-full cursor-pointer border-2 ${
                      sigInkColor === c ? 'border-blue-400 scale-110' : 'border-transparent'
                    }`}
                  />
                ))}
              </div>
            </div>

            {sigTab === 'draw' && (
              <div className="space-y-2">
                <canvas
                  ref={sigDrawCanvasRef}
                  width={480}
                  height={160}
                  onPointerDown={handleSigPadDown}
                  onPointerMove={handleSigPadMove}
                  onPointerUp={handleSigPadUp}
                  className="w-full h-32 rounded-lg border border-slate-300 bg-white touch-none cursor-crosshair"
                />
                <button
                  type="button"
                  onClick={clearSigPad}
                  className={`text-xs hover:underline cursor-pointer ${textMuted}`}
                >
                  Clear signature pad
                </button>
              </div>
            )}

            {sigTab === 'type' && (
              <div className="space-y-2.5">
                <input
                  type="text"
                  value={typedName}
                  onChange={(e) => {
                    setTypedName(e.target.value);
                    generateTypedSignature(e.target.value, typedFontIdx, sigInkColor);
                  }}
                  placeholder="Type your full name..."
                  className={`w-full px-3 py-2 rounded-lg border text-xs outline-none ${
                    isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                  }`}
                />
                <div className="space-y-1">
                  {TYPED_FONTS.map((f, i) => (
                    <button
                      key={f.label}
                      type="button"
                      onClick={() => {
                        setTypedFontIdx(i);
                        generateTypedSignature(typedName, i, sigInkColor);
                      }}
                      className={`w-full text-left px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${
                        typedFontIdx === i
                          ? 'border-blue-500 bg-blue-500/10 text-blue-500'
                          : isDark
                            ? 'border-slate-800 text-slate-300'
                            : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {sigTab === 'upload' && (
              <div>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const reader = new FileReader();
                    reader.onload = () => setSignatureDataUrl(String(reader.result));
                    reader.readAsDataURL(f);
                  }}
                  className={`w-full text-xs ${textMuted}`}
                />
              </div>
            )}

            {/* Apply Scope */}
            <div className="space-y-2 pt-2 border-t border-slate-500/15">
              <span className={`text-xs font-medium block ${textPrimary}`}>Apply Signature To:</span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'current', label: `Page ${currentPage}` },
                    { id: 'all', label: 'All Pages' },
                    { id: 'selected', label: 'Selected' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSigApplyScope(s.id)}
                    className={`px-2 py-1.5 rounded-md border text-[11px] font-medium cursor-pointer ${
                      sigApplyScope === s.id
                        ? 'border-blue-500 bg-blue-500/15 text-blue-500'
                        : isDark
                          ? 'border-slate-800 text-slate-300'
                          : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              {sigApplyScope === 'selected' && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {Array.from({ length: numPages }, (_, i) => i + 1).map((p) => {
                    const active = sigSelectedPages.has(p);
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() =>
                          setSigSelectedPages((prev) => {
                            const next = new Set(prev);
                            if (next.has(p)) next.delete(p);
                            else next.add(p);
                            return next;
                          })
                        }
                        className={`w-7 h-7 rounded text-xs font-mono cursor-pointer border ${
                          active
                            ? 'bg-blue-600 border-blue-500 text-white'
                            : isDark
                              ? 'border-slate-800 text-slate-300'
                              : 'border-slate-200 text-slate-700'
                        }`}
                      >
                        {p}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="pt-2 space-y-2">
              <button
                type="button"
                disabled={saving || !signatureDataUrl}
                onClick={() => handleSaveSigned(false)}
                className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Applying Signature...' : 'Save Signed Copy'}</span>
              </button>
              <button
                type="button"
                disabled={saving || !signatureDataUrl}
                onClick={() => handleSaveSigned(true)}
                className={`w-full py-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer ${
                  isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Signed PDF</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <div>
              <h3 className={`text-sm font-semibold ${textPrimary}`}>Annotate PDF</h3>
              <p className={`text-[11px] mt-0.5 ${textMuted}`}>
                Click or drag directly on the page. Annotations are permanently saved into the exported PDF.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'highlight', label: 'Highlight', icon: Highlighter },
                  { id: 'underline', label: 'Underline', icon: Underline },
                  { id: 'strikethrough', label: 'Strike', icon: Strikethrough },
                  { id: 'textbox', label: 'Text Box', icon: Type },
                  { id: 'comment', label: 'Comment', icon: MessageSquare },
                  { id: 'pen', label: 'Pen', icon: Pencil },
                  { id: 'arrow', label: 'Arrow', icon: ArrowRight },
                  { id: 'rect', label: 'Rectangle', icon: Square },
                  { id: 'ellipse', label: 'Ellipse', icon: Circle },
                ] as const
              ).map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => setAnnTool(tool.id)}
                    className={`p-2 rounded-lg border text-[11px] font-medium flex flex-col items-center gap-1 cursor-pointer ${
                      annTool === tool.id
                        ? 'border-blue-500 bg-blue-500/15 text-blue-500'
                        : isDark
                          ? 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{tool.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Color & Stroke */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className={`text-xs ${textMuted}`}>Colour</span>
                <div className="flex items-center gap-1.5">
                  {COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setAnnColor(c)}
                      style={{ backgroundColor: c }}
                      className={`w-5 h-5 rounded-full cursor-pointer border-2 ${
                        annColor === c ? 'border-white ring-2 ring-blue-500' : 'border-slate-400/40'
                      }`}
                    />
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className={`text-xs ${textMuted}`}>Stroke ({strokeWidth}px)</span>
                <input
                  type="range"
                  min={1}
                  max={8}
                  value={strokeWidth}
                  onChange={(e) => setStrokeWidth(Number(e.target.value))}
                  className="w-32"
                />
              </div>
            </div>

            {/* Undo / Redo / Clear */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={undoStack.length === 0}
                onClick={handleUndo}
                className={`flex-1 py-1.5 rounded-lg border text-xs font-medium flex items-center justify-center gap-1 disabled:opacity-40 cursor-pointer ${
                  isDark ? 'border-slate-700 text-slate-200' : 'border-slate-200 text-slate-700'
                }`}
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Undo</span>
              </button>
              <button
                type="button"
                disabled={redoStack.length === 0}
                onClick={handleRedo}
                className={`flex-1 py-1.5 rounded-lg border text-xs font-medium flex items-center justify-center gap-1 disabled:opacity-40 cursor-pointer ${
                  isDark ? 'border-slate-700 text-slate-200' : 'border-slate-200 text-slate-700'
                }`}
              >
                <Redo2 className="w-3.5 h-3.5" />
                <span>Redo</span>
              </button>
              <button
                type="button"
                disabled={annotations.length === 0}
                onClick={() => {
                  setUndoStack((u) => [...u, annotations]);
                  setAnnotations([]);
                }}
                title="Clear all annotations"
                className="p-1.5 rounded-lg border border-rose-500/40 text-rose-500 disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className={`text-xs tabular-nums ${textMuted}`}>
              {annotations.length} annotation{annotations.length === 1 ? '' : 's'} queued across document
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-500/15">
              <button
                type="button"
                disabled={saving || annotations.length === 0}
                onClick={() => handleSaveAnnotated(false)}
                className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Exporting...' : 'Save Annotated Copy'}</span>
              </button>
              <button
                type="button"
                disabled={saving || annotations.length === 0}
                onClick={() => handleSaveAnnotated(true)}
                className={`w-full py-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer ${
                  isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Annotated PDF</span>
              </button>
            </div>
          </>
        )}
      </aside>

      {/* Right Interactive PDF Page Canvas */}
      <div className={`flex-1 flex flex-col min-w-0 ${isDark ? 'bg-slate-950' : 'bg-slate-100'}`}>
        {/* Page Nav */}
        <div className={`px-4 py-2 border-b flex items-center justify-between ${panelBg}`}>
          <span className={`text-xs font-medium truncate ${textPrimary}`}>{docName}</span>
          <div className="flex items-center gap-1.5 text-xs tabular-nums">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="p-1 rounded hover:bg-slate-500/15 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className={textPrimary}>
              Page {currentPage} / {numPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= numPages}
              onClick={() => setCurrentPage((p) => Math.min(numPages, p + 1))}
              className="p-1 rounded hover:bg-slate-500/15 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Canvas + Interactive Overlay */}
        <div className="flex-1 overflow-auto p-6 flex justify-center items-start">
          <div
            ref={overlayRef}
            onPointerDown={handleOverlayPointerDown}
            onPointerMove={handleOverlayPointerMove}
            onPointerUp={handleOverlayPointerUp}
            style={{
              width: canvasDims.width || 'auto',
              height: canvasDims.height || 'auto',
            }}
            className={`relative shadow-xl bg-white select-none ${
              mode === 'annotate' ? 'cursor-crosshair' : ''
            }`}
          >
            <canvas ref={pdfCanvasRef} className="block pointer-events-none" />

            {/* Signature Draggable/Resizable Box */}
            {mode === 'sign' && signatureDataUrl && canvasDims.width > 0 && (
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDragSigAction({
                    type: 'move',
                    startX: e.clientX,
                    startY: e.clientY,
                    origBox: sigBox,
                  });
                }}
                style={{
                  left: `${sigBox.x * 100}%`,
                  top: `${sigBox.y * 100}%`,
                  width: `${sigBox.w * 100}%`,
                  height: `${sigBox.h * 100}%`,
                }}
                className="absolute border-2 border-dashed border-blue-500 bg-blue-500/5 cursor-move flex items-center justify-center"
              >
                <img
                  src={signatureDataUrl}
                  alt="Signature preview"
                  draggable={false}
                  className="w-full h-full object-contain pointer-events-none"
                />
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDragSigAction({
                      type: 'resize',
                      startX: e.clientX,
                      startY: e.clientY,
                      origBox: sigBox,
                    });
                  }}
                  title="Drag to resize"
                  className="w-3.5 h-3.5 bg-blue-600 border-2 border-white rounded-sm absolute -right-1.5 -bottom-1.5 cursor-nwse-resize"
                />
              </div>
            )}

            {/* SVG Annotations Preview Layer */}
            {mode === 'annotate' && canvasDims.width > 0 && (
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="absolute inset-0 w-full h-full pointer-events-none"
              >
                {pageAnns.map((ann) => {
                  if (ann.type === 'highlight') {
                    return (
                      <rect
                        key={ann.id}
                        x={ann.x * 100}
                        y={ann.y * 100}
                        width={(ann.width || 0.1) * 100}
                        height={(ann.height || 0.03) * 100}
                        fill={ann.color}
                        fillOpacity={0.38}
                      />
                    );
                  }
                  if (ann.type === 'underline' || ann.type === 'strikethrough') {
                    const yPos =
                      (ann.y + (ann.type === 'strikethrough' ? (ann.height || 0.02) * 0.5 : ann.height || 0.02)) *
                      100;
                    return (
                      <line
                        key={ann.id}
                        x1={ann.x * 100}
                        y1={yPos}
                        x2={(ann.x + (ann.width || 0.15)) * 100}
                        y2={yPos}
                        stroke={ann.color}
                        strokeWidth={0.5}
                      />
                    );
                  }
                  if (ann.type === 'rect') {
                    return (
                      <rect
                        key={ann.id}
                        x={ann.x * 100}
                        y={ann.y * 100}
                        width={(ann.width || 0.1) * 100}
                        height={(ann.height || 0.08) * 100}
                        stroke={ann.color}
                        strokeWidth={0.45}
                        fill={ann.color}
                        fillOpacity={0.08}
                      />
                    );
                  }
                  if (ann.type === 'ellipse') {
                    return (
                      <ellipse
                        key={ann.id}
                        cx={(ann.x + (ann.width || 0.1) / 2) * 100}
                        cy={(ann.y + (ann.height || 0.08) / 2) * 100}
                        rx={((ann.width || 0.1) / 2) * 100}
                        ry={((ann.height || 0.08) / 2) * 100}
                        stroke={ann.color}
                        strokeWidth={0.45}
                        fill="none"
                      />
                    );
                  }
                  if (ann.type === 'arrow') {
                    const x1 = ann.x * 100;
                    const y1 = ann.y * 100;
                    const x2 = (ann.endX ?? ann.x + 0.1) * 100;
                    const y2 = (ann.endY ?? ann.y) * 100;
                    const angle = Math.atan2(y2 - y1, x2 - x1);
                    const hl = 2.2;
                    return (
                      <g key={ann.id} stroke={ann.color} strokeWidth={0.45}>
                        <line x1={x1} y1={y1} x2={x2} y2={y2} />
                        <line
                          x1={x2}
                          y1={y2}
                          x2={x2 - hl * Math.cos(angle - Math.PI / 6)}
                          y2={y2 - hl * Math.sin(angle - Math.PI / 6)}
                        />
                        <line
                          x1={x2}
                          y1={y2}
                          x2={x2 - hl * Math.cos(angle + Math.PI / 6)}
                          y2={y2 - hl * Math.sin(angle + Math.PI / 6)}
                        />
                      </g>
                    );
                  }
                  if (ann.type === 'pen' && ann.points && ann.points.length > 1) {
                    const pts = ann.points.map((p) => `${p.x * 100},${p.y * 100}`).join(' ');
                    return (
                      <polyline
                        key={ann.id}
                        points={pts}
                        fill="none"
                        stroke={ann.color}
                        strokeWidth={0.45}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    );
                  }
                  return null;
                })}
              </svg>
            )}

            {/* Textbox & Comment HTML Preview Overlays */}
            {mode === 'annotate' &&
              pageAnns
                .filter((a) => (a.type === 'textbox' || a.type === 'comment') && a.text)
                .map((ann) => (
                  <div
                    key={ann.id}
                    style={{
                      left: `${ann.x * 100}%`,
                      top: `${ann.y * 100}%`,
                      borderColor: ann.color,
                      color: ann.type === 'comment' ? '#1e293b' : ann.color,
                      backgroundColor: ann.type === 'comment' ? '#fef9c3' : 'rgba(255,255,255,0.92)',
                    }}
                    className="absolute px-2 py-1 rounded border text-xs max-w-[220px] shadow-sm pointer-events-none whitespace-pre-wrap"
                  >
                    {ann.type === 'comment' && (
                      <div className="text-[9px] font-bold uppercase mb-0.5" style={{ color: ann.color }}>
                        Note
                      </div>
                    )}
                    {ann.text}
                  </div>
                ))}

            {/* Inline Prompt for TextBox / Comment */}
            {pendingTextPrompt && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                style={{
                  left: `${Math.min(62, pendingTextPrompt.x * 100)}%`,
                  top: `${Math.min(75, pendingTextPrompt.y * 100)}%`,
                }}
                className="absolute z-30 w-56 p-2.5 rounded-lg bg-slate-900 border border-slate-700 shadow-2xl space-y-2"
              >
                <div className="text-[11px] font-medium text-slate-200">
                  {pendingTextPrompt.type === 'comment' ? 'Add Comment Note' : 'Add Text Box'}
                </div>
                <textarea
                  rows={2}
                  autoFocus
                  value={pendingTextValue}
                  onChange={(e) => setPendingTextValue(e.target.value)}
                  placeholder="Type text..."
                  className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white outline-none"
                />
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPendingTextPrompt(null)}
                    className="px-2 py-1 text-[11px] text-slate-400 hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (pendingTextValue.trim()) {
                        commitAnnotation({
                          id: `ann_${Date.now()}`,
                          pageNumber: currentPage,
                          type: pendingTextPrompt.type,
                          color: annColor,
                          x: pendingTextPrompt.x,
                          y: pendingTextPrompt.y,
                          width: 0.3,
                          text: pendingTextValue.trim(),
                        });
                      }
                      setPendingTextPrompt(null);
                    }}
                    className="px-2.5 py-1 rounded bg-blue-600 text-white text-[11px] font-medium cursor-pointer"
                  >
                    Place
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
