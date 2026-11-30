import {
  PDFDocument,
  StandardFonts,
  rgb,
  degrees,
} from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Document, Packer, Paragraph, HeadingLevel, TextRun } from 'docx';
import { jsPDF } from 'jspdf';
import mammoth from 'mammoth';
import JSZip from 'jszip';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

// ============================================================================
// Types
// ============================================================================

export interface PdfInspectionResult {
  pageCount: number;
  title: string;
  author: string;
}

export interface PdfPageText {
  pageNumber: number;
  text: string;
}

export interface PdfTextLayerItem {
  str: string;
  x: number; // normalized 0..1
  y: number; // normalized 0..1 from top
  width: number; // normalized 0..1
  height: number; // normalized 0..1
  fontSizePx: number;
}

export interface SplitPdfOutput {
  name: string;
  bytes: Uint8Array;
  pageCount: number;
  pageLabel: string;
}

export type CompressionLevel = 'high' | 'medium' | 'low' | 'original';

export interface CompressionResult {
  bytes: Uint8Array;
  originalSize: number;
  compressedSize: number;
  savedBytes: number;
  savedPercent: number;
  didCompress: boolean;
  note: string;
}

export interface SignaturePlacement {
  pageNumber: number; // 1-indexed
  imageDataUrl: string; // PNG data URL
  xNorm: number; // 0..1 from left
  yNorm: number; // 0..1 from top
  widthNorm: number; // 0..1 of page width
  heightNorm: number; // 0..1 of page height
}

export type AnnotationToolType =
  | 'highlight'
  | 'underline'
  | 'strikethrough'
  | 'textbox'
  | 'comment'
  | 'pen'
  | 'arrow'
  | 'rect'
  | 'ellipse';

export interface PdfAnnotationItem {
  id: string;
  pageNumber: number; // 1-indexed
  type: AnnotationToolType;
  color: string; // hex e.g. #facc15
  strokeWidth?: number;
  // Normalized 0..1 coordinates from top-left
  x: number;
  y: number;
  width?: number;
  height?: number;
  endX?: number;
  endY?: number;
  text?: string;
  points?: Array<{ x: number; y: number }>;
}

export interface OrganizePageSpec {
  id: string;
  sourceDocId: string;
  sourceBytes: Uint8Array;
  sourcePageIndex: number; // 0-indexed
  rotationDelta: number; // 0, 90, 180, 270
  label: string;
}

// ============================================================================
// Validation & Helpers
// ============================================================================

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validatePdfBytes(bytes: Uint8Array, fileName = 'document.pdf'): void {
  if (!bytes || bytes.byteLength < 8) {
    throw new Error(`"${fileName}" is empty or too small to be a valid PDF file.`);
  }
  // Check for %PDF- within first 1024 bytes (per PDF spec)
  const headerSlice = bytes.slice(0, Math.min(bytes.byteLength, 1024));
  const headerStr = new TextDecoder('latin1').decode(headerSlice);
  if (!headerStr.includes('%PDF-')) {
    throw new Error(`"${fileName}" does not appear to be a valid PDF file (missing %PDF header).`);
  }
}

function classifyPdfError(err: any, fileName = 'PDF'): Error {
  const msg = String(err?.message || err || '');
  const name = String(err?.name || '');
  if (
    name === 'PasswordException' ||
    msg.toLowerCase().includes('encrypted') ||
    msg.toLowerCase().includes('password')
  ) {
    return new Error(
      `"${fileName}" is password-protected or encrypted. Remove encryption before editing in PDF Master.`
    );
  }
  if (
    name === 'InvalidPDFException' ||
    msg.toLowerCase().includes('invalid pdf') ||
    msg.toLowerCase().includes('failed to parse')
  ) {
    return new Error(
      `"${fileName}" appears to be corrupted or uses an unsupported PDF structure.`
    );
  }
  return new Error(msg || `Failed to process "${fileName}".`);
}

function hexToRgbNorm(hex: string): { r: number; g: number; b: number } {
  const clean = (hex || '#ef4444').replace('#', '').trim();
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 0.94, g: 0.27, b: 0.27 };
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

function cloneUint8(bytes: Uint8Array): Uint8Array {
  return new Uint8Array(bytes.slice(0));
}

export function triggerBlobDownload(bytes: Uint8Array | Blob, filename: string, mimeType = 'application/pdf'): void {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes as BlobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

// ============================================================================
// 1. Inspect & Render (PDF.js)
// ============================================================================

export async function inspectPdf(bytes: Uint8Array, fileName = 'document.pdf'): Promise<PdfInspectionResult> {
  validatePdfBytes(bytes, fileName);
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
    return {
      pageCount: doc.getPageCount(),
      title: doc.getTitle() || fileName.replace(/\.pdf$/i, ''),
      author: doc.getAuthor() || '',
    };
  } catch (err) {
    throw classifyPdfError(err, fileName);
  }
}

export async function loadPdfJsDocument(bytes: Uint8Array): Promise<pdfjsLib.PDFDocumentProxy> {
  try {
    const loadingTask = pdfjsLib.getDocument({ data: cloneUint8(bytes) });
    return await loadingTask.promise;
  } catch (err) {
    throw classifyPdfError(err);
  }
}

export async function destroyPdfJsDocument(doc: pdfjsLib.PDFDocumentProxy | null | undefined): Promise<void> {
  if (!doc) return;
  try {
    const anyDoc = doc as unknown as { destroy?: () => Promise<void>; cleanup?: () => Promise<void> };
    if (typeof anyDoc.destroy === 'function') {
      await anyDoc.destroy();
    } else if (typeof anyDoc.cleanup === 'function') {
      await anyDoc.cleanup();
    }
  } catch {
    // ignore cleanup errors
  }
}

export async function renderPdfPageToCanvas(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale = 1.25,
  rotationOffset = 0
): Promise<{ width: number; height: number; baseWidth: number; baseHeight: number }> {
  const page = await pdfDoc.getPage(pageNumber);
  const totalRotation = (page.rotate + rotationOffset + 360) % 360;
  const baseViewport = page.getViewport({ scale: 1, rotation: totalRotation });
  const viewport = page.getViewport({ scale, rotation: totalRotation });

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  return {
    width: canvas.width,
    height: canvas.height,
    baseWidth: baseViewport.width,
    baseHeight: baseViewport.height,
  };
}

export async function renderPdfPageThumbnailDataUrl(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  targetWidth = 220,
  rotationOffset = 0
): Promise<string> {
  const page = await pdfDoc.getPage(pageNumber);
  const totalRotation = (page.rotate + rotationOffset + 360) % 360;
  const unscaled = page.getViewport({ scale: 1, rotation: totalRotation });
  const scale = Math.max(0.2, targetWidth / Math.max(1, unscaled.width));
  const viewport = page.getViewport({ scale, rotation: totalRotation });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  return canvas.toDataURL('image/jpeg', 0.78);
}

export async function getPdfPageTextLayer(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  scale = 1.25
): Promise<PdfTextLayerItem[]> {
  const page = await pdfDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const textContent = await page.getTextContent();
  const items: PdfTextLayerItem[] = [];

  for (const rawItem of textContent.items as any[]) {
    if (!rawItem || typeof rawItem.str !== 'string' || !rawItem.str.trim()) continue;
    const tx = pdfjsLib.Util.transform(viewport.transform, rawItem.transform);
    const fontHeight = Math.hypot(tx[2], tx[3]) || 12;
    const x = tx[4];
    const y = tx[5] - fontHeight;
    const width = (rawItem.width || 0) * scale;

    items.push({
      str: rawItem.str,
      x: Math.max(0, Math.min(1, x / viewport.width)),
      y: Math.max(0, Math.min(1, y / viewport.height)),
      width: Math.max(0.005, Math.min(1, width / viewport.width)),
      height: Math.max(0.008, Math.min(0.2, fontHeight / viewport.height)),
      fontSizePx: Math.max(8, fontHeight),
    });
  }

  return items;
}

// ============================================================================
// 2. Merge PDF
// ============================================================================

export async function mergePdfFiles(
  files: Array<{ name: string; bytes: Uint8Array }>,
  onProgress?: (pct: number) => void
): Promise<Uint8Array> {
  if (files.length < 2) {
    throw new Error('Select at least 2 PDF files to merge.');
  }
  const merged = await PDFDocument.create();
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    validatePdfBytes(file.bytes, file.name);
    let src: PDFDocument;
    try {
      src = await PDFDocument.load(file.bytes, { ignoreEncryption: false });
    } catch (err) {
      throw classifyPdfError(err, file.name);
    }
    const copied = await merged.copyPages(src, src.getPageIndices());
    copied.forEach((p) => merged.addPage(p));
    onProgress?.(Math.round(((i + 1) / files.length) * 100));
  }
  return await merged.save({ useObjectStreams: true });
}

// ============================================================================
// 3. Split PDF
// ============================================================================

export function parsePageRanges(rangeStr: string, totalPages: number): number[][] {
  const parts = rangeStr
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    throw new Error('Enter at least one page number or range (e.g. "1-3, 5, 7-9").');
  }
  const groups: number[][] = [];
  for (const part of parts) {
    if (part.includes('-')) {
      const [startStr, endStr] = part.split('-').map((s) => s.trim());
      const start = parseInt(startStr, 10);
      const end = parseInt(endStr, 10);
      if (
        Number.isNaN(start) ||
        Number.isNaN(end) ||
        start < 1 ||
        end > totalPages ||
        start > end
      ) {
        throw new Error(`Invalid range "${part}". Document has ${totalPages} pages.`);
      }
      const pages: number[] = [];
      for (let p = start; p <= end; p++) pages.push(p);
      groups.push(pages);
    } else {
      const p = parseInt(part, 10);
      if (Number.isNaN(p) || p < 1 || p > totalPages) {
        throw new Error(`Invalid page "${part}". Document has ${totalPages} pages.`);
      }
      groups.push([p]);
    }
  }
  return groups;
}

export async function splitPdfFile(
  bytes: Uint8Array,
  baseName: string,
  mode: 'individual' | 'selected' | 'ranges' | 'every_n',
  options: {
    selectedPages?: number[];
    rangeString?: string;
    everyN?: number;
  }
): Promise<SplitPdfOutput[]> {
  validatePdfBytes(bytes, baseName);
  let src: PDFDocument;
  try {
    src = await PDFDocument.load(bytes, { ignoreEncryption: false });
  } catch (err) {
    throw classifyPdfError(err, baseName);
  }
  const total = src.getPageCount();
  const cleanBase = baseName.replace(/\.pdf$/i, '');

  let groups: Array<{ pages: number[]; label: string }> = [];

  if (mode === 'individual') {
    for (let p = 1; p <= total; p++) {
      groups.push({ pages: [p], label: `page-${p}` });
    }
  } else if (mode === 'selected') {
    const unique = Array.from(new Set((options.selectedPages || []).filter((p) => p >= 1 && p <= total))).sort(
      (a, b) => a - b
    );
    if (unique.length === 0) {
      throw new Error('Select at least one page to extract.');
    }
    groups.push({ pages: unique, label: `pages-${unique.join('_')}` });
  } else if (mode === 'ranges') {
    const parsed = parsePageRanges(options.rangeString || '', total);
    groups = parsed.map((pages) => ({
      pages,
      label: pages.length === 1 ? `page-${pages[0]}` : `pages-${pages[0]}-${pages[pages.length - 1]}`,
    }));
  } else if (mode === 'every_n') {
    const n = Math.max(1, Math.trunc(options.everyN || 1));
    for (let start = 1; start <= total; start += n) {
      const end = Math.min(total, start + n - 1);
      const pages: number[] = [];
      for (let p = start; p <= end; p++) pages.push(p);
      groups.push({
        pages,
        label: start === end ? `page-${start}` : `pages-${start}-${end}`,
      });
    }
  }

  const outputs: SplitPdfOutput[] = [];
  for (const grp of groups) {
    const outDoc = await PDFDocument.create();
    const indices = grp.pages.map((p) => p - 1);
    const copied = await outDoc.copyPages(src, indices);
    copied.forEach((page) => outDoc.addPage(page));
    const saved = await outDoc.save({ useObjectStreams: true });
    outputs.push({
      name: `${cleanBase}_${grp.label}.pdf`,
      bytes: saved,
      pageCount: grp.pages.length,
      pageLabel: grp.label.replace(/-/g, ' '),
    });
  }

  return outputs;
}

export async function bundleFilesAsZip(
  files: Array<{ name: string; bytes: Uint8Array | Blob }>
): Promise<Blob> {
  const zip = new JSZip();
  for (const f of files) {
    zip.file(f.name, f.bytes);
  }
  return await zip.generateAsync({ type: 'blob' });
}

// ============================================================================
// 4. Compress PDF (Real byte-verified compression — never lies about size)
// ============================================================================

export async function compressPdfFile(
  bytes: Uint8Array,
  level: CompressionLevel,
  onProgress?: (pct: number) => void
): Promise<CompressionResult> {
  validatePdfBytes(bytes);
  const originalSize = bytes.byteLength;

  if (level === 'original') {
    onProgress?.(30);
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
    const saved = await doc.save({ useObjectStreams: true, addDefaultPage: false });
    onProgress?.(100);
    const didCompress = saved.byteLength < originalSize;
    const savedBytes = Math.max(0, originalSize - saved.byteLength);
    const savedPercent = originalSize > 0 ? Math.round((savedBytes / originalSize) * 1000) / 10 : 0;
    return {
      bytes: didCompress ? saved : cloneUint8(bytes),
      originalSize,
      compressedSize: didCompress ? saved.byteLength : originalSize,
      savedBytes,
      savedPercent,
      didCompress,
      note: didCompress
        ? 'Original quality preserved with lossless PDF object stream optimization.'
        : 'Original quality kept; this PDF was already structurally optimized (0% reduction).',
    };
  }

  const presetMap: Record<Exclude<CompressionLevel, 'original'>, { scale: number; quality: number }> = {
    high: { scale: 0.95, quality: 0.45 },
    medium: { scale: 1.3, quality: 0.65 },
    low: { scale: 1.65, quality: 0.82 },
  };
  const preset = presetMap[level];

  const pdfDoc = await loadPdfJsDocument(bytes);
  const outDoc = await PDFDocument.create();
  const totalPages = pdfDoc.numPages;

  for (let p = 1; p <= totalPages; p++) {
    const page = await pdfDoc.getPage(p);
    const baseVp = page.getViewport({ scale: 1 });
    const renderVp = page.getViewport({ scale: preset.scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(renderVp.width));
    canvas.height = Math.max(1, Math.floor(renderVp.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable for compression.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: renderVp, canvas }).promise;

    const jpegDataUrl = canvas.toDataURL('image/jpeg', preset.quality);
    const jpegBytes = await fetch(jpegDataUrl).then((r) => r.arrayBuffer());
    const embeddedImg = await outDoc.embedJpg(jpegBytes);

    const outPage = outDoc.addPage([baseVp.width, baseVp.height]);
    outPage.drawImage(embeddedImg, {
      x: 0,
      y: 0,
      width: baseVp.width,
      height: baseVp.height,
    });

    onProgress?.(Math.round((p / totalPages) * 95));
  }

  await destroyPdfJsDocument(pdfDoc);
  const compressedBytes = await outDoc.save({ useObjectStreams: true });
  onProgress?.(100);

  const compressedSize = compressedBytes.byteLength;
  const didCompress = compressedSize < originalSize;
  const savedBytes = originalSize - compressedSize;
  const savedPercent =
    originalSize > 0 ? Math.round((Math.max(0, savedBytes) / originalSize) * 1000) / 10 : 0;

  if (!didCompress) {
    return {
      bytes: compressedBytes,
      originalSize,
      compressedSize,
      savedBytes: 0,
      savedPercent: 0,
      didCompress: false,
      note: `Not compressed: this PDF is already compact (text/vector PDFs often grow when rasterized). Resulting size (${formatFileSize(
        compressedSize
      )}) is not smaller than the original (${formatFileSize(originalSize)}). Try "Original Quality" or keep your original file.`,
    };
  }

  return {
    bytes: compressedBytes,
    originalSize,
    compressedSize,
    savedBytes,
    savedPercent,
    didCompress: true,
    note: `Reduced file size by ${formatFileSize(savedBytes)} (${savedPercent}% smaller).`,
  };
}

// ============================================================================
// 5. Rotate & 10. Organize PDF Pages
// ============================================================================

export async function rotatePdfPages(
  bytes: Uint8Array,
  pageRotationDeltas: Record<number, number> // 1-indexed pageNumber -> delta degrees
): Promise<Uint8Array> {
  validatePdfBytes(bytes);
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const pages = doc.getPages();

  pages.forEach((page, idx) => {
    const delta = pageRotationDeltas[idx + 1] || 0;
    if (delta !== 0) {
      const current = page.getRotation().angle;
      const nextAngle = ((current + delta) % 360 + 360) % 360;
      page.setRotation(degrees(nextAngle));
    }
  });

  return await doc.save({ useObjectStreams: true });
}

export async function organizePdfPages(pageSpecs: OrganizePageSpec[]): Promise<Uint8Array> {
  if (pageSpecs.length === 0) {
    throw new Error('Cannot save a PDF with zero pages.');
  }

  const outDoc = await PDFDocument.create();
  const loadedCache = new Map<string, PDFDocument>();

  for (const spec of pageSpecs) {
    let srcDoc = loadedCache.get(spec.sourceDocId);
    if (!srcDoc) {
      srcDoc = await PDFDocument.load(spec.sourceBytes, { ignoreEncryption: false });
      loadedCache.set(spec.sourceDocId, srcDoc);
    }
    const [copiedPage] = await outDoc.copyPages(srcDoc, [spec.sourcePageIndex]);
    if (spec.rotationDelta) {
      const current = copiedPage.getRotation().angle;
      const nextAngle = ((current + spec.rotationDelta) % 360 + 360) % 360;
      copiedPage.setRotation(degrees(nextAngle));
    }
    outDoc.addPage(copiedPage);
  }

  return await outDoc.save({ useObjectStreams: true });
}

// ============================================================================
// 6. Sign PDF (Personal Signature Placement)
// ============================================================================

export async function applySignaturesToPdf(
  bytes: Uint8Array,
  placements: SignaturePlacement[]
): Promise<Uint8Array> {
  validatePdfBytes(bytes);
  if (placements.length === 0) {
    throw new Error('Place at least one signature on the document before saving.');
  }

  const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const pages = doc.getPages();

  for (const item of placements) {
    const page = pages[item.pageNumber - 1];
    if (!page) continue;

    const imgBytes = await fetch(item.imageDataUrl).then((r) => r.arrayBuffer());
    const isJpeg = item.imageDataUrl.startsWith('data:image/jpeg') || item.imageDataUrl.startsWith('data:image/jpg');
    const embedded = isJpeg ? await doc.embedJpg(imgBytes) : await doc.embedPng(imgBytes);

    const { width: pageW, height: pageH } = page.getSize();
    const sigW = Math.max(24, item.widthNorm * pageW);
    const sigH = Math.max(16, item.heightNorm * pageH);
    const x = item.xNorm * pageW;
    // PDF origin is bottom-left; convert from top-left normalized coords
    const y = pageH - item.yNorm * pageH - sigH;

    page.drawImage(embedded, {
      x,
      y,
      width: sigW,
      height: sigH,
    });
  }

  return await doc.save({ useObjectStreams: true });
}

// ============================================================================
// 7. Annotate PDF (Burn real vector/text annotations into exported PDF)
// ============================================================================

export async function applyAnnotationsToPdf(
  bytes: Uint8Array,
  annotations: PdfAnnotationItem[]
): Promise<Uint8Array> {
  validatePdfBytes(bytes);
  if (annotations.length === 0) {
    throw new Error('Add at least one annotation before exporting.');
  }

  const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();

  for (const ann of annotations) {
    const page = pages[ann.pageNumber - 1];
    if (!page) continue;

    const { width: pageW, height: pageH } = page.getSize();
    const c = hexToRgbNorm(ann.color);
    const pdfColor = rgb(c.r, c.g, c.b);
    const strokeW = ann.strokeWidth || 2.5;

    if (ann.type === 'highlight') {
      const w = (ann.width || 0.2) * pageW;
      const h = (ann.height || 0.035) * pageH;
      const x = ann.x * pageW;
      const y = pageH - ann.y * pageH - h;
      page.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        color: pdfColor,
        opacity: 0.35,
      });
    } else if (ann.type === 'underline' || ann.type === 'strikethrough') {
      const x1 = ann.x * pageW;
      const x2 = (ann.x + (ann.width || 0.2)) * pageW;
      const yOffset = ann.type === 'strikethrough' ? (ann.height || 0.02) * 0.5 : (ann.height || 0.02);
      const y = pageH - (ann.y + yOffset) * pageH;
      page.drawLine({
        start: { x: x1, y },
        end: { x: x2, y },
        thickness: Math.max(1.8, strokeW),
        color: pdfColor,
      });
    } else if (ann.type === 'rect') {
      const w = (ann.width || 0.15) * pageW;
      const h = (ann.height || 0.1) * pageH;
      const x = ann.x * pageW;
      const y = pageH - ann.y * pageH - h;
      page.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        borderColor: pdfColor,
        borderWidth: strokeW,
        color: pdfColor,
        opacity: 0.08,
      });
    } else if (ann.type === 'ellipse') {
      const w = (ann.width || 0.14) * pageW;
      const h = (ann.height || 0.1) * pageH;
      const cx = (ann.x + (ann.width || 0.14) / 2) * pageW;
      const cy = pageH - (ann.y + (ann.height || 0.1) / 2) * pageH;
      page.drawEllipse({
        x: cx,
        y: cy,
        xScale: Math.max(4, w / 2),
        yScale: Math.max(4, h / 2),
        borderColor: pdfColor,
        borderWidth: strokeW,
      });
    } else if (ann.type === 'arrow') {
      const x1 = ann.x * pageW;
      const y1 = pageH - ann.y * pageH;
      const x2 = (ann.endX ?? ann.x + 0.15) * pageW;
      const y2 = pageH - (ann.endY ?? ann.y) * pageH;
      page.drawLine({
        start: { x: x1, y: y1 },
        end: { x: x2, y: y2 },
        thickness: strokeW,
        color: pdfColor,
      });
      // Arrowhead wings
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = 11;
      const wing1 = {
        x: x2 - headLen * Math.cos(angle - Math.PI / 6),
        y: y2 - headLen * Math.sin(angle - Math.PI / 6),
      };
      const wing2 = {
        x: x2 - headLen * Math.cos(angle + Math.PI / 6),
        y: y2 - headLen * Math.sin(angle + Math.PI / 6),
      };
      page.drawLine({ start: { x: x2, y: y2 }, end: wing1, thickness: strokeW, color: pdfColor });
      page.drawLine({ start: { x: x2, y: y2 }, end: wing2, thickness: strokeW, color: pdfColor });
    } else if (ann.type === 'pen' && ann.points && ann.points.length >= 2) {
      for (let i = 1; i < ann.points.length; i++) {
        const prev = ann.points[i - 1];
        const curr = ann.points[i];
        page.drawLine({
          start: { x: prev.x * pageW, y: pageH - prev.y * pageH },
          end: { x: curr.x * pageW, y: pageH - curr.y * pageH },
          thickness: strokeW,
          color: pdfColor,
        });
      }
    } else if (ann.type === 'textbox' && ann.text) {
      const x = ann.x * pageW;
      const fontSize = 12;
      const cleanText = ann.text.replace(/[^\x20-\x7E\n]/g, ' ');
      const lines = cleanText.split('\n');
      const boxW = Math.max(120, Math.min(pageW - x - 12, (ann.width || 0.3) * pageW));
      const boxH = Math.max(26, lines.length * 16 + 12);
      const y = Math.max(8, pageH - ann.y * pageH - boxH);

      page.drawRectangle({
        x,
        y,
        width: boxW,
        height: boxH,
        color: rgb(1, 1, 1),
        opacity: 0.9,
        borderColor: pdfColor,
        borderWidth: 1.2,
      });

      lines.forEach((line, i) => {
        page.drawText(line.slice(0, 90), {
          x: x + 6,
          y: y + boxH - 16 - i * 15,
          size: fontSize,
          font,
          color: pdfColor,
        });
      });
    } else if (ann.type === 'comment' && ann.text) {
      const x = ann.x * pageW;
      const cleanText = ann.text.replace(/[^\x20-\x7E\n]/g, ' ');
      const lines = cleanText.split('\n').slice(0, 5);
      const boxW = Math.min(220, Math.max(130, pageW - x - 16));
      const boxH = lines.length * 14 + 26;
      const y = Math.max(8, pageH - ann.y * pageH - boxH);

      page.drawRectangle({
        x,
        y,
        width: boxW,
        height: boxH,
        color: rgb(1, 0.98, 0.82),
        borderColor: pdfColor,
        borderWidth: 1.5,
      });
      page.drawText('NOTE', {
        x: x + 7,
        y: y + boxH - 13,
        size: 8.5,
        font: boldFont,
        color: pdfColor,
      });
      lines.forEach((line, i) => {
        page.drawText(line.slice(0, 42), {
          x: x + 7,
          y: y + boxH - 27 - i * 13,
          size: 10,
          font,
          color: rgb(0.12, 0.14, 0.18),
        });
      });
    }
  }

  return await doc.save({ useObjectStreams: true });
}

// ============================================================================
// 8 & 9. Extract Text + Optional Tesseract.js OCR + Format Conversions
// ============================================================================

export async function extractTextFromPdf(
  bytes: Uint8Array,
  selectedPages?: number[],
  onProgress?: (pct: number) => void
): Promise<PdfPageText[]> {
  validatePdfBytes(bytes);
  const pdfDoc = await loadPdfJsDocument(bytes);
  const targetPages =
    selectedPages && selectedPages.length > 0
      ? selectedPages.filter((p) => p >= 1 && p <= pdfDoc.numPages).sort((a, b) => a - b)
      : Array.from({ length: pdfDoc.numPages }, (_, i) => i + 1);

  const results: PdfPageText[] = [];
  for (let i = 0; i < targetPages.length; i++) {
    const pageNum = targetPages[i];
    const page = await pdfDoc.getPage(pageNum);
    const content = await page.getTextContent();

    let lastY: number | null = null;
    const lines: string[] = [];
    let currentLine = '';

    for (const item of content.items as any[]) {
      if (!item || typeof item.str !== 'string') continue;
      const y = item.transform?.[5] ?? 0;
      if (lastY !== null && Math.abs(y - lastY) > 6) {
        lines.push(currentLine.trimEnd());
        if (Math.abs(y - lastY) > 18) {
          lines.push(''); // paragraph break
        }
        currentLine = item.str;
      } else {
        if (currentLine && item.str && !currentLine.endsWith(' ') && !item.str.startsWith(' ')) {
          currentLine += ' ';
        }
        currentLine += item.str;
      }
      lastY = y;
    }
    if (currentLine.trim()) lines.push(currentLine.trimEnd());

    results.push({
      pageNumber: pageNum,
      text: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    });
    onProgress?.(Math.round(((i + 1) / targetPages.length) * 100));
  }

  await destroyPdfJsDocument(pdfDoc);
  return results;
}

export async function runOcrOnPdfPages(
  bytes: Uint8Array,
  pageNumbers: number[],
  onProgress?: (status: string, pct: number) => void
): Promise<PdfPageText[]> {
  validatePdfBytes(bytes);
  const { createWorker } = await import('tesseract.js');
  const pdfDoc = await loadPdfJsDocument(bytes);
  const validPages = pageNumbers
    .filter((p) => p >= 1 && p <= pdfDoc.numPages)
    .sort((a, b) => a - b);

  if (validPages.length === 0) {
    await destroyPdfJsDocument(pdfDoc);
    throw new Error('Select at least one valid page for OCR.');
  }

  onProgress?.('Initializing OCR engine (English)...', 5);
  const worker = await createWorker('eng');
  const results: PdfPageText[] = [];

  try {
    for (let i = 0; i < validPages.length; i++) {
      const pageNum = validPages[i];
      onProgress?.(
        `Running OCR on page ${pageNum} (${i + 1}/${validPages.length})...`,
        Math.round(10 + (i / validPages.length) * 85)
      );
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 2.0 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable for OCR.');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;

      const { data } = await worker.recognize(canvas);
      results.push({
        pageNumber: pageNum,
        text: (data?.text || '').trim(),
      });
    }
    onProgress?.('OCR complete.', 100);
    return results;
  } finally {
    await worker.terminate();
    await destroyPdfJsDocument(pdfDoc);
  }
}

export async function convertPdfToImages(
  bytes: Uint8Array,
  baseName: string,
  format: 'png' | 'jpeg',
  scale = 1.8,
  onProgress?: (pct: number) => void
): Promise<Array<{ name: string; blob: Blob; dataUrl: string; pageNumber: number }>> {
  validatePdfBytes(bytes, baseName);
  const pdfDoc = await loadPdfJsDocument(bytes);
  const cleanBase = baseName.replace(/\.pdf$/i, '');
  const outputs: Array<{ name: string; blob: Blob; dataUrl: string; pageNumber: number }> = [];

  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;

    const mime = format === 'png' ? 'image/png' : 'image/jpeg';
    const dataUrl = canvas.toDataURL(mime, format === 'jpeg' ? 0.92 : undefined);
    const blob = await fetch(dataUrl).then((r) => r.blob());
    outputs.push({
      name: `${cleanBase}_page_${p}.${format === 'png' ? 'png' : 'jpg'}`,
      blob,
      dataUrl,
      pageNumber: p,
    });
    onProgress?.(Math.round((p / pdfDoc.numPages) * 100));
  }

  await destroyPdfJsDocument(pdfDoc);
  return outputs;
}

export async function convertImagesToPdf(
  files: File[],
  onProgress?: (pct: number) => void
): Promise<Uint8Array> {
  if (files.length === 0) throw new Error('Select at least one image (PNG, JPG, or WebP).');
  const outDoc = await PDFDocument.create();

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error(`Failed to read image "${file.name}".`));
      reader.readAsDataURL(file);
    });

    // Normalize via canvas so WebP/PNG/JPG all embed reliably
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Unsupported or corrupted image "${file.name}".`));
      el.src = dataUrl;
    });

    const isPng = file.type === 'image/png';
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    if (!isPng) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0);

    const encodedUrl = canvas.toDataURL(isPng ? 'image/png' : 'image/jpeg', 0.92);
    const imgBytes = await fetch(encodedUrl).then((r) => r.arrayBuffer());
    const embedded = isPng ? await outDoc.embedPng(imgBytes) : await outDoc.embedJpg(imgBytes);

    // Fit onto A4 or image aspect ratio cleanly (max 595x842 points, preserving aspect ratio)
    const maxW = 595.28;
    const maxH = 841.89;
    const ratio = Math.min(maxW / embedded.width, maxH / embedded.height, 1);
    const drawW = embedded.width * ratio;
    const drawH = embedded.height * ratio;
    const page = outDoc.addPage([Math.max(drawW + 40, maxW), Math.max(drawH + 40, maxH)]);
    const pSize = page.getSize();
    page.drawImage(embedded, {
      x: (pSize.width - drawW) / 2,
      y: (pSize.height - drawH) / 2,
      width: drawW,
      height: drawH,
    });
    onProgress?.(Math.round(((i + 1) / files.length) * 100));
  }

  return await outDoc.save({ useObjectStreams: true });
}

export async function convertPdfToDocx(
  bytes: Uint8Array,
  title: string,
  onProgress?: (pct: number) => void
): Promise<Blob> {
  const pages = await extractTextFromPdf(bytes, undefined, (p) => onProgress?.(Math.round(p * 0.85)));
  const children: Paragraph[] = [
    new Paragraph({
      text: title.replace(/\.pdf$/i, ''),
      heading: HeadingLevel.HEADING_1,
    }),
  ];

  for (const page of pages) {
    children.push(
      new Paragraph({
        text: `Page ${page.pageNumber}`,
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 240, after: 120 },
      })
    );
    const blocks = (page.text || '(No selectable text on this page — use OCR for scanned pages)').split(/\n\n+/);
    for (const block of blocks) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: block.replace(/\n/g, ' '), size: 22 })],
          spacing: { after: 140 },
        })
      );
    }
  }

  const doc = new Document({
    sections: [{ children }],
  });
  onProgress?.(100);
  return await Packer.toBlob(doc);
}

export async function convertPdfToHtml(bytes: Uint8Array, title: string): Promise<string> {
  const pages = await extractTextFromPdf(bytes);
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const body = pages
    .map(
      (p) =>
        `<section><h2>Page ${p.pageNumber}</h2>${(p.text || '<em>No selectable text on this page.</em>')
          .split(/\n\n+/)
          .map((para) => `<p>${esc(para).replace(/\n/g, '<br/>')}</p>`)
          .join('')}</section>`
    )
    .join('\n');

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><title>${esc(
    title
  )}</title><style>body{font-family:system-ui,sans-serif;max-width:820px;margin:2rem auto;padding:0 1.25rem;line-height:1.65;color:#111827}h1,h2{color:#0f172a}section{margin-bottom:2rem;border-bottom:1px solid #e5e7eb;padding-bottom:1.5rem}</style></head><body><h1>${esc(
    title.replace(/\.pdf$/i, '')
  )}</h1>${body}</body></html>`;
}

export async function convertPdfToMarkdown(bytes: Uint8Array, title: string): Promise<string> {
  const pages = await extractTextFromPdf(bytes);
  const sections = pages.map(
    (p) => `## Page ${p.pageNumber}\n\n${p.text || '_No selectable text found on this page._'}`
  );
  return `# ${title.replace(/\.pdf$/i, '')}\n\n${sections.join('\n\n---\n\n')}`;
}

export async function convertDocxToPdf(docxFile: File): Promise<Uint8Array> {
  const arrayBuffer = await docxFile.arrayBuffer();
  const { value: rawText } = await mammoth.extractRawText({ arrayBuffer });
  const cleanText = (rawText || '').trim();
  if (!cleanText) {
    throw new Error(`No extractable text found in "${docxFile.name}".`);
  }

  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 52;
  const maxWidth = pageWidth - margin * 2;
  let y = margin + 10;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  pdf.text(docxFile.name.replace(/\.docx$/i, ''), margin, y);
  y += 28;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(11);

  const paragraphs = cleanText.split(/\n+/);
  for (const para of paragraphs) {
    const wrapped = pdf.splitTextToSize(para, maxWidth);
    for (const line of wrapped) {
      if (y > pageHeight - margin) {
        pdf.addPage();
        y = margin;
      }
      pdf.text(line, margin, y);
      y += 16;
    }
    y += 8;
  }

  const outArrayBuffer = pdf.output('arraybuffer');
  return new Uint8Array(outArrayBuffer);
}
