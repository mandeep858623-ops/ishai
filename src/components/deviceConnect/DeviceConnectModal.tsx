import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Camera,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Cloud,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  History,
  Image as ImageIcon,
  Laptop,
  Link2,
  Lock,
  MonitorSmartphone,
  Paperclip,
  QrCode,
  RefreshCw,
  RotateCcw,
  Send,
  Settings2,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import type { UserProfile } from '../../../server/authService';
import type { DeviceRole, TransportMode } from '../../types/deviceConnect';
import {
  formatBytes,
  formatRouteDirectionLabel,
  formatSpeed,
  validateQuickShareInput,
} from '../../services/deviceConnectEngine';
import { formatRemainingSeconds } from '../../services/deviceConnectStorage';
import { useDeviceConnectSession } from '../../hooks/useDeviceConnectSession';
import { QrPairingScanner } from './QrPairingScanner';

interface DeviceConnectModalProps {
  onClose: () => void;
  currentUser: UserProfile | null;
  onRequestAuth: (mode?: 'signin' | 'signup') => void;
  initialPairCode?: string | null;
  initialSessionId?: string | null;
  initialPairToken?: string | null;
  onClearInitialUrlParams?: () => void;
  onLog?: (msg: string, tag?: string) => void;
}

type ActiveTab = 'pair' | 'files' | 'quick_share' | 'history';
type PairSubMode = 'host' | 'join';
type HostHighlightMode = 'qr' | 'code';

function transportLabel(mode: TransportMode): string {
  if (mode === 'firebase_storage') return 'Firebase Storage';
  if (mode === 'firestore_relay') return 'Cloud Relay';
  return 'WebRTC P2P';
}

export const DeviceConnectModal: React.FC<DeviceConnectModalProps> = ({
  onClose,
  currentUser,
  onRequestAuth,
  initialPairCode,
  initialSessionId,
  initialPairToken,
  onClearInitialUrlParams,
  onLog,
}) => {
  const dc = useDeviceConnectSession({
    currentUser,
    initialPairCode,
    initialSessionId,
    initialPairToken,
    onLog,
    onClearInitialUrlParams,
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>('pair');
  const [pairMode, setPairMode] = useState<PairSubMode>(() =>
    initialPairCode || dc.localProfile.role === 'phone' ? 'join' : 'host'
  );
  const [hostHighlight, setHostHighlight] = useState<HostHighlightMode>('qr');
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [manualCode, setManualCode] = useState(() => initialPairCode || '');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(dc.localProfile.deviceName);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const [showNetworkSettings, setShowNetworkSettings] = useState(false);
  const [turnUrlsDraft, setTurnUrlsDraft] = useState(dc.customTurn?.urls || '');
  const [turnUserDraft, setTurnUserDraft] = useState(dc.customTurn?.username || '');
  const [turnCredDraft, setTurnCredDraft] = useState(dc.customTurn?.credential || '');
  const [turnSavedBanner, setTurnSavedBanner] = useState<string | null>(null);

  const [quickText, setQuickText] = useState('');
  const [quickSending, setQuickSending] = useState(false);
  const [quickNotice, setQuickNotice] = useState<string | null>(null);

  const [historyFilter, setHistoryFilter] = useState<'all' | 'file' | 'quick'>('all');
  const [historySearch, setHistorySearch] = useState('');
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoSwitchedConnectedRef = useRef<string | null>(null);

  useEffect(() => {
    setNameDraft(dc.localProfile.deviceName);
  }, [dc.localProfile.deviceName]);

  useEffect(() => {
    if (initialPairCode) {
      setManualCode(initialPairCode);
      setPairMode('join');
      setActiveTab('pair');
    }
  }, [initialPairCode]);

  const pairingUrl = useMemo(() => {
    if (!dc.session || typeof window === 'undefined') return '';
    const url = new URL(window.location.origin);
    url.searchParams.set('dc_pair', dc.session.pairing_code);
    url.searchParams.set('dc_sid', dc.session.session_id);
    if (dc.session.pairing_token) {
      url.searchParams.set('dc_tok', dc.session.pairing_token);
    }
    return url.toString();
  }, [dc.session]);

  useEffect(() => {
    if (!pairingUrl) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(pairingUrl, {
      width: 260,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [pairingUrl]);

  useEffect(() => {
    if (
      dc.isConnectionReady &&
      dc.session &&
      autoSwitchedConnectedRef.current !== dc.session.session_id
    ) {
      autoSwitchedConnectedRef.current = dc.session.session_id;
      setActiveTab('files');
    }
  }, [dc.isConnectionReady, dc.session]);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {}
  };

  const handlePasteClipboard = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip) {
        setQuickText(clip);
        setQuickNotice('Clipboard content pasted.');
      } else {
        setQuickNotice('Clipboard is empty.');
      }
    } catch {
      setQuickNotice('Clipboard read was blocked by browser permissions. Paste with Ctrl+V / Cmd+V.');
    }
  };

  const handleSaveDeviceName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameDraft.trim()) return;
    await dc.updateDeviceName(nameDraft);
    setEditingName(false);
  };

  const handleFileSelection = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    await dc.sendFiles(files);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleQuickShareSend = async (targetRole: DeviceRole) => {
    setQuickSending(true);
    setQuickNotice(null);
    try {
      const sent = await dc.sendQuickShare(quickText, targetRole);
      setQuickText('');
      setQuickNotice(
        `Delivered via ${transportLabel(sent.transportMode)} to ${targetRole === 'phone' ? 'Phone' : 'Computer'} (${sent.targetDeviceName}).`
      );
    } catch (err: any) {
      setQuickNotice(err?.message || 'Failed sending quick share.');
    } finally {
      setQuickSending(false);
    }
  };

  const handleSaveTurn = async (e: React.FormEvent) => {
    e.preventDefault();
    await dc.saveTurnSettings(
      turnUrlsDraft.trim()
        ? {
            urls: turnUrlsDraft.trim(),
            username: turnUserDraft.trim(),
            credential: turnCredDraft,
          }
        : null
    );
    setTurnSavedBanner(
      turnUrlsDraft.trim()
        ? 'Custom TURN relay saved for subsequent sessions.'
        : 'Cleared custom TURN configuration.'
    );
    setTimeout(() => setTurnSavedBanner(null), 3000);
  };

  const quickValidation = useMemo(() => validateQuickShareInput(quickText), [quickText]);

  const filteredHistory = useMemo(() => {
    return dc.history.filter((entry) => {
      if (historyFilter === 'file' && entry.kind !== 'file') return false;
      if (historyFilter === 'quick' && entry.kind === 'file') return false;
      if (historySearch.trim()) {
        const q = historySearch.trim().toLowerCase();
        const hay = `${entry.name} ${entry.sourceDeviceName} ${entry.targetDeviceName} ${entry.previewText || ''} ${entry.transportMode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dc.history, historyFilter, historySearch]);

  const codeCountdown = dc.session ? formatRemainingSeconds(dc.session.code_expires_at, dc.nowMs) : '00:00';
  const sessionCountdown = dc.session
    ? formatRemainingSeconds(dc.session.session_expires_at, dc.nowMs)
    : '00:00';
  const codeExpired = dc.session ? dc.nowMs > dc.session.code_expires_at : false;

  const statusBadge = (() => {
    if (dc.channelOpen && dc.transportMode === 'webrtc') {
      return {
        label: `WebRTC P2P · ${dc.remoteDeviceInfo?.name || 'Remote Device'}`,
        cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
        dot: 'bg-emerald-400 animate-pulse',
      };
    }
    if (dc.isConnectionReady && dc.transportMode === 'firebase_storage') {
      return {
        label: `Cloud Fallback · ${dc.remoteDeviceInfo?.name || 'Remote Device'}`,
        cls: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
        dot: 'bg-sky-400 animate-pulse',
      };
    }
    if (dc.phase === 'negotiating_webrtc') {
      return {
        label: 'Connecting WebRTC P2P…',
        cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40',
        dot: 'bg-cyan-400 animate-ping',
      };
    }
    if (dc.phase === 'awaiting_approval') {
      return {
        label: 'Approval Required',
        cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
        dot: 'bg-amber-400 animate-pulse',
      };
    }
    if (dc.phase === 'awaiting_scan') {
      return {
        label: `Code Ready (${codeCountdown})`,
        cls: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
        dot: 'bg-sky-400',
      };
    }
    if (dc.phase === 'revoked') {
      return {
        label: 'Session Revoked',
        cls: 'bg-red-500/15 text-red-300 border-red-500/40',
        dot: 'bg-red-400',
      };
    }
    if (dc.phase === 'expired') {
      return {
        label: 'Code / Session Expired',
        cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
        dot: 'bg-amber-400',
      };
    }
    return {
      label: 'Not Connected',
      cls: 'bg-slate-800 text-slate-300 border-slate-700',
      dot: 'bg-slate-400',
    };
  })();

  const activeTransfersCount = dc.activeTransfers.filter(
    (t) =>
      t.status === 'queued' ||
      t.status === 'hashing' ||
      t.status === 'sending' ||
      t.status === 'receiving' ||
      t.status === 'verifying'
  ).length;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-0 sm:p-4 font-sans text-slate-100">
      <div className="w-full h-full sm:h-[92vh] sm:max-w-5xl bg-slate-900 border border-slate-700/80 sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* TOP BAR */}
        <header className="px-4 py-3 border-b border-slate-800 bg-slate-950/90 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-sky-600/20 border border-sky-500/40 text-sky-300 flex items-center justify-center shrink-0">
              <MonitorSmartphone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-white">
                  Device Connect
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-[11px] font-medium tabular-nums ${statusBadge.cls}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${statusBadge.dot}`} />
                  {statusBadge.label}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400 mt-0.5">
                <div className="flex items-center gap-1.5">
                  {dc.localProfile.role === 'phone' ? (
                    <Smartphone className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  ) : (
                    <Laptop className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  )}
                  {editingName ? (
                    <form onSubmit={handleSaveDeviceName} className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        maxLength={80}
                        autoFocus
                        className="bg-slate-800 border border-sky-500/60 rounded px-2 py-0.5 text-xs text-white focus:outline-none w-36 sm:w-48"
                      />
                      <button
                        type="submit"
                        className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setNameDraft(dc.localProfile.deviceName);
                          setEditingName(false);
                        }}
                        className="px-1.5 py-0.5 text-slate-400 hover:text-white text-[11px]"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditingName(true)}
                      className="inline-flex items-center gap-1 hover:text-slate-200 transition-colors truncate cursor-pointer"
                      title="Rename this device"
                    >
                      <span className="truncate">This device: {dc.localProfile.deviceName}</span>
                      <Edit3 className="w-3 h-3 shrink-0 text-slate-500" />
                    </button>
                  )}
                </div>
                {dc.uid && (
                  <span className="text-[11px] text-emerald-300/90">
                    Account: {dc.accountEmail || dc.uid.slice(0, 8)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowNetworkSettings((v) => !v)}
              className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                showNetworkSettings
                  ? 'border-sky-500 bg-sky-500/15 text-sky-300'
                  : 'border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-slate-300'
              }`}
              title="WebRTC STUN/TURN & Cloud Fallback Settings"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">TURN / Network</span>
            </button>
            {dc.session && (
              <button
                type="button"
                onClick={() => void dc.disconnectAndRevoke()}
                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-red-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                title="Disconnect paired device and revoke active pairing session"
              >
                <WifiOff className="w-3.5 h-3.5" />
                <span>Disconnect Device</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[36px] min-w-[36px] p-2 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer flex items-center justify-center"
              aria-label="Close Device Connect"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* FIREBASE AUTH REQUIRED BANNER */}
        {dc.authReady && !dc.uid && (
          <div className="px-4 py-3 bg-amber-950/50 border-b border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
            <div className="flex items-start gap-2.5 text-xs text-amber-200">
              <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-amber-100">
                  Firebase sign-in required for private device pairing
                </p>
                <p className="text-amber-200/80 mt-0.5">
                  Sign in with the <strong>same ISHAI account</strong> on both your computer and phone so Firestore pairing, storage fallback, and transfer history remain isolated to your account.
                  {initialPairCode ? ` Scanned code ready: ${initialPairCode}.` : ''}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onRequestAuth('signin')}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                Sign In with ISHAI
              </button>
            </div>
          </div>
        )}

        {/* TURN / NETWORK SETTINGS DRAWER */}
        {showNetworkSettings && (
          <div className="px-4 py-3.5 bg-slate-950 border-b border-slate-800 space-y-3 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs">
                <span className="font-bold text-white">ICE / TURN Traversal &amp; Fallback Policy: </span>
                <span className="text-slate-300">
                  {dc.iceSource === 'server'
                    ? 'Server TURN + Google STUN configured'
                    : dc.iceSource === 'custom'
                    ? 'Custom TURN + STUN active'
                    : 'STUN-only active (no server TURN configured; Firebase Storage fallback handles blocked P2P)'}
                </span>
              </div>
              {dc.session && dc.session.host_approved && dc.session.peer_approved && dc.transportMode !== 'firebase_storage' && (
                <button
                  type="button"
                  onClick={() => void dc.switchToStorageFallback()}
                  className="px-3 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Cloud className="w-3.5 h-3.5" />
                  <span>Use Firebase Storage Fallback</span>
                </button>
              )}
            </div>
            <form onSubmit={handleSaveTurn} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                type="text"
                value={turnUrlsDraft}
                onChange={(e) => setTurnUrlsDraft(e.target.value)}
                placeholder="turn:turn.example.com:3478?transport=udp"
                className="sm:col-span-2 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500"
              />
              <input
                type="text"
                value={turnUserDraft}
                onChange={(e) => setTurnUserDraft(e.target.value)}
                placeholder="TURN username (optional)"
                className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500"
              />
              <div className="flex gap-1.5">
                <input
                  type="password"
                  value={turnCredDraft}
                  onChange={(e) => setTurnCredDraft(e.target.value)}
                  placeholder="Credential"
                  className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold cursor-pointer shrink-0"
                >
                  Save
                </button>
              </div>
            </form>
            {turnSavedBanner && (
              <div className="text-[11px] text-emerald-300">{turnSavedBanner}</div>
            )}
          </div>
        )}

        {/* TAB BAR */}
        <nav className="px-3 sm:px-4 py-2 bg-slate-900 border-b border-slate-800 flex items-center gap-1.5 overflow-x-auto shrink-0">
          {[
            { id: 'pair' as ActiveTab, label: 'Pair Devices', icon: QrCode },
            {
              id: 'files' as ActiveTab,
              label: `File Transfer${activeTransfersCount > 0 ? ` (${activeTransfersCount})` : ''}`,
              icon: Upload,
            },
            {
              id: 'quick_share' as ActiveTab,
              label: `Quick Share${dc.quickShares.length > 0 ? ` (${dc.quickShares.length})` : ''}`,
              icon: Send,
            },
            {
              id: 'history' as ActiveTab,
              label: `View Transfer History (${dc.history.length})`,
              icon: History,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[40px] px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* CONNECTED REMOTE & TRANSPORT BAR */}
        {dc.session && dc.session.status !== 'revoked' && (
          <div className="px-4 py-2 bg-slate-950/60 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              {dc.transportMode === 'firebase_storage' ? (
                <Cloud className="w-4 h-4 text-sky-400 shrink-0" />
              ) : (
                <ShieldCheck
                  className={`w-4 h-4 shrink-0 ${dc.channelOpen ? 'text-emerald-400' : 'text-sky-400'}`}
                />
              )}
              <span className="truncate">
                {dc.remoteDeviceInfo
                  ? `Paired with: ${dc.remoteDeviceInfo.name} (${dc.remoteDeviceInfo.role === 'phone' ? 'Phone' : 'Computer'})`
                  : `Session ${dc.session.pairing_code} active · Waiting for remote device`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 tabular-nums shrink-0">
              <span>Session TTL: {sessionCountdown}</span>
              {dc.channelOpen && dc.transportMode === 'webrtc' && (
                <span className="text-emerald-400 font-semibold flex items-center gap-1">
                  <Wifi className="w-3.5 h-3.5" /> WebRTC Direct P2P (DTLS)
                </span>
              )}
              {dc.isConnectionReady && dc.transportMode === 'firebase_storage' && (
                <span className="text-sky-300 font-semibold flex items-center gap-1">
                  <Cloud className="w-3.5 h-3.5" /> Firebase Storage Fallback Active
                </span>
              )}
              {dc.phase === 'negotiating_webrtc' && (
                <button
                  type="button"
                  onClick={() => void dc.switchToStorageFallback()}
                  className="text-sky-300 hover:text-sky-200 underline cursor-pointer"
                >
                  Use Storage Fallback Now
                </button>
              )}
            </div>
          </div>
        )}

        {/* STATUS NOTICE */}
        {dc.statusNotice && !dc.statusError && (
          <div className="mx-4 mt-3 px-3.5 py-2 rounded-xl border border-sky-500/30 bg-sky-950/30 text-xs text-sky-200 flex items-center justify-between gap-3 shrink-0">
            <span>{dc.statusNotice}</span>
            <button
              type="button"
              onClick={() => dc.setStatusNotice(null)}
              className="text-sky-300 hover:text-white shrink-0"
              aria-label="Dismiss notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* INLINE ERROR BANNER */}
        {dc.statusError && (
          <div className="mx-4 mt-3 px-3.5 py-2.5 rounded-xl border border-red-500/40 bg-red-950/40 text-xs text-red-200 flex items-start justify-between gap-3 shrink-0">
            <div className="flex items-start gap-2">
              <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{dc.statusError}</span>
            </div>
            <button
              type="button"
              onClick={() => dc.setStatusError(null)}
              className="text-red-300 hover:text-white shrink-0"
              aria-label="Dismiss alert"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* MAIN WORKSPACE BODY */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* ================= TAB 1: PAIR DEVICES ================= */}
          {activeTab === 'pair' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setPairMode('host');
                    setShowQrScanner(false);
                  }}
                  className={`min-h-[48px] p-3 rounded-xl border text-left flex items-center gap-3 transition-colors cursor-pointer ${
                    pairMode === 'host'
                      ? 'border-sky-500 bg-sky-500/10 text-white'
                      : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <Laptop className="w-5 h-5 text-sky-400 shrink-0" />
                  <div>
                    <div className="text-sm font-bold">Host Device (Generate QR / Code)</div>
                    <div className="text-xs text-slate-400">
                      Create a 5-minute pairing token &amp; 6-digit PIN for your other device
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setPairMode('join')}
                  className={`min-h-[48px] p-3 rounded-xl border text-left flex items-center gap-3 transition-colors cursor-pointer ${
                    pairMode === 'join'
                      ? 'border-sky-500 bg-sky-500/10 text-white'
                      : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <Smartphone className="w-5 h-5 text-sky-400 shrink-0" />
                  <div>
                    <div className="text-sm font-bold">Join Device (Scan QR / Enter Code)</div>
                    <div className="text-xs text-slate-400">
                      Scan QR code with camera/image or enter the 6-digit temporary code
                    </div>
                  </div>
                </button>
              </div>

              {/* HOST FLOW */}
              {pairMode === 'host' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-slate-950/70 p-5 flex flex-col items-center text-center space-y-4">
                    {!dc.session ||
                    dc.actorRole !== 'host' ||
                    dc.phase === 'revoked' ||
                    (codeExpired && dc.session.status === 'awaiting_peer') ? (
                      <div className="py-4 space-y-4 w-full">
                        <div className="w-16 h-16 mx-auto rounded-2xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-300">
                          <QrCode className="w-8 h-8" />
                        </div>
                        <div>
                          <h3 className="text-base font-bold text-white">
                            {codeExpired ? 'Pairing Credentials Expired' : 'Ready to Pair a Device'}
                          </h3>
                          <p className="text-xs text-slate-400 mt-1 max-w-xs mx-auto">
                            Creates a single-use pairing token and 6-digit code bound to your signed-in ISHAI account (5-minute expiration).
                          </p>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={!dc.uid || dc.isBusy}
                            onClick={() => {
                              setHostHighlight('qr');
                              void dc.startHostPairing();
                            }}
                            className="min-h-[44px] px-3 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer flex items-center justify-center gap-1.5"
                          >
                            <QrCode className="w-4 h-4" />
                            <span>Generate QR Code</span>
                          </button>
                          <button
                            type="button"
                            disabled={!dc.uid || dc.isBusy}
                            onClick={() => {
                              setHostHighlight('code');
                              void dc.startHostPairing();
                            }}
                            className="min-h-[44px] px-3 py-2.5 rounded-xl border border-sky-500/50 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer flex items-center justify-center gap-1.5"
                          >
                            <ShieldCheck className="w-4 h-4 text-sky-400" />
                            <span>Generate Pairing Code</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="w-full space-y-4">
                        {hostHighlight === 'qr' && (
                          <div className="bg-white p-3 rounded-2xl inline-block shadow-md">
                            {qrDataUrl ? (
                              <img
                                src={qrDataUrl}
                                alt="Device Connect Pairing QR Code"
                                className="w-48 h-48 sm:w-52 sm:h-52 block"
                              />
                            ) : (
                              <div className="w-48 h-48 flex items-center justify-center text-slate-500 text-xs">
                                Rendering QR…
                              </div>
                            )}
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                            6-Digit Temporary Pairing Code
                          </div>
                          <div className="text-3xl font-extrabold tracking-[0.22em] text-white font-mono tabular-nums">
                            {dc.session.pairing_code.slice(0, 3)} {dc.session.pairing_code.slice(3)}
                          </div>
                          <div className="text-xs text-sky-300 tabular-nums">
                            Single-use token · Expires in {codeCountdown}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => void copyText('code', dc.session!.pairing_code)}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            {copiedKey === 'code' ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedKey === 'code' ? 'Copied' : 'Copy Code'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void copyText('link', pairingUrl)}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            {copiedKey === 'link' ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Link2 className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedKey === 'link' ? 'Copied' : 'Copy QR Link'}</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <button
                            type="button"
                            disabled={dc.isBusy}
                            onClick={() => {
                              setHostHighlight('qr');
                              void dc.startHostPairing();
                            }}
                            className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 text-xs font-medium flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Generate QR Code</span>
                          </button>
                          <button
                            type="button"
                            disabled={dc.isBusy}
                            onClick={() => {
                              setHostHighlight('code');
                              void dc.startHostPairing();
                            }}
                            className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 text-xs font-medium flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Generate Pairing Code</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Host Status & Mutual Approval */}
                  <div className="lg:col-span-7 space-y-4">
                    <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-5 space-y-4">
                      <h3 className="text-sm font-bold text-white flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-sky-400" />
                        <span>Connection &amp; Mutual Device Approval</span>
                      </h3>

                      {!dc.session || dc.actorRole !== 'host' ? (
                        <div className="text-xs text-slate-400 space-y-2 leading-relaxed">
                          <p>1. Sign in with your ISHAI account on both devices.</p>
                          <p>
                            2. Click <strong className="text-slate-200">Generate QR Code</strong> or{' '}
                            <strong className="text-slate-200">Generate Pairing Code</strong> on this host device.
                          </p>
                          <p>
                            3. On your phone or second browser, scan the QR code (camera or QR image) or enter the 6-digit PIN.
                          </p>
                          <p>
                            4. Click <strong className="text-slate-200">Approve Device</strong> on both devices to unlock encrypted P2P / Firebase Storage file transfer.
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-900/90 flex items-center justify-between gap-3">
                            <div>
                              <div className="text-xs text-slate-400">Remote Device</div>
                              <div className="text-sm font-bold text-white mt-0.5">
                                {dc.session.peer_device_name || 'Waiting for remote device to scan or enter code…'}
                              </div>
                            </div>
                            <span
                              className={`px-2.5 py-1 rounded-md text-xs font-semibold ${
                                dc.session.peer_device_name
                                  ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              {dc.session.peer_role
                                ? dc.session.peer_role === 'phone'
                                  ? 'Phone Joined'
                                  : 'Computer Joined'
                                : 'Pending Scan'}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div className="p-3 rounded-xl border border-slate-800 bg-slate-900/70 flex items-center justify-between">
                              <span className="text-xs text-slate-300">Host Approval</span>
                              <span
                                className={`text-xs font-bold ${
                                  dc.session.host_approved ? 'text-emerald-400' : 'text-amber-300'
                                }`}
                              >
                                {dc.session.host_approved ? 'Approved' : 'Pending'}
                              </span>
                            </div>
                            <div className="p-3 rounded-xl border border-slate-800 bg-slate-900/70 flex items-center justify-between">
                              <span className="text-xs text-slate-300">Remote Device Approval</span>
                              <span
                                className={`text-xs font-bold ${
                                  dc.session.peer_approved ? 'text-emerald-400' : 'text-amber-300'
                                }`}
                              >
                                {dc.session.peer_approved ? 'Approved' : 'Pending'}
                              </span>
                            </div>
                          </div>

                          {dc.session.peer_device_name && !dc.session.host_approved && (
                            <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-950/30 space-y-3">
                              <p className="text-xs text-amber-100 font-medium">
                                <strong>{dc.session.peer_device_name}</strong> wants to connect with your ISHAI account. Approve only if this is your device:
                              </p>
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  disabled={dc.isBusy}
                                  onClick={() => void dc.respondToApproval(true)}
                                  className="min-h-[44px] flex-1 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold cursor-pointer"
                                >
                                  Approve Device
                                </button>
                                <button
                                  type="button"
                                  disabled={dc.isBusy}
                                  onClick={() => void dc.respondToApproval(false)}
                                  className="min-h-[44px] px-4 py-2 rounded-lg border border-red-500/50 bg-red-500/10 hover:bg-red-500/20 text-red-300 text-xs font-bold cursor-pointer"
                                >
                                  Reject Device
                                </button>
                              </div>
                            </div>
                          )}

                          {dc.session.host_approved && !dc.session.peer_approved && (
                            <div className="p-3.5 rounded-xl border border-sky-500/30 bg-sky-950/30 text-xs text-sky-200">
                              Approved on this device. Tap <strong>Approve Device</strong> on{' '}
                              <strong>{dc.session.peer_device_name || 'your phone'}</strong> to establish the connection.
                            </div>
                          )}

                          {dc.isConnectionReady && (
                            <div className="p-4 rounded-xl border border-emerald-500/40 bg-emerald-950/30 flex flex-wrap items-center justify-between gap-3">
                              <div className="flex items-center gap-2.5 text-xs text-emerald-200">
                                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                                <div>
                                  <div className="font-bold text-emerald-100">
                                    Connected to {dc.session.peer_device_name}
                                  </div>
                                  <div className="text-emerald-300/80">
                                    {dc.transportMode === 'firebase_storage'
                                      ? 'Active via Firebase Storage Relay Fallback (SHA-256 verified).'
                                      : 'Active via encrypted WebRTC direct peer-to-peer DataChannel.'}
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setActiveTab('files')}
                                className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer"
                              >
                                Open File Transfer
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-3.5 text-[11px] text-slate-400 leading-relaxed">
                      <strong className="text-slate-300">Real Transport &amp; Fallback Policy:</strong>{' '}
                      Device Connect first attempts an encrypted WebRTC DataChannel (STUN + optional TURN). If firewalls or symmetric NAT block direct P2P within 12 seconds (or if you enable Cloud Fallback), transfers transparently switch to Firebase Storage &amp; Firestore relay with mandatory SHA-256 verification before completion.
                    </div>
                  </div>
                </div>
              )}

              {/* PEER / JOIN FLOW */}
              {pairMode === 'join' && (
                <div className="max-w-xl mx-auto rounded-2xl border border-slate-800 bg-slate-950/75 p-5 sm:p-6 space-y-5">
                  <div className="text-center space-y-1.5">
                    <div className="w-12 h-12 mx-auto rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-300">
                      <Smartphone className="w-6 h-6" />
                    </div>
                    <h3 className="text-base sm:text-lg font-bold text-white">Pair This Device</h3>
                    <p className="text-xs text-slate-400">
                      Scan the QR code from your computer or enter the 6-digit temporary pairing code below.
                    </p>
                  </div>

                  {(!dc.session || dc.actorRole !== 'peer') && (
                    <div className="space-y-4">
                      <div className="flex justify-center">
                        <button
                          type="button"
                          disabled={!dc.uid || dc.isBusy}
                          onClick={() => setShowQrScanner((v) => !v)}
                          className={`min-h-[42px] px-4 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50 ${
                            showQrScanner
                              ? 'border-sky-500 bg-sky-500/15 text-sky-300'
                              : 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-white'
                          }`}
                        >
                          <Camera className="w-4 h-4 text-sky-400" />
                          <span>{showQrScanner ? 'Hide QR Scanner' : 'Scan QR Code'}</span>
                        </button>
                      </div>

                      {showQrScanner && (
                        <QrPairingScanner
                          disabled={!dc.uid || dc.isBusy}
                          onDecoded={(raw) => {
                            setShowQrScanner(false);
                            void dc.joinWithQrPayload(raw).catch((err: any) => {
                              dc.setStatusError(err?.message || 'Invalid pairing QR code.');
                            });
                          }}
                          onCancel={() => setShowQrScanner(false)}
                        />
                      )}

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void dc.joinWithCode(manualCode, initialSessionId, initialPairToken);
                        }}
                        className="space-y-3 pt-2 border-t border-slate-800/80"
                      >
                        <label className="block text-xs font-semibold text-slate-300">
                          6-Digit Temporary Pairing Code
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={manualCode}
                          onChange={(e) =>
                            setManualCode(e.target.value.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12))
                          }
                          placeholder="e.g. 482915"
                          className="w-full min-h-[52px] bg-slate-900 border border-slate-700 focus:border-sky-500 rounded-xl px-4 text-center text-2xl font-mono font-bold tracking-[0.25em] text-white focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={!dc.uid || dc.isBusy || manualCode.trim().length < 6}
                          className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-bold cursor-pointer"
                        >
                          {dc.isBusy ? 'Verifying Token & Account…' : 'Connect with Pairing Code'}
                        </button>
                      </form>
                    </div>
                  )}

                  {dc.session && dc.actorRole === 'peer' && (
                    <div className="space-y-4">
                      <div className="p-4 rounded-xl border border-slate-800 bg-slate-900 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Laptop className="w-6 h-6 text-sky-400 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs text-slate-400">Host Device</div>
                            <div className="text-sm font-bold text-white truncate">
                              {dc.session.host_device_name}
                            </div>
                          </div>
                        </div>
                        <span className="text-xs font-mono text-slate-300 tabular-nums shrink-0">
                          PIN {dc.session.pairing_code}
                        </span>
                      </div>

                      {!dc.session.peer_approved && (
                        <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-950/30 space-y-3">
                          <p className="text-xs text-amber-100 leading-relaxed">
                            Confirm pairing between <strong>{dc.localProfile.deviceName}</strong> and{' '}
                            <strong>{dc.session.host_device_name}</strong>. Both devices must approve before files or links can be exchanged.
                          </p>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <button
                              type="button"
                              disabled={dc.isBusy}
                              onClick={() => void dc.respondToApproval(true)}
                              className="min-h-[48px] flex-1 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-extrabold cursor-pointer"
                            >
                              Approve Device
                            </button>
                            <button
                              type="button"
                              disabled={dc.isBusy}
                              onClick={() => void dc.respondToApproval(false)}
                              className="min-h-[48px] px-4 py-2.5 rounded-xl border border-red-500/50 bg-red-500/10 hover:bg-red-500/20 text-red-300 text-sm font-bold cursor-pointer"
                            >
                              Reject Device
                            </button>
                          </div>
                        </div>
                      )}

                      {dc.session.peer_approved && !dc.session.host_approved && (
                        <div className="p-4 rounded-xl border border-sky-500/30 bg-sky-950/30 text-xs text-sky-200 text-center">
                          Approved on this device! Click <strong>Approve Device</strong> on{' '}
                          <strong>{dc.session.host_device_name}</strong> to complete pairing.
                        </div>
                      )}

                      {dc.isConnectionReady && (
                        <div className="p-4 rounded-xl border border-emerald-500/40 bg-emerald-950/30 space-y-3 text-center">
                          <div className="text-sm font-bold text-emerald-200">
                            Connected to {dc.session.host_device_name} ({transportLabel(dc.transportMode)})
                          </div>
                          <div className="flex flex-wrap justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => setActiveTab('files')}
                              className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer"
                            >
                              Open File Transfer
                            </button>
                            <button
                              type="button"
                              onClick={() => setActiveTab('quick_share')}
                              className="min-h-[44px] px-4 py-2 rounded-xl border border-emerald-500/40 bg-slate-900 hover:bg-slate-800 text-emerald-200 text-xs font-bold cursor-pointer"
                            >
                              Quick Share Text &amp; Links
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ================= TAB 2: FILE TRANSFER ================= */}
          {activeTab === 'files' && (
            <div className="space-y-5">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingFiles(true);
                }}
                onDragLeave={() => setIsDraggingFiles(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingFiles(false);
                  void handleFileSelection(e.dataTransfer.files);
                }}
                className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
                  isDraggingFiles
                    ? 'border-sky-400 bg-sky-500/10'
                    : 'border-slate-700 bg-slate-950/60'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleFileSelection(e.target.files)}
                />
                <div className="w-12 h-12 mx-auto rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-300 mb-3">
                  <Upload className="w-6 h-6" />
                </div>
                <h3 className="text-sm sm:text-base font-bold text-white">
                  {dc.isConnectionReady
                    ? `Send Photos, Videos, PDFs & Documents to ${dc.remoteDeviceInfo?.name || 'Paired Device'}`
                    : 'Pair & Approve Two Devices First to Send Files'}
                </h3>
                <p className="text-xs text-slate-400 mt-1 max-w-lg mx-auto">
                  Select multiple files (up to 100 MB each). Active transport:{' '}
                  <strong className="text-slate-200">{transportLabel(dc.transportMode)}</strong>. Every file must pass SHA-256 verification on the receiving device before completion.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={!dc.isConnectionReady}
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold cursor-pointer inline-flex items-center gap-2"
                  >
                    <Paperclip className="w-4 h-4" />
                    <span>Select Files</span>
                  </button>
                  {!dc.isConnectionReady && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('pair')}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs sm:text-sm font-semibold cursor-pointer"
                    >
                      Go to Pair Devices
                    </button>
                  )}
                </div>
              </div>

              {/* Active / Recent Transfers */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Live Transfers ({dc.activeTransfers.length})
                </h4>
                {dc.activeTransfers.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-5 text-center text-xs text-slate-500">
                    No active or recent transfers in this session yet. Click <strong>Select Files</strong> above or drag files here.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {dc.activeTransfers.map((tr) => {
                      const pct =
                        tr.sizeBytes > 0
                          ? Math.min(100, Math.round((tr.bytesTransferred / tr.sizeBytes) * 100))
                          : 0;
                      const isRunning =
                        tr.status === 'queued' ||
                        tr.status === 'hashing' ||
                        tr.status === 'sending' ||
                        tr.status === 'receiving' ||
                        tr.status === 'verifying';
                      const canRetry =
                        tr.direction === 'sent' &&
                        tr.canRetry !== false &&
                        (tr.status === 'failed' || tr.status === 'cancelled');

                      return (
                        <div
                          key={tr.transferId}
                          className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-2"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-9 h-9 rounded-lg bg-slate-800 text-sky-300 flex items-center justify-center shrink-0">
                                {tr.direction === 'received' ? (
                                  <ArrowDownLeft className="w-4 h-4 text-emerald-400" />
                                ) : (
                                  <ArrowUpRight className="w-4 h-4 text-sky-400" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs sm:text-sm font-bold text-white truncate">
                                  {tr.name}
                                </div>
                                <div className="text-[11px] text-slate-400 tabular-nums flex flex-wrap gap-x-2">
                                  <span>
                                    {formatBytes(tr.bytesTransferred)} / {formatBytes(tr.sizeBytes)}
                                  </span>
                                  {tr.speedBytesPerSec > 0 && (
                                    <>
                                      <span>·</span>
                                      <span className="text-sky-300">{formatSpeed(tr.speedBytesPerSec)}</span>
                                    </>
                                  )}
                                  <span>·</span>
                                  <span>{transportLabel(tr.transportMode)}</span>
                                  <span>·</span>
                                  <span>
                                    {formatRouteDirectionLabel(
                                      tr.routeDirection,
                                      tr.sourceDeviceName,
                                      tr.targetDeviceName
                                    )}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`text-[11px] font-bold px-2 py-0.5 rounded border tabular-nums ${
                                  tr.status === 'completed'
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                    : tr.status === 'failed'
                                    ? 'bg-red-500/15 text-red-300 border-red-500/30'
                                    : tr.status === 'cancelled'
                                    ? 'bg-slate-800 text-slate-400 border-slate-700'
                                    : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                                }`}
                              >
                                {tr.status === 'completed'
                                  ? 'Verified ✓'
                                  : tr.status === 'verifying'
                                  ? 'Verifying SHA-256…'
                                  : tr.status === 'hashing'
                                  ? 'Hashing SHA-256…'
                                  : tr.status === 'failed'
                                  ? 'Failed'
                                  : tr.status === 'cancelled'
                                  ? 'Cancelled'
                                  : `${pct}%`}
                              </span>

                              {isRunning && (
                                <button
                                  type="button"
                                  onClick={() => dc.cancelTransfer(tr.transferId)}
                                  className="min-h-[32px] px-2.5 py-1 rounded-lg border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-red-300 text-[11px] font-semibold cursor-pointer"
                                >
                                  Cancel Transfer
                                </button>
                              )}

                              {canRetry && (
                                <button
                                  type="button"
                                  onClick={() => void dc.retryTransfer(tr.transferId)}
                                  className="min-h-[32px] px-2.5 py-1 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Retry Transfer</span>
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full transition-all duration-150 ${
                                tr.status === 'completed'
                                  ? 'bg-emerald-500'
                                  : tr.status === 'failed'
                                  ? 'bg-red-500'
                                  : tr.status === 'cancelled'
                                  ? 'bg-slate-600'
                                  : 'bg-sky-500'
                              }`}
                              style={{ width: `${tr.status === 'completed' ? 100 : pct}%` }}
                            />
                          </div>

                          {tr.errorMessage && (
                            <div className="text-[11px] text-red-300">{tr.errorMessage}</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Received Files Download Inbox */}
              {dc.receivedFiles.length > 0 && (
                <div className="space-y-2.5">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                    Received Files Ready to Save ({dc.receivedFiles.length})
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {dc.receivedFiles.map((file) => {
                      const isImage = file.mimeType.startsWith('image/');
                      return (
                        <div
                          key={file.transferId}
                          className="rounded-xl border border-emerald-500/30 bg-slate-950/80 p-3.5 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {isImage && file.downloadUrl ? (
                              <img
                                src={file.downloadUrl}
                                alt={file.name}
                                className="w-12 h-12 rounded-lg object-cover border border-slate-700 shrink-0"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-lg bg-slate-800 flex items-center justify-center text-sky-300 shrink-0">
                                {isImage ? <ImageIcon className="w-5 h-5" /> : <FileText className="w-5 h-5" />}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="text-xs sm:text-sm font-bold text-white truncate">
                                {file.name}
                              </div>
                              <div className="text-[11px] text-slate-400 tabular-nums">
                                {formatBytes(file.sizeBytes)} · {transportLabel(file.transportMode)} · SHA-256{' '}
                                {file.sha256.slice(0, 8)}
                              </div>
                            </div>
                          </div>

                          <a
                            href={file.downloadUrl}
                            download={file.name}
                            className="min-h-[40px] px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Save</span>
                          </a>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================= TAB 3: QUICK SHARE ================= */}
          {activeTab === 'quick_share' && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 sm:p-5 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white">
                      Quick Share Text, Clipboard Notes &amp; Links
                    </h3>
                    <p className="text-xs text-slate-400">
                      Send text or verified https:// links between devices with live remote delivery confirmation.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handlePasteClipboard()}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5 text-sky-400" />
                    <span>Paste Clipboard</span>
                  </button>
                </div>

                <textarea
                  rows={4}
                  value={quickText}
                  onChange={(e) => setQuickText(e.target.value)}
                  placeholder="Paste text, notes, or https://website-link.com..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 p-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                />

                {quickText.trim() && (
                  <div className="text-[11px] text-slate-400 flex items-center gap-2">
                    {quickValidation.valid ? (
                      quickValidation.kind === 'link' ? (
                        <span className="text-sky-300 font-medium">
                          Validated external link: {quickValidation.url}
                        </span>
                      ) : (
                        <span>Plain text snippet ({quickText.trim().length} chars)</span>
                      )
                    ) : (
                      <span className="text-red-300 font-medium">{quickValidation.reason}</span>
                    )}
                  </div>
                )}

                {quickNotice && (
                  <div className="text-xs text-sky-300 bg-sky-950/40 border border-sky-500/30 rounded-lg px-3 py-2">
                    {quickNotice}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    disabled={!dc.isConnectionReady || quickSending || !quickText.trim()}
                    onClick={() => void handleQuickShareSend('phone')}
                    className="min-h-[44px] flex-1 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Smartphone className="w-4 h-4" />
                    <span>Send to Phone</span>
                  </button>

                  <button
                    type="button"
                    disabled={!dc.isConnectionReady || quickSending || !quickText.trim()}
                    onClick={() => void handleQuickShareSend('computer')}
                    className="min-h-[44px] flex-1 px-4 py-2.5 rounded-xl border border-sky-500/50 bg-slate-800 hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Laptop className="w-4 h-4 text-sky-400" />
                    <span>Send to Computer</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Shared Messages &amp; Links ({dc.quickShares.length})
                </h4>
                {dc.quickShares.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-5 text-center text-xs text-slate-500">
                    Sent and received text clips or links will appear here with copy, open link, and delivery acknowledgement status.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {dc.quickShares.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-xl border border-slate-800 bg-slate-950/75 p-3.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`font-bold ${
                                item.direction === 'received' ? 'text-emerald-400' : 'text-sky-400'
                              }`}
                            >
                              {item.direction === 'received' ? 'Received' : 'Sent'}
                            </span>
                            <span>·</span>
                            <span>
                              {formatRouteDirectionLabel(
                                item.routeDirection,
                                item.sourceDeviceName,
                                item.targetDeviceName
                              )}
                            </span>
                            <span>·</span>
                            <span>{transportLabel(item.transportMode)}</span>
                            <span>·</span>
                            <span
                              className={
                                item.deliveryStatus === 'delivered'
                                  ? 'text-emerald-300 font-semibold'
                                  : item.deliveryStatus === 'failed'
                                  ? 'text-red-300 font-semibold'
                                  : 'text-amber-300 font-semibold'
                              }
                            >
                              {item.deliveryStatus === 'delivered'
                                ? 'Delivered ✓'
                                : item.deliveryStatus === 'failed'
                                ? 'Delivery Failed'
                                : 'Sending…'}
                            </span>
                          </div>
                          <span className="tabular-nums">
                            {new Date(item.timestamp).toLocaleTimeString()}
                          </span>
                        </div>

                        <p className="text-xs sm:text-sm text-slate-100 whitespace-pre-wrap break-words">
                          {item.text}
                        </p>

                        {item.errorMessage && (
                          <div className="text-[11px] text-red-300">{item.errorMessage}</div>
                        )}

                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => void copyText(item.id, item.url || item.text)}
                            className="min-h-[34px] px-3 py-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            {copiedKey === item.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedKey === item.id ? 'Copied' : 'Copy'}</span>
                          </button>

                          {item.kind === 'link' && item.url && (
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-h-[34px] px-3 py-1 rounded-lg bg-sky-600/20 border border-sky-500/40 hover:bg-sky-600/30 text-sky-300 text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Open Link</span>
                            </a>
                          )}

                          {item.deliveryStatus === 'failed' && item.direction === 'sent' && (
                            <button
                              type="button"
                              onClick={() => void dc.retryQuickShare(item.id)}
                              className="min-h-[34px] px-3 py-1 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Retry</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= TAB 4: TRANSFER HISTORY ================= */}
          {activeTab === 'history' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { id: 'all' as const, label: 'All' },
                    { id: 'file' as const, label: 'Files' },
                    { id: 'quick' as const, label: 'Text & Links' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setHistoryFilter(f.id)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        historyFilter === f.id
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Filter by file or device…"
                    className="min-h-[36px] bg-slate-950 border border-slate-700 rounded-lg px-3 text-xs text-white focus:outline-none focus:border-sky-500 w-44 sm:w-56"
                  />
                </div>

                {dc.history.length > 0 && (
                  <div className="flex items-center gap-2 shrink-0">
                    {confirmClearHistory ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            void dc.clearHistory();
                            setConfirmClearHistory(false);
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold cursor-pointer"
                        >
                          Confirm Clear History
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearHistory(false)}
                          className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs cursor-pointer"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmClearHistory(true)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-red-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Clear History</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {dc.historyLoading ? (
                <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-6 text-center text-xs text-slate-400">
                  Loading transfer history from Firestore…
                </div>
              ) : filteredHistory.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-8 text-center text-xs text-slate-400">
                  {dc.history.length === 0
                    ? 'No transfers recorded yet.'
                    : 'No transfer history entries match your filter.'}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/70">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400 uppercase text-[11px]">
                        <th className="py-2.5 px-3 font-semibold">File / Content</th>
                        <th className="py-2.5 px-3 font-semibold">Sender</th>
                        <th className="py-2.5 px-3 font-semibold">Receiver</th>
                        <th className="py-2.5 px-3 font-semibold">Transport</th>
                        <th className="py-2.5 px-3 font-semibold">Date</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Size</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80">
                      {filteredHistory.map((item) => (
                        <tr key={item.recordId || item.id} className="hover:bg-slate-900/60">
                          <td className="py-2.5 px-3 max-w-[220px]">
                            <div className="font-semibold text-white truncate">{item.name}</div>
                            {item.previewText && item.kind !== 'file' && (
                              <div className="text-[11px] text-slate-400 truncate">
                                {item.previewText}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap">
                            {item.sourceDeviceName}
                          </td>
                          <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap">
                            {item.targetDeviceName}
                          </td>
                          <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap">
                            {transportLabel(item.transportMode)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-400 tabular-nums whitespace-nowrap">
                            {new Date(item.timestamp).toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-300 tabular-nums whitespace-nowrap">
                            {item.kind === 'file' ? formatBytes(item.sizeBytes) : `${item.sizeBytes} chars`}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold ${
                                item.status === 'completed'
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : item.status === 'failed'
                                  ? 'bg-red-500/15 text-red-300'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              {item.status === 'completed'
                                ? 'Completed'
                                : item.status === 'failed'
                                ? 'Failed'
                                : 'Cancelled'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
