import crypto from 'crypto';
import express, {type NextFunction, type Request, type Response} from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {fileURLToPath} from 'url';
import {WebSocketServer, WebSocket} from 'ws';
import {createServer as createViteServer} from 'vite';
import {calculatePlanQuote, formatBRL, type PlanTier} from './src/utils/pricing.ts';
import {initStorage, persist} from './storage.ts';
import {notifyAdmin} from './notify.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const CHANNELS_FILE = path.join(DATA_DIR, 'channels.json');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

const FOUR_DAYS_MS = 4 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
let SESSION_SECRET = process.env.SESSION_SECRET?.trim() || '';

export interface AccountDevice {
  deviceId: string;
  label: string;
  approved: boolean;
  isPrimary?: boolean;
  person?: string;
  revoked?: boolean;
  lastSeenAt: number;
}

export interface StoredAccount {
  id: string;
  name: string;
  email: string;
  phone: string;
  passwordHash: string;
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
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
  resolvedAt?: number;
  rejectionReason?: string;
}

interface StoreData {
  adminEmail: string | null;
  adminPasswordHash: string | null;
  commercial: CommercialConfig;
  accounts: StoredAccount[];
  payments: PaymentRequest[];
}

export interface ChannelState {
  id: string;
  name: string;
  clientLabel?: string;
  description: string;
  frequency: string;
  hasPin: boolean;
  pin?: string;
  suspended?: boolean;
  isDirect?: boolean;
  isSystem?: boolean;
  ownerAccountId?: string;
  createdAt: number;
  activeSpeaker: {
    clientId: string;
    callsign: string;
    startedAt: number;
    priority: boolean;
  } | null;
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

interface PeerClient {
  id: string;
  ws: WebSocket;
  accountId: string | null;
  deviceId: string | null;
  authenticated: boolean;
  callsign: string;
  status: 'available' | 'busy' | 'dnd';
  activeChannelId: string;
  monitoredChannelIds: Set<string>;
  invitedChannelIds: Set<string>;
  isTransmitting: boolean;
  echoMode: boolean;
  joinedAt: number;
  lastHeartbeat: number;
}

interface ActiveRecording {
  id: string;
  channelId: string;
  senderId: string;
  senderCallsign: string;
  startedAt: number;
  priority: boolean;
  sampleRate: number;
  chunks: Buffer[];
  waveform: number[];
}

interface SessionPayload {
  kind: 'user' | 'admin';
  sub: string;
  exp: number;
}

const DEFAULT_PIX_KEY = 'c2671494-20e8-479f-bf27-662fad69b3fa';
const DEFAULT_WHATSAPP_NUMBER = '5551985803243';

const DEFAULT_COMMERCIAL: CommercialConfig = {
  planTitle: 'Plano Familiar & Empresa',
  planPrice: 'A partir de R$ 29,90/mês',
  trialDays: 4,
  subscriptionDays: 30,
  minDevices: 2,
  familyMaxDevices: 5,
  familyBasePrice: 29.9,
  familyExtraPrice: 10.0,
  enterprisePerDevicePrice: 16.9,
  whatsappNumber: DEFAULT_WHATSAPP_NUMBER,
  pixKey: DEFAULT_PIX_KEY,
  merchantName: 'EVERTON RADIO',
  merchantCity: 'BRASIL',
  paymentNote:
    'Leia o QR Code PIX, clique em "Já Paguei · Informar Pagamento" e aguarde a confirmação automática (ou envie o comprovante no WhatsApp (51) 98580-3243).',
};

let store: StoreData = {
  adminEmail: null,
  adminPasswordHash: null,
  commercial: {...DEFAULT_COMMERCIAL},
  accounts: [],
  payments: [],
};

const channels = new Map<string, ChannelState>();
const channelHistory = new Map<string, TransmissionRecord[]>();
const clients = new Map<string, PeerClient>();
const activeRecordings = new Map<string, ActiveRecording>();

const MAX_HISTORY_PER_CHANNEL = 35;

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  try {
    const parts = storedHash.split(':');
    if (parts.length !== 2) return false;
    const [salt, keyHex] = parts;
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derived = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derived.length) return false;
    return crypto.timingSafeEqual(keyBuf, derived);
  } catch {
    return false;
  }
}

function timingSafeCompareText(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function signToken(payload: SessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token: string): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(body)
    .digest('base64url');
  if (!timingSafeCompareText(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function setSessionCookie(req: Request, res: Response, name: string, token: string, maxAgeMs: number) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${name}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
    'HttpOnly',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response, name: string) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [`${name}=`, 'Path=/', 'Max-Age=0', 'HttpOnly'];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function extractToken(req: Request, cookieName: string): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const cookies = parseCookies(req);
  return cookies[cookieName] || null;
}

function verifySameOriginOnCookieMutation(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers.authorization?.startsWith('Bearer ')) return next();
  const origin = req.headers.origin;
  if (!origin) return next();
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  try {
    const originHost = new URL(origin).host;
    if (host && originHost !== host) {
      res.status(403).json({error: 'Origem não autorizada.'});
      return;
    }
  } catch {
    res.status(403).json({error: 'Origem inválida.'});
    return;
  }
  next();
}

function loadStore(raw: string | null) {
  try {
    if (!raw) {
      saveStore();
      return;
    }
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    const mergedCommercial: CommercialConfig = {
      ...DEFAULT_COMMERCIAL,
      ...(parsed.commercial || {}),
    };
    if (!mergedCommercial.pixKey?.trim()) {
      mergedCommercial.pixKey = DEFAULT_PIX_KEY;
    }
    if (!mergedCommercial.whatsappNumber?.trim()) {
      mergedCommercial.whatsappNumber = DEFAULT_WHATSAPP_NUMBER;
    }
    mergedCommercial.minDevices = Math.max(2, mergedCommercial.minDevices || 2);
    mergedCommercial.familyMaxDevices = Math.min(5, Math.max(2, mergedCommercial.familyMaxDevices || 5));
    mergedCommercial.subscriptionDays = Math.max(1, Math.min(365, mergedCommercial.subscriptionDays || 30));

    const normalizedAccounts = Array.isArray(parsed.accounts)
      ? parsed.accounts.map((acc) => ({
          ...acc,
          devices: Array.isArray(acc.devices)
            ? acc.devices.map((d, idx) => ({
                ...d,
                approved: typeof d.approved === 'boolean' ? d.approved : true,
                isPrimary: typeof d.isPrimary === 'boolean' ? d.isPrimary : idx === 0,
              }))
            : [],
        }))
      : [];

    store = {
      adminEmail: parsed.adminEmail || null,
      adminPasswordHash: parsed.adminPasswordHash || null,
      commercial: mergedCommercial,
      accounts: normalizedAccounts,
      payments: Array.isArray(parsed.payments) ? parsed.payments : [],
    };
  } catch {
    store = {
      adminEmail: null,
      adminPasswordHash: null,
      commercial: {...DEFAULT_COMMERCIAL},
      accounts: [],
      payments: [],
    };
  }
}

function saveStore() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, {recursive: true});
    }
    persist('store', JSON.stringify(store, null, 2));
  } catch {
    // ignore
  }
}

function evaluateAccountAccess(account: StoredAccount) {
  const now = Date.now();
  if (account.manuallyBlocked) {
    return {
      allowed: false,
      status: 'blocked_admin' as const,
      expiresAt: null,
      remainingMs: 0,
      reason: account.blockedReason || 'Acesso bloqueado pelo administrador.',
    };
  }
  if (account.subscriptionEndsAt !== null) {
    if (now <= account.subscriptionEndsAt) {
      return {
        allowed: true,
        status: 'active_subscription' as const,
        expiresAt: account.subscriptionEndsAt,
        remainingMs: account.subscriptionEndsAt - now,
      };
    }
    return {
      allowed: false,
      status: 'expired_subscription' as const,
      expiresAt: account.subscriptionEndsAt,
      remainingMs: 0,
      reason:
        'Sua assinatura expirou. Renove o plano para 2 aparelhos para liberar novamente.',
    };
  }
  if (now <= account.trialEndsAt) {
    return {
      allowed: true,
      status: 'active_trial' as const,
      expiresAt: account.trialEndsAt,
      remainingMs: account.trialEndsAt - now,
    };
  }
  return {
    allowed: false,
    status: 'expired_trial' as const,
    expiresAt: account.trialEndsAt,
    remainingMs: 0,
    reason:
      'Seu período de teste grátis de 4 dias terminou. Ative o plano para 2 aparelhos para continuar.',
  };
}

function serializeAccount(account: StoredAccount) {
  let onlineCount = 0;
  for (const c of clients.values()) {
    if (c.authenticated && c.accountId === account.id) {
      onlineCount++;
    }
  }
  const fallbackQuote = calculatePlanQuote(
    account.maxDevices || 2,
    account.planTier || (account.maxDevices > 5 ? 'enterprise' : 'family'),
    store.commercial
  );
  const latestPayment =
    store.payments
      .filter((p) => p.accountId === account.id)
      .sort((a, b) => b.createdAt - a.createdAt)[0] || null;

  return {
    id: account.id,
    name: account.name,
    email: account.email,
    phone: account.phone,
    createdAt: account.createdAt,
    trialEndsAt: account.trialEndsAt,
    subscriptionEndsAt: account.subscriptionEndsAt,
    planName: account.planName || fallbackQuote.planName,
    planTier: fallbackQuote.tier,
    maxDevices: fallbackQuote.devices,
    monthlyPrice:
      typeof account.monthlyPrice === 'number' && account.monthlyPrice > 0
        ? account.monthlyPrice
        : fallbackQuote.monthlyPrice,
    manuallyBlocked: account.manuallyBlocked,
    channelLimit: channelLimitForDevices(fallbackQuote.devices),
    channelsUsed: countCustomChannels(account.id),
    blockedReason: account.blockedReason,
    devices: account.devices.map((d) => ({
      ...d,
      online: Array.from(clients.values()).some(
        (c) => c.authenticated && c.accountId === account.id && c.deviceId === d.deviceId
      ),
    })),
    access: evaluateAccountAccess(account),
    onlineCount,
    latestPayment,
  };
}

function registerAccountDevice(
  account: StoredAccount,
  deviceId: string,
  deviceLabel: string
):
  | {ok: true}
  | {ok: false; code: 'DEVICE_LIMIT' | 'DEVICE_PENDING' | 'INVALID_DEVICE'; reason: string} {
  const cleanId = deviceId.trim().slice(0, 64);
  const cleanLabel = (deviceLabel || 'Aparelho').trim().slice(0, 48);
  if (!cleanId) {
    return {ok: false, code: 'INVALID_DEVICE', reason: 'Identificador de aparelho inválido.'};
  }
  const agora = Date.now();
  const existing = account.devices.find((d) => d.deviceId === cleanId);
  if (existing) {
    const visto = existing.lastSeenAt;
    const rotuloAntes = existing.label;
    const aprovadoAntes = existing.approved;
    existing.lastSeenAt = agora;
    existing.label = cleanLabel;
    if (!existing.approved && !existing.revoked) {
      const approvedCount = account.devices.filter((d) => d.approved).length;
      if (approvedCount < account.maxDevices) existing.approved = true;
    }
    if (
      rotuloAntes !== cleanLabel ||
      aprovadoAntes !== existing.approved ||
      agora - visto > 60000
    ) {
      saveStore();
    }
    if (!existing.approved) {
      return {
        ok: false,
        code: 'DEVICE_PENDING',
        reason: existing.revoked
          ? 'O acesso deste aparelho foi pausado pelo administrador. Fale com o suporte para liberar.'
          : 'Este aparelho ainda não foi liberado. Fale com o suporte para liberar.',
      };
    }
    return {ok: true};
  }
  if (account.devices.length >= account.maxDevices) {
    notifyAdmin(
      `📱 Aparelho acima do limite no Everton Radio\n${account.name} (${account.email})\nLimite: ${account.maxDevices} aparelhos`,
      `limite_${account.id}`
    );
    return {
      ok: false,
      code: 'DEVICE_LIMIT',
      reason: `Todas as ${account.maxDevices} vagas da conta estão em uso. Remova um aparelho que não usa mais para liberar este, ou aumente o limite do plano.`,
    };
  }
  const isFirst = account.devices.length === 0;
  account.devices.push({
    deviceId: cleanId,
    label: cleanLabel,
    approved: true,
    isPrimary: isFirst,
    lastSeenAt: agora,
  });
  saveStore();
  return {ok: true};
}

function seedDefaultChannels() {
  // Os canais padrão agora são criados por assinatura (ensureAccountChannels).
}

// Canais padrão: agora cada assinatura recebe os seus (isolados das outras).
const DEFAULT_CHANNEL_DEFS = [
  {
    slug: 'geral',
    name: 'Canal Geral',
    description: 'Canal aberto para comunicação instantânea da sua equipe',
    frequency: '462.5625',
  },
  {
    slug: 'operacoes',
    name: 'Operações',
    description: 'Coordenação de equipes, rotas e despacho em tempo real',
    frequency: '462.6125',
  },
  {
    slug: 'campo',
    name: 'Equipe de Campo',
    description: 'Comunicação tática externa com prioridade de segundo plano',
    frequency: '462.6625',
  },
  {
    slug: 'urgencias',
    name: 'Alerta Prioritário',
    description: 'Canal dedicado para chamadas urgentes e avisos imediatos',
    frequency: '462.7125',
  },
];

function accountChannelId(accountId: string, slug: string): string {
  return `${slug}__${accountId.replace(/^acc_/, '').replace(/[^a-zA-Z0-9]/g, '')}`;
}

/** Cria os canais padrão da assinatura, se ainda não existirem. */
function ensureAccountChannels(account: StoredAccount): boolean {
  let created = false;
  const now = Date.now();
  for (const def of DEFAULT_CHANNEL_DEFS) {
    const id = accountChannelId(account.id, def.slug);
    if (channels.has(id)) continue;
    channels.set(id, {
      id,
      name: def.name,
      clientLabel: 'Padrão',
      description: def.description,
      frequency: def.frequency,
      hasPin: false,
      suspended: false,
      isSystem: def.slug === 'geral',
      ownerAccountId: account.id,
      createdAt: now,
      activeSpeaker: null,
    });
    channelHistory.set(id, []);
    created = true;
  }
  if (created) savePersistedChannels();
  return created;
}

/** Traduz "geral", "operacoes"... para o canal da própria assinatura. */
function resolveChannelId(accountId: string | null, rawId: unknown): string {
  const id = typeof rawId === 'string' ? rawId : '';
  if (!accountId) return id;
  const padrao = DEFAULT_CHANNEL_DEFS.find((d) => d.slug === id);
  if (padrao) return accountChannelId(accountId, padrao.slug);
  if (id && channels.has(id)) return id;
  return accountChannelId(accountId, 'geral');
}

/** Remove os canais padrão antigos que eram compartilhados entre todos os clientes. */
function removeLegacyGlobalDefaults() {
  let changed = false;
  for (const def of DEFAULT_CHANNEL_DEFS) {
    const ch = channels.get(def.slug);
    if (ch && !ch.ownerAccountId && !ch.isDirect) {
      channels.delete(def.slug);
      channelHistory.delete(def.slug);
      changed = true;
    }
  }
  if (changed) savePersistedChannels();
}

/** Regra do plano: 2 aparelhos (básico) = 0 canais; a partir de 3, 1 canal a cada 2 aparelhos. */
function channelLimitForDevices(devices: number): number {
  return Math.max(0, Math.floor((Math.max(2, devices) - 1) / 2));
}

/** Quantos canais a assinatura criou (os 4 padrão não contam). */
function countCustomChannels(accountId: string): number {
  const padroes = new Set(DEFAULT_CHANNEL_DEFS.map((d) => accountChannelId(accountId, d.slug)));
  return Array.from(channels.values()).filter(
    (c) => c.ownerAccountId === accountId && !c.isDirect && !padroes.has(c.id)
  ).length;
}

function loadPersistedChannels(raw: string | null) {
  try {
    if (!raw) {
      seedDefaultChannels();
      savePersistedChannels();
      return;
    }
    const parsed = JSON.parse(raw) as Array<Omit<ChannelState, 'activeSpeaker'>>;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      seedDefaultChannels();
      savePersistedChannels();
      return;
    }
    for (const item of parsed) {
      if (!item?.id || !item?.name) continue;
      channels.set(item.id, {
        ...item,
        hasPin: Boolean(item.pin),
        suspended: Boolean(item.suspended),
        activeSpeaker: null,
      });
      if (!channelHistory.has(item.id)) {
        channelHistory.set(item.id, []);
      }
    }
    if (!channels.has('geral')) {
      seedDefaultChannels();
    }
  } catch {
    seedDefaultChannels();
  }
}

function savePersistedChannels() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, {recursive: true});
    }
    const persistable = Array.from(channels.values())
      .filter((ch) => !ch.isDirect)
      .map(({activeSpeaker: _unused, ...rest}) => rest);
    persist('channels', JSON.stringify(persistable, null, 2));
  } catch {
    // ignore
  }
}

const initialData = await initStorage();
loadStore(initialData.store);
loadPersistedChannels(initialData.channels);
removeLegacyGlobalDefaults();
if (!SESSION_SECRET) {
  SESSION_SECRET = initialData.secret?.trim() || '';
  if (!SESSION_SECRET) {
    SESSION_SECRET = crypto.randomBytes(32).toString('hex');
    persist('secret', SESSION_SECRET);
  }
}

function serializeChannel(ch: ChannelState) {
  let memberCount = 0;
  for (const client of clients.values()) {
    if (!client.authenticated) continue;
    if (client.activeChannelId === ch.id || client.monitoredChannelIds.has(ch.id)) {
      memberCount++;
    }
  }
  return {
    id: ch.id,
    name: ch.name,
    clientLabel: ch.clientLabel || '',
    description: ch.description,
    frequency: ch.frequency,
    hasPin: ch.hasPin,
    suspended: Boolean(ch.suspended),
    isDirect: Boolean(ch.isDirect),
    isSystem: Boolean(ch.isSystem),
    createdAt: ch.createdAt,
    activeSpeaker: ch.activeSpeaker,
    memberCount,
  };
}

function serializePeer(client: PeerClient) {
  return {
    id: client.id,
    callsign: client.callsign,
    status: client.status,
    activeChannelId: client.activeChannelId,
    monitoredChannelIds: Array.from(client.monitoredChannelIds),
    isTransmitting: client.isTransmitting,
  };
}

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function getVisibleChannelsForPeer(client: PeerClient): ChannelState[] {
  const result: ChannelState[] = [];
  for (const ch of channels.values()) {
    if (ch.isDirect) {
      const isParticipant =
        client.activeChannelId === ch.id ||
        client.monitoredChannelIds.has(ch.id) ||
        ch.id.includes(`_${client.id}_`) ||
        ch.id.endsWith(`_${client.id}`);
      if (isParticipant) result.push(ch);
      continue;
    }
    if (!ch.ownerAccountId || ch.ownerAccountId === client.accountId) {
      result.push(ch);
    }
  }
  return result;
}

function getVisiblePeersForPeer(client: PeerClient, visibleChannels: ChannelState[]) {
  const visibleIds = new Set(visibleChannels.map((c) => c.id));
  const list: ReturnType<typeof serializePeer>[] = [];
  for (const peer of clients.values()) {
    if (!peer.authenticated) continue;
    if (peer.accountId === client.accountId || visibleIds.has(peer.activeChannelId)) {
      list.push(serializePeer(peer));
    }
  }
  return list;
}

function broadcastChannelState() {
  for (const client of clients.values()) {
    if (client.authenticated && client.ws.readyState === WebSocket.OPEN) {
      const visibleChannels = getVisibleChannelsForPeer(client);
      sendJson(client.ws, {
        type: 'state:sync',
        channels: visibleChannels.map(serializeChannel),
        peers: getVisiblePeersForPeer(client, visibleChannels),
      });
    }
  }
}

function enforceAccessForAccountSessions(account: StoredAccount) {
  const access = evaluateAccountAccess(account);
  if (access.allowed) return;

  for (const client of clients.values()) {
    if (client.accountId === account.id) {
      if (client.isTransmitting) {
        client.isTransmitting = false;
        finalizeRecording(client.id);
      }
      client.authenticated = false;
      sendJson(client.ws, {
        type: 'auth:blocked',
        access,
        commercial: store.commercial,
      });
    }
  }
  broadcastChannelState();
}

function isClientListeningToChannel(client: PeerClient, channelId: string) {
  if (!client.authenticated) return false;
  const ch = channels.get(channelId);
  if (!ch || ch.suspended) return false;
  return client.activeChannelId === channelId || client.monitoredChannelIds.has(channelId);
}

function finalizeRecording(clientId: string) {
  const rec = activeRecordings.get(clientId);
  if (!rec) return null;
  activeRecordings.delete(clientId);

  const ch = channels.get(rec.channelId);
  if (ch && ch.activeSpeaker?.clientId === clientId) {
    ch.activeSpeaker = null;
  }

  const endedAt = Date.now();
  const durationMs = Math.max(250, endedAt - rec.startedAt);
  const combined = Buffer.concat(rec.chunks);

  if (combined.length > 600) {
    const downsampledWave = compressWaveform(rec.waveform, 28);
    const record: TransmissionRecord = {
      id: rec.id,
      channelId: rec.channelId,
      senderId: rec.senderId,
      senderCallsign: rec.senderCallsign,
      startedAt: rec.startedAt,
      endedAt,
      durationMs,
      priority: rec.priority,
      sampleRate: rec.sampleRate,
      pcmBase64: combined.toString('base64'),
      waveform: downsampledWave,
    };

    const list = channelHistory.get(rec.channelId) ?? [];
    list.unshift(record);
    if (list.length > MAX_HISTORY_PER_CHANNEL) {
      list.length = MAX_HISTORY_PER_CHANNEL;
    }
    channelHistory.set(rec.channelId, list);
    return record;
  }

  return null;
}

function compressWaveform(levels: number[], targetBars: number): number[] {
  if (levels.length === 0) {
    return Array.from({length: targetBars}, () => 0.15);
  }
  const out: number[] = [];
  const step = levels.length / targetBars;
  for (let i = 0; i < targetBars; i++) {
    const start = Math.floor(i * step);
    const end = Math.max(start + 1, Math.floor((i + 1) * step));
    let peak = 0.08;
    for (let j = start; j < end && j < levels.length; j++) {
      if (levels[j] > peak) peak = levels[j];
    }
    out.push(Number(Math.min(1, Math.max(0.08, peak)).toFixed(2)));
  }
  return out;
}

function generateSlug(name: string): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 24) || 'canal';
  return channels.has(base) ? `${base}-${Date.now().toString(36).slice(-4)}` : base;
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const token = extractToken(req, 'everton_admin_session');
  if (!token) {
    res.status(401).json({error: 'Autenticação administrativa necessária.'});
    return;
  }
  const payload = verifyToken(token);
  if (!payload || payload.kind !== 'admin') {
    res.status(401).json({error: 'Sessão administrativa inválida ou expirada.'});
    return;
  }
  next();
}

function getAuthenticatedAccount(req: Request): StoredAccount | null {
  const token = extractToken(req, 'everton_user_session');
  if (!token) return null;
  const payload = verifyToken(token);
  if (!payload || payload.kind !== 'user') return null;
  return store.accounts.find((a) => a.id === payload.sub) || null;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  const server = http.createServer(app);

  app.use(express.json({limit: '2mb'}));
  app.use('/api', verifySameOriginOnCookieMutation);

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      app: 'Everton Radio',
      onlineUsers: Array.from(clients.values()).filter((c) => c.authenticated).length,
      channels: channels.size,
      timestamp: Date.now(),
    });
  });

  app.get('/api/commercial', (_req, res) => {
    res.json({commercial: store.commercial});
  });

  // User Auth Routes (4-Day Free Trial + Minimum 2 Devices Plan)
  app.post('/api/auth/register', (req, res) => {
    const body = req.body as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 32) : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 80) : '';
    const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 24) : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim().slice(0, 64) : '';
    const deviceLabel =
      typeof body.deviceLabel === 'string' ? body.deviceLabel.trim().slice(0, 48) : 'Aparelho';
    const requestedDevices = Number(body.requestedDevices) || 2;
    const requestedTier: PlanTier = body.requestedTier === 'enterprise' ? 'enterprise' : 'family';

    if (!name || name.length < 2) {
      res.status(400).json({error: 'Informe seu nome ou indicativo (mínimo 2 letras).'});
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({error: 'Informe um e-mail válido.'});
      return;
    }
    if (password.length < 6 || password.length > 72) {
      res.status(400).json({error: 'A senha deve ter entre 6 e 72 caracteres.'});
      return;
    }
    if (!deviceId) {
      res.status(400).json({error: 'Identificador do aparelho ausente.'});
      return;
    }
    if (store.accounts.some((a) => a.email === email)) {
      res.status(409).json({error: 'Já existe uma conta cadastrada com este e-mail.'});
      return;
    }

    if (store.accounts.some((a) => a.devices.some((d) => d.deviceId === deviceId))) {
      res.status(409).json({
        error:
          'Este aparelho já possui uma conta vinculada. Entre com seu e-mail e senha ou peça ao administrador para desvincular.',
      });
      return;
    }

    const trialDevices = Math.max(2, store.commercial.minDevices || 2);
    const trialQuote = calculatePlanQuote(trialDevices, 'family', store.commercial);

    const now = Date.now();
    const newAccount: StoredAccount = {
      id: `acc_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      name,
      email,
      phone,
      passwordHash: hashPassword(password),
      createdAt: now,
      trialEndsAt: now + FOUR_DAYS_MS,
      subscriptionEndsAt: null,
      planName: `Teste 4d · ${trialQuote.planName}`,
      planTier: trialQuote.tier,
      maxDevices: trialDevices,
      monthlyPrice: trialQuote.monthlyPrice,
      manuallyBlocked: false,
      devices: [
        {
          deviceId,
          label: deviceLabel || 'Aparelho Titular',
          approved: true,
          isPrimary: true,
          lastSeenAt: now,
        },
      ],
    };

    store.accounts.push(newAccount);
    saveStore();
    notifyAdmin(
      `🆕 Novo cadastro no Everton Radio\n${name}\n${email}${phone ? '\n' + phone : ''}`
    );

    const token = signToken({
      kind: 'user',
      sub: newAccount.id,
      exp: now + 30 * DAY_MS,
    });
    setSessionCookie(req, res, 'everton_user_session', token, 30 * DAY_MS);

    res.status(201).json({
      token,
      account: serializeAccount(newAccount),
      commercial: store.commercial,
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const body = req.body as Record<string, unknown>;
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim().slice(0, 64) : '';
    const deviceLabel =
      typeof body.deviceLabel === 'string' ? body.deviceLabel.trim().slice(0, 48) : 'Aparelho';

    const account = store.accounts.find((a) => a.email === email);
    if (!account || !verifyPassword(password, account.passwordHash)) {
      res.status(401).json({error: 'E-mail ou senha incorretos.'});
      return;
    }

    const token = signToken({
      kind: 'user',
      sub: account.id,
      exp: Date.now() + 30 * DAY_MS,
    });

    let deviceLimitError: string | null = null;
    let deviceErrorCode: string | null = null;
    if (deviceId) {
      const reg = registerAccountDevice(account, deviceId, deviceLabel);
      if (!reg.ok) {
        if (reg.code === 'DEVICE_LIMIT') {
          setSessionCookie(req, res, 'everton_user_session', token, 30 * DAY_MS);
          res.status(409).json({
            error: reg.reason,
            code: 'DEVICE_LIMIT',
            token,
            account: serializeAccount(account),
          });
          return;
        }
        deviceLimitError = reg.reason;
        deviceErrorCode = reg.code;
      }
    }

    setSessionCookie(req, res, 'everton_user_session', token, 30 * DAY_MS);
    res.json({
      token,
      account: serializeAccount(account),
      commercial: store.commercial,
      deviceLimitError,
      deviceErrorCode,
    });
  });

  app.get('/api/auth/session', (req, res) => {
    const account = getAuthenticatedAccount(req);
    if (!account) {
      res.status(401).json({error: 'Não autenticado.'});
      return;
    }
    const deviceId =
      typeof req.query.deviceId === 'string' ? req.query.deviceId.trim().slice(0, 64) : '';
    const deviceLabel =
      typeof req.query.deviceLabel === 'string'
        ? req.query.deviceLabel.trim().slice(0, 48)
        : 'Aparelho';

    let deviceLimitError: string | null = null;
    let deviceErrorCode: string | null = null;
    if (deviceId) {
      const reg = registerAccountDevice(account, deviceId, deviceLabel);
      if (!reg.ok) {
        deviceLimitError = reg.reason;
        deviceErrorCode = reg.code;
      }
    }

    const token = extractToken(req, 'everton_user_session') || '';
    res.json({
      token,
      account: serializeAccount(account),
      commercial: store.commercial,
      deviceLimitError,
      deviceErrorCode,
    });
  });

  app.post('/api/auth/devices/remove', (req, res) => {
    const account = getAuthenticatedAccount(req);
    if (!account) {
      res.status(401).json({error: 'Sessão inválida.'});
      return;
    }
    const body = req.body as Record<string, unknown>;
    const targetDeviceId = typeof body.targetDeviceId === 'string' ? body.targetDeviceId : '';
    const registerCurrentId =
      typeof body.registerDeviceId === 'string' ? body.registerDeviceId.trim().slice(0, 64) : '';
    const registerLabel =
      typeof body.registerDeviceLabel === 'string'
        ? body.registerDeviceLabel.trim().slice(0, 48)
        : 'Aparelho';

    account.devices = account.devices.filter((d) => d.deviceId !== targetDeviceId);
    for (const c of clients.values()) {
      if (c.accountId === account.id && c.deviceId === targetDeviceId) {
        c.authenticated = false;
        sendJson(c.ws, {
          type: 'auth:device_removed',
          message: 'Este aparelho foi desconectado por outro dispositivo da conta.',
        });
      }
    }
    let deviceLimitError: string | null = null;
    let deviceErrorCode: string | null = null;
    if (registerCurrentId) {
      const reg = registerAccountDevice(account, registerCurrentId, registerLabel);
      if (!reg.ok) {
        deviceLimitError = reg.reason;
        deviceErrorCode = reg.code;
      }
    } else {
      saveStore();
    }

    res.json({
      account: serializeAccount(account),
      deviceLimitError,
      deviceErrorCode,
    });
  });

  app.post('/api/auth/plan-quote', (req, res) => {
    const account = getAuthenticatedAccount(req);
    if (!account) {
      res.status(401).json({error: 'Sessão inválida.'});
      return;
    }
    const body = req.body as Record<string, unknown>;
    const requestedDevices = Number(body.devices) || account.maxDevices || 2;
    const requestedTier: PlanTier = body.tier === 'enterprise' ? 'enterprise' : 'family';
    const quote = calculatePlanQuote(requestedDevices, requestedTier, store.commercial);

    // Strictly read-only simulation: maxDevices can ONLY be raised by admin approval / PIX confirmation.
    res.json({
      quote,
      account: serializeAccount(account),
    });
  });

  app.post('/api/auth/payment-notify', (req, res) => {
    const account = getAuthenticatedAccount(req);
    if (!account) {
      res.status(401).json({error: 'Sessão inválida.'});
      return;
    }
    const body = req.body as Record<string, unknown>;
    const requestedDevices = Number(body.devices) || account.maxDevices || 2;
    const requestedTier: PlanTier = body.tier === 'enterprise' ? 'enterprise' : 'family';
    const payerNote =
      typeof body.payerNote === 'string' ? body.payerNote.trim().slice(0, 140) : '';
    const quote = calculatePlanQuote(requestedDevices, requestedTier, store.commercial);

    // Replace any earlier unapproved pending request from this same account so admin sees the latest one
    store.payments = store.payments.filter(
      (p) => !(p.accountId === account.id && p.status === 'pending')
    );

    const payment: PaymentRequest = {
      id: `pay_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      accountId: account.id,
      accountName: account.name,
      accountEmail: account.email,
      accountPhone: account.phone,
      devices: quote.devices,
      tier: quote.tier,
      planName: quote.planName,
      amount: quote.monthlyPrice,
      payerNote: payerNote || 'PIX realizado via QR Code',
      status: 'pending',
      createdAt: Date.now(),
    };

    store.payments.unshift(payment);
    notifyAdmin(
      `💰 PIX informado no Everton Radio\n${account.name} (${account.email})\n${quote.planName} · ${formatBRL(quote.monthlyPrice)}`
    );
    if (store.payments.length > 200) {
      store.payments.length = 200;
    }
    saveStore();

    res.status(201).json({
      payment,
      account: serializeAccount(account),
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res, 'everton_user_session');
    res.json({ok: true});
  });

  // Admin Panel Auth Routes (Separate Admin Surface)
  app.get('/api/admin/status', (req, res) => {
    const hasEnvPasscode = Boolean(process.env.ADMIN_PASSCODE?.trim());
    const needsSetup = !hasEnvPasscode && !store.adminPasswordHash;
    const token = extractToken(req, 'everton_admin_session');
    const payload = token ? verifyToken(token) : null;
    const isAuthenticated = Boolean(payload && payload.kind === 'admin');

    res.json({
      needsSetup,
      isAuthenticated,
      hasEnvPasscode,
      adminEmail: store.adminEmail,
    });
  });

  app.post('/api/admin/setup', (req, res) => {
    const hasEnvPasscode = Boolean(process.env.ADMIN_PASSCODE?.trim());
    if (hasEnvPasscode || store.adminPasswordHash) {
      res.status(403).json({error: 'O acesso administrativo já foi configurado.'});
      return;
    }
    const body = req.body as Record<string, unknown>;
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 80) : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({error: 'Informe um e-mail administrativo válido.'});
      return;
    }
    if (password.length < 6 || password.length > 72) {
      res.status(400).json({error: 'A senha administrativa deve ter entre 6 e 72 caracteres.'});
      return;
    }

    store.adminEmail = email;
    store.adminPasswordHash = hashPassword(password);
    saveStore();

    const token = signToken({
      kind: 'admin',
      sub: email,
      exp: Date.now() + 7 * DAY_MS,
    });
    setSessionCookie(req, res, 'everton_admin_session', token, 7 * DAY_MS);
    res.status(201).json({token, adminEmail: email});
  });

  app.post('/api/admin/login', (req, res) => {
    const body = req.body as Record<string, unknown>;
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const envPass = process.env.ADMIN_PASSCODE?.trim();

    if (envPass) {
      if (!timingSafeCompareText(password, envPass)) {
        res.status(401).json({error: 'Senha administrativa inválida.'});
        return;
      }
      const token = signToken({
        kind: 'admin',
        sub: email || store.adminEmail || 'admin',
        exp: Date.now() + 7 * DAY_MS,
      });
      setSessionCookie(req, res, 'everton_admin_session', token, 7 * DAY_MS);
      res.json({token, adminEmail: email || store.adminEmail || 'Administrador'});
      return;
    }

    if (!store.adminPasswordHash || !store.adminEmail) {
      res.status(400).json({error: 'Configure o acesso administrativo primeiro.'});
      return;
    }

    if (email !== store.adminEmail || !verifyPassword(password, store.adminPasswordHash)) {
      res.status(401).json({error: 'E-mail ou senha administrativa inválidos.'});
      return;
    }

    const token = signToken({
      kind: 'admin',
      sub: store.adminEmail,
      exp: Date.now() + 7 * DAY_MS,
    });
    setSessionCookie(req, res, 'everton_admin_session', token, 7 * DAY_MS);
    res.json({token, adminEmail: store.adminEmail});
  });

  app.post('/api/admin/logout', (req, res) => {
    clearSessionCookie(req, res, 'everton_admin_session');
    res.json({ok: true});
  });

  // Protected Admin Management Routes
  app.get('/api/admin/overview', requireAdmin, (_req, res) => {
    const sortedPayments = [...store.payments].sort((a, b) => {
      if (a.status === 'pending' && b.status !== 'pending') return -1;
      if (a.status !== 'pending' && b.status === 'pending') return 1;
      return b.createdAt - a.createdAt;
    });
    res.json({
      accounts: store.accounts.map(serializeAccount),
      channels: Array.from(channels.values()).map(serializeChannel),
      commercial: store.commercial,
      payments: sortedPayments,
    });
  });

  app.post('/api/admin/payments/:id/approve', requireAdmin, (req, res) => {
    const payment = store.payments.find((p) => p.id === req.params.id);
    if (!payment) {
      res.status(404).json({error: 'Pagamento não encontrado.'});
      return;
    }
    const account = store.accounts.find((a) => a.id === payment.accountId);
    if (!account) {
      res.status(404).json({error: 'Conta associada não encontrada.'});
      return;
    }

    const body = req.body as Record<string, unknown>;
    const days = Math.max(
      1,
      Math.min(3650, Number(body.days) || store.commercial.subscriptionDays || 30)
    );
    const quote = calculatePlanQuote(payment.devices, payment.tier, store.commercial);
    const now = Date.now();

    payment.status = 'approved';
    payment.resolvedAt = now;

    account.manuallyBlocked = false;
    account.blockedReason = undefined;
    account.maxDevices = quote.devices;
    account.planTier = quote.tier;
    account.monthlyPrice = quote.monthlyPrice;
    account.planName = quote.planName;

    const base =
      account.subscriptionEndsAt && account.subscriptionEndsAt > now
        ? account.subscriptionEndsAt
        : now;
    account.subscriptionEndsAt = base + days * DAY_MS;

    saveStore();
    res.json({payment, account: serializeAccount(account)});
  });

  app.post('/api/admin/payments/:id/reject', requireAdmin, (req, res) => {
    const payment = store.payments.find((p) => p.id === req.params.id);
    if (!payment) {
      res.status(404).json({error: 'Pagamento não encontrado.'});
      return;
    }
    const body = req.body as Record<string, unknown>;
    const reason =
      typeof body.reason === 'string' && body.reason.trim()
        ? body.reason.trim().slice(0, 140)
        : 'PIX ainda não localizado. Verifique o comprovante e tente novamente.';

    payment.status = 'rejected';
    payment.resolvedAt = Date.now();
    payment.rejectionReason = reason;
    saveStore();

    const account = store.accounts.find((a) => a.id === payment.accountId);
    res.json({payment, account: account ? serializeAccount(account) : null});
  });

  app.post('/api/admin/accounts/:id/block', requireAdmin, (req, res) => {
    const account = store.accounts.find((a) => a.id === req.params.id);
    if (!account) {
      res.status(404).json({error: 'Conta não encontrada.'});
      return;
    }
    const body = req.body as Record<string, unknown>;
    const blocked = Boolean(body.blocked);
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 140) : '';

    account.manuallyBlocked = blocked;
    account.blockedReason = blocked
      ? reason || 'Acesso bloqueado pelo administrador.'
      : undefined;
    saveStore();
    enforceAccessForAccountSessions(account);

    res.json({account: serializeAccount(account)});
  });

  app.post('/api/admin/accounts/:id/grant', requireAdmin, (req, res) => {
    const account = store.accounts.find((a) => a.id === req.params.id);
    if (!account) {
      res.status(404).json({error: 'Conta não encontrada.'});
      return;
    }
    const body = req.body as Record<string, unknown>;
    const days = Math.max(1, Math.min(3650, Number(body.days) || 30));
    const requestedDevices = Math.max(2, Math.min(100, Number(body.maxDevices) || account.maxDevices || 2));
    const requestedTier: PlanTier =
      body.tier === 'enterprise' ? 'enterprise' : account.planTier || 'family';
    const mode = body.mode === 'trial' ? 'trial' : 'subscription';
    const quote = calculatePlanQuote(requestedDevices, requestedTier, store.commercial);
    const now = Date.now();

    account.manuallyBlocked = false;
    account.blockedReason = undefined;
    account.maxDevices = quote.devices;
    account.planTier = quote.tier;
    account.monthlyPrice = quote.monthlyPrice;

    if (mode === 'trial') {
      account.subscriptionEndsAt = null;
      account.trialEndsAt = now + days * DAY_MS;
      account.planName = `Teste ${days}d · ${quote.planName}`;
    } else {
      const base =
        account.subscriptionEndsAt && account.subscriptionEndsAt > now
          ? account.subscriptionEndsAt
          : now;
      account.subscriptionEndsAt = base + days * DAY_MS;
      account.planName = quote.planName;
    }

    saveStore();
    res.json({account: serializeAccount(account)});
  });

  app.post('/api/admin/accounts/:id/clear-devices', requireAdmin, (req, res) => {
    const account = store.accounts.find((a) => a.id === req.params.id);
    if (!account) {
      res.status(404).json({error: 'Conta não encontrada.'});
      return;
    }
    account.devices = [];
    saveStore();
    for (const c of clients.values()) {
      if (c.accountId === account.id) {
        c.authenticated = false;
        sendJson(c.ws, {
          type: 'auth:device_removed',
          message: 'Aparelhos desvinculados pelo administrador. Faça login novamente.',
        });
      }
    }
    res.json({account: serializeAccount(account)});
  });

  app.post('/api/admin/accounts/:id/devices/:deviceId/approve', requireAdmin, (req, res) => {
    const account = store.accounts.find((a) => a.id === req.params.id);
    if (!account) {
      res.status(404).json({error: 'Conta não encontrada.'});
      return;
    }
    const dev = account.devices.find((d) => d.deviceId === req.params.deviceId);
    if (!dev) {
      res.status(404).json({error: 'Aparelho não encontrado nesta conta.'});
      return;
    }
    dev.approved = true;
    dev.revoked = false;
    saveStore();
    res.json({account: serializeAccount(account)});
  });

  app.post('/api/admin/accounts/:id/devices/:deviceId/revoke', requireAdmin, (req, res) => {
    const account = store.accounts.find((a) => a.id === req.params.id);
    if (!account) {
      res.status(404).json({error: 'Conta não encontrada.'});
      return;
    }
    const dev = account.devices.find((d) => d.deviceId === req.params.deviceId);
    if (!dev) {
      res.status(404).json({error: 'Aparelho não encontrado nesta conta.'});
      return;
    }
    dev.approved = false;
    dev.revoked = true;
    saveStore();
    for (const c of clients.values()) {
      if (c.accountId === account.id && c.deviceId === dev.deviceId) {
        c.authenticated = false;
        sendJson(c.ws, {
          type: 'auth:device_limit',
          code: 'DEVICE_PENDING',
          message: 'Acesso deste aparelho foi pausado pelo administrador e aguarda nova aprovação.',
          account: serializeAccount(account),
        });
      }
    }
    res.json({account: serializeAccount(account)});
  });

  app.delete('/api/admin/accounts/:id/devices/:deviceId', requireAdmin, (req, res) => {
    const account = store.accounts.find((a) => a.id === req.params.id);
    if (!account) {
      res.status(404).json({error: 'Conta não encontrada.'});
      return;
    }
    const targetId = req.params.deviceId;
    account.devices = account.devices.filter((d) => d.deviceId !== targetId);
    saveStore();
    for (const c of clients.values()) {
      if (c.accountId === account.id && c.deviceId === targetId) {
        c.authenticated = false;
        sendJson(c.ws, {
          type: 'auth:device_removed',
          message: 'Este aparelho foi removido da conta pelo administrador.',
        });
      }
    }
    res.json({account: serializeAccount(account)});
  });

  app.delete('/api/admin/accounts/:id', requireAdmin, (req, res) => {
    const idx = store.accounts.findIndex((a) => a.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({error: 'Conta não encontrada.'});
      return;
    }
    const [removed] = store.accounts.splice(idx, 1);
    saveStore();
    for (const c of clients.values()) {
      if (c.accountId === removed.id) {
        c.authenticated = false;
        sendJson(c.ws, {
          type: 'auth:blocked',
          access: {
            allowed: false,
            status: 'blocked_admin',
            expiresAt: null,
            remainingMs: 0,
            reason: 'Conta removida pelo administrador.',
          },
          commercial: store.commercial,
        });
      }
    }
    res.json({ok: true});
  });

  app.put('/api/admin/commercial', requireAdmin, (req, res) => {
    const body = req.body as Record<string, unknown>;
    const familyBasePrice = Math.max(
      1,
      Number(body.familyBasePrice) || store.commercial.familyBasePrice
    );
    const familyExtraPrice = Math.max(
      0,
      body.familyExtraPrice !== undefined
        ? Number(body.familyExtraPrice)
        : store.commercial.familyExtraPrice
    );
    const enterprisePerDevicePrice = Math.max(
      1,
      Number(body.enterprisePerDevicePrice) || store.commercial.enterprisePerDevicePrice
    );

    store.commercial = {
      planTitle:
        typeof body.planTitle === 'string' && body.planTitle.trim()
          ? body.planTitle.trim().slice(0, 60)
          : store.commercial.planTitle,
      planPrice: `A partir de ${formatBRL(familyBasePrice)}/mês`,
      trialDays: 4,
      subscriptionDays: Math.max(
        1,
        Math.min(365, Number(body.subscriptionDays) || store.commercial.subscriptionDays || 30)
      ),
      minDevices: Math.max(2, Number(body.minDevices) || 2),
      familyMaxDevices: 5,
      familyBasePrice: Math.round(familyBasePrice * 100) / 100,
      familyExtraPrice: Math.round(familyExtraPrice * 100) / 100,
      enterprisePerDevicePrice: Math.round(enterprisePerDevicePrice * 100) / 100,
      whatsappNumber: (() => {
        if (typeof body.whatsappNumber !== 'string') {
          return store.commercial.whatsappNumber || DEFAULT_WHATSAPP_NUMBER;
        }
        const digits = body.whatsappNumber.replace(/\D/g, '').slice(0, 15);
        if (!digits) return store.commercial.whatsappNumber || DEFAULT_WHATSAPP_NUMBER;
        return digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
      })(),
      pixKey:
        typeof body.pixKey === 'string' && body.pixKey.trim()
          ? body.pixKey.trim().slice(0, 100)
          : store.commercial.pixKey || DEFAULT_PIX_KEY,
      merchantName:
        typeof body.merchantName === 'string' && body.merchantName.trim()
          ? body.merchantName.trim().slice(0, 25)
          : store.commercial.merchantName,
      merchantCity:
        typeof body.merchantCity === 'string' && body.merchantCity.trim()
          ? body.merchantCity.trim().slice(0, 15)
          : store.commercial.merchantCity,
      paymentNote:
        typeof body.paymentNote === 'string'
          ? body.paymentNote.trim().slice(0, 180)
          : store.commercial.paymentNote,
    };
    saveStore();
    res.json({commercial: store.commercial});
  });

  app.post('/api/admin/channels', requireAdmin, (req, res) => {
    const body = req.body as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 42) : '';
    if (!name) {
      res.status(400).json({error: 'Nome do canal é obrigatório.'});
      return;
    }
    const id = generateSlug(name);
    const pin =
      typeof body.pin === 'string' && body.pin.trim() ? body.pin.trim().slice(0, 12) : undefined;
    const freqNum =
      typeof body.frequency === 'string' && /^\d{3}\.\d{3,4}$/.test(body.frequency.trim())
        ? body.frequency.trim()
        : (462.5 + ((channels.size * 0.0625) % 4.4)).toFixed(4);

    const newChannel: ChannelState = {
      id,
      name,
      clientLabel: typeof body.clientLabel === 'string' ? body.clientLabel.trim().slice(0, 40) : '',
      description:
        typeof body.description === 'string' && body.description.trim()
          ? body.description.trim().slice(0, 120)
          : 'Canal exclusivo Everton Radio',
      frequency: freqNum,
      hasPin: Boolean(pin),
      pin,
      suspended: false,
      createdAt: Date.now(),
      activeSpeaker: null,
    };

    channels.set(id, newChannel);
    channelHistory.set(id, []);
    savePersistedChannels();
    broadcastChannelState();
    res.status(201).json({channel: serializeChannel(newChannel)});
  });

  app.put('/api/admin/channels/:id', requireAdmin, (req, res) => {
    const ch = channels.get(req.params.id);
    if (!ch || ch.isDirect) {
      res.status(404).json({error: 'Canal não encontrado.'});
      return;
    }
    const body = req.body as Record<string, unknown>;
    if (typeof body.name === 'string' && body.name.trim()) {
      ch.name = body.name.trim().slice(0, 42);
    }
    if (typeof body.clientLabel === 'string') {
      ch.clientLabel = body.clientLabel.trim().slice(0, 40);
    }
    if (typeof body.description === 'string') {
      ch.description = body.description.trim().slice(0, 120) || ch.description;
    }
    if (typeof body.frequency === 'string' && /^\d{3}\.\d{3,4}$/.test(body.frequency.trim())) {
      ch.frequency = body.frequency.trim();
    }
    if (typeof body.suspended === 'boolean') {
      ch.suspended = body.suspended;
      if (ch.suspended) ch.activeSpeaker = null;
    }
    if (body.clearPin === true) {
      ch.pin = undefined;
      ch.hasPin = false;
    } else if (typeof body.pin === 'string' && body.pin.trim()) {
      ch.pin = body.pin.trim().slice(0, 12);
      ch.hasPin = true;
    }

    savePersistedChannels();
    broadcastChannelState();
    res.json({channel: serializeChannel(ch)});
  });

  app.delete('/api/admin/channels/:id', requireAdmin, (req, res) => {
    const ch = channels.get(req.params.id);
    if (!ch || ch.isSystem) {
      res.status(400).json({error: 'Canal padrão não pode ser excluído.'});
      return;
    }
    channels.delete(ch.id);
    channelHistory.delete(ch.id);
    savePersistedChannels();

    for (const client of clients.values()) {
      client.monitoredChannelIds.delete(ch.id);
      if (client.activeChannelId === ch.id) {
        client.activeChannelId = resolveChannelId(client.accountId, 'geral');
        if (client.authenticated) {
          sendJson(client.ws, {
            type: 'channel:joined',
            channelId: client.activeChannelId,
            history: channelHistory.get(client.activeChannelId) ?? [],
          });
        }
      }
    }
    broadcastChannelState();
    res.json({ok: true});
  });

  app.post('/api/admin/channels/import', requireAdmin, (req, res) => {
    const body = req.body as Record<string, unknown>;
    const incoming = Array.isArray(body.channels) ? body.channels : [];
    let importedCount = 0;

    for (const rawItem of incoming.slice(0, 100)) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const item = rawItem as Record<string, unknown>;
      const name = typeof item.name === 'string' ? item.name.trim().slice(0, 42) : '';
      if (!name) continue;
      const candidateId =
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 40)
          : generateSlug(name);
      if (channels.has(candidateId)) continue;

      const pin =
        typeof item.pin === 'string' && item.pin.trim() ? item.pin.trim().slice(0, 12) : undefined;
      const freq =
        typeof item.frequency === 'string' && /^\d{3}\.\d{3,4}$/.test(item.frequency.trim())
          ? item.frequency.trim()
          : (462.5 + ((channels.size * 0.0625) % 4.4)).toFixed(4);

      channels.set(candidateId, {
        id: candidateId,
        name,
        clientLabel:
          typeof item.clientLabel === 'string' ? item.clientLabel.trim().slice(0, 40) : '',
        description:
          typeof item.description === 'string' && item.description.trim()
            ? item.description.trim().slice(0, 120)
            : 'Canal importado Everton Radio',
        frequency: freq,
        hasPin: Boolean(pin),
        pin,
        suspended: Boolean(item.suspended),
        createdAt: Date.now(),
        activeSpeaker: null,
      });
      channelHistory.set(candidateId, []);
      importedCount++;
    }

    if (importedCount > 0) {
      savePersistedChannels();
      broadcastChannelState();
    }
    res.json({importedCount});
  });

  app.get('/api/channels/:channelId/history', (req, res) => {
    const account = getAuthenticatedAccount(req);
    if (!account || !evaluateAccountAccess(account).allowed) {
      res.status(403).json({error: 'Assinatura ou teste ativo necessário.'});
      return;
    }
    const {channelId} = req.params;
    const history = channelHistory.get(channelId) ?? [];
    res.json({channelId, history});
  });

  const wss = new WebSocketServer({noServer: true});

  server.on('upgrade', (request, socket, head) => {
    const pathname = request.url ? new URL(request.url, 'http://localhost').pathname : '';
    if (pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', (ws) => {
    const clientId = `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const peer: PeerClient = {
      id: clientId,
      ws,
      accountId: null,
      deviceId: null,
      authenticated: false,
      callsign: `Operador ${clientId.slice(-4).toUpperCase()}`,
      status: 'available',
      activeChannelId: 'geral',
      monitoredChannelIds: new Set<string>(),
      invitedChannelIds: new Set<string>(),
      isTransmitting: false,
      echoMode: false,
      joinedAt: Date.now(),
      lastHeartbeat: Date.now(),
    };
    clients.set(clientId, peer);

    ws.on('message', (raw, isBinary) => {
      if (isBinary) return;

      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');
      peer.lastHeartbeat = Date.now();

      if (type === 'ping') {
        sendJson(ws, {type: 'pong', ts: Date.now()});
        return;
      }

      if (type === 'auth') {
        const token = typeof msg.token === 'string' ? msg.token : '';
        const deviceId = typeof msg.deviceId === 'string' ? msg.deviceId.trim().slice(0, 64) : '';
        const deviceLabel =
          typeof msg.deviceLabel === 'string' ? msg.deviceLabel.trim().slice(0, 48) : 'Aparelho';

        const payload = verifyToken(token);
        const account =
          payload && payload.kind === 'user'
            ? store.accounts.find((a) => a.id === payload.sub)
            : undefined;

        if (!account) {
          sendJson(ws, {type: 'auth:required', message: 'Faça login para usar o Everton Radio.'});
          return;
        }

        const access = evaluateAccountAccess(account);
        if (!access.allowed) {
          peer.authenticated = false;
          peer.accountId = account.id;
          sendJson(ws, {
            type: 'auth:blocked',
            access,
            commercial: store.commercial,
          });
          return;
        }

        if (deviceId) {
          const reg = registerAccountDevice(account, deviceId, deviceLabel);
          if (!reg.ok) {
            peer.authenticated = false;
            sendJson(ws, {
              type: 'auth:device_limit',
              code: reg.code,
              message: reg.reason,
              account: serializeAccount(account),
            });
            return;
          }
          peer.deviceId = deviceId;
        }

        peer.authenticated = true;
        peer.accountId = account.id;
        peer.callsign = account.name;

        ensureAccountChannels(account);
        const requestedChannel = resolveChannelId(account.id, msg.initialChannelId);
        const ch = channels.get(requestedChannel);
        if (ch && (!ch.ownerAccountId || ch.ownerAccountId === account.id)) {
          if (requestedChannel !== 'geral') {
            peer.invitedChannelIds.add(requestedChannel);
          }
          if (!ch.hasPin && !ch.suspended) {
            peer.activeChannelId = requestedChannel;
          }
        }

        const visibleChannels = getVisibleChannelsForPeer(peer);
        sendJson(ws, {
          type: 'welcome',
          clientId,
          peer: serializePeer(peer),
          account: serializeAccount(account),
          commercial: store.commercial,
          channels: visibleChannels.map(serializeChannel),
          peers: getVisiblePeersForPeer(peer, visibleChannels),
          history: channelHistory.get(peer.activeChannelId) ?? [],
        });

        broadcastChannelState();
        return;
      }

      // Require authenticated + non-expired account for all PTT / channel actions
      if (!peer.authenticated || !peer.accountId) {
        sendJson(ws, {type: 'auth:required', message: 'Autenticação necessária.'});
        return;
      }
      const peerAccount = store.accounts.find((a) => a.id === peer.accountId);
      if (!peerAccount) {
        peer.authenticated = false;
        sendJson(ws, {type: 'auth:required', message: 'Conta não encontrada.'});
        return;
      }
      const access = evaluateAccountAccess(peerAccount);
      if (!access.allowed) {
        peer.authenticated = false;
        if (peer.isTransmitting) {
          peer.isTransmitting = false;
          finalizeRecording(peer.id);
        }
        sendJson(ws, {
          type: 'auth:blocked',
          access,
          commercial: store.commercial,
        });
        broadcastChannelState();
        return;
      }

      switch (type) {
        case 'profile:update': {
          const callsign = typeof msg.callsign === 'string' ? msg.callsign.trim().slice(0, 28) : '';
          if (callsign) {
            peer.callsign = callsign;
          }
          if (callsign && peer.accountId && peer.deviceId) {
            const contaPessoa = store.accounts.find((a) => a.id === peer.accountId);
            const aparelhoPessoa = contaPessoa?.devices.find((d) => d.deviceId === peer.deviceId);
            if (aparelhoPessoa && aparelhoPessoa.person !== callsign) {
              aparelhoPessoa.person = callsign;
              saveStore();
            }
          }
          const status = msg.status;
          if (status === 'available' || status === 'busy' || status === 'dnd') {
            peer.status = status;
          }
          if (typeof msg.echoMode === 'boolean') {
            peer.echoMode = msg.echoMode;
          }
          broadcastChannelState();
          break;
        }

        case 'channel:join': {
          const channelId = resolveChannelId(peer.accountId, msg.channelId || '');
          const pin = typeof msg.pin === 'string' ? msg.pin : undefined;
          const ch = channels.get(channelId);
          if (!ch) {
            sendJson(ws, {type: 'error', message: 'Canal não encontrado.'});
            return;
          }
          if (ch.ownerAccountId && ch.ownerAccountId !== peer.accountId) {
            sendJson(ws, {
              type: 'error',
              message:
                'Canal privado de outra assinatura. Para entrar nele, faça login com a conta do grupo (dentro do limite de aparelhos).',
            });
            return;
          }
          if (ch.suspended) {
            sendJson(ws, {
              type: 'channel:suspended',
              channelId,
              message: 'Este canal está temporariamente suspenso pelo administrador.',
            });
            return;
          }
          if (ch.hasPin && ch.pin && ch.pin !== pin) {
            sendJson(ws, {
              type: 'channel:pin_required',
              channelId,
              message: pin ? 'PIN incorreto para este canal.' : 'Informe o PIN de acesso.',
            });
            return;
          }
          peer.activeChannelId = channelId;
          peer.invitedChannelIds.add(channelId);
          sendJson(ws, {
            type: 'channel:joined',
            channelId,
            history: channelHistory.get(channelId) ?? [],
          });
          broadcastChannelState();
          break;
        }

        case 'channel:monitor': {
          const channelId = String(msg.channelId || '');
          const enabled = Boolean(msg.enabled);
          const ch = channels.get(channelId);
          if (!ch || ch.suspended || ch.hasPin) return;
          if (ch.ownerAccountId && ch.ownerAccountId !== peer.accountId) return;
          if (enabled) {
            peer.monitoredChannelIds.add(channelId);
          } else {
            peer.monitoredChannelIds.delete(channelId);
          }
          broadcastChannelState();
          break;
        }

        case 'channel:create': {
          const name = typeof msg.name === 'string' ? msg.name.trim().slice(0, 42) : '';
          const clientLabel =
            typeof msg.clientLabel === 'string' ? msg.clientLabel.trim().slice(0, 40) : '';
          const description =
            typeof msg.description === 'string' && msg.description.trim()
              ? msg.description.trim().slice(0, 120)
              : 'Canal na rede Everton Radio';
          const pin =
            typeof msg.pin === 'string' && msg.pin.trim() ? msg.pin.trim().slice(0, 12) : undefined;
          const customFreq =
            typeof msg.frequency === 'string' && /^\d{3}\.\d{3,4}$/.test(msg.frequency.trim())
              ? msg.frequency.trim()
              : undefined;
          const autoJoin = msg.autoJoin !== false;

          if (!name) return;

          const limiteCanais = channelLimitForDevices(peerAccount.maxDevices);
          const canaisUsados = countCustomChannels(peerAccount.id);
          if (canaisUsados >= limiteCanais) {
            sendJson(ws, {
              type: 'error',
              message:
                limiteCanais === 0
                  ? 'O plano básico (2 aparelhos) não permite criar canais. Aumente o número de aparelhos do plano.'
                  : `Seu plano permite ${limiteCanais} canal(is) criado(s) por você e você já usa ${canaisUsados}. Aumente o plano para criar mais.`,
            });
            return;
          }

          const id = generateSlug(name);
          const freqNum =
            customFreq || (462.5 + ((channels.size * 0.0625) % 4.4)).toFixed(4);

          const newChannel: ChannelState = {
            id,
            name,
            clientLabel,
            description,
            frequency: freqNum,
            hasPin: Boolean(pin),
            pin,
            suspended: false,
            ownerAccountId: peer.accountId,
            createdAt: Date.now(),
            activeSpeaker: null,
          };

          channels.set(id, newChannel);
          channelHistory.set(id, []);
          savePersistedChannels();

          if (autoJoin) {
            peer.activeChannelId = id;
            sendJson(ws, {
              type: 'channel:joined',
              channelId: id,
              history: [],
            });
          }

          sendJson(ws, {
            type: 'channel:created',
            channel: serializeChannel(newChannel),
          });
          broadcastChannelState();
          break;
        }

        case 'direct:open': {
          const targetPeerId = String(msg.targetPeerId || '');
          const target = clients.get(targetPeerId);
          if (!target || !target.authenticated || target.id === peer.id) return;

          const pair = [peer.id, target.id].sort();
          const dmId = `dm_${pair[0]}_${pair[1]}`;

          if (!channels.has(dmId)) {
            channels.set(dmId, {
              id: dmId,
              name: `Direto · ${target.callsign}`,
              description: `Canal privado entre ${peer.callsign} e ${target.callsign}`,
              frequency: '467.8500',
              hasPin: false,
              isDirect: true,
              createdAt: Date.now(),
              activeSpeaker: null,
            });
            channelHistory.set(dmId, []);
          }

          peer.activeChannelId = dmId;
          target.monitoredChannelIds.add(dmId);
          sendJson(ws, {
            type: 'channel:joined',
            channelId: dmId,
            history: channelHistory.get(dmId) ?? [],
          });
          sendJson(target.ws, {
            type: 'direct:invited',
            channelId: dmId,
            fromCallsign: peer.callsign,
          });
          broadcastChannelState();
          break;
        }

        case 'ptt:start': {
          const channelId = String(msg.channelId || peer.activeChannelId);
          const priority = Boolean(msg.priority);
          const sampleRate = Number(msg.sampleRate) || 16000;
          const ch = channels.get(channelId);
          if (!ch || ch.suspended) return;

          if (ch.activeSpeaker && ch.activeSpeaker.clientId !== peer.id) {
            if (!priority) {
              sendJson(ws, {
                type: 'ptt:busy',
                channelId,
                speakerCallsign: ch.activeSpeaker.callsign,
              });
              return;
            }
            const prevRec = finalizeRecording(ch.activeSpeaker.clientId);
            const prevClient = clients.get(ch.activeSpeaker.clientId);
            if (prevClient) {
              prevClient.isTransmitting = false;
              sendJson(prevClient.ws, {
                type: 'ptt:interrupted',
                channelId,
                byCallsign: peer.callsign,
              });
            }
            if (prevRec) {
              for (const c of clients.values()) {
                if (isClientListeningToChannel(c, channelId)) {
                  sendJson(c.ws, {type: 'history:new', channelId, record: prevRec});
                }
              }
            }
          }

          const startedAt = Date.now();
          peer.isTransmitting = true;
          ch.activeSpeaker = {
            clientId: peer.id,
            callsign: peer.callsign,
            startedAt,
            priority,
          };

          const recId = `tx_${startedAt.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
          activeRecordings.set(peer.id, {
            id: recId,
            channelId,
            senderId: peer.id,
            senderCallsign: peer.callsign,
            startedAt,
            priority,
            sampleRate,
            chunks: [],
            waveform: [],
          });

          for (const c of clients.values()) {
            if (isClientListeningToChannel(c, channelId)) {
              sendJson(c.ws, {
                type: 'ptt:started',
                channelId,
                senderId: peer.id,
                senderCallsign: peer.callsign,
                priority,
                startedAt,
              });
            }
          }
          broadcastChannelState();
          break;
        }

        case 'ptt:chunk': {
          const rec = activeRecordings.get(peer.id);
          if (!rec) return;

          const pcmBase64 = typeof msg.pcmBase64 === 'string' ? msg.pcmBase64 : '';
          const level = typeof msg.level === 'number' ? msg.level : 0.1;
          const seq = typeof msg.seq === 'number' ? msg.seq : 0;
          if (!pcmBase64 || pcmBase64.length > 65536 || rec.chunks.length >= 2000) return;

          const buf = Buffer.from(pcmBase64, 'base64');
          rec.chunks.push(buf);
          rec.waveform.push(level);

          const payload = JSON.stringify({
            type: 'ptt:chunk',
            channelId: rec.channelId,
            senderId: peer.id,
            senderCallsign: peer.callsign,
            priority: rec.priority,
            sampleRate: rec.sampleRate,
            seq,
            level,
            pcmBase64,
          });

          for (const c of clients.values()) {
            const shouldReceive =
              c.id === peer.id ? peer.echoMode : isClientListeningToChannel(c, rec.channelId);
            if (shouldReceive && c.ws.readyState === WebSocket.OPEN && c.status !== 'dnd') {
              c.ws.send(payload);
            }
          }
          break;
        }

        case 'ptt:stop': {
          peer.isTransmitting = false;
          const rec = activeRecordings.get(peer.id);
          const channelId = rec?.channelId || String(msg.channelId || peer.activeChannelId);
          const savedRecord = finalizeRecording(peer.id);

          for (const c of clients.values()) {
            if (isClientListeningToChannel(c, channelId)) {
              sendJson(c.ws, {
                type: 'ptt:stopped',
                channelId,
                senderId: peer.id,
                senderCallsign: peer.callsign,
              });
              if (savedRecord) {
                sendJson(c.ws, {
                  type: 'history:new',
                  channelId,
                  record: savedRecord,
                });
              }
            }
          }
          broadcastChannelState();
          break;
        }

        case 'alert:ping': {
          const channelId = String(msg.channelId || peer.activeChannelId);
          const note = typeof msg.note === 'string' ? msg.note.trim().slice(0, 120) : '';
          for (const c of clients.values()) {
            if (isClientListeningToChannel(c, channelId) && c.id !== peer.id) {
              sendJson(c.ws, {
                type: 'alert:ping',
                channelId,
                senderId: peer.id,
                senderCallsign: peer.callsign,
                note: note || 'Chamada prioritária solicitando atenção no canal.',
                ts: Date.now(),
              });
            }
          }
          break;
        }
      }
    });

    ws.on('close', () => {
      const rec = activeRecordings.get(clientId);
      const savedRecord = finalizeRecording(clientId);
      if (rec) {
        for (const c of clients.values()) {
          if (c.id !== clientId && isClientListeningToChannel(c, rec.channelId)) {
            sendJson(c.ws, {
              type: 'ptt:stopped',
              channelId: rec.channelId,
              senderId: clientId,
              senderCallsign: peer.callsign,
            });
            if (savedRecord) {
              sendJson(c.ws, {
                type: 'history:new',
                channelId: rec.channelId,
                record: savedRecord,
              });
            }
          }
        }
      }
      clients.delete(clientId);
      broadcastChannelState();
    });
  });

  // Periodic stale socket cleanup AND automatic trial/subscription expiration enforcement
  setInterval(() => {
    const now = Date.now();
    for (const [id, client] of clients.entries()) {
      if (now - client.lastHeartbeat > 60000) {
        client.ws.terminate();
        clients.delete(id);
        continue;
      }
      if (client.authenticated && client.accountId) {
        const acc = store.accounts.find((a) => a.id === client.accountId);
        if (!acc || !evaluateAccountAccess(acc).allowed) {
          enforceAccessForAccountSessions(
            acc || {
              id: client.accountId,
              name: client.callsign,
              email: '',
              phone: '',
              passwordHash: '',
              createdAt: 0,
              trialEndsAt: 0,
              subscriptionEndsAt: null,
              planName: '',
              planTier: 'family',
              maxDevices: 2,
              monthlyPrice: 29.9,
              manuallyBlocked: true,
              devices: [],
            }
          );
        }
      }
    }
  }, 15000);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: {server},
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Everton Radio Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
