import React, { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, RefreshCw, Upload, AlertCircle } from 'lucide-react';
import { BrowserQRCodeReader, IScannerControls } from '@zxing/browser';
import { decodeQrFromCanvasPixels } from '../../services/qrStudioEngine';

interface QrPairingScannerProps {
  onDecoded: (rawText: string) => void;
  onCancel?: () => void;
  disabled?: boolean;
}

export const QrPairingScanner: React.FC<QrPairingScannerProps> = ({
  onDecoded,
  onCancel,
  disabled = false,
}) => {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const decodedOnceRef = useRef(false);

  const stopCamera = () => {
    if (controlsRef.current) {
      try {
        controlsRef.current.stop();
      } catch {}
      controlsRef.current = null;
    }
    if (videoRef.current?.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const startCamera = async (deviceIdOverride?: string) => {
    stopCamera();
    setCameraError(null);
    setImageError(null);
    decodedOnceRef.current = false;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Live camera scanning requires a secure HTTPS connection and browser camera permission. You can also upload a QR screenshot below.'
      );
      return;
    }

    try {
      const probe = await navigator.mediaDevices.getUserMedia({
        video: deviceIdOverride
          ? { deviceId: { exact: deviceIdOverride } }
          : { facingMode: 'environment' },
      });
      probe.getTracks().forEach((t) => t.stop());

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
          if (result && !decodedOnceRef.current) {
            decodedOnceRef.current = true;
            const txt = result.getText();
            stopCamera();
            onDecoded(txt);
          }
        }
      );
      controlsRef.current = controls;
    } catch (err: any) {
      stopCamera();
      const name = err?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraError(
          'Camera permission denied. Allow camera access in site settings or upload a QR image instead.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setCameraError(
          'No camera detected on this device. Upload a screenshot of the QR code below or enter the 6-digit pairing code.'
        );
      } else {
        setCameraError(err?.message || 'Unable to start camera QR scanner.');
      }
    }
  };

  const handleFlipCamera = () => {
    if (devices.length < 2) return;
    const idx = devices.findIndex((d) => d.deviceId === selectedDeviceId);
    const next = devices[(idx + 1) % devices.length];
    setSelectedDeviceId(next.deviceId);
    if (cameraActive) {
      void startCamera(next.deviceId);
    }
  };

  const handleImageFileScan = async (file: File | undefined) => {
    if (!file) return;
    setImageError(null);
    if (!file.type.startsWith('image/')) {
      setImageError('Please select a PNG, JPG, WebP, or SVG image containing the QR code.');
      return;
    }
    const objUrl = URL.createObjectURL(file);
    try {
      const reader = new BrowserQRCodeReader();
      const result = await reader.decodeFromImageUrl(objUrl);
      onDecoded(result.getText());
      return;
    } catch {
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
            onDecoded(decoded);
            return;
          }
        }
      } catch {}
      setImageError('No readable ISHAI Device Connect QR code was found in that image.');
    } finally {
      URL.revokeObjectURL(objUrl);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="rounded-xl border border-slate-700/80 bg-slate-900/90 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-bold text-white">Scan Host QR Code</div>
        <div className="flex items-center gap-2">
          {!cameraActive ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => void startCamera()}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Start Camera</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopCamera}
              className="min-h-[36px] px-3 py-1.5 rounded-lg border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-red-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <CameraOff className="w-3.5 h-3.5" />
              <span>Stop Camera</span>
            </button>
          )}
          {devices.length > 1 && (
            <button
              type="button"
              onClick={handleFlipCamera}
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
              title="Switch camera"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Flip</span>
            </button>
          )}
          {onCancel && (
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onCancel();
              }}
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:text-white text-xs cursor-pointer"
            >
              Close
            </button>
          )}
        </div>
      </div>

      <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-800 aspect-video flex items-center justify-center">
        <video
          ref={videoRef}
          muted
          playsInline
          className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
        />
        {!cameraActive && (
          <div className="p-4 text-center space-y-2">
            <Camera className="w-8 h-8 text-slate-600 mx-auto" />
            <p className="text-xs text-slate-400">
              Click <strong>Start Camera</strong> to scan the QR code displayed on your computer, or upload a QR image below.
            </p>
          </div>
        )}
      </div>

      {cameraError && (
        <div className="p-2.5 rounded-lg border border-amber-500/40 bg-amber-950/40 text-[11px] text-amber-200 flex items-start gap-2">
          <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
          <span>{cameraError}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void handleImageFileScan(e.target.files?.[0])}
        />
        <span className="text-[11px] text-slate-400">Or decode a saved QR image:</span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => fileInputRef.current?.click()}
          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Upload QR Image</span>
        </button>
      </div>

      {imageError && (
        <div className="p-2.5 rounded-lg border border-red-500/40 bg-red-950/40 text-[11px] text-red-200">
          {imageError}
        </div>
      )}
    </div>
  );
};
