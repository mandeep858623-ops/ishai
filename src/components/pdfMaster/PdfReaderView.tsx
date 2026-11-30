import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  Search,
  Download,
  Printer,
  PanelLeft,
  FileText,
} from 'lucide-react';
import type * as pdfjsLib from 'pdfjs-dist';
import {
  loadPdfJsDocument,
  destroyPdfJsDocument,
  renderPdfPageToCanvas,
  renderPdfPageThumbnailDataUrl,
  getPdfPageTextLayer,
  extractTextFromPdf,
  triggerBlobDownload,
  PdfTextLayerItem,
} from '../../services/pdfMasterEngine';

interface PdfReaderViewProps {
  isDark: boolean;
  docName: string;
  pdfBytes: Uint8Array | null;
  onRequestUpload: () => void;
}

export const PdfReaderView: React.FC<PdfReaderViewProps> = ({
  isDark,
  docName,
  pdfBytes,
  onRequestUpload,
}) => {
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [scale, setScale] = useState(1.25);
  const [showThumbnails, setShowThumbnails] = useState(true);
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});
  const [textLayer, setTextLayer] = useState<PdfTextLayerItem[]>([]);
  const [canvasDims, setCanvasDims] = useState({ width: 0, height: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchMatches, setSearchMatches] = useState<Array<{ pageNumber: number; snippet: string }>>([]);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [isSearching, setIsSearching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportContainerRef = useRef<HTMLDivElement>(null);
  const readerRootRef = useRef<HTMLDivElement>(null);

  // Load PDF document
  useEffect(() => {
    let active = true;
    let loadedDoc: pdfjsLib.PDFDocumentProxy | null = null;
    setErrorMsg(null);
    setThumbnails({});
    setSearchMatches([]);
    setCurrentPage(1);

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
        loadedDoc = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
      } catch (err: any) {
        if (active) setErrorMsg(err?.message || 'Failed to render PDF.');
      }
    })();

    return () => {
      active = false;
      if (loadedDoc) void destroyPdfJsDocument(loadedDoc);
    };
  }, [pdfBytes]);

  // Render active page + selectable text layer
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current || currentPage < 1 || currentPage > numPages) return;
    let cancelled = false;

    (async () => {
      try {
        const dims = await renderPdfPageToCanvas(pdfDoc, currentPage, canvasRef.current!, scale);
        if (cancelled) return;
        setCanvasDims({ width: dims.width, height: dims.height });

        const items = await getPdfPageTextLayer(pdfDoc, currentPage, scale);
        if (!cancelled) setTextLayer(items);
      } catch (err: any) {
        if (!cancelled) setErrorMsg(err?.message || 'Failed to render page.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, currentPage, scale, numPages]);

  // Generate thumbnails progressively
  useEffect(() => {
    if (!pdfDoc || !showThumbnails) return;
    let cancelled = false;

    (async () => {
      const limit = Math.min(pdfDoc.numPages, 40);
      for (let p = 1; p <= limit; p++) {
        if (cancelled) break;
        if (thumbnails[p]) continue;
        try {
          const url = await renderPdfPageThumbnailDataUrl(pdfDoc, p, 140);
          if (!cancelled && url) {
            setThumbnails((prev) => ({ ...prev, [p]: url }));
          }
        } catch {
          // skip failed thumb
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, showThumbnails]);

  const handleFitToWidth = async () => {
    if (!pdfDoc || !viewportContainerRef.current) return;
    const page = await pdfDoc.getPage(currentPage);
    const vp = page.getViewport({ scale: 1 });
    const availableW = Math.max(300, viewportContainerRef.current.clientWidth - 64);
    const nextScale = Math.min(2.5, Math.max(0.5, Number((availableW / vp.width).toFixed(2))));
    setScale(nextScale);
  };

  const handleToggleFullscreen = async () => {
    if (!readerRootRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await readerRootRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      setIsFullscreen((v) => !v);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pdfBytes || !searchTerm.trim()) {
      setSearchMatches([]);
      return;
    }
    setIsSearching(true);
    try {
      const pages = await extractTextFromPdf(pdfBytes);
      const q = searchTerm.trim().toLowerCase();
      const hits: Array<{ pageNumber: number; snippet: string }> = [];
      for (const p of pages) {
        const idx = p.text.toLowerCase().indexOf(q);
        if (idx !== -1) {
          const start = Math.max(0, idx - 30);
          const end = Math.min(p.text.length, idx + q.length + 45);
          hits.push({
            pageNumber: p.pageNumber,
            snippet: p.text.slice(start, end).replace(/\s+/g, ' '),
          });
        }
      }
      setSearchMatches(hits);
      setActiveMatchIdx(0);
      if (hits.length > 0) {
        setCurrentPage(hits[0].pageNumber);
      }
    } finally {
      setIsSearching(false);
    }
  };

  const handlePrint = () => {
    if (!pdfBytes) return;
    const blob = new Blob([pdfBytes as BlobPart], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.src = url;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        // fallback if print blocked in iframe
      }
      setTimeout(() => {
        document.body.removeChild(iframe);
        URL.revokeObjectURL(url);
      }, 60000);
    };
  };

  if (!pdfBytes) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center">
        <FileText className={`w-12 h-12 mb-3 opacity-40 ${isDark ? 'text-slate-400' : 'text-slate-500'}`} />
        <h3 className={`text-base font-semibold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
          No PDF selected for reading
        </h3>
        <p className={`text-xs mt-1 max-w-sm ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          Upload a PDF or open any document from your library to view, search, select text, print, or read in fullscreen.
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

  const barBg = isDark ? 'bg-slate-900 border-slate-800 text-slate-200' : 'bg-white border-slate-200 text-slate-800';
  const btnCls = isDark
    ? 'p-1.5 rounded-md hover:bg-slate-800 text-slate-300 cursor-pointer disabled:opacity-40'
    : 'p-1.5 rounded-md hover:bg-slate-100 text-slate-700 cursor-pointer disabled:opacity-40';

  return (
    <div
      ref={readerRootRef}
      className={`h-full flex flex-col ${isDark ? 'bg-slate-950' : 'bg-slate-100'}`}
    >
      {/* Reader Toolbar */}
      <div className={`px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2 ${barBg}`}>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowThumbnails((v) => !v)}
            title="Toggle thumbnails"
            className={btnCls}
          >
            <PanelLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-1 text-xs tabular-nums">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className={btnCls}
              title="Previous page"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <input
              type="number"
              min={1}
              max={numPages || 1}
              value={currentPage}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                if (!Number.isNaN(v) && v >= 1 && v <= numPages) setCurrentPage(v);
              }}
              className={`w-12 text-center py-1 rounded border text-xs outline-none ${
                isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
              }`}
            />
            <span className="opacity-60">/ {numPages}</span>
            <button
              type="button"
              disabled={currentPage >= numPages}
              onClick={() => setCurrentPage((p) => Math.min(numPages, p + 1))}
              className={btnCls}
              title="Next page"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center gap-1 text-xs tabular-nums">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.5, Number((s - 0.15).toFixed(2))))}
            className={btnCls}
            title="Zoom out"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="w-12 text-center font-medium">{Math.round(scale * 100)}%</span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(2.75, Number((s + 0.15).toFixed(2))))}
            className={btnCls}
            title="Zoom in"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleFitToWidth}
            className={`px-2 py-1 rounded-md text-xs font-medium border cursor-pointer ${
              isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'
            }`}
          >
            Fit Width
          </button>
        </div>

        {/* In-document Search & Actions */}
        <div className="flex items-center gap-1.5">
          <form onSubmit={handleSearch} className="flex items-center gap-1">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-50" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Find in PDF..."
                className={`pl-8 pr-2.5 py-1 rounded-md text-xs border w-36 sm:w-44 outline-none ${
                  isDark
                    ? 'bg-slate-950 border-slate-700 text-white placeholder:text-slate-500'
                    : 'bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400'
                }`}
              />
            </div>
            <button
              type="submit"
              disabled={isSearching}
              className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
            >
              {isSearching ? '...' : 'Find'}
            </button>
          </form>

          {searchMatches.length > 0 && (
            <div className="flex items-center gap-1 text-xs tabular-nums">
              <span>
                {activeMatchIdx + 1}/{searchMatches.length}
              </span>
              <button
                type="button"
                onClick={() => {
                  const next = (activeMatchIdx + 1) % searchMatches.length;
                  setActiveMatchIdx(next);
                  setCurrentPage(searchMatches[next].pageNumber);
                }}
                className={btnCls}
                title="Next match"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => triggerBlobDownload(pdfBytes, docName)}
            title="Download PDF"
            className={btnCls}
          >
            <Download className="w-4 h-4" />
          </button>
          <button type="button" onClick={handlePrint} title="Print PDF" className={btnCls}>
            <Printer className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleToggleFullscreen}
            title="Fullscreen reading"
            className={btnCls}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="px-4 py-2 bg-rose-500/15 text-rose-400 text-xs border-b border-rose-500/30">
          {errorMsg}
        </div>
      )}

      {/* Main Reader Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Thumbnails Sidebar */}
        {showThumbnails && (
          <aside
            className={`w-40 sm:w-44 shrink-0 border-r overflow-y-auto p-3 space-y-3 hidden sm:block ${
              isDark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            {Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => (
              <button
                key={pageNum}
                type="button"
                onClick={() => setCurrentPage(pageNum)}
                className={`w-full p-1.5 rounded-lg border transition-colors cursor-pointer ${
                  currentPage === pageNum
                    ? 'border-blue-500 bg-blue-500/10'
                    : isDark
                      ? 'border-slate-800 hover:border-slate-700'
                      : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="aspect-[3/4] bg-white rounded overflow-hidden flex items-center justify-center">
                  {thumbnails[pageNum] ? (
                    <img
                      src={thumbnails[pageNum]}
                      alt={`Page ${pageNum}`}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-[10px] text-slate-400">Page {pageNum}</span>
                  )}
                </div>
                <div
                  className={`text-[11px] font-medium mt-1 text-center tabular-nums ${
                    isDark ? 'text-slate-300' : 'text-slate-600'
                  }`}
                >
                  Page {pageNum}
                </div>
              </button>
            ))}
          </aside>
        )}

        {/* Scrollable PDF Page Canvas + Selectable Text Layer */}
        <div
          ref={viewportContainerRef}
          className="flex-1 overflow-auto p-4 sm:p-8 flex justify-center items-start"
        >
          <div
            className="relative shadow-xl bg-white select-text"
            style={{
              width: canvasDims.width || 'auto',
              height: canvasDims.height || 'auto',
            }}
          >
            <canvas ref={canvasRef} className="block" />
            {/* Selectable transparent text overlay */}
            {canvasDims.width > 0 && (
              <div className="absolute inset-0 overflow-hidden pointer-events-auto">
                {textLayer.map((item, idx) => {
                  const isHit =
                    searchTerm.trim().length > 0 &&
                    item.str.toLowerCase().includes(searchTerm.trim().toLowerCase());
                  return (
                    <span
                      key={idx}
                      style={{
                        position: 'absolute',
                        left: `${item.x * 100}%`,
                        top: `${item.y * 100}%`,
                        fontSize: `${item.fontSizePx}px`,
                        lineHeight: 1,
                        whiteSpace: 'pre',
                        color: 'transparent',
                        backgroundColor: isHit ? 'rgba(250, 204, 21, 0.45)' : 'transparent',
                      }}
                    >
                      {item.str}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
