export type PTTMode = 'hold' | 'latch' | 'vox';

export type RogerBeepPreset = 'classic' | 'chime' | 'silent';

export type UserStatus = 'available' | 'busy' | 'dnd';

export type AccountAccessStatus =
  | 'active_trial'
  | 'active_subscription'
  | 'expired_trial'
  | 'expired_subscription'
  | 'blocked_admin';

export interface AccountDevice {
  deviceId: string;
  label: string;
  approved: boolean;
  isPrimary?: boolean;
  lastSeenAt: number;
}

export interface AccountAccessEval {
  allowed: boolean;
  status: AccountAccessStatus;
  expiresAt: number | null;
  remainingMs: number;
  reason?: string;
}

export type PlanTier = 'family' | 'enterprise';

export type PaymentRequestStatus = 'pending' | 'approved' | 'rejected';

export interface PaymentRequest {
  id: string;
  accountId: string;
  accountName: string;
  accountEmail: string;
  accountPhone: string;
  devices: number;
  tier: PlanTier;
  planName: string;
  amount: number;
  payerNote: string;
  status: PaymentRequestStatus;
  createdAt: number;
  resolvedAt?: number;
  rejectionReason?: string;
}

export interface PublicAccount {
  id: string;
  name: string;
  email: string;
  phone: string;
  createdAt: number;
  trialEndsAt: number;
  subscriptionEndsAt: number | null;
  planName: string;
  planTier: PlanTier;
  maxDevices: number;
  monthlyPrice: number;
  manuallyBlocked: boolean;
  blockedReason?: string;
  devices: AccountDevice[];
  access: AccountAccessEval;
  onlineCount?: number;
  latestPayment?: PaymentRequest | null;
}

export interface CommercialConfig {
  planTitle: string;
  planPrice: string;
  trialDays: number;
  subscriptionDays: number;
  minDevices: number;
  familyMaxDevices: number;
  familyBasePrice: number;
  familyExtraPrice: number;
  enterprisePerDevicePrice: number;
  whatsappNumber: string;
  pixKey: string;
  merchantName: string;
  merchantCity: string;
  paymentNote: string;
}

export interface ActiveSpeaker {
  clientId: string;
  callsign: string;
  startedAt: number;
  priority: boolean;
}

export interface RadioChannel {
  id: string;
  name: string;
  clientLabel?: string;
  description: string;
  frequency: string;
  hasPin: boolean;
  suspended?: boolean;
  isDirect: boolean;
  isSystem?: boolean;
  createdAt: number;
  activeSpeaker: ActiveSpeaker | null;
  memberCount: number;
}

export interface ChannelFormPayload {
  name: string;
  clientLabel: string;
  description: string;
  frequency: string;
  pin?: string;
  clearPin?: boolean;
  suspended?: boolean;
}

export interface RadioPeer {
  id: string;
  callsign: string;
  status: UserStatus;
  activeChannelId: string;
  monitoredChannelIds: string[];
  isTransmitting: boolean;
}

export interface TransmissionRecord {
  id: string;
  channelId: string;
  senderId: string;
  senderCallsign: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  priority: boolean;
  sampleRate: number;
  pcmBase64: string;
  waveform: number[];
}

export interface BackgroundReadiness {
  audioSessionActive: boolean;
  mediaSessionSupported: boolean;
  mediaSessionActive: boolean;
  wakeLockSupported: boolean;
  wakeLockActive: boolean;
  notificationPermission: NotificationPermission | 'unsupported';
  micPermission: 'granted' | 'denied' | 'prompt' | 'unknown';
  serviceWorkerActive: boolean;
}
