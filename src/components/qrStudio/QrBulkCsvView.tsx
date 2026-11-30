import React, { useRef, useState } from 'react';
import Papa from 'papaparse';
import {
  FileSpreadsheet,
  Upload,
  Archive,
  Download,
} from 'lucide-react';
import {
  DEFAULT_QR_CUSTOMIZATION,
  QrCustomization,
  downloadBlob,
  generateBulkQrZip,
} from '../../services/qrStudioEngine';

interface QrBulkCsvViewProps {
  isDark: boolean;
  customization: QrCustomization;
  onRecordBulkDownload: (count: number, format: 'PNG' | 'SVG') => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

const SAMPLE_CSV = `name,value,note
Student Portal,https://portal.example.edu/student-01,Computer Science Dept
Product SKU 1042,https://shop.example.com/p/1042,Smart Desk Lamp
Tech Expo Registration,https://events.example.com/register?id=78,Main Auditorium
Help Desk Phone,tel:+15550148,Campus Support`;

export const QrBulkCsvView: React.FC<QrBulkCsvViewProps> = ({
  isDark,
  customization,
  onRecordBulkDownload,
  onNotify,
}) => {
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [labelCol, setLabelCol] = useState<string>('');
  const [valueCol, setValueCol] = useState<string>('');
  const [exportFormat, setExportFormat] = useState<'png' | 'svg'>('png');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const surface = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const textPrimary = isDark ? 'text-slate-100' : 'text-slate-900';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';
  const inputCls = isDark
    ? 'px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-950 text-slate-100 text-xs outline-none'
    : 'px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-900 text-xs outline-none';

  const parseCsvText = (csvText: string) => {
    const parsed = Papa.parse<Record<string, string>>(csvText.trim(), {
      header: true,
      skipEmptyLines: true,
    });
    if (!parsed.data || parsed.data.length === 0) {
      onNotify('error', 'No data rows found in CSV.');
      return;
    }
    const cols = parsed.meta.fields || Object.keys(parsed.data[0]);
    if (cols.length === 0) {
      onNotify('error', 'CSV must contain a header row.');
      return;
    }
    setHeaders(cols);
    setRows(parsed.data.slice(0, 200));
    const preferredLabel = cols.find((c) => /name|label|title|student|id/i.test(c)) || cols[0];
    const preferredVal = cols.find((c) => /url|link|value|payload|content|qr|phone|email/i.test(c)) || cols[Math.min(1, cols.length - 1)];
    setLabelCol(preferredLabel);
    setValueCol(preferredVal);
    onNotify('success', `Loaded ${Math.min(parsed.data.length, 200)} CSV rows for preview.`);
  };

  const handleFileUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => parseCsvText(String(reader.result || ''));
    reader.onerror = () => onNotify('error', 'Could not read CSV file.');
    reader.readAsText(file);
  };

  const preparedItems = rows
    .map((r, i) => ({
      label: String(r[labelCol] || `row_${i + 1}`).trim(),
      payload: String(r[valueCol] || '').trim(),
    }))
    .filter((item) => item.payload.length > 0);

  const handleGenerateZip = async () => {
    if (preparedItems.length === 0) {
      onNotify('error', 'Select a column with non-empty values to encode.');
      return;
    }
    setBusy(true);
    setProgress(0);
    try {
      const zipBlob = await generateBulkQrZip(
        preparedItems,
        { ...DEFAULT_QR_CUSTOMIZATION, ...customization },
        exportFormat,
        setProgress
      );
      downloadBlob(zipBlob, `ishai_bulk_qr_${preparedItems.length}.zip`);
      onRecordBulkDownload(preparedItems.length, exportFormat.toUpperCase() as 'PNG' | 'SVG');
      onNotify('success', `Downloaded ZIP with ${preparedItems.length} QR codes.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Bulk generation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-5 sm:p-6 max-w-5xl mx-auto space-y-5">
      <div className={`rounded-xl border p-5 space-y-4 ${surface}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className={`text-base font-semibold flex items-center gap-2 ${textPrimary}`}>
              <FileSpreadsheet className="w-4.5 h-4.5 text-violet-500" />
              Bulk CSV QR Code Generator
            </h2>
            <p className={`text-xs mt-0.5 ${textMuted}`}>
              Upload a CSV of URLs, student IDs, product links, or contact info, preview every row, and download all QR codes in one ZIP.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => parseCsvText(SAMPLE_CSV)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              Load Sample CSV
            </button>
            <button
              type="button"
              onClick={() =>
                downloadBlob(new Blob([SAMPLE_CSV], { type: 'text/csv;charset=utf-8' }), 'sample_qr_bulk.csv')
              }
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1 cursor-pointer ${
                isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Download className="w-3.5 h-3.5" /> Template
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) handleFileUpload(f);
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" /> Upload CSV
            </button>
          </div>
        </div>

        {headers.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-500/15">
            <div>
              <label className={`block text-[11px] mb-1 ${textMuted}`}>Filename / Label Column</label>
              <select value={labelCol} onChange={(e) => setLabelCol(e.target.value)} className={`w-full ${inputCls}`}>
                {headers.map((h) => (
                  <option key={h} value={h}>{h}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={`block text-[11px] mb-1 ${textMuted}`}>QR Content Column *</label>
              <select value={valueCol} onChange={(e) => setValueCol(e.target.value)} className={`w-full ${inputCls}`}>
                {headers.map((h) => (
                  <option key={h} value={h}>{h}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={`block text-[11px] mb-1 ${textMuted}`}>ZIP Image Format</label>
              <select
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value as 'png' | 'svg')}
                className={`w-full ${inputCls}`}
              >
                <option value="png">PNG ({customization.size}px)</option>
                <option value="svg">SVG (Vector)</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {rows.length > 0 && (
        <div className={`rounded-xl border p-5 space-y-4 ${surface}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className={`text-sm font-semibold tabular-nums ${textPrimary}`}>
              Preview ({preparedItems.length} valid QR items ready)
            </h3>
            <button
              type="button"
              disabled={busy || preparedItems.length === 0}
              onClick={handleGenerateZip}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>{busy ? `Generating (${progress}%)...` : `Generate & Download ZIP (${preparedItems.length})`}</span>
            </button>
          </div>

          <div className="overflow-x-auto max-h-80 overflow-y-auto border border-slate-500/20 rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className={isDark ? 'bg-slate-950 text-slate-300' : 'bg-slate-100 text-slate-700'}>
                <tr>
                  <th className="px-3 py-2 font-semibold">#</th>
                  <th className="px-3 py-2 font-semibold">Filename / Label</th>
                  <th className="px-3 py-2 font-semibold">Encoded Payload</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isDark ? 'divide-slate-800' : 'divide-slate-200'}`}>
                {preparedItems.map((item, i) => (
                  <tr key={i}>
                    <td className={`px-3 py-2 tabular-nums ${textMuted}`}>{i + 1}</td>
                    <td className={`px-3 py-2 font-medium ${textPrimary}`}>{item.label}</td>
                    <td className={`px-3 py-2 font-mono break-all ${textMuted}`}>{item.payload}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
