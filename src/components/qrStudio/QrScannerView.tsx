import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Upload,
  Flashlight,
  Copy,
  Check,
  ExternalLink,
  RefreshCw,
  Save,
  AlertCircle,
  CheckCircle2,
  ShieldAlert,
} from 'lucide-react';
import { BrowserQRCodeReader, IScannerControls } from '@zxing/browser';
import {
  analyzeQrContent,
  decodeQrFromCanvasPixels,
  DEFAULT_QR_CUSTOMIZATION,
  QrAnalysisInfo,
  QrContentType,
} from '../../services/qrStudioEngine';

interface QrScannerViewProps {
  isDark: boolean;
  onSaveScannedQr: (payload: string, contentType: QrContentType) => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const QrScannerView: React.FC<QrScannerViewProps> = ({
  isDark,
  onSaveScannedQr,
  onNotify,
}) => {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const [scannedText, setScannedText] = useState<string | null>(null);
  const [scannedAt, setScannedAt] = useState<string | null>(null);
  const [scanSource, setScanSource] = useState<'camera' | 'image' | null>(null);
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pendingLinkConfirm, setPendingLinkConfirm] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const surface = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const textPrimary = isDark ? 'text-slate-100' : 'text-slate-900';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';

  const stopCamera = () => {
    if (controlsRef.current) {
      try {
        controlsRef.current.stop();
      } catch {
        // ignore stop errors
      }
      controlsRef.current = null;
    }
    if (videoRef.current?.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setTorchSupported(false);
    setTorchOn(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
      if (uploadedPreviewUrl) URL.revokeObjectURL(uploadedPreviewUrl);
    };
  }, []);

  const checkTorchSupport = () => {
    try {
      const stream = videoRef.current?.srcObject as MediaStream | null;
      const track = stream?.getVideoTracks()?.[0];
      const caps = track?.getCapabilities?.() as any;
      setTorchSupported(Boolean(caps?.torch));
    } catch {
      setTorchSupported(false);
    }
  };

  const toggleTorch = async () => {
    try {
      const stream = videoRef.current?.srcObject as MediaStream | null;
      const track = stream?.getVideoTracks()?.[0];
      if (!track) return;
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next } as any] });
      setTorchOn(next);
    } catch {
      onNotify('error', 'Flashlight control is not supported on this camera.');
    }
  };

  const startCamera = async (deviceIdOverride?: string) => {
    stopCamera();
    setCameraError(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera access is not available in this browser or requires a secure HTTPS connection.');
      return;
    }

    try {
      // Request permission first so enumerateDevices returns camera labels cleanly
      const probeStream = await navigator.mediaDevices.getUserMedia({
        video: deviceIdOverride ? { deviceId: { exact: deviceIdOverride } } : { facingMode: 'environment' },
      });
      probeStream.getTracks().forEach((t) => t.stop());

      const list = await BrowserQRCodeReader.listVideoInputDevices();
      setDevices(list);

      let chosenId = deviceIdOverride || selectedDeviceId;
      if (!chosenId && list.length > 0) {
        const rear = list.find((d) => /back|rear|environment/i.test(d.label));
        chosenId = (rear || list[0]).deviceId;
        setSelectedDeviceId(chosenId);
      }

      if (!videoRef.current) return;
      const reader = new BrowserQRCodeReader();
      setCameraActive(true);

      const controls = await reader.decodeFromVideoDevice(
        chosenId || undefined,
        videoRef.current,
        (result) => {
          if (result) {
            const txt = result.getText();
            setScannedText(txt);
            setScannedAt(new Date().toISOString());
            setScanSource('camera');
            onNotify('success', 'QR code decoded from camera.');
          }
        }
      );
      controlsRef.current = controls;
      setTimeout(checkTorchSupport, 400);
    } catch (err: any) {
      stopCamera();
      const name = err?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraError(
          'Camera permission was denied. Allow camera access in your browser site settings and click "Start Camera" again, or upload a QR image instead.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setCameraError('No camera hardware was detected on this device. You can still scan any QR image file below.');
      } else if (name === 'NotReadableError') {
        setCameraError('Your camera is currently in use by another application.');
      } else {
        setCameraError(err?.message || 'Unable to start camera scanner.');
      }
    }
  };

  const handleFlipCamera = () => {
    if (devices.length < 2) return;
    const idx = devices.findIndex((d) => d.deviceId === selectedDeviceId);
    const next = devices[(idx + 1) % devices.length];
    setSelectedDeviceId(next.deviceId);
    if (cameraActive) {
      startCamera(next.deviceId);
    }
  };

  const handleImageFileScan = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      onNotify('error', 'Please upload an image file (PNG, JPG, WebP, SVG).');
      return;
    }
    if (uploadedPreviewUrl) URL.revokeObjectURL(uploadedPreviewUrl);
    const objUrl = URL.createObjectURL(file);
    setUploadedPreviewUrl(objUrl);

    try {
      const reader = new BrowserQRCodeReader();
      const result = await reader.decodeFromImageUrl(objUrl);
      const txt = result.getText();
      setScannedText(txt);
      setScannedAt(new Date().toISOString());
      setScanSource('image');
      onNotify('success', 'QR code decoded from uploaded image.');
      return;
    } catch {
      // Fallback: draw onto canvas and try pixel luminance decoder
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Invalid image'));
          el.src = objUrl;
        });
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0);
          const decoded = decodeQrFromCanvasPixels(c);
          if (decoded) {
            setScannedText(decoded);
            setScannedAt(new Date().toISOString());
            setScanSource('image');
            onNotify('success', 'QR code decoded from uploaded image.');
            return;
          }
        }
      } catch {
        // ignore fallback error
      }
      onNotify('error', 'No readable QR code was found in that image.');
    }
  };

  const analysis: QrAnalysisInfo | null = scannedText ? analyzeQrContent(scannedText) : null;

  const inferContentType = (info: QrAnalysisInfo): QrContentType => {
    if (info.detectedType.includes('Wi-Fi')) return 'wifi';
    if (info.detectedType.includes('vCard')) return 'vcard';
    if (info.detectedType.includes('WhatsApp')) return 'whatsapp';
    if (info.detectedType.includes('Calendar')) return 'calendar';
    if (info.detectedType.includes('Email')) return 'email';
    if (info.detectedType.includes('Phone')) return 'phone';
    if (info.detectedType.includes('SMS')) return 'sms';
    if (info.detectedType.includes('Location')) return 'location';
    if (info.detectedType.includes('PDF')) return 'pdf';
    if (info.isUrl) return 'url';
    return 'text';
  };

  return (
    <div className="p-5 sm:p-6 max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left: Camera + Upload */}
      <div className="lg:col-span-7 space-y-4">
        <div className={`rounded-xl border p-4 space-y-3 ${surface}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className={`text-sm font-semibold ${textPrimary}`}>Live Camera QR Scanner</h3>
              <p className={`text-xs ${textMuted}`}>
                Point your camera at any QR code. Decoding happens locally on your device.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {!cameraActive ? (
                <button
                  type="button"
                  onClick={() => startCamera()}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Start Camera</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <CameraOff className="w-3.5 h-3.5" />
                  <span>Stop Camera</span>
                </button>
              )}
            </div>
          </div>

          {devices.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedDeviceId}
                onChange={(e) => {
                  setSelectedDeviceId(e.target.value);
                  if (cameraActive) startCamera(e.target.value);
                }}
                className={`flex-1 px-2.5 py-1.5 rounded-lg border text-xs outline-none ${
                  isDark ? 'bg-slate-950 border-slate-700 text-slate-200' : 'bg-slate-50 border-slate-300 text-slate-800'
                }`}
              >
                {devices.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Camera ${i + 1}`}
                  </option>
                ))}
              </select>
              {devices.length > 1 && (
                <button
                  type="button"
                  onClick={handleFlipCamera}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs flex items-center gap-1 cursor-pointer ${
                    isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Switch
                </button>
              )}
              {torchSupported && (
                <button
                  type="button"
                  onClick={toggleTorch}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs flex items-center gap-1 cursor-pointer ${
                    torchOn
                      ? 'bg-amber-500 border-amber-400 text-black font-medium'
                      : isDark ? 'border-slate-700 text-slate-200' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  <Flashlight className="w-3.5 h-3.5" /> {torchOn ? 'Flash On' : 'Flash'}
                </button>
              )}
            </div>
          )}

          {cameraError && (
            <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{cameraError}</span>
            </div>
          )}

          <div className="relative rounded-xl overflow-hidden bg-black aspect-video flex items-center justify-center border border-slate-800">
            <video ref={videoRef} muted playsInline className="w-full h-full object-cover" />
            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-400 text-xs p-4 text-center">
                <Camera className="w-9 h-9 mb-2 opacity-40" />
                <span>Click "Start Camera" to scan live QR codes</span>
              </div>
            )}
            {cameraActive && (
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div className="w-44 h-44 border-2 border-emerald-400/80 rounded-2xl" />
              </div>
            )}
          </div>
        </div>

        {/* Upload Image Scanner */}
        <div className={`rounded-xl border p-4 space-y-3 ${surface}`}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className={`text-sm font-semibold ${textPrimary}`}>Scan From Image File</h3>
              <p className={`text-xs ${textMuted}`}>
                Upload a screenshot, photo, PNG, or SVG containing a QR code.
              </p>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) handleImageFileScan(f);
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload QR Image</span>
            </button>
          </div>
          {uploadedPreviewUrl && (
            <div className="flex items-center gap-3 pt-1">
              <img
                src={uploadedPreviewUrl}
                alt="Uploaded QR preview"
                className="w-16 h-16 object-contain rounded-lg border border-slate-500/20 bg-white"
              />
              <span className={`text-xs ${textMuted}`}>Image scanned locally in browser.</span>
            </div>
          )}
        </div>
      </div>

      {/* Right: Decoded Output & Confirmation */}
      <div className="lg:col-span-5 space-y-4">
        <div className={`rounded-xl border p-5 space-y-4 ${surface}`}>
          <h3 className={`text-sm font-semibold ${textPrimary}`}>Decoded QR Result</h3>

          {!scannedText || !analysis ? (
            <div className={`py-12 text-center text-xs ${textMuted}`}>
              Scan a QR code via camera or upload an image to inspect its decoded contents here.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 flex items-center gap-2 text-xs text-emerald-400">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Decoded via {scanSource === 'camera' ? 'Live Camera' : 'Uploaded Image'} ·{' '}
                  {analysis.detectedType}
                </span>
              </div>

              <div className={`p-3 rounded-lg border text-xs space-y-1 ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                <div className={`font-medium ${textMuted}`}>Encoded Content</div>
                <pre className={`whitespace-pre-wrap break-all font-mono text-xs leading-relaxed ${textPrimary}`}>
                  {scannedText}
                </pre>
              </div>

              <div className={`text-xs space-y-1 tabular-nums ${textMuted}`}>
                <div>Summary: <span className={textPrimary}>{analysis.summary}</span></div>
                <div>Length: <span className={textPrimary}>{analysis.charLength} chars ({analysis.byteLength} bytes)</span></div>
                {scannedAt && (
                  <div>Scanned At: <span className={textPrimary}>{new Date(scannedAt).toLocaleString()}</span></div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(scannedText);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1600);
                  }}
                  className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied!' : 'Copy Text'}</span>
                </button>

                {analysis.isUrl && analysis.actionableUrl && (
                  <button
                    type="button"
                    onClick={() => setPendingLinkConfirm(analysis.actionableUrl)}
                    className={`px-3 py-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                      isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Website Link</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onSaveScannedQr(scannedText, inferContentType(analysis));
                  }}
                  className={`px-3 py-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                    isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save to Library</span>
                </button>
              </div>

              {/* Explicit Confirmation before opening scanned external URL */}
              {pendingLinkConfirm && (
                <div className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-2.5">
                  <div className="flex items-start gap-2 text-xs text-amber-300">
                    <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">Confirm opening external link</div>
                      <div className="break-all mt-0.5 opacity-90">{pendingLinkConfirm}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={pendingLinkConfirm}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setPendingLinkConfirm(null)}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 text-black text-xs font-semibold"
                    >
                      Open in New Tab
                    </a>
                    <button
                      type="button"
                      onClick={() => setPendingLinkConfirm(null)}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
