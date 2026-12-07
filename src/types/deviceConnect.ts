export type DeviceRole = 'computer' | 'phone';

export type TransportMode = 'webrtc' | 'firebase_storage' | 'firestore_relay';

export type PairingSessionStatus =
  | 'awaiting_peer'
  | 'pending_approval'
  | 'connected'
  | 'disconnected'
  | 'revoked'
  | 'expired';

export type ConnectionPhase =
  | 'idle'
  | 'awaiting_scan'
  | 'awaiting_approval'
  | 'negotiating_webrtc'
  | 'connected'
  | 'disconnected'
  | 'revoked'
  | 'expired'
  | 'error';

export interface LocalDeviceProfile {
  deviceId: string;
  deviceName: string;
  role: DeviceRole;
}

export interface TurnConfigInput {
  urls: string;
  username: string;
  credential: string;
}

export interface DeviceConnectSession {
  user_id: string;
  session_id: string;
  pairing_code: string;
  pairing_token: string;
  token_used: boolean;
  host_device_id: string;
  host_device_name: string;
  host_role: DeviceRole;
  peer_device_id?: string;
  peer_device_name?: string;
  peer_role?: DeviceRole;
  host_approved: boolean;
  peer_approved: boolean;
  transport_fallback?: boolean;
  status: PairingSessionStatus;
  offer_sdp?: string;
  answer_sdp?: string;
  host_ice_candidates?: string[];
  peer_ice_candidates?: string[];
  code_expires_at: number;
  session_expires_at: number;
  created_at: string;
  updated_at: string;
}

export type TransferDirection = 'sent' | 'received';

export type RouteDirection = 'computer_to_phone' | 'phone_to_computer' | 'device_to_device';

export type ActiveTransferStatus =
  | 'queued'
  | 'hashing'
  | 'sending'
  | 'verifying'
  | 'receiving'
  | 'completed'
  | 'cancelled'
  | 'failed';

export interface ActiveFileTransfer {
  transferId: string;
  name: string;
  sizeBytes: number;
  mimeType: string;
  sha256: string;
  direction: TransferDirection;
  routeDirection: RouteDirection;
  transportMode: TransportMode;
  bytesTransferred: number;
  speedBytesPerSec: number;
  totalChunks: number;
  chunksCompleted: number;
  status: ActiveTransferStatus;
  sourceDeviceName: string;
  targetDeviceName: string;
  startedAt: number;
  completedAt?: number;
  errorMessage?: string;
  downloadUrl?: string;
  blob?: Blob;
  canRetry?: boolean;
}

export interface ReceivedFileItem {
  transferId: string;
  name: string;
  sizeBytes: number;
  mimeType: string;
  sha256: string;
  transportMode: TransportMode;
  receivedAt: string;
  sourceDeviceName: string;
  routeDirection: RouteDirection;
  downloadUrl: string;
  blob: Blob;
}

export interface QuickShareMessage {
  id: string;
  kind: 'text' | 'link';
  text: string;
  url?: string;
  direction: TransferDirection;
  routeDirection: RouteDirection;
  transportMode: TransportMode;
  targetRole: DeviceRole;
  sourceRole: DeviceRole;
  sourceDeviceName: string;
  targetDeviceName: string;
  timestamp: string;
  verifiedAck: boolean;
  deliveryStatus: 'sending' | 'delivered' | 'failed';
  errorMessage?: string;
}

export interface TransferHistoryEntry {
  id: string;
  recordId: string;
  sessionId: string;
  kind: 'file' | 'text' | 'link';
  name: string;
  previewText?: string;
  url?: string;
  sizeBytes: number;
  mimeType?: string;
  transportMode: TransportMode;
  sha256?: string;
  direction: TransferDirection;
  routeDirection: RouteDirection;
  status: 'completed' | 'failed' | 'cancelled';
  sourceDeviceName: string;
  sourceRole: DeviceRole;
  targetDeviceName: string;
  targetRole: DeviceRole;
  timestamp: string;
  errorMessage?: string;
}

export interface DeviceConnectTransferRecordDoc {
  user_id: string;
  record_id: string;
  transfer_id: string;
  session_id: string;
  kind: 'file' | 'text' | 'link';
  filename: string;
  size_bytes: number;
  mime_type?: string;
  transport_mode: TransportMode;
  sha256?: string;
  sender_name: string;
  sender_role: DeviceRole;
  receiver_name: string;
  receiver_role: DeviceRole;
  direction: TransferDirection;
  status: 'completed' | 'failed' | 'cancelled';
  preview_text?: string;
  url?: string;
  error_message?: string;
  created_at: string;
}

export interface DeviceConnectRelayItem {
  user_id: string;
  item_id: string;
  session_id: string;
  item_type: 'file' | 'text' | 'link';
  transfer_id?: string;
  filename?: string;
  size_bytes?: number;
  mime_type?: string;
  sha256?: string;
  storage_path?: string;
  download_url?: string;
  text_content?: string;
  url?: string;
  source_device_id: string;
  source_device_name: string;
  source_role: DeviceRole;
  target_role: DeviceRole;
  status: 'awaiting_verification' | 'delivered' | 'verified' | 'checksum_failed' | 'cancelled' | 'failed';
  verified_sha256?: string;
  error_message?: string;
  created_at: string;
  updated_at: string;
  verified_at?: string;
}

export interface DeviceConnectUserRecord {
  user_id: string;
  device_name: string;
  history: any[];
  updated_at: string;
}

export interface FileValidationResult {
  valid: boolean;
  sanitizedName: string;
  reason?: string;
}

export interface QuickShareValidationResult {
  valid: boolean;
  kind: 'text' | 'link';
  text: string;
  url?: string;
  reason?: string;
}

export interface ParsedQrPairingPayload {
  code: string;
  sessionId: string | null;
  token: string | null;
}
