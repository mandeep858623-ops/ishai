import React, { useEffect, useRef, useState } from 'react';
import {
  Globe,
  Type,
  Mail,
  Phone,
  MessageSquare,
  Wifi,
  Contact,
  MessageCircle,
  MapPin,
  Calendar,
  FileText,
  Share2,
  Download,
  Printer,
  Save,
  CheckCircle2,
  AlertTriangle,
  Upload,
  Trash2,
  Copy,
  Check,
  ShieldCheck,
} from 'lucide-react';
import {
  QrContentType,
  QrCustomization,
  QrFormValues,
  QrReadabilityReport,
  buildQrPayload,
  renderQrToCanvas,
  validateQrReadability,
  analyzeQrContent,
  exportQrFile,
  printQrCode,
  QR_TEMPLATES,
  QrTemplatePreset,
} from '../../services/qrStudioEngine';
import { QrFolder } from '../../services/qrStudioStorage';

interface QrGeneratorViewProps {
  isDark: boolean;
  contentType: QrContentType;
  setContentType: (t: QrContentType) => void;
  formValues: QrFormValues;
  setFormValues: React.Dispatch<React.SetStateAction<QrFormValues>>;
  customization: QrCustomization;
  setCustomization: React.Dispatch<React.SetStateAction<QrCustomization>>;
  editingItemId: string | null;
  editingName?: string;
  editingDescription?: string;
  editingTags?: string[];
  editingFolderId?: string | null;
  editingCreatedAt?: string;
  editingUpdatedAt?: string;
  initialRawPayload?: string | null;
  folders: QrFolder[];
  onApplyTemplate: (tpl: QrTemplatePreset) => void;
  onSaveToLibrary: (data: {
    name: string;
    contentType: QrContentType;
    payload: string;
    description: string;
    tags: string[];
    folderId: string | null;
    customization: QrCustomization;
  }) => void;
  onRecordDownload: (
    qrName: string,
    contentType: string,
    format: 'PNG' | 'SVG' | 'JPEG' | 'PDF' | 'PRINT',
    dimensions: string
  ) => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

const CONTENT_TYPES: Array<{
  id: QrContentType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'url', label: 'Website URL', icon: Globe },
  { id: 'text', label: 'Plain Text', icon: Type },
  { id: 'email', label: 'Email', icon: Mail },
  { id: 'phone', label: 'Phone', icon: Phone },
  { id: 'sms', label: 'SMS', icon: MessageSquare },
  { id: 'wifi', label: 'Wi-Fi', icon: Wifi },
  { id: 'vcard', label: 'vCard Contact', icon: Contact },
  { id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { id: 'location', label: 'Location', icon: MapPin },
  { id: 'calendar', label: 'Calendar Event', icon: Calendar },
  { id: 'pdf', label: 'PDF Link', icon: FileText },
  { id: 'social', label: 'Social Profile', icon: Share2 },
];

export const QrGeneratorView: React.FC<QrGeneratorViewProps> = ({
  isDark,
  contentType,
  setContentType,
  formValues,
  setFormValues,
  customization,
  setCustomization,
  editingItemId,
  editingName,
  editingDescription,
  editingTags,
  editingFolderId,
  editingCreatedAt,
  editingUpdatedAt,
  initialRawPayload,
  folders,
  onApplyTemplate,
  onSaveToLibrary,
  onRecordDownload,
  onNotify,
}) => {
  const [payloadResult, setPayloadResult] = useState<{
    payload: string | null;
    label: string;
    error: string | null;
  }>({ payload: null, label: '', error: null });
  const [readability, setReadability] = useState<QrReadabilityReport | null>(null);
  const [saveName, setSaveName] = useState('');
  const [saveDesc, setSaveDesc] = useState('');
  const [saveTags, setSaveTags] = useState('');
  const [saveFolderId, setSaveFolderId] = useState<string | null>(null);
  const [includeCaptionOnExport, setIncludeCaptionOnExport] = useState(true);
  const [copiedPayload, setCopiedPayload] = useState(false);

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingItemId) {
      setSaveName(editingName || '');
      setSaveDesc(editingDescription || '');
      setSaveTags((editingTags || []).join(', '));
      setSaveFolderId(editingFolderId || null);
    } else {
      setSaveName('');
      setSaveDesc('');
      setSaveTags('');
      setSaveFolderId(null);
    }
  }, [editingItemId, editingName, editingDescription, editingTags, editingFolderId]);

  const surface = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const inputCls = isDark
    ? 'w-full px-3 py-2 rounded-lg border border-slate-700 bg-slate-950 text-slate-100 text-xs outline-none focus:border-blue-500 placeholder:text-slate-500'
    : 'w-full px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 text-slate-900 text-xs outline-none focus:border-blue-500 placeholder:text-slate-400';
  const textPrimary = isDark ? 'text-slate-100' : 'text-slate-900';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';

  // Compute validated payload whenever contentType/formValues change
  useEffect(() => {
    if (initialRawPayload && !editingItemId) {
      // ignore unless directly editing
    }
    try {
      const built = buildQrPayload(contentType, formValues);
      setPayloadResult({ payload: built.payload, label: built.displayLabel, error: null });
    } catch (err: any) {
      if (initialRawPayload && editingItemId) {
        setPayloadResult({ payload: initialRawPayload, label: initialRawPayload.slice(0, 50), error: null });
      } else {
        setPayloadResult({ payload: null, label: '', error: err?.message || 'Complete required fields.' });
      }
    }
  }, [contentType, formValues, initialRawPayload, editingItemId]);

  // Render live canvas & run post-customization readability check
  useEffect(() => {
    const payload = payloadResult.payload;
    if (!payload || !previewCanvasRef.current) {
      setReadability(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        if (!previewCanvasRef.current) return;
        await renderQrToCanvas(previewCanvasRef.current, payload, customization, {
          exportSize: 320,
          includeCaption: includeCaptionOnExport,
        });
        const report = await validateQrReadability(payload, customization);
        if (!cancelled) setReadability(report);
      } catch {
        if (!cancelled) setReadability(null);
      }
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [payloadResult.payload, customization, includeCaptionOnExport]);

  const updateField = <K extends keyof QrFormValues>(key: K, val: QrFormValues[K]) => {
    setFormValues((prev) => ({ ...prev, [key]: val }));
  };

  const handleLogoUpload = (file: File) => {
    if (!file.type.startsWith('image/')) {
      onNotify('error', 'Select a PNG, JPG, or SVG image for the centre logo.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setCustomization((prev) => ({
        ...prev,
        logoDataUrl: String(reader.result),
        errorCorrection: 'H',
      }));
      onNotify('info', 'Logo added and Error Correction raised to H (30%) to keep the QR scannable.');
    };
    reader.readAsDataURL(file);
  };

  const handleExport = async (format: 'png' | 'svg' | 'jpeg' | 'pdf') => {
    if (!payloadResult.payload) {
      onNotify('error', payloadResult.error || 'Enter valid QR content before downloading.');
      return;
    }
    const baseName = (saveName || payloadResult.label || 'ishai_qr').trim();
    try {
      await exportQrFile(
        payloadResult.payload,
        customization,
        format,
        baseName,
        includeCaptionOnExport
      );
      onRecordDownload(
        baseName,
        contentType,
        format.toUpperCase() as any,
        `${customization.size}x${customization.size}px`
      );
      onNotify('success', `Exported ${format.toUpperCase()} (${customization.size}px).`);
    } catch (err: any) {
      onNotify('error', err?.message || `Failed to export ${format.toUpperCase()}.`);
    }
  };

  const handlePrint = async () => {
    if (!payloadResult.payload) {
      onNotify('error', payloadResult.error || 'Enter valid QR content first.');
      return;
    }
    await printQrCode(payloadResult.payload, customization, includeCaptionOnExport);
    onRecordDownload(
      saveName || payloadResult.label || 'ishai_qr',
      contentType,
      'PRINT',
      'Print Sheet'
    );
  };

  const handleSave = () => {
    if (!payloadResult.payload) {
      onNotify('error', payloadResult.error || 'Enter valid QR content before saving.');
      return;
    }
    const finalName = saveName.trim() || payloadResult.label || `${contentType.toUpperCase()} QR`;
    onSaveToLibrary({
      name: finalName,
      contentType,
      payload: payloadResult.payload,
      description: saveDesc.trim(),
      tags: saveTags
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      folderId: saveFolderId,
      customization,
    });
  };

  const analysis = payloadResult.payload ? analyzeQrContent(payloadResult.payload) : null;

  return (
    <div className="p-5 sm:p-6 max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left Column: Type Selection, Data Form, Customization */}
      <div className="lg:col-span-7 space-y-5">
        {/* Templates Quick Strip */}
        <div className={`rounded-xl border p-4 ${surface}`}>
          <div className={`text-xs font-semibold mb-2 ${textPrimary}`}>Quick Templates</div>
          <div className="flex flex-wrap gap-1.5">
            {QR_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => {
                  onApplyTemplate(tpl);
                  setSaveName(tpl.name);
                }}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                  isDark
                    ? 'border-slate-800 bg-slate-950 text-slate-300 hover:border-blue-500'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-500'
                }`}
              >
                {tpl.name}
              </button>
            ))}
          </div>
        </div>

        {/* 12 QR Content Types */}
        <div className={`rounded-xl border p-4 space-y-4 ${surface}`}>
          <div>
            <h3 className={`text-sm font-semibold ${textPrimary}`}>1. Select QR Content Type</h3>
            <p className={`text-xs mt-0.5 ${textMuted}`}>
              All data is encoded locally in your browser. Wi-Fi passwords and contacts are never sent to external QR APIs.
            </p>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
            {CONTENT_TYPES.map((ct) => {
              const Icon = ct.icon;
              const active = contentType === ct.id;
              return (
                <button
                  key={ct.id}
                  type="button"
                  onClick={() => setContentType(ct.id)}
                  className={`px-2.5 py-2 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                    active
                      ? 'border-blue-500 bg-blue-500/15 text-blue-500'
                      : isDark
                        ? 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{ct.label}</span>
                </button>
              );
            })}
          </div>

          {/* Dynamic Data Inputs */}
          <div className="pt-2 border-t border-slate-500/15 space-y-3">
            {(contentType === 'url' || contentType === 'pdf') && (
              <div>
                <label className={`block text-xs font-medium mb-1 ${textPrimary}`}>
                  {contentType === 'pdf' ? 'PDF Document URL' : 'Website URL'}
                </label>
                <input
                  type="url"
                  value={formValues.url}
                  onChange={(e) => updateField('url', e.target.value)}
                  placeholder={contentType === 'pdf' ? 'https://example.com/brochure.pdf' : 'https://example.com'}
                  className={inputCls}
                />
              </div>
            )}

            {contentType === 'text' && (
              <div>
                <label className={`block text-xs font-medium mb-1 ${textPrimary}`}>Plain Text</label>
                <textarea
                  rows={3}
                  value={formValues.text}
                  onChange={(e) => updateField('text', e.target.value)}
                  placeholder="Enter any message, note, or identifier..."
                  className={inputCls}
                />
              </div>
            )}

            {contentType === 'email' && (
              <div className="space-y-2.5">
                <input
                  type="email"
                  value={formValues.emailTo}
                  onChange={(e) => updateField('emailTo', e.target.value)}
                  placeholder="Recipient Email (name@example.com)"
                  className={inputCls}
                />
                <input
                  type="text"
                  value={formValues.emailSubject}
                  onChange={(e) => updateField('emailSubject', e.target.value)}
                  placeholder="Email Subject (optional)"
                  className={inputCls}
                />
                <textarea
                  rows={2}
                  value={formValues.emailBody}
                  onChange={(e) => updateField('emailBody', e.target.value)}
                  placeholder="Pre-filled message body (optional)"
                  className={inputCls}
                />
              </div>
            )}

            {contentType === 'phone' && (
              <div>
                <label className={`block text-xs font-medium mb-1 ${textPrimary}`}>Phone Number</label>
                <input
                  type="tel"
                  value={formValues.phone}
                  onChange={(e) => updateField('phone', e.target.value)}
                  placeholder="+1 555 014 8900"
                  className={inputCls}
                />
              </div>
            )}

            {contentType === 'sms' && (
              <div className="space-y-2.5">
                <input
                  type="tel"
                  value={formValues.smsPhone}
                  onChange={(e) => updateField('smsPhone', e.target.value)}
                  placeholder="Recipient Phone Number (+1 555 014 8900)"
                  className={inputCls}
                />
                <textarea
                  rows={2}
                  value={formValues.smsMessage}
                  onChange={(e) => updateField('smsMessage', e.target.value)}
                  placeholder="SMS Message Text..."
                  className={inputCls}
                />
              </div>
            )}

            {contentType === 'wifi' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={formValues.wifiSsid}
                  onChange={(e) => updateField('wifiSsid', e.target.value)}
                  placeholder="Network Name (SSID)"
                  className={inputCls}
                />
                <select
                  value={formValues.wifiEncryption}
                  onChange={(e) => updateField('wifiEncryption', e.target.value as any)}
                  className={inputCls}
                >
                  <option value="WPA">WPA / WPA2 / WPA3</option>
                  <option value="WEP">WEP</option>
                  <option value="nopass">No Password (Open)</option>
                </select>
                {formValues.wifiEncryption !== 'nopass' && (
                  <input
                    type="text"
                    value={formValues.wifiPassword}
                    onChange={(e) => updateField('wifiPassword', e.target.value)}
                    placeholder="Wi-Fi Password"
                    className={inputCls}
                  />
                )}
                <label className={`flex items-center gap-2 text-xs cursor-pointer ${textMuted}`}>
                  <input
                    type="checkbox"
                    checked={formValues.wifiHidden}
                    onChange={(e) => updateField('wifiHidden', e.target.checked)}
                  />
                  Hidden SSID Network
                </label>
              </div>
            )}

            {contentType === 'vcard' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={formValues.vcardFirstName}
                  onChange={(e) => updateField('vcardFirstName', e.target.value)}
                  placeholder="First Name *"
                  className={inputCls}
                />
                <input
                  type="text"
                  value={formValues.vcardLastName}
                  onChange={(e) => updateField('vcardLastName', e.target.value)}
                  placeholder="Last Name"
                  className={inputCls}
                />
                <input
                  type="text"
                  value={formValues.vcardOrg}
                  onChange={(e) => updateField('vcardOrg', e.target.value)}
                  placeholder="Organization / Company"
                  className={inputCls}
                />
                <input
                  type="text"
                  value={formValues.vcardTitle}
                  onChange={(e) => updateField('vcardTitle', e.target.value)}
                  placeholder="Job Title"
                  className={inputCls}
                />
                <input
                  type="tel"
                  value={formValues.vcardPhone}
                  onChange={(e) => updateField('vcardPhone', e.target.value)}
                  placeholder="Phone Number"
                  className={inputCls}
                />
                <input
                  type="email"
                  value={formValues.vcardEmail}
                  onChange={(e) => updateField('vcardEmail', e.target.value)}
                  placeholder="Email Address"
                  className={inputCls}
                />
                <input
                  type="url"
                  value={formValues.vcardUrl}
                  onChange={(e) => updateField('vcardUrl', e.target.value)}
                  placeholder="Website (optional)"
                  className={inputCls}
                />
                <input
                  type="text"
                  value={formValues.vcardAddress}
                  onChange={(e) => updateField('vcardAddress', e.target.value)}
                  placeholder="Street / City Address"
                  className={inputCls}
                />
              </div>
            )}

            {contentType === 'whatsapp' && (
              <div className="space-y-2.5">
                <input
                  type="tel"
                  value={formValues.waPhone}
                  onChange={(e) => updateField('waPhone', e.target.value)}
                  placeholder="Phone with Country Code (e.g. +15550199)"
                  className={inputCls}
                />
                <textarea
                  rows={2}
                  value={formValues.waMessage}
                  onChange={(e) => updateField('waMessage', e.target.value)}
                  placeholder="Pre-filled WhatsApp message (optional)"
                  className={inputCls}
                />
              </div>
            )}

            {contentType === 'location' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={formValues.latitude}
                  onChange={(e) => updateField('latitude', e.target.value)}
                  placeholder="Latitude (e.g. 37.4220)"
                  className={inputCls}
                />
                <input
                  type="text"
                  value={formValues.longitude}
                  onChange={(e) => updateField('longitude', e.target.value)}
                  placeholder="Longitude (e.g. -122.0841)"
                  className={inputCls}
                />
                <input
                  type="text"
                  value={formValues.locationLabel}
                  onChange={(e) => updateField('locationLabel', e.target.value)}
                  placeholder="Place Label (optional)"
                  className={inputCls}
                />
              </div>
            )}

            {contentType === 'calendar' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={formValues.eventTitle}
                  onChange={(e) => updateField('eventTitle', e.target.value)}
                  placeholder="Event Title *"
                  className={`${inputCls} sm:col-span-2`}
                />
                <div>
                  <label className={`block text-[11px] mb-1 ${textMuted}`}>Start Time</label>
                  <input
                    type="datetime-local"
                    value={formValues.eventStart}
                    onChange={(e) => updateField('eventStart', e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={`block text-[11px] mb-1 ${textMuted}`}>End Time</label>
                  <input
                    type="datetime-local"
                    value={formValues.eventEnd}
                    onChange={(e) => updateField('eventEnd', e.target.value)}
                    className={inputCls}
                  />
                </div>
                <input
                  type="text"
                  value={formValues.eventLocation}
                  onChange={(e) => updateField('eventLocation', e.target.value)}
                  placeholder="Venue / Location"
                  className={inputCls}
                />
                <input
                  type="text"
                  value={formValues.eventDescription}
                  onChange={(e) => updateField('eventDescription', e.target.value)}
                  placeholder="Notes / Description"
                  className={inputCls}
                />
              </div>
            )}

            {contentType === 'social' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select
                  value={formValues.socialPlatform}
                  onChange={(e) => updateField('socialPlatform', e.target.value as any)}
                  className={inputCls}
                >
                  <option value="instagram">Instagram</option>
                  <option value="youtube">YouTube</option>
                  <option value="twitter">X / Twitter</option>
                  <option value="linkedin">LinkedIn</option>
                  <option value="github">GitHub</option>
                  <option value="tiktok">TikTok</option>
                  <option value="custom">Custom URL</option>
                </select>
                <input
                  type="text"
                  value={formValues.socialHandleOrUrl}
                  onChange={(e) => updateField('socialHandleOrUrl', e.target.value)}
                  placeholder="@username or full profile URL"
                  className={`${inputCls} sm:col-span-2`}
                />
              </div>
            )}

            {payloadResult.error && (
              <div className="text-xs text-rose-500 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{payloadResult.error}</span>
              </div>
            )}
          </div>
        </div>

        {/* Advanced Customization Panel */}
        <div className={`rounded-xl border p-4 space-y-4 ${surface}`}>
          <h3 className={`text-sm font-semibold ${textPrimary}`}>2. Customize Appearance & Logo</h3>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className={`block text-[11px] mb-1 ${textMuted}`}>Foreground</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={customization.fgColor}
                  onChange={(e) => setCustomization((p) => ({ ...p, fgColor: e.target.value }))}
                  className="w-8 h-8 rounded cursor-pointer border-0 bg-transparent"
                />
                <span className={`text-xs font-mono ${textPrimary}`}>{customization.fgColor}</span>
              </div>
            </div>

            <div>
              <label className={`block text-[11px] mb-1 ${textMuted}`}>Background</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  disabled={customization.bgTransparent}
                  value={customization.bgColor}
                  onChange={(e) => setCustomization((p) => ({ ...p, bgColor: e.target.value }))}
                  className="w-8 h-8 rounded cursor-pointer border-0 bg-transparent disabled:opacity-40"
                />
                <label className={`text-[11px] flex items-center gap-1 cursor-pointer ${textMuted}`}>
                  <input
                    type="checkbox"
                    checked={customization.bgTransparent}
                    onChange={(e) =>
                      setCustomization((p) => ({ ...p, bgTransparent: e.target.checked }))
                    }
                  />
                  Transparent
                </label>
              </div>
            </div>

            <div>
              <label className={`block text-[11px] mb-1 ${textMuted}`}>Gradient Colour</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  disabled={!customization.fgGradientEnabled}
                  value={customization.fgGradientColor}
                  onChange={(e) =>
                    setCustomization((p) => ({ ...p, fgGradientColor: e.target.value }))
                  }
                  className="w-8 h-8 rounded cursor-pointer border-0 bg-transparent disabled:opacity-40"
                />
                <label className={`text-[11px] flex items-center gap-1 cursor-pointer ${textMuted}`}>
                  <input
                    type="checkbox"
                    checked={customization.fgGradientEnabled}
                    onChange={(e) =>
                      setCustomization((p) => ({ ...p, fgGradientEnabled: e.target.checked }))
                    }
                  />
                  Enable
                </label>
              </div>
            </div>

            <div>
              <label className={`block text-[11px] mb-1 ${textMuted}`}>Error Correction</label>
              <select
                value={customization.errorCorrection}
                onChange={(e) =>
                  setCustomization((p) => ({ ...p, errorCorrection: e.target.value as any }))
                }
                className={inputCls}
              >
                <option value="L">L (7% recovery)</option>
                <option value="M">M (15% recovery)</option>
                <option value="Q">Q (25% recovery)</option>
                <option value="H">H (30% - Logo safe)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className={`block text-[11px] mb-1 ${textMuted}`}>Corner / Dot Style</label>
              <select
                value={customization.cornerStyle}
                onChange={(e) =>
                  setCustomization((p) => ({ ...p, cornerStyle: e.target.value as any }))
                }
                className={inputCls}
              >
                <option value="square">Square</option>
                <option value="rounded">Rounded</option>
                <option value="dots">Dots</option>
              </select>
            </div>

            <div>
              <label className={`block text-[11px] mb-1 ${textMuted}`}>Eye Frame Style</label>
              <select
                value={customization.eyeStyle}
                onChange={(e) =>
                  setCustomization((p) => ({ ...p, eyeStyle: e.target.value as any }))
                }
                className={inputCls}
              >
                <option value="square">Square</option>
                <option value="rounded">Rounded</option>
                <option value="circle">Circle</option>
              </select>
            </div>

            <div>
              <label className={`block text-[11px] mb-1 ${textMuted}`}>
                Export Size ({customization.size}px)
              </label>
              <select
                value={customization.size}
                onChange={(e) =>
                  setCustomization((p) => ({ ...p, size: Number(e.target.value) }))
                }
                className={inputCls}
              >
                <option value={256}>256 × 256 px</option>
                <option value={512}>512 × 512 px</option>
                <option value={1024}>1024 × 1024 px (HD)</option>
                <option value={2048}>2048 × 2048 px (Print)</option>
              </select>
            </div>

            <div>
              <label className={`block text-[11px] mb-1 ${textMuted}`}>
                Padding ({customization.margin} mod)
              </label>
              <input
                type="range"
                min={0}
                max={8}
                value={customization.margin}
                onChange={(e) =>
                  setCustomization((p) => ({ ...p, margin: Number(e.target.value) }))
                }
                className="w-full mt-1.5"
              />
            </div>
          </div>

          {/* Logo & Optional Caption */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-500/15">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className={`text-xs font-medium ${textPrimary}`}>Centre Logo (Optional)</span>
                {customization.logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setCustomization((p) => ({ ...p, logoDataUrl: null }))}
                    className="text-[11px] text-rose-500 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" /> Remove
                  </button>
                )}
              </div>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) handleLogoUpload(f);
                }}
              />
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className={`w-full py-2 px-3 rounded-lg border border-dashed text-xs flex items-center justify-center gap-1.5 cursor-pointer ${
                  isDark ? 'border-slate-700 text-slate-300 hover:border-blue-500' : 'border-slate-300 text-slate-700 hover:border-blue-500'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{customization.logoDataUrl ? 'Replace Logo Image' : 'Upload Logo (PNG/SVG)'}</span>
              </button>
              {customization.logoDataUrl && (
                <div className="flex items-center gap-2">
                  <span className={`text-[11px] ${textMuted}`}>Logo Size</span>
                  <input
                    type="range"
                    min={14}
                    max={28}
                    value={Math.round(customization.logoScale * 100)}
                    onChange={(e) =>
                      setCustomization((p) => ({ ...p, logoScale: Number(e.target.value) / 100 }))
                    }
                    className="flex-1"
                  />
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className={`text-xs font-medium ${textPrimary}`}>Print Label / Caption</span>
                <label className={`text-[11px] flex items-center gap-1 cursor-pointer ${textMuted}`}>
                  <input
                    type="checkbox"
                    checked={includeCaptionOnExport}
                    onChange={(e) => setIncludeCaptionOnExport(e.target.checked)}
                  />
                  Show on export
                </label>
              </div>
              <input
                type="text"
                value={customization.title || ''}
                onChange={(e) => setCustomization((p) => ({ ...p, title: e.target.value }))}
                placeholder="Optional QR Title"
                className={inputCls}
              />
              <input
                type="text"
                value={customization.description || ''}
                onChange={(e) => setCustomization((p) => ({ ...p, description: e.target.value }))}
                placeholder="Optional short subtitle"
                className={inputCls}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Right Column: Live Preview, Readability Validation, Export & Save */}
      <div className="lg:col-span-5 space-y-5">
        <div className={`rounded-xl border p-5 flex flex-col items-center space-y-4 ${surface}`}>
          <div className="w-full flex items-center justify-between">
            <h3 className={`text-sm font-semibold ${textPrimary}`}>Live QR Preview</h3>
            {payloadResult.payload && (
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(payloadResult.payload!);
                  setCopiedPayload(true);
                  setTimeout(() => setCopiedPayload(false), 1600);
                }}
                className={`text-xs flex items-center gap-1 cursor-pointer ${textMuted} hover:text-blue-500`}
              >
                {copiedPayload ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedPayload ? 'Copied' : 'Copy payload'}</span>
              </button>
            )}
          </div>

          {/* Preview Canvas Box (checkerboard when transparent) */}
          <div
            className="p-4 rounded-xl border border-slate-500/20 flex items-center justify-center w-full max-w-[300px] min-h-[260px]"
            style={
              customization.bgTransparent
                ? {
                    backgroundImage:
                      'linear-gradient(45deg, #cbd5e1 25%, transparent 25%), linear-gradient(-45deg, #cbd5e1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #cbd5e1 75%), linear-gradient(-45deg, transparent 75%, #cbd5e1 75%)',
                    backgroundSize: '16px 16px',
                    backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                    backgroundColor: '#f8fafc',
                  }
                : { backgroundColor: customization.bgColor }
            }
          >
            {payloadResult.payload ? (
              <canvas ref={previewCanvasRef} className="max-w-full h-auto block" />
            ) : (
              <div className="text-xs text-slate-400 text-center px-4">
                Enter valid details on the left to preview your QR code.
              </div>
            )}
          </div>

          {/* Real Post-Customization Readability Check */}
          {readability && (
            <div
              className={`w-full p-3 rounded-lg border text-xs flex items-start gap-2 ${
                readability.readable
                  ? isDark
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : isDark
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              {readability.readable ? (
                <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              )}
              <span>{readability.message}</span>
            </div>
          )}

          {/* Export Buttons */}
          <div className="w-full space-y-2">
            <div className={`text-xs font-medium ${textPrimary}`}>Download & Export ({customization.size}px)</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <button
                type="button"
                disabled={!payloadResult.payload}
                onClick={() => handleExport('png')}
                className="py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> PNG
              </button>
              <button
                type="button"
                disabled={!payloadResult.payload}
                onClick={() => handleExport('svg')}
                className="py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> SVG
              </button>
              <button
                type="button"
                disabled={!payloadResult.payload}
                onClick={() => handleExport('jpeg')}
                className={`py-2 px-3 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer ${
                  isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Download className="w-3.5 h-3.5" /> JPEG
              </button>
              <button
                type="button"
                disabled={!payloadResult.payload}
                onClick={() => handleExport('pdf')}
                className={`py-2 px-3 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer ${
                  isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Download className="w-3.5 h-3.5" /> PDF
              </button>
              <button
                type="button"
                disabled={!payloadResult.payload}
                onClick={handlePrint}
                className={`py-2 px-3 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer sm:col-span-2 ${
                  isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Printer className="w-3.5 h-3.5" /> Print-Friendly Sheet
              </button>
            </div>
          </div>
        </div>

        {/* Save to Private Library */}
        <div className={`rounded-xl border p-4 space-y-3 ${surface}`}>
          <h3 className={`text-sm font-semibold ${textPrimary}`}>
            {editingItemId ? 'Update Saved QR Code' : 'Save to Private Library'}
          </h3>
          <input
            type="text"
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
            placeholder={payloadResult.label || 'QR Code Name'}
            className={inputCls}
          />
          <input
            type="text"
            value={saveDesc}
            onChange={(e) => setSaveDesc(e.target.value)}
            placeholder="Description (optional)"
            className={inputCls}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={saveTags}
              onChange={(e) => setSaveTags(e.target.value)}
              placeholder="Tags (comma separated)"
              className={inputCls}
            />
            <select
              value={saveFolderId || ''}
              onChange={(e) => setSaveFolderId(e.target.value || null)}
              className={inputCls}
            >
              <option value="">No Folder</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={!payloadResult.payload}
            onClick={handleSave}
            className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{editingItemId ? 'Update Library Entry' : 'Save to My QR Codes'}</span>
          </button>
        </div>

        {/* Honest Static QR Code Analysis */}
        {analysis && (
          <div className={`rounded-xl border p-4 space-y-2 ${surface}`}>
            <div className="flex items-center justify-between">
              <span className={`text-xs font-semibold ${textPrimary}`}>QR Code Analysis</span>
              <span className="text-[11px] text-emerald-500 flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" />
                {editingItemId ? 'Saved in Library' : 'Unsaved Draft'}
              </span>
            </div>
            <div className={`text-xs space-y-1 tabular-nums ${textMuted}`}>
              <div>Content Type: <span className={textPrimary}>{analysis.detectedType}</span></div>
              <div>Size: <span className={textPrimary}>{analysis.charLength} chars ({analysis.byteLength} bytes)</span></div>
              {editingCreatedAt && (
                <div>Created: <span className={textPrimary}>{new Date(editingCreatedAt).toLocaleString()}</span></div>
              )}
              {editingUpdatedAt && (
                <div>Last Modified: <span className={textPrimary}>{new Date(editingUpdatedAt).toLocaleString()}</span></div>
              )}
              <div className="pt-1 border-t border-slate-500/15 break-all">
                Encoded: <span className={`font-mono ${textPrimary}`}>{payloadResult.payload}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
