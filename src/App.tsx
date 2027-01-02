import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  BellRing,
  Check,
  Edit3,
  Headphones,
  History,
  Link2,
  Lock,
  MessageSquare,
  Plus,
  Radio,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Users,
  WifiOff,
} from 'lucide-react';
import {BackgroundRadioEngine} from './audio/BackgroundRadioEngine';
import {iniciarSegundoPlano, pararSegundoPlano, pedirBateriaUmaVez} from './audio/BackgroundService';
import {WakeWordListener, falarPronto} from './audio/WakeWord';
import {AccountModal, formatRemainingTime} from './components/AccountModal';
import {AdminPanel} from './components/AdminPanel';
import {AuthGate} from './components/AuthGate';
import {BackgroundControlPanel} from './components/BackgroundControlPanel';
import {ChannelManagerView} from './components/ChannelManagerView';
import {
  CallsignModal,
  ChannelEditorModal,
  PinPromptModal,
} from './components/ChannelModals';
import {PWAInstallButton} from './components/PWAInstallButton';
import {SubscriptionGate} from './components/SubscriptionGate';
import {TransceiverStage} from './components/TransceiverStage';
import {TransmissionHistoryList} from './components/TransmissionHistoryList';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import type {
  BackgroundReadiness,
  ChannelFormPayload,
  CommercialConfig,
  PlanTier,
  PTTMode,
  PublicAccount,
  RadioChannel,
  RadioPeer,
  RogerBeepPreset,
  TransmissionRecord,
  UserStatus,
} from './types/radio';

type DesktopView = 'radio' | 'channels' | 'background';
type MobileTab = 'radio' | 'channels' | 'history' | 'background';

const STORAGE_CALLSIGN_KEY = 'everton_radio_callsign';
const STORAGE_CHANNEL_KEY = 'everton_radio_active_channel';
const STORAGE_PINS_KEY = 'everton_radio_admin_pins';
const STORAGE_DEVICE_ID_KEY = 'everton_radio_device_id';
const STORAGE_TOKEN_KEY = 'everton_radio_token';

function readSavedToken(): string {
  try {
    return localStorage.getItem(STORAGE_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function saveToken(token: string) {
  try {
    if (token) localStorage.setItem(STORAGE_TOKEN_KEY, token);
    else localStorage.removeItem(STORAGE_TOKEN_KEY);
  } catch {
    // ignore
  }
}

function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(STORAGE_DEVICE_ID_KEY);
    if (existing) return existing;
    const created = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(STORAGE_DEVICE_ID_KEY, created);
    return created;
  } catch {
    return `dev_${Date.now().toString(36)}`;
  }
}

function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Navegador';
  const ua = navigator.userAgent;
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
    ? 'iPhone/iPad'
    : /Windows/i.test(ua)
    ? 'Windows'
    : /Mac/i.test(ua)
    ? 'Mac'
    : 'Linux';
  const browser = /Edg/i.test(ua)
    ? 'Edge'
    : /Chrome/i.test(ua)
    ? 'Chrome'
    : /Safari/i.test(ua)
    ? 'Safari'
    : /Firefox/i.test(ua)
    ? 'Firefox'
    : 'Web';
  return `${os} · ${browser}`;
}

function getInitialUrlContext() {
  if (typeof window === 'undefined') {
    return {urlChannel: null as string | null, isExclusive: false, isAdminPath: false};
  }
  const params = new URLSearchParams(window.location.search);
  const urlChannel = params.get('canal')?.trim() || null;
  const isExclusive = params.get('exclusivo') === '1' && Boolean(urlChannel);
  const isAdminPath =
    window.location.pathname === '/admin' || params.get('admin') === '1';
  return {urlChannel, isExclusive, isAdminPath};
}

export default function App() {
  const isBrowserOnline = useOnlineStatus();
  const [{urlChannel, isExclusive, isAdminPath}] = useState(getInitialUrlContext);
  const [adminMode, setAdminMode] = useState(isAdminPath);

  const [deviceId] = useState(getOrCreateDeviceId);
  const [deviceLabel] = useState(detectDeviceLabel);

  // Auth & Subscription State (Bearer token held strictly in React state)
  const [authLoading, setAuthLoading] = useState(true);
  const [userToken, setUserToken] = useState<string>(readSavedToken);
  const [account, setAccount] = useState<PublicAccount | null>(null);
  const [deviceLimitError, setDeviceLimitError] = useState<string | null>(null);
  const [deviceErrorCode, setDeviceErrorCode] = useState<string | null>(null);
  const [commercial, setCommercial] = useState<CommercialConfig>({
    planTitle: 'Plano Familiar & Empresa',
    planPrice: 'A partir de R$ 29,90/mês',
    trialDays: 4,
    subscriptionDays: 30,
    minDevices: 2,
    familyMaxDevices: 5,
    familyBasePrice: 29.9,
    familyExtraPrice: 10.0,
    enterprisePerDevicePrice: 16.9,
    whatsappNumber: '5551985803243',
    pixKey: 'c2671494-20e8-479f-bf27-662fad69b3fa',
    merchantName: 'EVERTON RADIO',
    merchantCity: 'BRASIL',
    paymentNote:
      'Leia o QR Code PIX com o valor atualizado para seus aparelhos e envie o comprovante no WhatsApp (51) 98580-3243.',
  });

  const [desktopView, setDesktopView] = useState<DesktopView>('radio');
  const [mobileTab, setMobileTab] = useState<MobileTab>('radio');
  const [mobileChannelSubtab, setMobileChannelSubtab] = useState<'list' | 'manage'>('list');

  const [wsConnected, setWsConnected] = useState(false);
  const [wsEpoch, setWsEpoch] = useState(0);
  const [myClientId, setMyClientId] = useState<string | null>(null);
  const [callsign, setCallsign] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_CALLSIGN_KEY) || '';
    } catch {
      return '';
    }
  });
  const [userStatus, setUserStatus] = useState<UserStatus>('available');

  const [channels, setChannels] = useState<RadioChannel[]>([]);
  const [peers, setPeers] = useState<RadioPeer[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string>(() => {
    if (urlChannel) return urlChannel;
    try {
      return localStorage.getItem(STORAGE_CHANNEL_KEY) || 'geral';
    } catch {
      return 'geral';
    }
  });
  const [monitoredIds, setMonitoredIds] = useState<string[]>([]);
  const [historyByChannel, setHistoryByChannel] = useState<
    Record<string, TransmissionRecord[]>
  >({});
  const [savedPins, setSavedPins] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PINS_KEY);
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });

  const [pttMode, setPttMode] = useState<PTTMode>('hold');
  const [voxThreshold, setVoxThreshold] = useState(0.045);
  const [dspEnabled, setDspEnabled] = useState(true);
  const [rogerPreset, setRogerPreset] = useState<RogerBeepPreset>('classic');
  const [echoMode, setEchoMode] = useState(false);
  const [muted, setMuted] = useState(false);
  const [handsFreeStage, setHandsFreeStage] = useState<
    'off' | 'waiting' | 'ready' | 'recording' | 'fallback'
  >('off');
  const [handsFreeHeard, setHandsFreeHeard] = useState('');
  const [volume, setVolume] = useState(0.92);

  const [isTransmitting, setIsTransmitting] = useState(false);
  const [txStartedAt, setTxStartedAt] = useState<number | null>(null);
  const [busySpeaker, setBusySpeaker] = useState<string | null>(null);
  const [spectrumBars, setSpectrumBars] = useState<number[]>(() => Array(20).fill(0));

  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playbackProgress, setPlaybackProgress] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<1 | 1.5 | 2>(1);

  const [editorModalOpen, setEditorModalOpen] = useState(false);
  const [editingChannel, setEditingChannel] = useState<RadioChannel | null>(null);
  const [callsignModalOpen, setCallsignModalOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [pinTarget, setPinTarget] = useState<{id: string; name: string} | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [suspendedBanner, setSuspendedBanner] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [readinessTick, setReadinessTick] = useState(0);
  const [swActive, setSwActive] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const lastAuthRequiredRef = useRef(0);
  const engineRef = useRef<BackgroundRadioEngine | null>(null);
  const activeChannelIdRef = useRef(activeChannelId);
  const channelsRef = useRef(channels);
  const isTransmittingRef = useRef(isTransmitting);
  const callsignRef = useRef(callsign);
  const userStatusRef = useRef(userStatus);
  const echoModeRef = useRef(echoMode);
  const mutedRef = useRef(muted);
  const myClientIdRef = useRef(myClientId);
  const pendingCreatedPinRef = useRef<{name: string; pin: string} | null>(null);
  const userTokenRef = useRef(userToken);
  const handsFreeRef = useRef<{
    active: boolean;
    stage: 'off' | 'waiting' | 'ready' | 'recording' | 'fallback';
    readyTimer: number | null;
  }>({active: false, stage: 'off', readyTimer: null});
  const wakeRef = useRef<WakeWordListener | null>(null);
  const voxThresholdRef = useRef(voxThreshold);
  voxThresholdRef.current = voxThreshold;
  const hfCtlRef = useRef<{
    startWaiting: () => Promise<void>;
    onWake: () => Promise<void>;
    fallback: (motivo: string) => Promise<void>;
  }>({
    startWaiting: async () => {},
    onWake: async () => {},
    fallback: async () => {},
  });

  activeChannelIdRef.current = activeChannelId;
  channelsRef.current = channels;
  isTransmittingRef.current = isTransmitting;
  callsignRef.current = callsign;
  userStatusRef.current = userStatus;
  echoModeRef.current = echoMode;
  mutedRef.current = muted;
  myClientIdRef.current = myClientId;
  userTokenRef.current = userToken;

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 4200);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    const onPopState = () => {
      const params = new URLSearchParams(window.location.search);
      setAdminMode(window.location.pathname === '/admin' || params.get('admin') === '1');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateAdmin = useCallback((open: boolean) => {
    setAdminMode(open);
    try {
      if (open) {
        window.history.pushState({}, '', '/admin');
      } else {
        window.history.pushState({}, '', '/');
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then(() => {
          setSwActive(true);
        })
        .catch(() => {});
    }
  }, []);

  const refreshSession = useCallback(
    async (explicitToken?: string) => {
      try {
        const headers: Record<string, string> = {};
        const tok = explicitToken ?? userTokenRef.current;
        if (tok) headers.Authorization = `Bearer ${tok}`;

        const res = await fetch(
          `/api/auth/session?deviceId=${encodeURIComponent(deviceId)}&deviceLabel=${encodeURIComponent(deviceLabel)}`,
          {headers}
        );

        if (!res.ok) {
          if (res.status !== 401) return; // erro temporário do servidor: mantém o login
          const commRes = await fetch('/api/commercial').catch(() => null);
          if (commRes && commRes.ok) {
            const cData = (await commRes.json()) as {commercial?: CommercialConfig};
            if (cData.commercial) setCommercial(cData.commercial);
          }
          setAccount(null);
          setUserToken('');
          saveToken('');
          return;
        }

        const data = (await res.json()) as {
          token: string;
          account: PublicAccount;
          commercial: CommercialConfig;
          deviceLimitError: string | null;
          deviceErrorCode?: string | null;
        };

        saveToken(data.token);
        setUserToken(data.token);
        setAccount(data.account);
        setCommercial(data.commercial);
        setDeviceLimitError(data.deviceLimitError);
        setDeviceErrorCode(data.deviceErrorCode || null);
        if (!callsignRef.current && data.account.name) {
          setCallsign(data.account.name);
        }
      } catch {
        // ignore network hiccup
      } finally {
        setAuthLoading(false);
      }
    },
    [deviceId, deviceLabel]
  );

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  // Há token salvo mas o servidor ainda não respondeu (reiniciando/acordando): tenta de novo sozinho
  useEffect(() => {
    if (account || !userToken || authLoading) return;
    const t = window.setInterval(() => {
      void refreshSession();
    }, 3000);
    return () => window.clearInterval(t);
  }, [account, userToken, authLoading, refreshSession]);

  // Ao voltar do segundo plano: confere a sessão e reconecta o rádio na hora
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      void refreshSession();
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        setWsEpoch((e) => e + 1);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refreshSession]);

  // Auto-poll every 5s when account is blocked/expired, has pending PIX, or device is awaiting admin approval
  const shouldPollApproval = Boolean(
    account &&
      (!account.access.allowed ||
        Boolean(deviceLimitError) ||
        account.latestPayment?.status === 'pending') &&
      !adminMode
  );
  useEffect(() => {
    if (!shouldPollApproval) return;
    const t = window.setInterval(() => {
      void refreshSession();
    }, 5000);
    return () => window.clearInterval(t);
  }, [shouldPollApproval, refreshSession]);

  const handleLogout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: userTokenRef.current
          ? {Authorization: `Bearer ${userTokenRef.current}`}
          : {},
      });
    } catch {
      // ignore
    }
    wsRef.current?.close();
    engineRef.current?.stopTransmitCapture();
    setIsTransmitting(false);
    setAccount(null);
    setUserToken('');
    saveToken('');
    setDeviceLimitError(null);
    setDeviceErrorCode(null);
    setAccountModalOpen(false);
  }, []);

  const handleRemoveDevice = useCallback(
    async (targetDeviceId: string) => {
      const res = await fetch('/api/auth/devices/remove', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(userTokenRef.current ? {Authorization: `Bearer ${userTokenRef.current}`} : {}),
        },
        body: JSON.stringify({
          targetDeviceId,
          registerDeviceId: deviceId,
          registerDeviceLabel: deviceLabel,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          account: PublicAccount;
          deviceLimitError?: string | null;
          deviceErrorCode?: string | null;
        };
        setAccount(data.account);
        setDeviceLimitError(data.deviceLimitError || null);
        setDeviceErrorCode(data.deviceErrorCode || null);
        showToast(
          data.deviceLimitError
            ? 'Não foi possível liberar este aparelho. Confira o limite.'
            : 'Aparelho liberado.'
        );
      }
    },
    [deviceId, deviceLabel, showToast]
  );

  const handleUpdatePlanQuote = useCallback(async (devices: number, tier: PlanTier) => {
    try {
      const res = await fetch('/api/auth/plan-quote', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(userTokenRef.current ? {Authorization: `Bearer ${userTokenRef.current}`} : {}),
        },
        body: JSON.stringify({devices, tier}),
      });
      if (res.ok) {
        const data = (await res.json()) as {account: PublicAccount};
        setAccount(data.account);
      }
    } catch {
      // ignore network hiccup
    }
  }, []);

  const handleNotifyPayment = useCallback(
    async (devices: number, tier: PlanTier, payerNote: string) => {
      try {
        const res = await fetch('/api/auth/payment-notify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(userTokenRef.current ? {Authorization: `Bearer ${userTokenRef.current}`} : {}),
          },
          body: JSON.stringify({devices, tier, payerNote}),
        });
        if (!res.ok) return false;
        const data = (await res.json()) as {account: PublicAccount};
        setAccount(data.account);
        showToast('Pagamento PIX informado! Aguardando confirmação para ativar.');
        return true;
      } catch {
        return false;
      }
    },
    [showToast]
  );

  const persistPinLocally = useCallback((channelId: string, pin?: string, clear?: boolean) => {
    setSavedPins((prev) => {
      const next = {...prev};
      if (clear) {
        delete next[channelId];
      } else if (pin) {
        next[channelId] = pin;
      }
      try {
        localStorage.setItem(STORAGE_PINS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const sendWs = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const startTx = useCallback(
    async (priority = false) => {
      const engine = engineRef.current;
      if (!engine || isTransmittingRef.current) return;

      const ch = channelsRef.current.find((c) => c.id === activeChannelIdRef.current);
      if (!ch || ch.suspended) return;

      await engine.activateBackgroundPersistence(ch.name, ch.frequency);
      const micReady = await engine.ensureMicrophone();
      if (!micReady) {
        showToast('Permissão de microfone necessária para transmitir voz.');
        return;
      }

      setBusySpeaker(null);
      setIsTransmitting(true);
      isTransmittingRef.current = true;
      setTxStartedAt(Date.now());
      engine.startTransmitCapture();
      void engine.playTone('ptt-on');

      sendWs({
        type: 'ptt:start',
        channelId: ch.id,
        priority,
        sampleRate: engine.getTargetSampleRate(),
      });
    },
    [sendWs, showToast]
  );

  const stopTx = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || !isTransmittingRef.current) return;

    engine.stopTransmitCapture();
    setIsTransmitting(false);
    isTransmittingRef.current = false;
    setTxStartedAt(null);
    void engine.playTone('roger');

    sendWs({
      type: 'ptt:stop',
      channelId: activeChannelIdRef.current,
    });
  }, [sendWs]);

  const joinChannel = useCallback(
    (channelId: string, pin?: string) => {
      setSuspendedBanner(null);
      sendWs({type: 'channel:join', channelId, pin});
      try {
        localStorage.setItem(STORAGE_CHANNEL_KEY, channelId);
      } catch {
        // ignore
      }
    },
    [sendWs]
  );

  const cycleChannel = useCallback(
    (dir: 1 | -1) => {
      if (isExclusive) return;
      const list = channelsRef.current.filter((c) => !c.suspended && !c.hasPin);
      if (list.length === 0) return;
      const idx = list.findIndex((c) => c.id === activeChannelIdRef.current);
      const nextIdx = (idx + dir + list.length) % list.length;
      const target = list[nextIdx];
      if (target) {
        setActiveChannelId(target.id);
        joinChannel(target.id);
      }
    },
    [isExclusive, joinChannel]
  );

  useEffect(() => {
    const engine = new BackgroundRadioEngine({
      onChunk: (pcmBase64, level, seq) => {
        sendWs({
          type: 'ptt:chunk',
          channelId: activeChannelIdRef.current,
          pcmBase64,
          level,
          seq,
        });
      },
      onSpectrum: (bars) => {
        setSpectrumBars(bars);
      },
      onVoxTrigger: (active) => {
        if (active) {
          void startTx(false);
        } else {
          stopTx();
        }
      },
      onStateChange: () => {
        setReadinessTick((t) => t + 1);
      },
      onMediaNextChannel: () => {
        cycleChannel(1);
      },
      onMediaPrevChannel: () => {
        cycleChannel(-1);
      },
      onMediaToggleMute: () => {
        const nextMuted = !mutedRef.current;
        setMuted(nextMuted);
        engineRef.current?.setMuted(nextMuted);
      },
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [cycleChannel, sendWs, startTx, stopTx]);

  const isAccountActive = Boolean(
    account && account.access.allowed && !deviceLimitError && !adminMode
  );

  // WebSocket connects ONLY when authenticated and account access is valid
  useEffect(() => {
    if (!isAccountActive || !userToken) {
      wsRef.current?.close();
      setWsConnected(false);
      return;
    }

    let disposed = false;
    let reconnectAttempt = 0;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const connect = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        reconnectAttempt = 0;
        setWsConnected(true);

        ws.send(
          JSON.stringify({
            type: 'auth',
            token: userToken,
            deviceId,
            deviceLabel,
            initialChannelId: activeChannelIdRef.current,
          })
        );

        if (pingTimer) window.clearInterval(pingTimer);
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({type: 'ping'}));
          }
        }, 15000);
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = String(msg.type || '');
        const engine = engineRef.current;

        switch (type) {
          case 'auth:blocked': {
            engine?.stopTransmitCapture();
            setIsTransmitting(false);
            isTransmittingRef.current = false;
            const access = msg.access as PublicAccount['access'] | undefined;
            const comm = msg.commercial as CommercialConfig | undefined;
            if (comm) setCommercial(comm);
            if (access) {
              setAccount((prev) => (prev ? {...prev, access} : prev));
            }
            break;
          }

          case 'auth:device_limit': {
            const acc = msg.account as PublicAccount | undefined;
            if (acc) setAccount(acc);
            setDeviceLimitError(String(msg.message || 'Limite de aparelhos atingido.'));
            setDeviceErrorCode(msg.code ? String(msg.code) : 'DEVICE_LIMIT');
            break;
          }

          case 'auth:device_removed': {
            showToast(String(msg.message || 'Aparelho desconectado.'));
            void refreshSession();
            break;
          }

          case 'auth:required': {
            const agoraAuth = Date.now();
            if (agoraAuth - lastAuthRequiredRef.current > 4000) {
              lastAuthRequiredRef.current = agoraAuth;
              void refreshSession();
              setWsEpoch((e) => e + 1);
            }
            break;
          }

          case 'welcome': {
            const clientId = String(msg.clientId || '');
            setMyClientId(clientId);
            myClientIdRef.current = clientId;
            const peer = msg.peer as RadioPeer | undefined;
            const acc = msg.account as PublicAccount | undefined;
            const comm = msg.commercial as CommercialConfig | undefined;
            if (acc) setAccount(acc);
            if (comm) setCommercial(comm);
            if (peer && !callsignRef.current) {
              setCallsign(peer.callsign);
            }
            if (callsignRef.current) {
              ws.send(
                JSON.stringify({
                  type: 'profile:update',
                  callsign: callsignRef.current,
                  status: userStatusRef.current,
                  echoMode: echoModeRef.current,
                })
              );
            }
            if (activeChannelIdRef.current && activeChannelIdRef.current !== peer?.activeChannelId) {
              ws.send(
                JSON.stringify({
                  type: 'channel:join',
                  channelId: activeChannelIdRef.current,
                })
              );
            }
            const chList = (msg.channels as RadioChannel[]) || [];
            setChannels(chList);
            const peerList = (msg.peers as RadioPeer[]) || [];
            setPeers(peerList);
            const hist = (msg.history as TransmissionRecord[]) || [];
            setHistoryByChannel((prev) => ({
              ...prev,
              [peer?.activeChannelId || 'geral']: hist,
            }));
            break;
          }

          case 'state:sync': {
            const chList = (msg.channels as RadioChannel[]) || [];
            const peerList = (msg.peers as RadioPeer[]) || [];
            setChannels(chList);
            setPeers(peerList);

            const activeCh = chList.find((c) => c.id === activeChannelIdRef.current);
            if (activeCh && engine) {
              engine.updateMediaSession(
                activeCh.name,
                activeCh.frequency,
                activeCh.activeSpeaker?.callsign || null
              );
            }
            break;
          }

          case 'error': {
            showToast(String(msg.message || 'Não foi possível concluir a ação.'));
            break;
          }

          case 'channel:created': {
            const ch = msg.channel as RadioChannel | undefined;
            if (ch) {
              if (
                pendingCreatedPinRef.current &&
                pendingCreatedPinRef.current.name === ch.name
              ) {
                persistPinLocally(ch.id, pendingCreatedPinRef.current.pin);
                pendingCreatedPinRef.current = null;
              }
              showToast(`Canal "${ch.name}" criado e pronto para compartilhar!`);
              void refreshSession();
            }
            break;
          }

          case 'channel:imported': {
            const count = Number(msg.count) || 0;
            showToast(
              count > 0
                ? `${count} canais restaurados com sucesso.`
                : 'Todos os canais do arquivo já existiam.'
            );
            break;
          }

          case 'channel:joined': {
            const channelId = String(msg.channelId || '');
            const hist = (msg.history as TransmissionRecord[]) || [];
            setActiveChannelId(channelId);
            setPinTarget(null);
            setPinError(null);
            setSuspendedBanner(null);
            setHistoryByChannel((prev) => ({...prev, [channelId]: hist}));
            break;
          }

          case 'channel:pin_required': {
            const channelId = String(msg.channelId || '');
            const ch = channelsRef.current.find((c) => c.id === channelId);
            setPinTarget({id: channelId, name: ch?.name || channelId});
            setPinError(String(msg.message || 'PIN inválido.'));
            break;
          }

          case 'channel:suspended': {
            const message = String(
              msg.message || 'Este canal está temporariamente suspenso pelo administrador.'
            );
            setSuspendedBanner(message);
            showToast(message);
            break;
          }

          case 'ptt:started': {
            const senderId = String(msg.senderId || '');
            const senderCallsign = String(msg.senderCallsign || 'Operador');
            const channelId = String(msg.channelId || '');
            const priority = Boolean(msg.priority);

            if (senderId !== myClientIdRef.current && engine) {
              void engine.playTone(priority ? 'priority-alert' : 'incoming-start');
              const chName =
                channelsRef.current.find((c) => c.id === channelId)?.name || 'Everton Radio';
              engine.notifyBackgroundEvent(
                priority ? `Prioridade em ${chName}` : `${chName} · Nova voz`,
                `${senderCallsign} está falando agora.`,
                priority
              );
            }
            break;
          }

          case 'ptt:chunk': {
            const channelId = String(msg.channelId || '');
            const pcmBase64 = String(msg.pcmBase64 || '');
            const sampleRate = Number(msg.sampleRate) || 16000;
            if (engine && pcmBase64) {
              const isSecondary = channelId !== activeChannelIdRef.current;
              engine.playIncomingChunk(pcmBase64, sampleRate, isSecondary);
            }
            break;
          }

          case 'ptt:stopped': {
            const senderId = String(msg.senderId || '');
            if (senderId !== myClientIdRef.current && engine) {
              void engine.playTone('roger');
            }
            break;
          }

          case 'ptt:busy': {
            const speaker = String(msg.speakerCallsign || 'Outro operador');
            setBusySpeaker(speaker);
            engine?.stopTransmitCapture();
            setIsTransmitting(false);
            isTransmittingRef.current = false;
            setTxStartedAt(null);
            break;
          }

          case 'ptt:interrupted': {
            const byCallsign = String(msg.byCallsign || 'Prioridade');
            engine?.stopTransmitCapture();
            setIsTransmitting(false);
            isTransmittingRef.current = false;
            setTxStartedAt(null);
            showToast(`Transmissão interrompida por chamada prioritária de ${byCallsign}.`);
            break;
          }

          case 'history:new': {
            const channelId = String(msg.channelId || '');
            const record = msg.record as TransmissionRecord | undefined;
            if (!record) return;
            setHistoryByChannel((prev) => {
              const existing = prev[channelId] || [];
              if (existing.some((r) => r.id === record.id)) return prev;
              return {
                ...prev,
                [channelId]: [record, ...existing].slice(0, 35),
              };
            });
            break;
          }

          case 'alert:ping': {
            const senderCallsign = String(msg.senderCallsign || 'Operador');
            const note = String(msg.note || 'Solicitando atenção no canal.');
            const channelId = String(msg.channelId || '');
            const chName =
              channelsRef.current.find((c) => c.id === channelId)?.name || 'Everton Radio';
            void engine?.playTone('priority-alert');
            engine?.notifyBackgroundEvent(
              `Alerta Everton Radio · ${chName}`,
              `${senderCallsign}: ${note}`,
              true
            );
            showToast(`Alerta de ${senderCallsign} em ${chName}`);
            break;
          }

          case 'direct:invited': {
            const fromCallsign = String(msg.fromCallsign || 'Operador');
            const channelId = String(msg.channelId || '');
            setMonitoredIds((prev) =>
              prev.includes(channelId) ? prev : [...prev, channelId]
            );
            void engine?.playTone('incoming-start');
            engine?.notifyBackgroundEvent(
              'Chamada Direta no Everton Radio',
              `${fromCallsign} abriu um canal direto com você.`,
              true
            );
            showToast(`${fromCallsign} abriu um canal direto com você.`);
            break;
          }
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (pingTimer) window.clearInterval(pingTimer);
        if (isTransmittingRef.current) {
          engineRef.current?.stopTransmitCapture();
          setIsTransmitting(false);
          isTransmittingRef.current = false;
        }
        if (!disposed) {
          const delay = Math.min(8000, 800 * Math.pow(1.6, reconnectAttempt));
          reconnectAttempt += 1;
          reconnectTimer = window.setTimeout(connect, delay);
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      wsRef.current?.close();
    };
  }, [isAccountActive, userToken, wsEpoch, deviceId, deviceLabel, persistPinLocally, refreshSession, showToast]);

  // Desktop Spacebar Push-to-Talk hotkey
  useEffect(() => {
    if (!isAccountActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') {
        return;
      }
      e.preventDefault();
      if (pttMode === 'hold' && !isTransmittingRef.current) {
        void startTx(false);
      } else if (pttMode === 'latch') {
        if (isTransmittingRef.current) stopTx();
        else void startTx(false);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') {
        return;
      }
      if (pttMode === 'hold' && isTransmittingRef.current) {
        e.preventDefault();
        stopTx();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [isAccountActive, pttMode, startTx, stopTx]);

  const visibleChannels = useMemo(() => {
    if (isExclusive && urlChannel) {
      return channels.filter((c) => c.id === urlChannel);
    }
    return channels;
  }, [channels, isExclusive, urlChannel]);

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId),
    [channels, activeChannelId]
  );

  const activeHistory = useMemo(
    () => historyByChannel[activeChannelId] || [],
    [historyByChannel, activeChannelId]
  );

  const backgroundReadiness: BackgroundReadiness = useMemo(() => {
    void readinessTick;
    const engine = engineRef.current;
    return {
      audioSessionActive: Boolean(engine?.audioSessionActive),
      mediaSessionSupported: typeof navigator !== 'undefined' && 'mediaSession' in navigator,
      mediaSessionActive: Boolean(engine?.mediaSessionActive),
      wakeLockSupported: typeof navigator !== 'undefined' && 'wakeLock' in navigator,
      wakeLockActive: Boolean(engine?.wakeLockActive),
      notificationPermission: engine?.notificationPermission ?? 'unsupported',
      micPermission: engine?.micPermission || 'unknown',
      serviceWorkerActive: swActive,
    };
  }, [readinessTick, swActive]);

  // APK: mantém o rádio vivo com a tela apagada (serviço do Android)
  const nomeCanalAtivo = activeChannel?.name;
  const microfoneLiberado = backgroundReadiness.micPermission === 'granted';
  useEffect(() => {
    if (!isAccountActive) {
      void pararSegundoPlano();
      return;
    }
    void iniciarSegundoPlano({
      text: nomeCanalAtivo ? `Canal: ${nomeCanalAtivo}` : 'Ouvindo o canal',
      microphone: microfoneLiberado,
    }).then((ok) => {
      if (ok) void pedirBateriaUmaVez();
    });
  }, [isAccountActive, nomeCanalAtivo, microfoneLiberado]);

  const handleActivateBackgroundAll = async () => {
    const engine = engineRef.current;
    if (!engine) return;
    await engine.activateBackgroundPersistence(
      activeChannel?.name || 'Canal Geral',
      activeChannel?.frequency || '462.5625'
    );
    await engine.ensureMicrophone();
    await engine.requestNotifications();
    setReadinessTick((t) => t + 1);
    showToast('Modo 2º Plano ativado — áudio e controles vinculados.');
  };

  // Regra do plano: só abre o editor de canal se o plano permitir
  useEffect(() => {
    if (!editorModalOpen || editingChannel) return;
    const conta = account as (PublicAccount & {channelLimit?: number; channelsUsed?: number}) | null;
    if (!conta || conta.channelLimit === undefined) return;
    const usados = conta.channelsUsed ?? 0;
    if (usados >= conta.channelLimit) {
      setEditorModalOpen(false);
      showToast(
        conta.channelLimit === 0
          ? 'O plano básico (2 aparelhos) não permite criar canais. Aumente os aparelhos do plano.'
          : `Seu plano permite ${conta.channelLimit} canal(is) criado(s) por você e você já usa ${usados}.`
      );
    }
  }, [editorModalOpen]);

  const handleSelectChannel = (ch: RadioChannel) => {
    if (ch.suspended) {
      showToast(`O canal "${ch.name}" está suspenso no momento.`);
      return;
    }
    if (ch.hasPin && ch.id !== activeChannelId) {
      setPinTarget({id: ch.id, name: ch.name});
      setPinError(null);
      return;
    }
    setActiveChannelId(ch.id);
    joinChannel(ch.id);
    setDesktopView('radio');
    setMobileTab('radio');
  };

  const handleSaveChannelForm = (payload: ChannelFormPayload) => {
    if (payload.pin) {
      pendingCreatedPinRef.current = {name: payload.name, pin: payload.pin};
    }
    sendWs({
      type: 'channel:create',
      ...payload,
      autoJoin: true,
    });
  };

  const handleToggleMonitor = (channelId: string) => {
    if (channelId === activeChannelId) return;
    const currentlyMonitored = monitoredIds.includes(channelId);
    const next = currentlyMonitored
      ? monitoredIds.filter((id) => id !== channelId)
      : [...monitoredIds, channelId];
    setMonitoredIds(next);
    sendWs({type: 'channel:monitor', channelId, enabled: !currentlyMonitored});
  };

  const handleChangePttMode = async (mode: PTTMode) => {
    if (isTransmitting) stopTx();
    setPttMode(mode);
    const engine = engineRef.current;
    if (!engine) return;
    if (mode === 'vox') {
      await engine.activateBackgroundPersistence(
        activeChannel?.name || 'Canal Geral',
        activeChannel?.frequency || '462.5625'
      );
      // abre o microfone uma vez só para o Android pedir a permissão
      const ok = await engine.ensureMicrophone();
      if (!ok) {
        showToast('Autorize o microfone para usar o modo Mãos-Livres.');
        setPttMode('hold');
        return;
      }
      handsFreeRef.current.active = true;
      await startWaiting();
    } else {
      stopHandsFree();
      engine.setVoxConfig(false, voxThreshold);
    }
  };

  // ---- Mãos-livres com o comando de voz "Everton" ----
  const stopHandsFree = () => {
    const hf = handsFreeRef.current;
    hf.active = false;
    hf.stage = 'off';
    if (hf.readyTimer) {
      window.clearTimeout(hf.readyTimer);
      hf.readyTimer = null;
    }
    wakeRef.current?.stop();
    setHandsFreeStage('off');
    setHandsFreeHeard('');
  };

  // fica esperando a palavra "Everton" (com o microfone solto para o reconhecimento de voz)
  const startWaiting = async () => {
    const hf = handsFreeRef.current;
    const engine = engineRef.current;
    if (!hf.active || !engine) return;
    if (hf.readyTimer) {
      window.clearTimeout(hf.readyTimer);
      hf.readyTimer = null;
    }
    engine.setVoxConfig(false, voxThresholdRef.current);
    engine.releaseMicrophone();
    // dá um tempinho para o Android liberar o microfone
    await new Promise((resolve) => window.setTimeout(resolve, 350));
    if (!handsFreeRef.current.active) return;
    if (!wakeRef.current) wakeRef.current = new WakeWordListener();
    hf.stage = 'waiting';
    setHandsFreeStage('waiting');
    setHandsFreeHeard('');
    const resultado = await wakeRef.current.start({
      onWake: () => void hfCtlRef.current.onWake(),
      onFail: (motivo) => void hfCtlRef.current.fallback(motivo),
      onHeard: (texto) => setHandsFreeHeard(texto.slice(-40)),
    });
    if (resultado !== 'ok') await fallbackToVolume(resultado);
  };

  // ouviu "Everton": avisa que está pronto e abre a gravação
  const onWakeWord = async () => {
    const hf = handsFreeRef.current;
    const engine = engineRef.current;
    if (!hf.active || !engine) return;
    hf.stage = 'ready';
    setHandsFreeStage('ready');
    await wakeRef.current?.settle();
    void engine.playTone('ready');
    await falarPronto();
    if (!handsFreeRef.current.active) return;
    await new Promise((resolve) => window.setTimeout(resolve, 250));
    let ok = false;
    for (let tentativa = 0; tentativa < 4 && !ok; tentativa++) {
      ok = await engine.ensureMicrophone();
      if (!ok) await new Promise((resolve) => window.setTimeout(resolve, 400));
    }
    if (!ok) {
      showToast('O microfone demorou para liberar. Diga "Everton" de novo.');
      void startWaiting();
      return;
    }
    // começa a transmitir quando você falar e envia sozinho ao parar de falar
    engine.setVoxConfig(true, voxThresholdRef.current);
    hf.readyTimer = window.setTimeout(() => {
      hf.readyTimer = null;
      if (hf.active && hf.stage === 'ready') void startWaiting();
    }, 8000);
  };

  // sem reconhecimento de voz no aparelho: usa o mãos-livres antigo, por volume
  const fallbackToVolume = async (motivo: string) => {
    const hf = handsFreeRef.current;
    const engine = engineRef.current;
    if (!hf.active || !engine) return;
    wakeRef.current?.stop();
    hf.stage = 'fallback';
    setHandsFreeStage('fallback');
    showToast(`${motivo} Usando o mãos-livres por volume.`);
    const ok = await engine.ensureMicrophone();
    if (ok) engine.setVoxConfig(true, voxThresholdRef.current);
  };

  hfCtlRef.current = {startWaiting, onWake: onWakeWord, fallback: fallbackToVolume};

  useEffect(() => {
    const hf = handsFreeRef.current;
    if (!hf.active) return;
    if (isTransmitting && hf.stage === 'ready') {
      hf.stage = 'recording';
      if (hf.readyTimer) {
        window.clearTimeout(hf.readyTimer);
        hf.readyTimer = null;
      }
      setHandsFreeStage('recording');
    } else if (!isTransmitting && hf.stage === 'recording') {
      window.setTimeout(() => {
        if (handsFreeRef.current.active) void hfCtlRef.current.startWaiting();
      }, 600);
    }
  }, [isTransmitting]);

  // ao voltar do segundo plano, retoma a escuta do "Everton"
  useEffect(() => {
    const onVisible = () => {
      const hf = handsFreeRef.current;
      if (document.visibilityState === 'visible' && hf.active && hf.stage === 'waiting') {
        void hfCtlRef.current.startWaiting();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      wakeRef.current?.stop();
    };
  }, []);

  const handleTogglePlayRecord = (rec: TransmissionRecord) => {
    const engine = engineRef.current;
    if (!engine) return;
    if (playingId === rec.id) {
      engine.stopRecordPlayback();
      setPlayingId(null);
      setPlaybackProgress(0);
      return;
    }
    setPlayingId(rec.id);
    setPlaybackProgress(0);
    void engine.playRecord(
      rec,
      playbackSpeed,
      (progress) => setPlaybackProgress(progress),
      () => {
        setPlayingId(null);
        setPlaybackProgress(0);
      }
    );
  };

  const handleReplayLast = () => {
    if (activeHistory.length === 0) return;
    handleTogglePlayRecord(activeHistory[0]);
  };

  const handleSaveCallsign = (newName: string) => {
    setCallsign(newName);
    try {
      localStorage.setItem(STORAGE_CALLSIGN_KEY, newName);
    } catch {
      // ignore
    }
    sendWs({type: 'profile:update', callsign: newName});
  };

  const handleChangeUserStatus = (status: UserStatus) => {
    setUserStatus(status);
    sendWs({type: 'profile:update', status});
  };

  const handleToggleEcho = () => {
    const next = !echoMode;
    setEchoMode(next);
    sendWs({type: 'profile:update', echoMode: next});
    showToast(
      next
        ? 'Teste de Eco ativado: fale para ouvir sua voz retornando pelo servidor.'
        : 'Teste de Eco desativado.'
    );
  };

  const otherPeers = useMemo(() => {
    if (isExclusive && urlChannel) {
      return peers.filter((p) => p.id !== myClientId && p.activeChannelId === urlChannel);
    }
    return peers.filter((p) => p.id !== myClientId);
  }, [peers, myClientId, isExclusive, urlChannel]);

  const statusLabels: Record<UserStatus, string> = {
    available: 'Disponível',
    busy: 'Ocupado',
    dnd: 'Silencioso',
  };

  // Route 1: Separate Admin Panel (/admin or ?admin=1)
  if (adminMode) {
    return (
      <AdminPanel
        onBackToApp={() => {
          navigateAdmin(false);
          void refreshSession();
        }}
      />
    );
  }

  // Loading initial session
  if (authLoading) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#0B0F14] text-sm text-slate-400">
        Carregando Everton Radio...
      </div>
    );
  }

  // Há login salvo, mas o servidor ainda não respondeu: não manda para a tela de login
  if (!account && userToken) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-[#0B0F14] px-6 text-center text-sm text-slate-300">
        <p>Reconectando ao Everton Radio...</p>
        <p className="text-xs text-slate-500">
          O servidor pode levar alguns segundos para acordar.
        </p>
        <button
          type="button"
          onClick={() => {
            saveToken('');
            setUserToken('');
          }}
          className="rounded-lg border border-white/10 bg-[#121821] px-4 py-2 text-xs font-medium text-slate-200 cursor-pointer"
        >
          Entrar com outra conta
        </button>
      </div>
    );
  }

  // Route 2: Account Required Gate (Create Account 4-Day Free Trial / Login)
  if (!account) {
    return (
      <AuthGate
        commercial={commercial}
        deviceId={deviceId}
        deviceLabel={deviceLabel}
        onAuthenticated={(token, acc, comm, devErr, devCode) => {
          saveToken(token);
          setUserToken(token);
          setAccount(acc);
          setCommercial(comm);
          setDeviceLimitError(devErr || null);
          setDeviceErrorCode(devCode || null);
          if (!callsign && acc.name) setCallsign(acc.name);
        }}
        onOpenAdmin={() => navigateAdmin(true)}
      />
    );
  }

  // Route 3: Automatic Expiration / Admin Block / Device Limit / Pending Approval Paywall
  if (!account.access.allowed || deviceLimitError) {
    return (
      <SubscriptionGate
        account={account}
        commercial={commercial}
        deviceId={deviceId}
        deviceLabel={deviceLabel}
        deviceLimitError={deviceLimitError}
        deviceErrorCode={deviceErrorCode}
        onRefreshSession={() => refreshSession()}
        onRemoveDevice={handleRemoveDevice}
        onUpdatePlanQuote={handleUpdatePlanQuote}
        onNotifyPayment={handleNotifyPayment}
        onLogout={() => void handleLogout()}
        onOpenAdmin={() => navigateAdmin(true)}
      />
    );
  }

  const planShortLabel =
    account.access.status === 'active_trial'
      ? `Teste · ${formatRemainingTime(account.access.remainingMs).replace(' restantes', '')}`
      : `Ativo · ${formatRemainingTime(account.access.remainingMs).replace(' restantes', '')}`;

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-[#0B0F14] text-slate-100">
      {/* Top Bar Contract: Brand — Nav Links — Primary Action */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-white/8 bg-[#0E141B] px-4 sm:h-14 sm:px-6">
        <a
          href="/"
          className="flex items-center gap-2 font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 sm:text-xl"
        >
          <img src="/logo-header.png" alt="" className="h-8 w-8 rounded-lg object-cover" />
          <span>Everton Rádio</span>
        </a>

        <nav className="hidden items-center gap-6 text-sm font-medium md:flex">
          <button
            type="button"
            onClick={() => setDesktopView('radio')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              desktopView === 'radio'
                ? 'text-orange-400 underline decoration-orange-500/60 underline-offset-8'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Transceptor
          </button>
          {!isExclusive && (
            <button
              type="button"
              onClick={() => setDesktopView('channels')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                desktopView === 'channels'
                  ? 'text-orange-400 underline decoration-orange-500/60 underline-offset-8'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Canais
            </button>
          )}
          <button
            type="button"
            onClick={() => setDesktopView('background')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              desktopView === 'background'
                ? 'text-orange-400 underline decoration-orange-500/60 underline-offset-8'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Segundo Plano
          </button>
          <button
            type="button"
            onClick={() => setAccountModalOpen(true)}
            className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-300 transition-colors hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Smartphone className="h-3.5 w-3.5 text-orange-400" />
            <span>
              {planShortLabel} · {account.devices.length}/{account.maxDevices}
            </span>
          </button>
          <button
            type="button"
            onClick={() => navigateAdmin(true)}
            className="text-slate-400 transition-colors hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Admin
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAccountModalOpen(true)}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-white/10 bg-[#121821] px-2.5 font-mono text-[11px] text-slate-200 md:hidden cursor-pointer"
          >
            <span>
              {account.devices.length}/{account.maxDevices}
            </span>
          </button>
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={() => void handleActivateBackgroundAll()}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              backgroundReadiness.audioSessionActive
                ? 'border border-emerald-500/30 bg-emerald-500/12 text-emerald-300'
                : 'bg-orange-500 text-slate-950 hover:bg-orange-400'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">
              {backgroundReadiness.audioSessionActive
                ? '2º Plano Ativo'
                : 'Ativar 2º Plano'}
            </span>
            <span className="sm:hidden">
              {backgroundReadiness.audioSessionActive ? 'Ativo' : '2º Plano'}
            </span>
          </button>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="relative flex-1 overflow-hidden pb-14 lg:pb-0">
        {desktopView === 'background' ? (
          <div className="h-full overflow-y-auto px-4 py-6 sm:px-8 sm:py-8">
            <BackgroundControlPanel
              readiness={backgroundReadiness}
              wsConnected={wsConnected}
              onActivateAll={() => void handleActivateBackgroundAll()}
              onToggleWakeLock={() =>
                void engineRef.current?.enableWakeLock(!backgroundReadiness.wakeLockActive)
              }
              onRequestNotifications={() =>
                void engineRef.current?.requestNotifications()
              }
              onRequestMic={() => void engineRef.current?.ensureMicrophone()}
            />
          </div>
        ) : desktopView === 'channels' && !isExclusive ? (
          <div className="h-full overflow-y-auto px-4 py-6 sm:px-8 sm:py-8">
            <ChannelManagerView
              channels={channels}
              activeChannelId={activeChannelId}
              savedPins={savedPins}
              onCreateNew={() => {
                setEditingChannel(null);
                setEditorModalOpen(true);
              }}
              onTuneIn={handleSelectChannel}
              onToast={showToast}
            />
          </div>
        ) : (
          <div className="grid h-full grid-cols-1 lg:grid-cols-[290px_1fr_340px]">
            {/* Left Column: Channels & Online Peers */}
            <aside
              className={`${
                mobileTab === 'channels' ? 'flex' : 'hidden'
              } h-full flex-col overflow-hidden border-r border-white/8 bg-[#0E141B] lg:flex`}
            >
              {!isExclusive && (
                <div className="flex items-center gap-1 border-b border-white/8 p-2 lg:hidden">
                  <button
                    type="button"
                    onClick={() => setMobileChannelSubtab('list')}
                    className={`flex-1 min-h-[36px] rounded-lg text-xs font-semibold cursor-pointer ${
                      mobileChannelSubtab === 'list'
                        ? 'bg-[#1A222E] text-white'
                        : 'text-slate-400'
                    }`}
                  >
                    Sintonizar
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileChannelSubtab('manage')}
                    className={`flex-1 min-h-[36px] rounded-lg text-xs font-semibold cursor-pointer ${
                      mobileChannelSubtab === 'manage'
                        ? 'bg-orange-500 text-slate-950'
                        : 'text-slate-400'
                    }`}
                  >
                    Meus Canais
                  </button>
                </div>
              )}

              {mobileTab === 'channels' && mobileChannelSubtab === 'manage' && !isExclusive ? (
                <div className="flex-1 overflow-y-auto p-4 lg:hidden">
                  <ChannelManagerView
                    channels={channels}
                    activeChannelId={activeChannelId}
                    savedPins={savedPins}
                    onCreateNew={() => {
                      setEditingChannel(null);
                      setEditorModalOpen(true);
                    }}
                    onTuneIn={handleSelectChannel}
                    onToast={showToast}
                  />
                </div>
              ) : (
                <>
                  {/* Operator Profile Card */}
                  <div className="border-b border-white/8 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setCallsignModalOpen(true)}
                        className="group flex min-w-0 items-center gap-2 text-left cursor-pointer"
                      >
                        <span className="font-display truncate text-sm font-semibold text-white group-hover:text-orange-400">
                          {callsign || account.name}
                        </span>
                        <Edit3 className="h-3.5 w-3.5 shrink-0 text-slate-500 group-hover:text-orange-400" />
                      </button>
                      <span className="font-mono text-[11px] text-slate-400 whitespace-nowrap">
                        {peers.length} online
                      </span>
                    </div>

                    <div className="mt-2.5 flex items-center gap-1 rounded-lg border border-white/8 bg-[#0B0F14] p-1">
                      {(['available', 'busy', 'dnd'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => handleChangeUserStatus(st)}
                          className={`flex-1 min-h-[30px] rounded-md px-2 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                            userStatus === st
                              ? st === 'dnd'
                                ? 'bg-red-500/20 text-red-300'
                                : 'bg-[#1A222E] text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {statusLabels[st]}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Channels List */}
                  <div className="flex-1 overflow-y-auto">
                    <div className="flex items-center justify-between px-4 pb-2 pt-4">
                      <h2 className="font-display text-xs font-semibold tracking-wide text-slate-400">
                        {isExclusive ? 'Seu Canal Contratado' : 'Canais de Voz'}
                      </h2>
                      {!isExclusive && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setDesktopView('channels')}
                            className="hidden lg:inline-flex min-h-[30px] items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-400 hover:bg-white/5 hover:text-white cursor-pointer"
                            title="Gerenciar todos os canais"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingChannel(null);
                              setEditorModalOpen(true);
                            }}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-orange-500/12 px-2.5 text-xs font-semibold text-orange-400 transition-colors hover:bg-orange-500/20 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Criar Canal</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="divide-y divide-white/6">
                      {visibleChannels.map((ch) => {
                        const isActive = ch.id === activeChannelId;
                        const isMonitored = monitoredIds.includes(ch.id);
                        const speaking = Boolean(ch.activeSpeaker);

                        return (
                          <div
                            key={ch.id}
                            className={`flex items-center justify-between gap-2 px-4 py-3 transition-colors ${
                              isActive ? 'bg-[#17202B]' : 'hover:bg-white/[0.02]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleSelectChannel(ch)}
                              className="min-w-0 flex-1 text-left cursor-pointer"
                            >
                              <div className="flex items-center gap-2">
                                <span
                                  className={`truncate text-sm font-semibold ${
                                    ch.suspended
                                      ? 'text-slate-500 line-through'
                                      : isActive
                                      ? 'text-orange-400'
                                      : 'text-slate-100'
                                  }`}
                                >
                                  {ch.name}
                                </span>
                                {ch.hasPin && (
                                  <Lock className="h-3 w-3 shrink-0 text-slate-500" />
                                )}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
                                <span className="font-mono">{ch.frequency}</span>
                                <span aria-hidden="true">·</span>
                                <span>{ch.memberCount} no canal</span>
                                {ch.suspended ? (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-red-400">Suspenso</span>
                                  </>
                                ) : speaking ? (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-medium text-emerald-400">
                                      Ao vivo
                                    </span>
                                  </>
                                ) : null}
                              </div>
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                              {!isExclusive && !ch.isDirect && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const url = new URL(window.location.origin);
                                    url.searchParams.set('canal', ch.id);
                                    url.searchParams.set('exclusivo', '1');
                                    try {
                                      await navigator.clipboard.writeText(url.toString());
                                      showToast(`Link exclusivo de "${ch.name}" copiado!`);
                                    } catch {
                                      showToast(url.toString());
                                    }
                                  }}
                                  title="Copiar link de convite deste canal"
                                  aria-label="Copiar link de convite do canal"
                                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/8 bg-[#121821] text-slate-400 hover:text-orange-400 cursor-pointer"
                                >
                                  <Link2 className="h-3.5 w-3.5" />
                                </button>
                              )}

                              {!isActive && !isExclusive && !ch.hasPin && !ch.suspended && (
                                <button
                                  type="button"
                                  onClick={() => handleToggleMonitor(ch.id)}
                                  title={
                                    isMonitored
                                      ? 'Desativar escuta simultânea'
                                      : 'Escutar este canal em segundo plano'
                                  }
                                  aria-label="Alternar escuta simultânea"
                                  className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                                    isMonitored
                                      ? 'border-orange-500/40 bg-orange-500/15 text-orange-400'
                                      : 'border-white/8 bg-[#121821] text-slate-400 hover:text-slate-200'
                                  }`}
                                >
                                  {isMonitored ? (
                                    <Check className="h-3.5 w-3.5" />
                                  ) : (
                                    <Headphones className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Online Operators */}
                    <div className="border-t border-white/8 px-4 pb-2 pt-4">
                      <div className="flex items-center justify-between">
                        <h2 className="font-display text-xs font-semibold tracking-wide text-slate-400">
                          Operadores Online
                        </h2>
                        <button
                          type="button"
                          onClick={() => setAccountModalOpen(true)}
                          className="inline-flex min-h-[28px] items-center gap-1 rounded-lg bg-orange-500/12 px-2 text-[11px] font-semibold text-orange-400 cursor-pointer"
                        >
                          <Plus className="h-3 w-3" />
                          <span>Adicionar pessoa</span>
                        </button>
                      </div>
                    </div>

                    {otherPeers.length === 0 ? (
                      <p className="px-4 py-3 text-xs leading-relaxed text-slate-500">
                        Ninguém mais conectado agora. Toque em "Adicionar pessoa" para convidar.
                      </p>
                    ) : (
                      <div className="divide-y divide-white/6">
                        {otherPeers.map((peer) => (
                          <div
                            key={peer.id}
                            className="flex items-center justify-between gap-2 px-4 py-2.5"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-slate-200">
                                {peer.callsign}
                              </p>
                              <p className="text-[11px] text-slate-400">
                                {statusLabels[peer.status]}
                                {peer.isTransmitting ? ' · Falando' : ''}
                              </p>
                            </div>
                            {!isExclusive && (
                              <button
                                type="button"
                                onClick={() => {
                                  sendWs({type: 'direct:open', targetPeerId: peer.id});
                                  setMobileTab('radio');
                                }}
                                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/10 bg-[#121821] px-2.5 text-xs font-medium text-slate-200 hover:border-orange-500/40 hover:text-orange-300 cursor-pointer shrink-0"
                              >
                                <MessageSquare className="h-3.5 w-3.5" />
                                <span>Direto</span>
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </aside>

            {/* Center Stage: Dominant PTT Transceiver */}
            <section
              className={`${
                mobileTab === 'radio' ? 'flex' : 'hidden'
              } h-full flex-col overflow-y-auto bg-[#0B0F14] lg:flex`}
            >
              {suspendedBanner || activeChannel?.suspended ? (
                <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-red-500/30 bg-red-500/10 text-red-400">
                    <Lock className="h-7 w-7" />
                  </div>
                  <h2 className="mt-4 font-display text-xl font-bold text-white">
                    Canal Temporariamente Suspenso
                  </h2>
                  <p className="mt-2 max-w-sm text-sm text-slate-400">
                    {suspendedBanner ||
                      'O administrador suspendeu o acesso a este canal.'}
                  </p>
                </div>
              ) : (
                <TransceiverStage
                  channel={activeChannel}
                  myClientId={myClientId}
                  wsConnected={wsConnected}
                  isTransmitting={isTransmitting}
                  pttMode={pttMode}
                  voxThreshold={voxThreshold}
                  dspEnabled={dspEnabled}
                  rogerPreset={rogerPreset}
                  echoMode={echoMode}
                  muted={muted}
                  volume={volume}
                  spectrumBars={spectrumBars}
                  monitoredCount={monitoredIds.length}
                  hasLastRecord={activeHistory.length > 0}
                  audioSessionActive={backgroundReadiness.audioSessionActive}
                  txStartedAt={txStartedAt}
                  busySpeaker={busySpeaker}
                  onChangePttMode={(m) => void handleChangePttMode(m)}
                  onChangeVoxThreshold={(v) => {
                    setVoxThreshold(v);
                    engineRef.current?.setVoxConfig(pttMode === 'vox', v);
                  }}
                  onStartTx={(prio) => void startTx(prio)}
                  onStopTx={stopTx}
                  onToggleMute={() => {
                    const next = !muted;
                    setMuted(next);
                    engineRef.current?.setMuted(next);
                  }}
                  onChangeVolume={(v) => {
                    setVolume(v);
                    if (muted && v > 0) {
                      setMuted(false);
                      engineRef.current?.setMuted(false);
                    }
                    engineRef.current?.setVolume(v);
                  }}
                  onToggleDsp={() => {
                    const next = !dspEnabled;
                    setDspEnabled(next);
                    engineRef.current?.setDspEnabled(next);
                  }}
                  onCycleRoger={() => {
                    const order: RogerBeepPreset[] = ['classic', 'chime', 'silent'];
                    const next = order[(order.indexOf(rogerPreset) + 1) % order.length];
                    setRogerPreset(next);
                    engineRef.current?.setRogerPreset(next);
                  }}
                  onToggleEcho={handleToggleEcho}
                  onReplayLast={handleReplayLast}
                  onSendPriorityAlert={() => {
                    if (!activeChannel) return;
                    sendWs({type: 'alert:ping', channelId: activeChannel.id});
                    void engineRef.current?.playTone('priority-alert');
                    showToast(`Alerta prioritário enviado em ${activeChannel.name}.`);
                  }}
                  onActivateBackground={() => void handleActivateBackgroundAll()}
                />
              )}
            </section>

            {/* Right Column: Channel Audio History */}
            <aside
              className={`${
                mobileTab === 'history' ? 'flex' : 'hidden'
              } h-full flex-col overflow-hidden border-l border-white/8 bg-[#121821] lg:flex`}
            >
              <TransmissionHistoryList
                records={activeHistory}
                playingId={playingId}
                playbackProgress={playbackProgress}
                playbackSpeed={playbackSpeed}
                myClientId={myClientId}
                onTogglePlay={handleTogglePlayRecord}
                onChangeSpeed={setPlaybackSpeed}
              />
            </aside>

            {/* Mobile-only Background Settings Tab */}
            {mobileTab === 'background' && (
              <div className="h-full overflow-y-auto px-4 py-5 lg:hidden">
                <div className="mb-4 flex items-center justify-between rounded-xl border border-white/8 bg-[#121821] px-4 py-3">
                  <div>
                    <p className="text-xs font-semibold text-white">{account.planName}</p>
                    <p className="font-mono text-[11px] text-slate-400">
                      {formatRemainingTime(account.access.remainingMs)} · {account.devices.length}/
                      {account.maxDevices} aparelhos
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigateAdmin(true)}
                    className="rounded-lg border border-white/10 bg-[#1A222E] px-3 py-1.5 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    Admin
                  </button>
                </div>
                <BackgroundControlPanel
                  readiness={backgroundReadiness}
                  wsConnected={wsConnected}
                  onActivateAll={() => void handleActivateBackgroundAll()}
                  onToggleWakeLock={() =>
                    void engineRef.current?.enableWakeLock(
                      !backgroundReadiness.wakeLockActive
                    )
                  }
                  onRequestNotifications={() =>
                    void engineRef.current?.requestNotifications()
                  }
                  onRequestMic={() => void engineRef.current?.ensureMicrophone()}
                />
              </div>
            )}
          </div>
        )}
      </main>

      {/* Mobile Fixed Bottom Navigation Bar (height 56px) */}
      <nav
        aria-label="Navegação principal"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-14 grid-cols-4 border-t border-white/8 bg-[#0E141B]/95 backdrop-blur-md pb-safe lg:hidden"
      >
        {(
          [
            {id: 'radio', label: 'Rádio', icon: Radio},
            {id: 'channels', label: 'Canais', icon: Users},
            {id: 'history', label: 'Histórico', icon: History},
            {id: 'background', label: '2º Plano', icon: ShieldCheck},
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = mobileTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setDesktopView('radio');
                setMobileTab(tab.id);
              }}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                active ? 'text-orange-400' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Offline Status Banner */}
      {!isBrowserOnline && (
        <div className="fixed bottom-16 left-4 z-50 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/15 px-3.5 py-2 text-xs font-medium text-amber-200 backdrop-blur-md lg:bottom-4">
          <WifiOff className="h-4 w-4 text-amber-400" />
          <span>Sem internet — aguardando reconexão automática</span>
        </div>
      )}

      {pttMode === 'vox' && handsFreeStage !== 'off' && (
        <div className="fixed left-1/2 top-16 z-50 -translate-x-1/2 rounded-full border border-white/15 bg-[#1A222E]/95 px-4 py-2 text-xs font-semibold text-slate-100 shadow-xl backdrop-blur-md">
          {handsFreeStage === 'waiting' && (
            <>
              Diga "Everton" para falar
              {handsFreeHeard && (
                <span className="mt-0.5 block text-center text-[10px] font-normal text-slate-400">
                  ouvi: {handsFreeHeard}
                </span>
              )}
            </>
          )}
          {handsFreeStage === 'ready' && 'Pronto! Pode falar'}
          {handsFreeStage === 'recording' && 'Gravando...'}
          {handsFreeStage === 'fallback' && 'Mãos-livres por volume'}
        </div>
      )}

      {/* Non-intrusive Toast Notification */}
      {toastMsg && (
        <div className="fixed right-4 top-16 z-50 flex max-w-sm items-center gap-2.5 rounded-xl border border-white/12 bg-[#1A222E] px-4 py-3 text-xs font-medium text-slate-100 shadow-xl">
          <BellRing className="h-4 w-4 shrink-0 text-orange-400" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Modals */}
      <ChannelEditorModal
        open={editorModalOpen}
        editingChannel={editingChannel}
        onClose={() => {
          setEditorModalOpen(false);
          setEditingChannel(null);
        }}
        onSubmit={handleSaveChannelForm}
      />

      <PinPromptModal
        channelName={pinTarget?.name ?? null}
        errorMsg={pinError}
        onClose={() => {
          setPinTarget(null);
          setPinError(null);
        }}
        onSubmit={(pin) => {
          if (pinTarget) {
            joinChannel(pinTarget.id, pin);
          }
        }}
      />

      <CallsignModal
        open={callsignModalOpen}
        currentCallsign={callsign || account.name}
        onClose={() => setCallsignModalOpen(false)}
        onSave={handleSaveCallsign}
      />

      <AccountModal
        open={accountModalOpen}
        account={account}
        commercial={commercial}
        currentDeviceId={deviceId}
        onClose={() => setAccountModalOpen(false)}
        onRemoveDevice={handleRemoveDevice}
        onUpdatePlanQuote={handleUpdatePlanQuote}
        onNotifyPayment={handleNotifyPayment}
        onLogout={() => void handleLogout()}
      />
    </div>
  );
}
