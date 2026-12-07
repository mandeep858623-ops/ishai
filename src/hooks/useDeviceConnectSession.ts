import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import type { UserProfile } from '../../server/authService';
import { auth } from '../firebaseConfig';
import type {
  ActiveFileTransfer,
  ConnectionPhase,
  DeviceConnectSession,
  DeviceRole,
  LocalDeviceProfile,
  QuickShareMessage,
  ReceivedFileItem,
  TransferHistoryEntry,
  TransportMode,
  TurnConfigInput,
} from '../types/deviceConnect';
import {
  buildRtcConfiguration,
  computeRouteDirection,
  DEFAULT_STUN_ICE_SERVERS,
  DeviceConnectTransport,
  generateFixedUuid,
  generateSafeDocId,
  parseScannedPairingPayload,
  validateQuickShareInput,
  validateTransferFile,
} from '../services/deviceConnectEngine';
import {
  clearTransferHistoryRecords,
  createPairingSession,
  fetchIceServersConfig,
  getInitialLocalDeviceProfile,
  joinPairingSession,
  loadDeviceProfileName,
  loadSavedTurnConfig,
  loadTransferHistoryRecords,
  lookupSessionForPairing,
  persistLocalDeviceName,
  publishAnswerSdp,
  publishIceCandidates,
  publishOfferSdp,
  publishTransportFallbackFlag,
  revokePairingSession,
  saveCustomTurnConfig,
  saveDeviceProfileName,
  saveTransferHistoryRecord,
  submitDeviceApproval,
  subscribePairingSession,
} from '../services/deviceConnectStorage';
import {
  acknowledgeQuickShareRelayItem,
  receiveAndVerifyStorageRelayFile,
  sendFileViaFirebaseStorageFallback,
  sendQuickShareViaFirestoreRelay,
  subscribeSessionRelayItems,
} from '../services/deviceConnectRelay';

interface UseDeviceConnectOptions {
  currentUser: UserProfile | null;
  initialPairCode?: string | null;
  initialSessionId?: string | null;
  initialPairToken?: string | null;
  onLog?: (msg: string, tag?: string) => void;
  onClearInitialUrlParams?: () => void;
}

const WEBRTC_HANDSHAKE_TIMEOUT_MS = 12_000;

export function useDeviceConnectSession({
  currentUser,
  initialPairCode,
  initialSessionId,
  initialPairToken,
  onLog,
  onClearInitialUrlParams,
}: UseDeviceConnectOptions) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUid, setFirebaseUid] = useState<string | null>(() => auth.currentUser?.uid || null);
  const [firebaseEmail, setFirebaseEmail] = useState<string | null>(() => auth.currentUser?.email || null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthReady(true);
      setFirebaseUid(user?.uid || null);
      setFirebaseEmail(user?.email || null);
    });
    return unsub;
  }, []);

  const uid = firebaseUid;
  const accountEmail = firebaseEmail || currentUser?.email || null;

  const [localProfile, setLocalProfile] = useState<LocalDeviceProfile>(() =>
    getInitialLocalDeviceProfile()
  );
  const [session, setSession] = useState<DeviceConnectSession | null>(null);
  const [actorRole, setActorRole] = useState<'host' | 'peer' | null>(null);
  const [phase, setPhase] = useState<ConnectionPhase>('idle');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [channelOpen, setChannelOpen] = useState(false);
  const [transportMode, setTransportMode] = useState<TransportMode>('webrtc');
  const [iceDebugState, setIceDebugState] = useState<string>('idle');

  const [iceServers, setIceServers] = useState<RTCIceServer[]>(DEFAULT_STUN_ICE_SERVERS);
  const [turnConfigured, setTurnConfigured] = useState(false);
  const [iceSource, setIceSource] = useState<'server' | 'custom' | 'stun_only'>('stun_only');
  const [customTurn, setCustomTurn] = useState<TurnConfigInput | null>(() => loadSavedTurnConfig());

  const [history, setHistory] = useState<TransferHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [activeTransfers, setActiveTransfers] = useState<ActiveFileTransfer[]>([]);
  const [receivedFiles, setReceivedFiles] = useState<ReceivedFileItem[]>([]);
  const [quickShares, setQuickShares] = useState<QuickShareMessage[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isBusy, setIsBusy] = useState(false);

  const localProfileRef = useRef<LocalDeviceProfile>(localProfile);
  const sessionRef = useRef<DeviceConnectSession | null>(null);
  const actorRoleRef = useRef<'host' | 'peer' | null>(null);
  const transportModeRef = useRef<TransportMode>('webrtc');
  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_STUN_ICE_SERVERS);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const rtcStartedForSessionRef = useRef<string | null>(null);
  const answerAppliedForSessionRef = useRef<string | null>(null);
  const appliedRemoteIceRef = useRef<Set<string>>(new Set());
  const localIceBufferRef = useRef<string[]>([]);
  const iceFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const webrtcWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoJoinedKeyRef = useRef<string | null>(null);
  const transportRef = useRef<DeviceConnectTransport | null>(null);
  const blobUrlsRef = useRef<string[]>([]);
  const outgoingFilesMapRef = useRef<Map<string, File>>(new Map());
  const relayCancelMapRef = useRef<Map<string, () => void>>(new Map());
  const processedRelayIdsRef = useRef<Set<string>>(new Set());
  const recordedTransferKeysRef = useRef<Set<string>>(new Set());
  const failedQuickShareMapRef = useRef<Map<string, { text: string; targetRole: DeviceRole }>>(new Map());

  useEffect(() => {
    localProfileRef.current = localProfile;
  }, [localProfile]);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    actorRoleRef.current = actorRole;
  }, [actorRole]);

  useEffect(() => {
    transportModeRef.current = transportMode;
  }, [transportMode]);

  useEffect(() => {
    iceServersRef.current = iceServers;
  }, [iceServers]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const refreshIceConfig = useCallback(async () => {
    const cfg = await fetchIceServersConfig();
    setIceServers(cfg.iceServers);
    iceServersRef.current = cfg.iceServers;
    setTurnConfigured(cfg.turnConfigured);
    setIceSource(cfg.source);
    return cfg;
  }, []);

  useEffect(() => {
    void refreshIceConfig();
  }, [uid, refreshIceConfig]);

  const saveTurnSettings = useCallback(
    async (cfg: TurnConfigInput | null) => {
      saveCustomTurnConfig(cfg);
      setCustomTurn(loadSavedTurnConfig());
      await refreshIceConfig();
    },
    [refreshIceConfig]
  );

  const persistTransferHistoryEntry = useCallback(
    async (entry: Omit<TransferHistoryEntry, 'recordId'>) => {
      const dedupeKey = `${entry.id}:${entry.direction}:${entry.status}`;
      if (recordedTransferKeysRef.current.has(dedupeKey)) return;
      recordedTransferKeysRef.current.add(dedupeKey);

      const optimistic: TransferHistoryEntry = {
        ...entry,
        recordId: `local_${dedupeKey}`,
      };
      setHistory((prev) => [optimistic, ...prev.filter((h) => h.id !== entry.id || h.direction !== entry.direction)].slice(0, 100));

      if (!uid) return;
      try {
        const saved = await saveTransferHistoryRecord(entry);
        setHistory((prev) =>
          prev.map((h) => (h.recordId === optimistic.recordId ? saved : h))
        );
      } catch (err) {
        console.error('Device Connect history write error:', err);
      }
    },
    [uid]
  );

  const resolveRemoteInfo = useCallback(
    (s: DeviceConnectSession | null, role: 'host' | 'peer' | null): { name: string; role: DeviceRole } => {
      if (s && role === 'host') {
        return {
          name: s.peer_device_name || 'Paired Phone',
          role: s.peer_role || 'phone',
        };
      }
      if (s && role === 'peer') {
        return {
          name: s.host_device_name || 'Host Computer',
          role: s.host_role || 'computer',
        };
      }
      const fallbackRole: DeviceRole = localProfileRef.current.role === 'computer' ? 'phone' : 'computer';
      return {
        name: fallbackRole === 'phone' ? 'Phone' : 'Computer',
        role: fallbackRole,
      };
    },
    []
  );

  const upsertActiveTransfer = useCallback((transfer: ActiveFileTransfer) => {
    setActiveTransfers((prev) => {
      const idx = prev.findIndex((t) => t.transferId === transfer.transferId);
      if (idx === -1) return [transfer, ...prev].slice(0, 40);
      const clone = [...prev];
      clone[idx] = transfer;
      return clone;
    });
  }, []);

  const clearWebRtcWatchdog = useCallback(() => {
    if (webrtcWatchdogRef.current) {
      clearTimeout(webrtcWatchdogRef.current);
      webrtcWatchdogRef.current = null;
    }
  }, []);

  const activateStorageFallback = useCallback(
    async (reason: string) => {
      clearWebRtcWatchdog();
      setTransportMode('firebase_storage');
      transportModeRef.current = 'firebase_storage';
      setStatusNotice(reason);
      setStatusError(null);
      const live = sessionRef.current;
      if (live && live.host_approved && live.peer_approved && live.status === 'connected') {
        setPhase('connected');
        if (!live.transport_fallback) {
          await publishTransportFallbackFlag(live.session_id, true);
        }
      }
      onLog?.(reason, 'NETWORK');
    },
    [clearWebRtcWatchdog, onLog]
  );

  const cleanupPeerConnection = useCallback(() => {
    clearWebRtcWatchdog();
    if (iceFlushTimerRef.current) {
      clearTimeout(iceFlushTimerRef.current);
      iceFlushTimerRef.current = null;
    }
    localIceBufferRef.current = [];
    appliedRemoteIceRef.current.clear();
    rtcStartedForSessionRef.current = null;
    answerAppliedForSessionRef.current = null;
    transportRef.current?.detachChannel('cleanup');
    if (pcRef.current) {
      const pc = pcRef.current;
      pcRef.current = null;
      pc.onicecandidate = null;
      pc.ondatachannel = null;
      pc.onconnectionstatechange = null;
      pc.oniceconnectionstatechange = null;
      try {
        pc.close();
      } catch {}
    }
    setChannelOpen(false);
    setIceDebugState('idle');
  }, [clearWebRtcWatchdog]);

  // Initialize WebRTC DataChannel transport callbacks
  useEffect(() => {
    const transport = new DeviceConnectTransport({
      localRole: localProfileRef.current.role,
      localDeviceName: localProfileRef.current.deviceName,
      callbacks: {
        onChannelOpen: () => {
          clearWebRtcWatchdog();
          setChannelOpen(true);
          setTransportMode('webrtc');
          transportModeRef.current = 'webrtc';
          setPhase('connected');
          setStatusError(null);
          setStatusNotice('Encrypted direct WebRTC peer-to-peer connection active.');
          onLog?.('Device Connect direct WebRTC P2P channel established.', 'NETWORK');
        },
        onChannelClose: (reason) => {
          setChannelOpen(false);
          const live = sessionRef.current;
          if (live && live.host_approved && live.peer_approved && live.status === 'connected') {
            if (transportModeRef.current === 'firebase_storage' || live.transport_fallback) {
              setPhase('connected');
              return;
            }
          }
          setPhase((prev) => (prev === 'revoked' || prev === 'expired' ? prev : 'disconnected'));
          if (reason) {
            onLog?.(`Device Connect channel closed: ${reason}`, 'NETWORK');
          }
        },
        onTransferUpdate: (transfer) => {
          upsertActiveTransfer(transfer);
          const live = sessionRef.current;
          const remote = resolveRemoteInfo(live, actorRoleRef.current);

          if (
            transfer.direction === 'sent' &&
            (transfer.status === 'completed' ||
              transfer.status === 'failed' ||
              transfer.status === 'cancelled')
          ) {
            void persistTransferHistoryEntry({
              id: transfer.transferId,
              sessionId: live?.session_id || 'local',
              kind: 'file',
              name: transfer.name,
              sizeBytes: transfer.sizeBytes,
              mimeType: transfer.mimeType,
              transportMode: transfer.transportMode,
              sha256: transfer.sha256,
              direction: 'sent',
              routeDirection: transfer.routeDirection,
              status: transfer.status,
              sourceDeviceName: localProfileRef.current.deviceName,
              sourceRole: localProfileRef.current.role,
              targetDeviceName: transfer.targetDeviceName || remote.name,
              targetRole: remote.role,
              timestamp: new Date(transfer.completedAt || Date.now()).toISOString(),
              errorMessage: transfer.errorMessage,
            });
          } else if (
            transfer.direction === 'received' &&
            (transfer.status === 'failed' || transfer.status === 'cancelled')
          ) {
            void persistTransferHistoryEntry({
              id: transfer.transferId,
              sessionId: live?.session_id || 'local',
              kind: 'file',
              name: transfer.name,
              sizeBytes: transfer.sizeBytes,
              mimeType: transfer.mimeType,
              transportMode: transfer.transportMode,
              sha256: transfer.sha256,
              direction: 'received',
              routeDirection: transfer.routeDirection,
              status: transfer.status,
              sourceDeviceName: transfer.sourceDeviceName || remote.name,
              sourceRole: remote.role,
              targetDeviceName: localProfileRef.current.deviceName,
              targetRole: localProfileRef.current.role,
              timestamp: new Date(transfer.completedAt || Date.now()).toISOString(),
              errorMessage: transfer.errorMessage,
            });
          }
        },
        onFileReceived: (item) => {
          if (item.downloadUrl) {
            blobUrlsRef.current.push(item.downloadUrl);
          }
          setReceivedFiles((prev) => [item, ...prev].slice(0, 40));
          onLog?.(`Verified file received (P2P): ${item.name} (${item.sha256.slice(0, 8)}…)`, 'FILES');
          const live = sessionRef.current;
          const remote = resolveRemoteInfo(live, actorRoleRef.current);
          void persistTransferHistoryEntry({
            id: item.transferId,
            sessionId: live?.session_id || 'local',
            kind: 'file',
            name: item.name,
            sizeBytes: item.sizeBytes,
            mimeType: item.mimeType,
            transportMode: item.transportMode,
            sha256: item.sha256,
            direction: 'received',
            routeDirection: item.routeDirection,
            status: 'completed',
            sourceDeviceName: item.sourceDeviceName || remote.name,
            sourceRole: remote.role,
            targetDeviceName: localProfileRef.current.deviceName,
            targetRole: localProfileRef.current.role,
            timestamp: item.receivedAt,
          });
        },
        onQuickShareReceived: (msg) => {
          setQuickShares((prev) => [msg, ...prev].slice(0, 60));
          onLog?.(`Quick share received over P2P from ${msg.sourceDeviceName}.`, 'NETWORK');
          const live = sessionRef.current;
          void persistTransferHistoryEntry({
            id: msg.id,
            sessionId: live?.session_id || 'local',
            kind: msg.kind,
            name: msg.kind === 'link' ? msg.url || msg.text : 'Shared Text Clip',
            previewText: msg.text.slice(0, 200),
            url: msg.url,
            sizeBytes: msg.text.length,
            transportMode: msg.transportMode,
            direction: 'received',
            routeDirection: msg.routeDirection,
            status: 'completed',
            sourceDeviceName: msg.sourceDeviceName,
            sourceRole: msg.sourceRole,
            targetDeviceName: msg.targetDeviceName,
            targetRole: msg.targetRole,
            timestamp: msg.timestamp,
          });
        },
        onRemoteRevoke: (reason) => {
          setStatusError(reason);
          setPhase('revoked');
          cleanupPeerConnection();
        },
        onError: (msg) => {
          setStatusError(msg);
        },
      },
    });
    transportRef.current = transport;

    return () => {
      transport.dispose();
      transportRef.current = null;
      for (const cancelFn of relayCancelMapRef.current.values()) {
        try {
          cancelFn();
        } catch {}
      }
      relayCancelMapRef.current.clear();
      for (const url of blobUrlsRef.current) {
        try {
          URL.revokeObjectURL(url);
        } catch {}
      }
      blobUrlsRef.current = [];
    };
  }, [
    cleanupPeerConnection,
    clearWebRtcWatchdog,
    onLog,
    persistTransferHistoryEntry,
    resolveRemoteInfo,
    upsertActiveTransfer,
  ]);

  useEffect(() => {
    transportRef.current?.updateIdentity(localProfile.role, localProfile.deviceName);
  }, [localProfile.role, localProfile.deviceName]);

  // Load device name & transfer history from Firestore when Firebase user authenticates
  useEffect(() => {
    if (!uid) {
      setHistory([]);
      return;
    }
    let cancelled = false;
    setHistoryLoading(true);
    Promise.all([loadDeviceProfileName(uid), loadTransferHistoryRecords(uid)])
      .then(([savedName, records]) => {
        if (cancelled) return;
        if (savedName) {
          setLocalProfile((prev) => ({ ...prev, deviceName: savedName }));
        }
        setHistory(records);
      })
      .catch((err) => {
        console.error('Failed loading Device Connect Firestore data:', err);
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [uid]);

  const flushLocalIceCandidates = useCallback(async (sessionId: string, role: 'host' | 'peer') => {
    const batch = [...localIceBufferRef.current];
    if (batch.length === 0) return;
    try {
      await publishIceCandidates(sessionId, role, batch);
    } catch (err) {
      console.error('ICE candidate publish failed:', err);
    }
  }, []);

  const scheduleIceFlush = useCallback(
    (sessionId: string, role: 'host' | 'peer') => {
      if (iceFlushTimerRef.current) return;
      iceFlushTimerRef.current = setTimeout(() => {
        iceFlushTimerRef.current = null;
        void flushLocalIceCandidates(sessionId, role);
      }, 220);
    },
    [flushLocalIceCandidates]
  );

  const applyRemoteIceCandidates = useCallback(async (pc: RTCPeerConnection, rawList?: string[]) => {
    if (!pc.remoteDescription || !Array.isArray(rawList) || rawList.length === 0) return;
    for (const raw of rawList) {
      if (appliedRemoteIceRef.current.has(raw)) continue;
      appliedRemoteIceRef.current.add(raw);
      try {
        const parsed = JSON.parse(raw) as RTCIceCandidateInit;
        await pc.addIceCandidate(parsed);
      } catch (err) {
        console.warn('Skipping invalid ICE candidate:', err);
      }
    }
  }, []);

  // Negotiate WebRTC + automatic failover to Firebase Storage fallback if direct P2P cannot traverse NAT
  const driveWebRtcSignaling = useCallback(
    async (liveSession: DeviceConnectSession, role: 'host' | 'peer') => {
      if (!liveSession.host_approved || !liveSession.peer_approved) return;
      if (
        liveSession.status === 'revoked' ||
        liveSession.status === 'disconnected' ||
        liveSession.status === 'expired'
      ) {
        return;
      }

      if (liveSession.transport_fallback && !transportRef.current?.isOpen()) {
        setTransportMode('firebase_storage');
        transportModeRef.current = 'firebase_storage';
        setPhase('connected');
        clearWebRtcWatchdog();
      }

      const startWatchdog = () => {
        if (webrtcWatchdogRef.current || transportRef.current?.isOpen()) return;
        webrtcWatchdogRef.current = setTimeout(() => {
          webrtcWatchdogRef.current = null;
          if (!transportRef.current?.isOpen() && sessionRef.current?.session_id === liveSession.session_id) {
            void activateStorageFallback(
              'Direct WebRTC P2P connection timed out across networks (TURN unavailable or firewall blocked). Automatically switched to Firebase Storage Relay Fallback.'
            );
          }
        }, WEBRTC_HANDSHAKE_TIMEOUT_MS);
      };

      const attachConnectionMonitors = (pc: RTCPeerConnection) => {
        pc.onconnectionstatechange = () => {
          setIceDebugState(pc.connectionState);
          if (pc.connectionState === 'connected') {
            clearWebRtcWatchdog();
            setPhase('connected');
            setStatusError(null);
          } else if (pc.connectionState === 'failed') {
            void activateStorageFallback(
              'Direct WebRTC P2P failed (symmetric NAT or firewall). Automatically switched to Firebase Storage Relay Fallback.'
            );
          } else if (pc.connectionState === 'disconnected') {
            setChannelOpen(false);
          }
        };
        pc.oniceconnectionstatechange = () => {
          if (pc.iceConnectionState === 'failed') {
            void activateStorageFallback(
              'WebRTC ICE traversal failed. Automatically switched to Firebase Storage Relay Fallback.'
            );
          }
        };
      };

      if (role === 'host') {
        if (rtcStartedForSessionRef.current !== liveSession.session_id) {
          rtcStartedForSessionRef.current = liveSession.session_id;
          if (!liveSession.transport_fallback) {
            setPhase('negotiating_webrtc');
            setStatusNotice('Attempting direct WebRTC peer-to-peer connection…');
            startWatchdog();
          }

          const pc = new RTCPeerConnection(buildRtcConfiguration(iceServersRef.current));
          pcRef.current = pc;

          const dc = pc.createDataChannel('ishai-device-connect', { ordered: true });
          transportRef.current?.attachChannel(dc);

          pc.onicecandidate = (ev) => {
            if (!ev.candidate) return;
            const serialized = JSON.stringify(ev.candidate.toJSON());
            if (!localIceBufferRef.current.includes(serialized) && localIceBufferRef.current.length < 50) {
              localIceBufferRef.current.push(serialized);
              scheduleIceFlush(liveSession.session_id, 'host');
            }
          };

          attachConnectionMonitors(pc);

          try {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            await publishOfferSdp(liveSession.session_id, JSON.stringify(offer));
          } catch (err: any) {
            await activateStorageFallback(
              `WebRTC offer failed (${err?.message || 'error'}). Switched to Firebase Storage Relay Fallback.`
            );
          }
        }

        const pc = pcRef.current;
        if (
          pc &&
          liveSession.answer_sdp &&
          answerAppliedForSessionRef.current !== liveSession.session_id
        ) {
          answerAppliedForSessionRef.current = liveSession.session_id;
          try {
            await pc.setRemoteDescription(JSON.parse(liveSession.answer_sdp));
            await applyRemoteIceCandidates(pc, liveSession.peer_ice_candidates);
          } catch (err: any) {
            await activateStorageFallback(
              `WebRTC answer failed (${err?.message || 'error'}). Switched to Firebase Storage Relay Fallback.`
            );
          }
        } else if (pc && pc.remoteDescription) {
          await applyRemoteIceCandidates(pc, liveSession.peer_ice_candidates);
        }
      } else {
        if (!liveSession.offer_sdp) {
          if (!liveSession.transport_fallback) {
            setPhase('negotiating_webrtc');
            startWatchdog();
          }
          return;
        }

        if (rtcStartedForSessionRef.current !== liveSession.session_id) {
          rtcStartedForSessionRef.current = liveSession.session_id;
          if (!liveSession.transport_fallback) {
            setPhase('negotiating_webrtc');
            setStatusNotice('Negotiating direct WebRTC peer-to-peer connection…');
            startWatchdog();
          }

          const pc = new RTCPeerConnection(buildRtcConfiguration(iceServersRef.current));
          pcRef.current = pc;

          pc.ondatachannel = (ev) => {
            transportRef.current?.attachChannel(ev.channel);
          };

          pc.onicecandidate = (ev) => {
            if (!ev.candidate) return;
            const serialized = JSON.stringify(ev.candidate.toJSON());
            if (!localIceBufferRef.current.includes(serialized) && localIceBufferRef.current.length < 50) {
              localIceBufferRef.current.push(serialized);
              scheduleIceFlush(liveSession.session_id, 'peer');
            }
          };

          attachConnectionMonitors(pc);

          try {
            await pc.setRemoteDescription(JSON.parse(liveSession.offer_sdp));
            await applyRemoteIceCandidates(pc, liveSession.host_ice_candidates);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await publishAnswerSdp(liveSession.session_id, JSON.stringify(answer));
          } catch (err: any) {
            await activateStorageFallback(
              `WebRTC handshake failed (${err?.message || 'error'}). Switched to Firebase Storage Relay Fallback.`
            );
          }
        } else if (pcRef.current && pcRef.current.remoteDescription) {
          await applyRemoteIceCandidates(pcRef.current, liveSession.host_ice_candidates);
        }
      }
    },
    [activateStorageFallback, applyRemoteIceCandidates, clearWebRtcWatchdog, scheduleIceFlush]
  );

  // Subscribe to active pairing session in Firestore
  const activeSessionId = session?.session_id || null;
  useEffect(() => {
    if (!uid || !activeSessionId || !actorRole) return;
    const unsub = subscribePairingSession(
      activeSessionId,
      (live) => {
        if (!live) {
          setPhase('disconnected');
          cleanupPeerConnection();
          return;
        }
        setSession(live);

        if (live.status === 'revoked') {
          setPhase('revoked');
          cleanupPeerConnection();
          return;
        }
        if (live.status === 'disconnected') {
          setPhase('disconnected');
          cleanupPeerConnection();
          return;
        }
        if (live.status === 'expired' || Date.now() > live.session_expires_at) {
          setPhase('expired');
          cleanupPeerConnection();
          return;
        }
        if (live.status === 'awaiting_peer') {
          if (Date.now() > live.code_expires_at) {
            setPhase('expired');
          } else {
            setPhase('awaiting_scan');
          }
          return;
        }
        if (!live.host_approved || !live.peer_approved) {
          setPhase('awaiting_approval');
          return;
        }

        void driveWebRtcSignaling(live, actorRole);
      },
      (err: any) => {
        setPhase('error');
        setStatusError(err?.message || 'Realtime pairing listener failed.');
      }
    );

    return unsub;
  }, [uid, activeSessionId, actorRole, cleanupPeerConnection, driveWebRtcSignaling]);

  // Subscribe to Firestore/Firebase Storage relay_items whenever mutually connected
  const sessionMutuallyApproved =
    Boolean(session?.host_approved) &&
    Boolean(session?.peer_approved) &&
    session?.status === 'connected';

  useEffect(() => {
    if (!uid || !activeSessionId || !sessionMutuallyApproved) return;

    const unsub = subscribeSessionRelayItems(
      activeSessionId,
      uid,
      (items) => {
        for (const item of items) {
          if (item.source_device_id === localProfileRef.current.deviceId) continue;
          if (item.status !== 'awaiting_verification') continue;
          if (processedRelayIdsRef.current.has(item.item_id)) continue;
          processedRelayIdsRef.current.add(item.item_id);

          if (item.item_type === 'file') {
            void receiveAndVerifyStorageRelayFile({
              item,
              localDeviceName: localProfileRef.current.deviceName,
              onUpdate: (transfer) => upsertActiveTransfer(transfer),
            })
              .then((received) => {
                if (received.downloadUrl) {
                  blobUrlsRef.current.push(received.downloadUrl);
                }
                setReceivedFiles((prev) => [received, ...prev].slice(0, 40));
                onLog?.(
                  `Verified file received via Firebase Storage fallback: ${received.name}`,
                  'FILES'
                );
                void persistTransferHistoryEntry({
                  id: received.transferId,
                  sessionId: activeSessionId,
                  kind: 'file',
                  name: received.name,
                  sizeBytes: received.sizeBytes,
                  mimeType: received.mimeType,
                  transportMode: 'firebase_storage',
                  sha256: received.sha256,
                  direction: 'received',
                  routeDirection: received.routeDirection,
                  status: 'completed',
                  sourceDeviceName: item.source_device_name,
                  sourceRole: item.source_role,
                  targetDeviceName: localProfileRef.current.deviceName,
                  targetRole: localProfileRef.current.role,
                  timestamp: received.receivedAt,
                });
              })
              .catch((err: any) => {
                setStatusError(err?.message || `Failed verifying file "${item.filename || 'unknown'}".`);
                void persistTransferHistoryEntry({
                  id: item.transfer_id || item.item_id,
                  sessionId: activeSessionId,
                  kind: 'file',
                  name: item.filename || 'Relayed file',
                  sizeBytes: item.size_bytes || 0,
                  mimeType: item.mime_type,
                  transportMode: 'firebase_storage',
                  sha256: item.sha256,
                  direction: 'received',
                  routeDirection: computeRouteDirection(item.source_role, item.target_role),
                  status: 'failed',
                  sourceDeviceName: item.source_device_name,
                  sourceRole: item.source_role,
                  targetDeviceName: localProfileRef.current.deviceName,
                  targetRole: localProfileRef.current.role,
                  timestamp: new Date().toISOString(),
                  errorMessage: err?.message || 'Checksum verification failed.',
                });
              });
          } else if (item.item_type === 'text' || item.item_type === 'link') {
            const checked = validateQuickShareInput(item.text_content || '', item.url);
            if (!checked.valid) continue;

            const msg: QuickShareMessage = {
              id: item.item_id,
              kind: checked.kind,
              text: checked.text,
              url: checked.url,
              direction: 'received',
              routeDirection: computeRouteDirection(item.source_role, item.target_role),
              transportMode: 'firestore_relay',
              targetRole: item.target_role,
              sourceRole: item.source_role,
              sourceDeviceName: item.source_device_name,
              targetDeviceName: localProfileRef.current.deviceName,
              timestamp: item.created_at || new Date().toISOString(),
              verifiedAck: true,
              deliveryStatus: 'delivered',
            };
            setQuickShares((prev) => [msg, ...prev].slice(0, 60));
            void acknowledgeQuickShareRelayItem(item);
            onLog?.(`Quick share received via Firestore relay from ${item.source_device_name}.`, 'NETWORK');
            void persistTransferHistoryEntry({
              id: msg.id,
              sessionId: activeSessionId,
              kind: msg.kind,
              name: msg.kind === 'link' ? msg.url || msg.text : 'Shared Text Clip',
              previewText: msg.text.slice(0, 200),
              url: msg.url,
              sizeBytes: msg.text.length,
              transportMode: 'firestore_relay',
              direction: 'received',
              routeDirection: msg.routeDirection,
              status: 'completed',
              sourceDeviceName: msg.sourceDeviceName,
              sourceRole: msg.sourceRole,
              targetDeviceName: msg.targetDeviceName,
              targetRole: msg.targetRole,
              timestamp: msg.timestamp,
            });
          }
        }
      },
      (err: any) => {
        console.error('Relay listener error:', err);
      }
    );

    return unsub;
  }, [
    uid,
    activeSessionId,
    sessionMutuallyApproved,
    onLog,
    persistTransferHistoryEntry,
    upsertActiveTransfer,
  ]);

  // Enforce local countdown expiration
  useEffect(() => {
    if (!session) return;
    if (
      session.status === 'revoked' ||
      session.status === 'expired' ||
      session.status === 'disconnected'
    ) {
      return;
    }
    if (nowMs > session.session_expires_at) {
      setPhase('expired');
      cleanupPeerConnection();
      void revokePairingSession(session.session_id, 'expired');
    } else if (session.status === 'awaiting_peer' && nowMs > session.code_expires_at) {
      setPhase('expired');
    }
  }, [nowMs, session, cleanupPeerConnection]);

  const startHostPairing = useCallback(async () => {
    if (!uid) {
      setStatusError('Sign in with your ISHAI Firebase account before generating pairing credentials.');
      return;
    }
    setIsBusy(true);
    setStatusError(null);
    setStatusNotice(null);
    try {
      if (
        sessionRef.current &&
        sessionRef.current.status !== 'revoked' &&
        sessionRef.current.status !== 'expired'
      ) {
        await revokePairingSession(sessionRef.current.session_id, 'revoked');
      }
      cleanupPeerConnection();
      processedRelayIdsRef.current.clear();
      setTransportMode('webrtc');
      transportModeRef.current = 'webrtc';

      const created = await createPairingSession(localProfileRef.current);
      setActorRole('host');
      setSession(created);
      setPhase('awaiting_scan');
      onLog?.(`Device Connect pairing session created (code ${created.pairing_code}).`, 'SECURITY');
    } catch (err: any) {
      setPhase('error');
      setStatusError(err?.message || 'Could not start pairing session.');
    } finally {
      setIsBusy(false);
    }
  }, [uid, cleanupPeerConnection, onLog]);

  const joinWithCode = useCallback(
    async (
      rawCode: string,
      optionalSessionId?: string | null,
      optionalToken?: string | null
    ) => {
      if (!uid) {
        setStatusError('Sign in with your same ISHAI Firebase account on this device before pairing.');
        return;
      }
      setIsBusy(true);
      setStatusError(null);
      setStatusNotice(null);
      try {
        const found = await lookupSessionForPairing(rawCode, optionalSessionId, optionalToken);
        if (found.host_device_id === localProfileRef.current.deviceId) {
          throw new Error(
            'Self-pairing blocked: open this QR link or 6-digit code on a separate device or another browser window.'
          );
        }
        cleanupPeerConnection();
        processedRelayIdsRef.current.clear();
        setTransportMode('webrtc');
        transportModeRef.current = 'webrtc';

        await joinPairingSession(found.session_id, localProfileRef.current);
        setActorRole('peer');
        setSession({
          ...found,
          peer_device_id: localProfileRef.current.deviceId,
          peer_device_name: localProfileRef.current.deviceName,
          peer_role: localProfileRef.current.role,
          peer_approved: false,
          token_used: true,
          status: 'pending_approval',
        });
        setPhase('awaiting_approval');
        onClearInitialUrlParams?.();
        onLog?.(
          `Requested pairing with ${found.host_device_name}. Mutual approval required.`,
          'SECURITY'
        );
      } catch (err: any) {
        setStatusError(err?.message || 'Pairing lookup failed.');
      } finally {
        setIsBusy(false);
      }
    },
    [uid, cleanupPeerConnection, onClearInitialUrlParams, onLog]
  );

  const joinWithQrPayload = useCallback(
    async (rawQrText: string) => {
      const parsed = parseScannedPairingPayload(rawQrText);
      await joinWithCode(parsed.code, parsed.sessionId, parsed.token);
      return parsed;
    },
    [joinWithCode]
  );

  // Auto-join from URL parameters (?dc_pair=...&dc_sid=...&dc_tok=...) once Firebase Auth is ready
  useEffect(() => {
    if (!authReady || !uid || !initialPairCode) return;
    const key = `${uid}:${initialPairCode}:${initialSessionId || ''}:${initialPairToken || ''}`;
    if (autoJoinedKeyRef.current === key) return;
    autoJoinedKeyRef.current = key;
    void joinWithCode(initialPairCode, initialSessionId, initialPairToken);
  }, [authReady, uid, initialPairCode, initialSessionId, initialPairToken, joinWithCode]);

  const respondToApproval = useCallback(
    async (approved: boolean) => {
      const live = sessionRef.current;
      const role = actorRoleRef.current;
      if (!live || !role) return;
      setIsBusy(true);
      setStatusError(null);
      try {
        await submitDeviceApproval(live, role, approved);
        if (!approved) {
          cleanupPeerConnection();
          setPhase('revoked');
          setStatusError('Pairing request declined and session revoked.');
        }
      } catch (err: any) {
        setStatusError(err?.message || 'Failed updating device approval.');
      } finally {
        setIsBusy(false);
      }
    },
    [cleanupPeerConnection]
  );

  const disconnectAndRevoke = useCallback(async () => {
    const live = sessionRef.current;
    transportRef.current?.notifyRevoke('Session ended by user');
    for (const cancelFn of relayCancelMapRef.current.values()) {
      try {
        cancelFn();
      } catch {}
    }
    relayCancelMapRef.current.clear();
    cleanupPeerConnection();
    setPhase('revoked');
    setTransportMode('webrtc');
    transportModeRef.current = 'webrtc';
    setStatusNotice(null);
    if (live) {
      await revokePairingSession(live.session_id, 'revoked');
    }
    setSession(null);
    setActorRole(null);
  }, [cleanupPeerConnection]);

  const switchToStorageFallback = useCallback(async () => {
    await activateStorageFallback(
      'Switched manually to Firebase Storage Relay Fallback. Files will upload securely to Firebase Storage and be verified by SHA-256 on the receiving device.'
    );
  }, [activateStorageFallback]);

  const updateDeviceName = useCallback(
    async (newName: string) => {
      const clean = newName.trim().slice(0, 80);
      if (!clean) return;
      persistLocalDeviceName(clean);
      setLocalProfile((prev) => ({ ...prev, deviceName: clean }));
      if (uid) {
        try {
          await saveDeviceProfileName(uid, clean);
        } catch {}
      }
    },
    [uid]
  );

  const remoteDeviceInfo: { name: string; role: DeviceRole } | null = (() => {
    if (!session || !actorRole) return null;
    if (actorRole === 'host') {
      if (!session.peer_device_name) return null;
      return {
        name: session.peer_device_name,
        role: session.peer_role || 'phone',
      };
    }
    return {
      name: session.host_device_name,
      role: session.host_role,
    };
  })();

  const isConnectionReady =
    Boolean(sessionMutuallyApproved) &&
    (channelOpen || transportMode === 'firebase_storage');

  const dispatchSingleFile = useCallback(
    async (file: File, existingTransferId?: string) => {
      const live = sessionRef.current;
      const role = actorRoleRef.current;
      if (!live || !live.host_approved || !live.peer_approved || live.status !== 'connected') {
        throw new Error('Pair and mutually approve both devices before sending files.');
      }
      const remote = resolveRemoteInfo(live, role);
      const transferId = existingTransferId || generateFixedUuid();
      outgoingFilesMapRef.current.set(transferId, file);

      const useDirectWebRtc =
        transportRef.current?.isOpen() && transportModeRef.current === 'webrtc';

      if (useDirectWebRtc) {
        const { promise } = transportRef.current!.queueFileTransfer(file, {
          targetRole: remote.role,
          targetDeviceName: remote.name,
          transferId,
        });
        return await promise;
      }

      if (!uid) {
        throw new Error('Sign in with your ISHAI account to transfer files.');
      }

      if (transportModeRef.current !== 'firebase_storage') {
        await activateStorageFallback(
          'Direct WebRTC channel is not open. Automatically using Firebase Storage Relay Fallback.'
        );
      }

      let activeTransferResult: ActiveFileTransfer | null = null;
      try {
        activeTransferResult = await sendFileViaFirebaseStorageFallback({
          uid,
          sessionId: live.session_id,
          sourceDeviceId: localProfileRef.current.deviceId,
          sourceDeviceName: localProfileRef.current.deviceName,
          sourceRole: localProfileRef.current.role,
          targetDeviceName: remote.name,
          targetRole: remote.role,
          file,
          transferId,
          onUpdate: (tr) => {
            upsertActiveTransfer(tr);
            activeTransferResult = tr;
          },
          registerCancel: (cancelFn) => {
            relayCancelMapRef.current.set(transferId, cancelFn);
          },
        });

        await persistTransferHistoryEntry({
          id: activeTransferResult.transferId,
          sessionId: live.session_id,
          kind: 'file',
          name: activeTransferResult.name,
          sizeBytes: activeTransferResult.sizeBytes,
          mimeType: activeTransferResult.mimeType,
          transportMode: 'firebase_storage',
          sha256: activeTransferResult.sha256,
          direction: 'sent',
          routeDirection: activeTransferResult.routeDirection,
          status: 'completed',
          sourceDeviceName: localProfileRef.current.deviceName,
          sourceRole: localProfileRef.current.role,
          targetDeviceName: remote.name,
          targetRole: remote.role,
          timestamp: new Date(activeTransferResult.completedAt || Date.now()).toISOString(),
        });

        return activeTransferResult;
      } catch (err: any) {
        const wasCancel = /cancel/i.test(String(err?.message || ''));
        await persistTransferHistoryEntry({
          id: transferId,
          sessionId: live.session_id,
          kind: 'file',
          name: file.name,
          sizeBytes: file.size,
          mimeType: file.type,
          transportMode: 'firebase_storage',
          direction: 'sent',
          routeDirection: computeRouteDirection(localProfileRef.current.role, remote.role),
          status: wasCancel ? 'cancelled' : 'failed',
          sourceDeviceName: localProfileRef.current.deviceName,
          sourceRole: localProfileRef.current.role,
          targetDeviceName: remote.name,
          targetRole: remote.role,
          timestamp: new Date().toISOString(),
          errorMessage: err?.message || 'Upload failed',
        });
        throw err;
      } finally {
        relayCancelMapRef.current.delete(transferId);
      }
    },
    [
      activateStorageFallback,
      persistTransferHistoryEntry,
      resolveRemoteInfo,
      uid,
      upsertActiveTransfer,
    ]
  );

  const sendFiles = useCallback(
    async (files: FileList | File[]) => {
      const arr = Array.from(files || []);
      if (arr.length === 0) return { queued: 0, errors: [] as string[] };
      if (!isConnectionReady) {
        const msg = 'Pair and approve both devices (WebRTC or Cloud Storage Fallback) before sending files.';
        setStatusError(msg);
        return { queued: 0, errors: [msg] };
      }

      const errors: string[] = [];
      let queued = 0;

      for (const file of arr) {
        const validation = validateTransferFile(file);
        if (!validation.valid) {
          errors.push(validation.reason || `Blocked "${file.name}"`);
          continue;
        }
        queued += 1;
        void dispatchSingleFile(file).catch((err: any) => {
          setStatusError(err?.message || `Transfer failed for ${file.name}`);
        });
      }

      if (errors.length > 0) {
        setStatusError(errors.join(' '));
      }
      return { queued, errors };
    },
    [dispatchSingleFile, isConnectionReady]
  );

  const cancelTransfer = useCallback((transferId: string) => {
    transportRef.current?.cancelTransfer(transferId, 'Cancelled by user');
    const relayCancel = relayCancelMapRef.current.get(transferId);
    if (relayCancel) {
      relayCancel();
      relayCancelMapRef.current.delete(transferId);
    }
  }, []);

  const retryTransfer = useCallback(
    async (transferId: string) => {
      const originalFile = outgoingFilesMapRef.current.get(transferId);
      if (!originalFile) {
        setStatusError('Original file reference expired from memory. Please select the file again.');
        return;
      }
      setStatusError(null);
      const freshTransferId = generateFixedUuid();
      outgoingFilesMapRef.current.delete(transferId);
      setActiveTransfers((prev) => prev.filter((t) => t.transferId !== transferId));
      try {
        await dispatchSingleFile(originalFile, freshTransferId);
      } catch (err: any) {
        setStatusError(err?.message || `Retry failed for ${originalFile.name}`);
      }
    },
    [dispatchSingleFile]
  );

  const sendQuickShare = useCallback(
    async (text: string, targetOverride?: DeviceRole): Promise<QuickShareMessage> => {
      const live = sessionRef.current;
      if (!live || !live.host_approved || !live.peer_approved || live.status !== 'connected') {
        throw new Error('Pair and mutually approve both devices before sending text or links.');
      }
      const checked = validateQuickShareInput(text);
      if (!checked.valid) {
        throw new Error(checked.reason || 'Invalid quick share content.');
      }

      const remote = resolveRemoteInfo(live, actorRoleRef.current);
      const targetRole = targetOverride || remote.role;
      const targetName = remote.name;
      const tempId = generateSafeDocId('qs_pending');
      const nowIso = new Date().toISOString();
      const pendingMsg: QuickShareMessage = {
        id: tempId,
        kind: checked.kind,
        text: checked.text,
        url: checked.url,
        direction: 'sent',
        routeDirection: computeRouteDirection(localProfileRef.current.role, targetRole),
        transportMode: transportRef.current?.isOpen() ? 'webrtc' : 'firestore_relay',
        targetRole,
        sourceRole: localProfileRef.current.role,
        sourceDeviceName: localProfileRef.current.deviceName,
        targetDeviceName: targetName,
        timestamp: nowIso,
        verifiedAck: false,
        deliveryStatus: 'sending',
      };
      setQuickShares((prev) => [pendingMsg, ...prev].slice(0, 60));

      try {
        const sent = transportRef.current?.isOpen()
          ? await transportRef.current.sendQuickShare({
              text: checked.text,
              url: checked.url,
              targetRole,
              targetDeviceName: targetName,
            })
          : await (async () => {
              if (!uid) throw new Error('Sign in with your ISHAI account first.');
              return sendQuickShareViaFirestoreRelay({
                uid,
                sessionId: live.session_id,
                sourceDeviceId: localProfileRef.current.deviceId,
                sourceDeviceName: localProfileRef.current.deviceName,
                sourceRole: localProfileRef.current.role,
                targetDeviceName: targetName,
                targetRole,
                text: checked.text,
                url: checked.url,
              });
            })();

        setQuickShares((prev) => prev.map((m) => (m.id === tempId ? sent : m)));
        await persistTransferHistoryEntry({
          id: sent.id,
          sessionId: live.session_id,
          kind: sent.kind,
          name: sent.kind === 'link' ? sent.url || sent.text : 'Shared Text Clip',
          previewText: sent.text.slice(0, 200),
          url: sent.url,
          sizeBytes: sent.text.length,
          transportMode: sent.transportMode,
          direction: 'sent',
          routeDirection: sent.routeDirection,
          status: 'completed',
          sourceDeviceName: localProfileRef.current.deviceName,
          sourceRole: localProfileRef.current.role,
          targetDeviceName: targetName,
          targetRole,
          timestamp: sent.timestamp,
        });
        return sent;
      } catch (err: any) {
        const errMsg = err?.message || 'Delivery failed.';
        failedQuickShareMapRef.current.set(tempId, { text: checked.text, targetRole });
        setQuickShares((prev) =>
          prev.map((m) =>
            m.id === tempId
              ? { ...m, deliveryStatus: 'failed', verifiedAck: false, errorMessage: errMsg }
              : m
          )
        );
        await persistTransferHistoryEntry({
          id: tempId,
          sessionId: live.session_id,
          kind: checked.kind,
          name: checked.kind === 'link' ? checked.url || checked.text : 'Shared Text Clip',
          previewText: checked.text.slice(0, 200),
          url: checked.url,
          sizeBytes: checked.text.length,
          transportMode: transportRef.current?.isOpen() ? 'webrtc' : 'firestore_relay',
          direction: 'sent',
          routeDirection: computeRouteDirection(localProfileRef.current.role, targetRole),
          status: 'failed',
          sourceDeviceName: localProfileRef.current.deviceName,
          sourceRole: localProfileRef.current.role,
          targetDeviceName: targetName,
          targetRole,
          timestamp: nowIso,
          errorMessage: errMsg,
        });
        throw err;
      }
    },
    [persistTransferHistoryEntry, resolveRemoteInfo, uid]
  );

  const retryQuickShare = useCallback(
    async (msgId: string) => {
      const saved = failedQuickShareMapRef.current.get(msgId);
      if (!saved) return null;
      failedQuickShareMapRef.current.delete(msgId);
      setQuickShares((prev) => prev.filter((m) => m.id !== msgId));
      return await sendQuickShare(saved.text, saved.targetRole);
    },
    [sendQuickShare]
  );

  const clearHistory = useCallback(async () => {
    setHistory([]);
    recordedTransferKeysRef.current.clear();
    if (uid) {
      await clearTransferHistoryRecords(uid);
    }
  }, [uid]);

  return {
    authReady,
    uid,
    accountEmail,
    localProfile,
    session,
    actorRole,
    phase,
    statusError,
    setStatusError,
    statusNotice,
    setStatusNotice,
    channelOpen,
    transportMode,
    isConnectionReady,
    iceDebugState,
    turnConfigured,
    iceSource,
    customTurn,
    remoteDeviceInfo,
    history,
    historyLoading,
    activeTransfers,
    receivedFiles,
    quickShares,
    nowMs,
    isBusy,
    startHostPairing,
    joinWithCode,
    joinWithQrPayload,
    respondToApproval,
    disconnectAndRevoke,
    switchToStorageFallback,
    updateDeviceName,
    saveTurnSettings,
    sendFiles,
    cancelTransfer,
    retryTransfer,
    sendQuickShare,
    retryQuickShare,
    clearHistory,
  };
}
