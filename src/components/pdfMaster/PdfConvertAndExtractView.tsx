import React, { useEffect, useRef, useState } from 'react';
import {
  RefreshCw,
  FileSearch,
  Download,
  Copy,
  Check,
  Search,
  ScanText,
  Image as ImageIcon,
  FileText,
  FileCode2,
  Info,
  Archive,
  Save,
} from 'lucide-react';
import {
  extractTextFromPdf,
  runOcrOnPdfPages,
  convertPdfToImages,
  convertImagesToPdf,
  convertPdfToDocx,
  convertPdfToHtml,
  convertPdfToMarkdown,
  convertDocxToPdf,
  bundleFilesAsZip,
  triggerBlobDownload,
  PdfPageText,
} from '../../services/pdfMasterEngine';

interface PdfConvertAndExtractViewProps {
  isDark: boolean;
  mode: 'convert' | 'extract';
  docName: string;
  pageCount: number;
  pdfBytes: Uint8Array | null;
  onSaveEditedCopy: (newBytes: Uint8Array, suggestedName: string, actionLabel: string) => Promise<void>;
  onRequestUpload: () => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const PdfConvertAndExtractView: React.FC<PdfConvertAndExtractViewProps> = ({
  isDark,
  mode,
  docName,
  pageCount,
  pdfBytes,
  onSaveEditedCopy,
  onRequestUpload,
  onNotify,
}) => {
  const surface = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const textPrimary = isDark ? 'text-slate-100' : 'text-slate-900';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';

  // ---- CONVERT STATE ----
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [exportedImages, setExportedImages] = useState<
    Array<{ name: string; blob: Blob; dataUrl: string; pageNumber: number }>
  >([]);
  const imagesInputRef = useRef<HTMLInputElement>(null);
  const docxInputRef = useRef<HTMLInputElement>(null);

  // ---- EXTRACT / OCR STATE ----
  const [extractScope, setExtractScope] = useState<'all' | 'selected'>('all');
  const [selectedPages, setSelectedPages] = useState<Set<number>>(new Set([1]));
  const [extractedPages, setExtractedPages] = useState<PdfPageText[]>([]);
  const [extractBusy, setExtractBusy] = useState(false);
  const [ocrStatus, setOcrStatus] = useState<string | null>(null);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [textFilter, setTextFilter] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setExtractedPages([]);
    setExportedImages([]);
    setSelectedPages(new Set([1]));
  }, [pdfBytes]);

  const cleanBase = docName.replace(/\.pdf$/i, '') || 'document';

  const handleExtractText = async () => {
    if (!pdfBytes) return;
    setExtractBusy(true);
    setOcrStatus(null);
    try {
      const target =
        extractScope === 'selected' ? Array.from(selectedPages).sort((a, b) => a - b) : undefined;
      const pages = await extractTextFromPdf(pdfBytes, target);
      setExtractedPages(pages);
      const totalChars = pages.reduce((acc, p) => acc + p.text.length, 0);
      if (totalChars === 0) {
        onNotify(
          'info',
          'No embedded text found (this may be a scanned PDF). Click "Run Browser OCR" to extract text from images.'
        );
      } else {
        onNotify('success', `Extracted text from ${pages.length} page(s).`);
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Text extraction failed.');
    } finally {
      setExtractBusy(false);
    }
  };

  const handleRunOcr = async () => {
    if (!pdfBytes) return;
    const target =
      extractScope === 'selected'
        ? Array.from(selectedPages).sort((a, b) => a - b)
        : Array.from({ length: Math.min(pageCount, 10) }, (_, i) => i + 1);

    if (target.length === 0) {
      onNotify('error', 'Select at least one page for OCR.');
      return;
    }

    setExtractBusy(true);
    setOcrProgress(5);
    setOcrStatus('Starting browser OCR...');
    try {
      const pages = await runOcrOnPdfPages(pdfBytes, target, (status, pct) => {
        setOcrStatus(status);
        setOcrProgress(pct);
      });
      setExtractedPages(pages);
      onNotify('success', `OCR completed for ${pages.length} page(s).`);
    } catch (err: any) {
      onNotify('error', err?.message || 'OCR failed.');
    } finally {
      setExtractBusy(false);
      setOcrStatus(null);
    }
  };

  const fullTextOutput = extractedPages
    .map((p) => `--- Page ${p.pageNumber} ---\n${p.text || '(No text detected on this page)'}`)
    .join('\n\n');

  const handleCopyText = async () => {
    if (!fullTextOutput) return;
    await navigator.clipboard.writeText(fullTextOutput);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  // ============================================================================
  // CONVERT VIEW
  // ============================================================================
  if (mode === 'convert') {
    const runConversion = async (label: string, fn: () => Promise<void>) => {
      setBusyLabel(label);
      try {
        await fn();
      } catch (err: any) {
        onNotify('error', err?.message || `${label} failed.`);
      } finally {
        setBusyLabel(null);
      }
    };

    return (
      <div className="p-5 sm:p-6 max-w-5xl mx-auto space-y-5">
        <div className={`rounded-xl border p-5 space-y-4 ${surface}`}>
          <div>
            <h2 className={`text-base font-semibold flex items-center gap-2 ${textPrimary}`}>
              <RefreshCw className="w-4.5 h-4.5 text-cyan-500" />
              PDF Conversion Centre
            </h2>
            <p className={`text-xs mt-0.5 ${textMuted}`}>
              Convert PDFs locally in your browser without uploading private files to external servers.
            </p>
          </div>

          <div
            className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
              isDark ? 'bg-amber-500/10 border-amber-500/25 text-amber-200' : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
            <span>
              <strong>Formatting transparency:</strong> PDF → PNG/JPG and Images → PDF preserve exact visual appearance. PDF → DOCX/HTML/Markdown and DOCX → PDF preserve readable text, paragraphs, and headings, but complex multi-column layouts, embedded fonts, and intricate Word tables cannot be replicated identically in client-side conversion.
            </span>
          </div>

          {/* Convert FROM active PDF */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h3 className={`text-xs font-semibold ${textPrimary}`}>
                Export Active PDF {pdfBytes ? `(${docName})` : '(Upload a PDF first)'}
              </h3>
              {!pdfBytes && (
                <button
                  type="button"
                  onClick={onRequestUpload}
                  className="text-xs text-blue-500 hover:underline cursor-pointer"
                >
                  Upload PDF
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <button
                type="button"
                disabled={!pdfBytes || Boolean(busyLabel)}
                onClick={() =>
                  runConversion('PDF to TXT', async () => {
                    const pages = await extractTextFromPdf(pdfBytes!);
                    const txt = pages.map((p) => `--- Page ${p.pageNumber} ---\n${p.text}`).join('\n\n');
                    triggerBlobDownload(new Blob([txt], { type: 'text/plain;charset=utf-8' }), `${cleanBase}.txt`, 'text/plain');
                    onNotify('success', `Exported "${cleanBase}.txt".`);
                  })
                }
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer disabled:opacity-40 ${
                  isDark ? 'bg-slate-950 border-slate-800 hover:border-blue-500' : 'bg-slate-50 border-slate-200 hover:border-blue-500'
                }`}
              >
                <FileText className="w-5 h-5 text-blue-500 mb-2" />
                <div className={`text-xs font-semibold ${textPrimary}`}>PDF to TXT</div>
                <div className={`text-[11px] mt-0.5 ${textMuted}`}>Plain text with page headers</div>
              </button>

              <button
                type="button"
                disabled={!pdfBytes || Boolean(busyLabel)}
                onClick={() =>
                  runConversion('PDF to PNG', async () => {
                    const imgs = await convertPdfToImages(pdfBytes!, docName, 'png', 1.8);
                    setExportedImages(imgs);
                    onNotify('success', `Rendered ${imgs.length} PNG page images.`);
                  })
                }
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer disabled:opacity-40 ${
                  isDark ? 'bg-slate-950 border-slate-800 hover:border-blue-500' : 'bg-slate-50 border-slate-200 hover:border-blue-500'
                }`}
              >
                <ImageIcon className="w-5 h-5 text-emerald-500 mb-2" />
                <div className={`text-xs font-semibold ${textPrimary}`}>PDF to PNG Images</div>
                <div className={`text-[11px] mt-0.5 ${textMuted}`}>Lossless crisp page images</div>
              </button>

              <button
                type="button"
                disabled={!pdfBytes || Boolean(busyLabel)}
                onClick={() =>
                  runConversion('PDF to JPG', async () => {
                    const imgs = await convertPdfToImages(pdfBytes!, docName, 'jpeg', 1.8);
                    setExportedImages(imgs);
                    onNotify('success', `Rendered ${imgs.length} JPG page images.`);
                  })
                }
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer disabled:opacity-40 ${
                  isDark ? 'bg-slate-950 border-slate-800 hover:border-blue-500' : 'bg-slate-50 border-slate-200 hover:border-blue-500'
                }`}
              >
                <ImageIcon className="w-5 h-5 text-amber-500 mb-2" />
                <div className={`text-xs font-semibold ${textPrimary}`}>PDF to JPG Images</div>
                <div className={`text-[11px] mt-0.5 ${textMuted}`}>Compact JPEG page exports</div>
              </button>

              <button
                type="button"
                disabled={!pdfBytes || Boolean(busyLabel)}
                onClick={() =>
                  runConversion('PDF to DOCX', async () => {
                    const blob = await convertPdfToDocx(pdfBytes!, docName);
                    triggerBlobDownload(
                      blob,
                      `${cleanBase}.docx`,
                      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                    );
                    onNotify('success', `Exported "${cleanBase}.docx" (structured text & headings).`);
                  })
                }
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer disabled:opacity-40 ${
                  isDark ? 'bg-slate-950 border-slate-800 hover:border-blue-500' : 'bg-slate-50 border-slate-200 hover:border-blue-500'
                }`}
              >
                <FileText className="w-5 h-5 text-indigo-500 mb-2" />
                <div className={`text-xs font-semibold ${textPrimary}`}>PDF to DOCX</div>
                <div className={`text-[11px] mt-0.5 ${textMuted}`}>Editable Word doc (text-based layout)</div>
              </button>

              <button
                type="button"
                disabled={!pdfBytes || Boolean(busyLabel)}
                onClick={() =>
                  runConversion('PDF to HTML', async () => {
                    const html = await convertPdfToHtml(pdfBytes!, docName);
                    triggerBlobDownload(new Blob([html], { type: 'text/html;charset=utf-8' }), `${cleanBase}.html`, 'text/html');
                    onNotify('success', `Exported "${cleanBase}.html".`);
                  })
                }
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer disabled:opacity-40 ${
                  isDark ? 'bg-slate-950 border-slate-800 hover:border-blue-500' : 'bg-slate-50 border-slate-200 hover:border-blue-500'
                }`}
              >
                <FileCode2 className="w-5 h-5 text-cyan-500 mb-2" />
                <div className={`text-xs font-semibold ${textPrimary}`}>PDF to HTML</div>
                <div className={`text-[11px] mt-0.5 ${textMuted}`}>Clean styled webpage export</div>
              </button>

              <button
                type="button"
                disabled={!pdfBytes || Boolean(busyLabel)}
                onClick={() =>
                  runConversion('PDF to Markdown', async () => {
                    const md = await convertPdfToMarkdown(pdfBytes!, docName);
                    triggerBlobDownload(new Blob([md], { type: 'text/markdown;charset=utf-8' }), `${cleanBase}.md`, 'text/markdown');
                    onNotify('success', `Exported "${cleanBase}.md".`);
                  })
                }
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer disabled:opacity-40 ${
                  isDark ? 'bg-slate-950 border-slate-800 hover:border-blue-500' : 'bg-slate-50 border-slate-200 hover:border-blue-500'
                }`}
              >
                <FileCode2 className="w-5 h-5 text-violet-500 mb-2" />
                <div className={`text-xs font-semibold ${textPrimary}`}>PDF to Markdown</div>
                <div className={`text-[11px] mt-0.5 ${textMuted}`}>Clean .md notes by page</div>
              </button>
            </div>
          </div>

          {/* Convert TO PDF */}
          <div className="pt-4 border-t border-slate-500/15">
            <h3 className={`text-xs font-semibold mb-2.5 ${textPrimary}`}>Create PDF from Other Formats</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <input
                  ref={imagesInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const files = e.target.files ? Array.from(e.target.files) : [];
                    e.target.value = '';
                    if (files.length === 0) return;
                    runConversion('Images to PDF', async () => {
                      const outBytes = await convertImagesToPdf(files);
                      await onSaveEditedCopy(outBytes, `images_${Date.now()}.pdf`, 'Images to PDF');
                    });
                  }}
                />
                <button
                  type="button"
                  disabled={Boolean(busyLabel)}
                  onClick={() => imagesInputRef.current?.click()}
                  className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                    isDark ? 'bg-slate-950 border-slate-800 hover:border-emerald-500' : 'bg-slate-50 border-slate-200 hover:border-emerald-500'
                  }`}
                >
                  <div className={`text-xs font-semibold ${textPrimary}`}>Images to PDF (PNG / JPG / WebP)</div>
                  <div className={`text-[11px] mt-0.5 ${textMuted}`}>
                    Select one or more images to combine into a clean multi-page PDF and save to your library.
                  </div>
                </button>
              </div>

              <div>
                <input
                  ref={docxInputRef}
                  type="file"
                  accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    runConversion('DOCX to PDF', async () => {
                      const outBytes = await convertDocxToPdf(file);
                      await onSaveEditedCopy(
                        outBytes,
                        `${file.name.replace(/\.docx$/i, '')}.pdf`,
                        'Converted from DOCX'
                      );
                    });
                  }}
                />
                <button
                  type="button"
                  disabled={Boolean(busyLabel)}
                  onClick={() => docxInputRef.current?.click()}
                  className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                    isDark ? 'bg-slate-950 border-slate-800 hover:border-indigo-500' : 'bg-slate-50 border-slate-200 hover:border-indigo-500'
                  }`}
                >
                  <div className={`text-xs font-semibold ${textPrimary}`}>DOCX to PDF</div>
                  <div className={`text-[11px] mt-0.5 ${textMuted}`}>
                    Extracts Word document text & paragraphs into a clean A4 PDF (complex Word tables/styles simplified).
                  </div>
                </button>
              </div>
            </div>
          </div>

          {busyLabel && (
            <div className="text-xs text-blue-500 font-medium">Processing {busyLabel}...</div>
          )}
        </div>

        {/* Rendered Images Output */}
        {exportedImages.length > 0 && (
          <div className={`rounded-xl border p-5 space-y-3 ${surface}`}>
            <div className="flex items-center justify-between">
              <h3 className={`text-sm font-semibold ${textPrimary}`}>
                Exported Page Images ({exportedImages.length})
              </h3>
              {exportedImages.length > 1 && (
                <button
                  type="button"
                  onClick={async () => {
                    const zip = await bundleFilesAsZip(
                      exportedImages.map((img) => ({ name: img.name, bytes: img.blob }))
                    );
                    triggerBlobDownload(zip, `${cleanBase}_images.zip`, 'application/zip');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>Download All (ZIP)</span>
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {exportedImages.map((img) => (
                <div
                  key={img.pageNumber}
                  className={`p-2 rounded-lg border space-y-2 ${
                    isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <img src={img.dataUrl} alt={img.name} className="w-full aspect-[3/4] object-contain bg-white rounded" />
                  <button
                    type="button"
                    onClick={() => triggerBlobDownload(img.blob, img.name, img.blob.type)}
                    className="w-full py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium cursor-pointer"
                  >
                    Download p.{img.pageNumber}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // EXTRACT TEXT & OPTIONAL BROWSER OCR VIEW
  // ============================================================================
  if (!pdfBytes) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center">
        <FileSearch className={`w-12 h-12 mb-3 opacity-40 ${textMuted}`} />
        <h3 className={`text-base font-semibold ${textPrimary}`}>Select a PDF to extract text</h3>
        <p className={`text-xs mt-1 max-w-sm ${textMuted}`}>
          Upload a PDF to extract searchable text by page or run optional in-browser OCR on scanned pages.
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

  const filteredExtracted = textFilter.trim()
    ? extractedPages.filter((p) => p.text.toLowerCase().includes(textFilter.trim().toLowerCase()))
    : extractedPages;

  return (
    <div className="p-5 sm:p-6 max-w-5xl mx-auto space-y-5">
      <div className={`rounded-xl border p-5 space-y-4 ${surface}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className={`text-base font-semibold flex items-center gap-2 ${textPrimary}`}>
              <FileSearch className="w-4.5 h-4.5 text-teal-500" />
              Extract Text & Browser OCR — {docName}
            </h2>
            <p className={`text-xs mt-0.5 ${textMuted}`}>
              Extract embedded PDF text preserving paragraphs, or run Tesseract.js OCR locally for scanned pages.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={extractBusy}
              onClick={handleExtractText}
              className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {extractBusy && !ocrStatus ? 'Extracting...' : 'Extract Text'}
            </button>
            <button
              type="button"
              disabled={extractBusy}
              onClick={handleRunOcr}
              className={`px-3.5 py-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                isDark ? 'border-teal-500/50 text-teal-300 hover:bg-teal-500/10' : 'border-teal-600 text-teal-700 hover:bg-teal-50'
              }`}
            >
              <ScanText className="w-3.5 h-3.5" />
              <span>Run Browser OCR</span>
            </button>
          </div>
        </div>

        {/* Page scope selector */}
        <div className="flex flex-wrap items-center gap-3">
          <div className={`flex items-center gap-1 p-1 rounded-lg ${isDark ? 'bg-slate-950' : 'bg-slate-100'}`}>
            <button
              type="button"
              onClick={() => setExtractScope('all')}
              className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                extractScope === 'all'
                  ? isDark ? 'bg-slate-800 text-white' : 'bg-white text-slate-900 shadow-sm'
                  : textMuted
              }`}
            >
              All Pages ({pageCount})
            </button>
            <button
              type="button"
              onClick={() => setExtractScope('selected')}
              className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                extractScope === 'selected'
                  ? isDark ? 'bg-slate-800 text-white' : 'bg-white text-slate-900 shadow-sm'
                  : textMuted
              }`}
            >
              Selected Pages
            </button>
          </div>

          {extractScope === 'selected' && (
            <div className="flex flex-wrap gap-1">
              {Array.from({ length: pageCount }, (_, i) => i + 1).map((p) => {
                const active = selectedPages.has(p);
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() =>
                      setSelectedPages((prev) => {
                        const next = new Set(prev);
                        if (next.has(p)) next.delete(p);
                        else next.add(p);
                        return next;
                      })
                    }
                    className={`w-7 h-7 rounded border text-xs font-mono cursor-pointer ${
                      active
                        ? 'bg-blue-600 border-blue-500 text-white'
                        : isDark ? 'border-slate-800 text-slate-300' : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {ocrStatus && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-teal-500 font-medium">{ocrStatus}</span>
              <span className={`tabular-nums ${textMuted}`}>{ocrProgress}%</span>
            </div>
            <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full bg-teal-500 transition-all duration-200"
                style={{ width: `${ocrProgress}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {extractedPages.length > 0 && (
        <div className={`rounded-xl border p-5 space-y-4 ${surface}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="relative flex-1 max-w-sm">
              <Search className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 ${textMuted}`} />
              <input
                type="text"
                value={textFilter}
                onChange={(e) => setTextFilter(e.target.value)}
                placeholder="Search inside extracted text..."
                className={`w-full pl-8 pr-3 py-1.5 rounded-lg border text-xs outline-none ${
                  isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyText}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                  isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy All'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerBlobDownload(
                    new Blob([fullTextOutput], { type: 'text/plain;charset=utf-8' }),
                    `${cleanBase}_extracted.txt`,
                    'text/plain'
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download TXT</span>
              </button>
            </div>
          </div>

          <div className="space-y-3 max-h-[52vh] overflow-y-auto pr-1">
            {filteredExtracted.map((p) => (
              <div
                key={p.pageNumber}
                className={`p-4 rounded-lg border ${
                  isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className={`text-xs font-semibold mb-2 tabular-nums ${textMuted}`}>
                  Page {p.pageNumber}
                </div>
                <pre className={`text-xs whitespace-pre-wrap font-sans leading-relaxed ${textPrimary}`}>
                  {p.text || '(No selectable text on this page)'}
                </pre>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
