import React, { useEffect, useRef, useState } from 'react';
import {
  Combine,
  Scissors,
  Minimize2,
  Upload,
  GripVertical,
  Trash2,
  Download,
  Save,
  Eye,
  Archive,
  FileText,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import {
  inspectPdf,
  mergePdfFiles,
  splitPdfFile,
  compressPdfFile,
  bundleFilesAsZip,
  formatFileSize,
  triggerBlobDownload,
  CompressionLevel,
  CompressionResult,
  SplitPdfOutput,
} from '../../services/pdfMasterEngine';
import { PdfMasterDocMeta, loadPrivatePdfBytes } from '../../services/pdfMasterStorage';

interface PdfMergeSplitCompressViewProps {
  isDark: boolean;
  mode: 'merge' | 'split' | 'compress';
  docName: string;
  pageCount: number;
  pdfBytes: Uint8Array | null;
  libraryDocs: PdfMasterDocMeta[];
  userId?: string | null;
  onSaveEditedCopy: (newBytes: Uint8Array, suggestedName: string, actionLabel: string) => Promise<void>;
  onRequestUpload: () => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

interface MergeQueueItem {
  id: string;
  name: string;
  size: number;
  pageCount: number;
  bytes: Uint8Array;
}

export const PdfMergeSplitCompressView: React.FC<PdfMergeSplitCompressViewProps> = ({
  isDark,
  mode,
  docName,
  pageCount,
  pdfBytes,
  libraryDocs,
  userId,
  onSaveEditedCopy,
  onRequestUpload,
  onNotify,
}) => {
  const surface = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const textPrimary = isDark ? 'text-slate-100' : 'text-slate-900';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';

  // ---- MERGE STATE ----
  const [mergeQueue, setMergeQueue] = useState<MergeQueueItem[]>([]);
  const [dragMergeIdx, setDragMergeIdx] = useState<number | null>(null);
  const [mergedBytes, setMergedBytes] = useState<Uint8Array | null>(null);
  const [mergedPreviewUrl, setMergedPreviewUrl] = useState<string | null>(null);
  const [mergeBusy, setMergeBusy] = useState(false);
  const [mergeProgress, setMergeProgress] = useState(0);
  const mergeFileRef = useRef<HTMLInputElement>(null);

  // ---- SPLIT STATE ----
  const [splitMode, setSplitMode] = useState<'individual' | 'selected' | 'ranges' | 'every_n'>('ranges');
  const [selectedSplitPages, setSelectedSplitPages] = useState<Set<number>>(new Set([1]));
  const [rangeString, setRangeString] = useState('1-1');
  const [everyN, setEveryN] = useState(2);
  const [splitOutputs, setSplitOutputs] = useState<SplitPdfOutput[]>([]);
  const [splitBusy, setSplitBusy] = useState(false);

  // ---- COMPRESS STATE ----
  const [compressLevel, setCompressLevel] = useState<CompressionLevel>('medium');
  const [compressProgress, setCompressProgress] = useState(0);
  const [compressBusy, setCompressBusy] = useState(false);
  const [compressResult, setCompressResult] = useState<CompressionResult | null>(null);

  useEffect(() => {
    setSplitOutputs([]);
    setCompressResult(null);
    if (pageCount > 0) {
      setRangeString(pageCount > 1 ? `1-${Math.ceil(pageCount / 2)}, ${Math.ceil(pageCount / 2) + 1}-${pageCount}` : '1');
      setSelectedSplitPages(new Set([1]));
    }
  }, [pdfBytes, pageCount]);

  useEffect(() => {
    return () => {
      if (mergedPreviewUrl) URL.revokeObjectURL(mergedPreviewUrl);
    };
  }, [mergedPreviewUrl]);

  const addFilesToMerge = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    const added: MergeQueueItem[] = [];
    for (const f of arr) {
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const info = await inspectPdf(bytes, f.name);
        added.push({
          id: `mq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: f.name,
          size: bytes.byteLength,
          pageCount: info.pageCount,
          bytes,
        });
      } catch (err: any) {
        onNotify('error', err?.message || `Skipped invalid PDF "${f.name}".`);
      }
    }
    if (added.length > 0) {
      setMergeQueue((prev) => [...prev, ...added]);
      setMergedBytes(null);
    }
  };

  const addLibraryDocToMerge = async (doc: PdfMasterDocMeta) => {
    const bytes = await loadPrivatePdfBytes(doc.id, userId);
    if (!bytes) {
      onNotify('error', `Local bytes for "${doc.name}" were not found on this browser.`);
      return;
    }
    setMergeQueue((prev) => [
      ...prev,
      {
        id: `mq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: doc.name,
        size: bytes.byteLength,
        pageCount: doc.pageCount,
        bytes,
      },
    ]);
    setMergedBytes(null);
  };

  const handleRunMerge = async () => {
    if (mergeQueue.length < 2) {
      onNotify('error', 'Add at least 2 PDF files to merge.');
      return;
    }
    setMergeBusy(true);
    setMergeProgress(5);
    try {
      const out = await mergePdfFiles(
        mergeQueue.map((m) => ({ name: m.name, bytes: m.bytes })),
        setMergeProgress
      );
      setMergedBytes(out);
      if (mergedPreviewUrl) URL.revokeObjectURL(mergedPreviewUrl);
      const blob = new Blob([out as BlobPart], { type: 'application/pdf' });
      setMergedPreviewUrl(URL.createObjectURL(blob));
      onNotify('success', `Merged ${mergeQueue.length} PDFs (${formatFileSize(out.byteLength)}).`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Merge failed.');
    } finally {
      setMergeBusy(false);
    }
  };

  const handleRunSplit = async () => {
    if (!pdfBytes) return;
    setSplitBusy(true);
    try {
      const outputs = await splitPdfFile(pdfBytes, docName, splitMode, {
        selectedPages: Array.from(selectedSplitPages),
        rangeString,
        everyN,
      });
      setSplitOutputs(outputs);
      onNotify('success', `Created ${outputs.length} split PDF ${outputs.length === 1 ? 'file' : 'files'}.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Split failed.');
    } finally {
      setSplitBusy(false);
    }
  };

  const handleRunCompress = async () => {
    if (!pdfBytes) return;
    setCompressBusy(true);
    setCompressProgress(5);
    setCompressResult(null);
    try {
      const res = await compressPdfFile(pdfBytes, compressLevel, setCompressProgress);
      setCompressResult(res);
      onNotify(res.didCompress ? 'success' : 'info', res.note);
    } catch (err: any) {
      onNotify('error', err?.message || 'Compression failed.');
    } finally {
      setCompressBusy(false);
    }
  };

  // ============================================================================
  // MERGE VIEW
  // ============================================================================
  if (mode === 'merge') {
    const totalMergePages = mergeQueue.reduce((acc, q) => acc + q.pageCount, 0);
    return (
      <div className="p-5 sm:p-6 max-w-5xl mx-auto space-y-5">
        <div className={`rounded-xl border p-5 ${surface}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h2 className={`text-base font-semibold flex items-center gap-2 ${textPrimary}`}>
                <Combine className="w-4.5 h-4.5 text-indigo-500" />
                Merge Multiple PDFs
              </h2>
              <p className={`text-xs mt-0.5 ${textMuted}`}>
                Upload PDFs or pick from your library, drag rows to set order, then merge and preview.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={mergeFileRef}
                type="file"
                accept="application/pdf,.pdf"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) {
                    addFilesToMerge(e.target.files);
                    e.target.value = '';
                  }
                }}
              />
              <button
                type="button"
                onClick={() => mergeFileRef.current?.click()}
                className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Add PDF Files</span>
              </button>
            </div>
          </div>

          {libraryDocs.length > 0 && (
            <div className="mb-4">
              <p className={`text-xs font-medium mb-2 ${textMuted}`}>Quick-add from your library:</p>
              <div className="flex flex-wrap gap-1.5">
                {libraryDocs.slice(0, 8).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => addLibraryDocToMerge(d)}
                    className={`px-2.5 py-1 rounded-md border text-xs cursor-pointer transition-colors ${
                      isDark
                        ? 'border-slate-700 bg-slate-950 text-slate-200 hover:border-blue-500'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-500'
                    }`}
                  >
                    + {d.name} ({d.pageCount}p)
                  </button>
                ))}
              </div>
            </div>
          )}

          {mergeQueue.length === 0 ? (
            <div
              className={`border-2 border-dashed rounded-xl p-8 text-center ${
                isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'
              }`}
            >
              <p className="text-sm font-medium">No PDFs queued for merging</p>
              <p className="text-xs mt-1">Add 2 or more PDF files above. Drag items to reorder them.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {mergeQueue.map((item, idx) => (
                <div
                  key={item.id}
                  draggable
                  onDragStart={() => setDragMergeIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragMergeIdx === null || dragMergeIdx === idx) return;
                    setMergeQueue((prev) => {
                      const next = [...prev];
                      const [moved] = next.splice(dragMergeIdx, 1);
                      next.splice(idx, 0, moved);
                      return next;
                    });
                    setDragMergeIdx(null);
                    setMergedBytes(null);
                  }}
                  className={`px-3 py-2.5 rounded-lg border flex items-center justify-between gap-3 cursor-move ${
                    isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <GripVertical className={`w-4 h-4 shrink-0 ${textMuted}`} />
                    <span className={`text-xs font-mono w-5 tabular-nums ${textMuted}`}>{idx + 1}.</span>
                    <FileText className="w-4 h-4 text-rose-500 shrink-0" />
                    <div className="min-w-0">
                      <div className={`text-xs font-medium truncate ${textPrimary}`}>{item.name}</div>
                      <div className={`text-[11px] tabular-nums ${textMuted}`}>
                        {item.pageCount} pages · {formatFileSize(item.size)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMergeQueue((prev) => prev.filter((q) => q.id !== item.id));
                      setMergedBytes(null);
                    }}
                    className="p-1.5 rounded text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    title="Remove file"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}

              <div className="pt-3 flex flex-wrap items-center justify-between gap-3">
                <div className={`text-xs tabular-nums ${textMuted}`}>
                  {mergeQueue.length} files · {totalMergePages} total pages
                </div>
                <button
                  type="button"
                  disabled={mergeBusy || mergeQueue.length < 2}
                  onClick={handleRunMerge}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium disabled:opacity-40 cursor-pointer"
                >
                  {mergeBusy ? `Merging (${mergeProgress}%)...` : 'Merge PDFs'}
                </button>
              </div>
            </div>
          )}
        </div>

        {mergedBytes && mergedPreviewUrl && (
          <div className={`rounded-xl border p-5 space-y-3 ${surface}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className={`text-sm font-semibold flex items-center gap-2 ${textPrimary}`}>
                <Eye className="w-4 h-4 text-emerald-500" />
                Merged PDF Ready ({formatFileSize(mergedBytes.byteLength)})
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onSaveEditedCopy(mergedBytes, `merged_${Date.now()}.pdf`, 'Merged PDF')
                  }
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save to Library</span>
                </button>
                <button
                  type="button"
                  onClick={() => triggerBlobDownload(mergedBytes, 'merged_document.pdf')}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                    isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Merged PDF</span>
                </button>
              </div>
            </div>
            <iframe
              src={mergedPreviewUrl}
              title="Merged PDF Preview"
              className="w-full h-96 rounded-lg border border-slate-700 bg-white"
            />
          </div>
        )}
      </div>
    );
  }

  // Require an active PDF for Split & Compress
  if (!pdfBytes) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center">
        <FileText className={`w-12 h-12 mb-3 opacity-40 ${textMuted}`} />
        <h3 className={`text-base font-semibold ${textPrimary}`}>
          {mode === 'split' ? 'Select a PDF to split' : 'Select a PDF to compress'}
        </h3>
        <p className={`text-xs mt-1 max-w-sm ${textMuted}`}>
          Upload a PDF or open one from your library to continue.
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

  // ============================================================================
  // SPLIT VIEW
  // ============================================================================
  if (mode === 'split') {
    return (
      <div className="p-5 sm:p-6 max-w-4xl mx-auto space-y-5">
        <div className={`rounded-xl border p-5 space-y-4 ${surface}`}>
          <div>
            <h2 className={`text-base font-semibold flex items-center gap-2 ${textPrimary}`}>
              <Scissors className="w-4.5 h-4.5 text-rose-500" />
              Split PDF — {docName}
            </h2>
            <p className={`text-xs mt-0.5 tabular-nums ${textMuted}`}>
              {pageCount} pages · {formatFileSize(pdfBytes.byteLength)}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                { id: 'ranges', label: 'Custom Ranges' },
                { id: 'selected', label: 'Selected Pages' },
                { id: 'every_n', label: 'Every N Pages' },
                { id: 'individual', label: 'Every Page (1 each)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSplitMode(opt.id)}
                className={`px-3 py-2.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                  splitMode === opt.id
                    ? 'border-blue-500 bg-blue-500/15 text-blue-500'
                    : isDark
                      ? 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {splitMode === 'ranges' && (
            <div>
              <label className={`block text-xs font-medium mb-1.5 ${textPrimary}`}>
                Page Ranges (comma-separated, e.g. 1-3, 5, 7-9)
              </label>
              <input
                type="text"
                value={rangeString}
                onChange={(e) => setRangeString(e.target.value)}
                className={`w-full px-3 py-2 rounded-lg border text-xs outline-none ${
                  isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
            </div>
          )}

          {splitMode === 'selected' && (
            <div>
              <p className={`text-xs font-medium mb-2 ${textPrimary}`}>Click pages to extract:</p>
              <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                {Array.from({ length: pageCount }, (_, i) => i + 1).map((p) => {
                  const active = selectedSplitPages.has(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() =>
                        setSelectedSplitPages((prev) => {
                          const next = new Set(prev);
                          if (next.has(p)) next.delete(p);
                          else next.add(p);
                          return next;
                        })
                      }
                      className={`w-9 h-9 rounded-lg border text-xs font-mono tabular-nums cursor-pointer ${
                        active
                          ? 'bg-blue-600 border-blue-500 text-white'
                          : isDark
                            ? 'bg-slate-950 border-slate-800 text-slate-300'
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {splitMode === 'every_n' && (
            <div className="flex items-center gap-3">
              <label className={`text-xs font-medium ${textPrimary}`}>Split every</label>
              <input
                type="number"
                min={1}
                max={Math.max(1, pageCount)}
                value={everyN}
                onChange={(e) => setEveryN(Math.max(1, parseInt(e.target.value, 10) || 1))}
                className={`w-20 px-2.5 py-1.5 rounded-lg border text-xs tabular-nums outline-none ${
                  isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
              <span className={`text-xs ${textMuted}`}>pages</span>
            </div>
          )}

          <button
            type="button"
            disabled={splitBusy}
            onClick={handleRunSplit}
            className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            {splitBusy ? 'Splitting PDF...' : 'Split PDF Now'}
          </button>
        </div>

        {splitOutputs.length > 0 && (
          <div className={`rounded-xl border p-5 space-y-3 ${surface}`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className={`text-sm font-semibold ${textPrimary}`}>
                Resulting PDFs ({splitOutputs.length})
              </h3>
              {splitOutputs.length > 1 && (
                <button
                  type="button"
                  onClick={async () => {
                    const zip = await bundleFilesAsZip(
                      splitOutputs.map((o) => ({ name: o.name, bytes: o.bytes }))
                    );
                    triggerBlobDownload(zip, `${docName.replace(/\.pdf$/i, '')}_split.zip`, 'application/zip');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>Download All (ZIP)</span>
                </button>
              )}
            </div>
            <div className="space-y-2">
              {splitOutputs.map((out, idx) => (
                <div
                  key={idx}
                  className={`px-3 py-2.5 rounded-lg border flex items-center justify-between gap-3 ${
                    isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="min-w-0">
                    <div className={`text-xs font-medium truncate ${textPrimary}`}>{out.name}</div>
                    <div className={`text-[11px] tabular-nums ${textMuted}`}>
                      {out.pageCount} {out.pageCount === 1 ? 'page' : 'pages'} · {formatFileSize(out.bytes.byteLength)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSaveEditedCopy(out.bytes, out.name, 'Split PDF')}
                      className={`px-2.5 py-1.5 rounded-md border text-xs cursor-pointer ${
                        isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerBlobDownload(out.bytes, out.name)}
                      className="px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // COMPRESS VIEW
  // ============================================================================
  return (
    <div className="p-5 sm:p-6 max-w-4xl mx-auto space-y-5">
      <div className={`rounded-xl border p-5 space-y-4 ${surface}`}>
        <div>
          <h2 className={`text-base font-semibold flex items-center gap-2 ${textPrimary}`}>
            <Minimize2 className="w-4.5 h-4.5 text-emerald-500" />
            Compress PDF — {docName}
          </h2>
          <p className={`text-xs mt-0.5 tabular-nums ${textMuted}`}>
            Original file size: <strong className={textPrimary}>{formatFileSize(pdfBytes.byteLength)}</strong> · {pageCount} pages
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {(
            [
              { id: 'high', title: 'High Compression', desc: 'Smallest size for image-heavy PDFs (lower DPI)' },
              { id: 'medium', title: 'Medium Compression', desc: 'Balanced clarity and reduced file size' },
              { id: 'low', title: 'Low Compression', desc: 'High visual fidelity with light optimization' },
              { id: 'original', title: 'Original Quality', desc: 'Lossless PDF stream repackaging only' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setCompressLevel(opt.id)}
              className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                compressLevel === opt.id
                  ? 'border-emerald-500 bg-emerald-500/10'
                  : isDark
                    ? 'border-slate-800 bg-slate-950 hover:border-slate-700'
                    : 'border-slate-200 bg-slate-50 hover:border-slate-300'
              }`}
            >
              <div className={`text-xs font-semibold ${textPrimary}`}>{opt.title}</div>
              <div className={`text-[11px] mt-1 leading-relaxed ${textMuted}`}>{opt.desc}</div>
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={compressBusy}
          onClick={handleRunCompress}
          className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
        >
          {compressBusy ? `Compressing (${compressProgress}%)...` : 'Run Compression'}
        </button>
      </div>

      {compressResult && (
        <div className={`rounded-xl border p-5 space-y-4 ${surface}`}>
          <div className="flex items-start gap-3">
            {compressResult.didCompress ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
            )}
            <div>
              <h3 className={`text-sm font-semibold ${textPrimary}`}>
                {compressResult.didCompress
                  ? `Compressed Successfully (${compressResult.savedPercent}% smaller)`
                  : 'File Size Did Not Decrease'}
              </h3>
              <p className={`text-xs mt-0.5 leading-relaxed ${textMuted}`}>{compressResult.note}</p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className={`p-3 rounded-lg border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
              <div className={`text-[11px] ${textMuted}`}>Original Size</div>
              <div className={`text-sm font-semibold mt-0.5 tabular-nums ${textPrimary}`}>
                {formatFileSize(compressResult.originalSize)}
              </div>
            </div>
            <div className={`p-3 rounded-lg border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
              <div className={`text-[11px] ${textMuted}`}>Resulting Size</div>
              <div className={`text-sm font-semibold mt-0.5 tabular-nums ${textPrimary}`}>
                {formatFileSize(compressResult.compressedSize)}
              </div>
            </div>
            <div className={`p-3 rounded-lg border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
              <div className={`text-[11px] ${textMuted}`}>Actual Reduction</div>
              <div
                className={`text-sm font-semibold mt-0.5 tabular-nums ${
                  compressResult.didCompress ? 'text-emerald-500' : 'text-amber-500'
                }`}
              >
                {compressResult.didCompress
                  ? `-${formatFileSize(compressResult.savedBytes)} (${compressResult.savedPercent}%)`
                  : '0% (Not reduced)'}
              </div>
            </div>
          </div>

          {compressResult.didCompress && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onSaveEditedCopy(
                    compressResult.bytes,
                    `${docName.replace(/\.pdf$/i, '')}_compressed.pdf`,
                    `Compressed (-${compressResult.savedPercent}%)`
                  )
                }
                className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Compressed Copy</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerBlobDownload(
                    compressResult.bytes,
                    `${docName.replace(/\.pdf$/i, '')}_compressed.pdf`
                  )
                }
                className={`px-3.5 py-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                  isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Compressed PDF</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
