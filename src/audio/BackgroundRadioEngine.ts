import type {RogerBeepPreset, TransmissionRecord} from '../types/radio';

const TARGET_SAMPLE_RATE = 16000;

function int16ToBase64(int16: Int16Array): string {
  const bytes = new Uint8Array(int16.buffer, int16.byteOffset, int16.byteLength);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToInt16(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

function downsampleFloat32(
  input: Float32Array,
  inputRate: number,
  outputRate: number
): Int16Array {
  if (inputRate === outputRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputRate / outputRate;
  const newLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < out.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < input.length; i++) {
      accum += input[i];
      count++;
    }
    const avg = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, avg));
    out[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return out;
}

export function encodeWavBlob(pcmBase64: string, sampleRate: number): Blob {
  const pcm = base64ToInt16(pcmBase64);
  const dataSize = pcm.byteLength;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const outBytes = new Uint8Array(buffer, 44);
  outBytes.set(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength));

  return new Blob([buffer], {type: 'audio/wav'});
}

type LocalNotificationsPlugin = {
  checkPermissions(): Promise<{display: string}>;
  requestPermissions(): Promise<{display: string}>;
  schedule(options: {notifications: Array<Record<string, unknown>>}): Promise<unknown>;
  createChannel?(channel: Record<string, unknown>): Promise<void>;
};

function getNativeNotifications(): LocalNotificationsPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (
    window as unknown as {
      Capacitor?: {isNativePlatform?: () => boolean; Plugins?: Record<string, unknown>};
    }
  ).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return (cap.Plugins?.LocalNotifications as LocalNotificationsPlugin | undefined) || null;
}

function mapNativePermission(value: string): NotificationPermission {
  if (value === 'granted') return 'granted';
  if (value === 'denied') return 'denied';
  return 'default';
}

export interface EngineCallbacks {
  onChunk: (pcmBase64: string, level: number, seq: number) => void;
  onSpectrum: (bars: number[]) => void;
  onVoxTrigger?: (active: boolean) => void;
  onStateChange?: () => void;
  onMediaNextChannel?: () => void;
  onMediaPrevChannel?: () => void;
  onMediaToggleMute?: () => void;
}

export class BackgroundRadioEngine {
  private ctx: AudioContext | null = null;
  private outputGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private keepAliveAudio: HTMLAudioElement | null = null;
  private keepAliveGain: GainNode | null = null;
  private keepAliveOsc: OscillatorNode | null = null;

  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private highPass: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private processor: ScriptProcessorNode | null = null;

  private wakeLock: WakeLockSentinel | null = null;
  private nextPlayTime = 0;
  private seq = 0;
  private isTransmitting = false;
  private voxArmed = false;
  private voxActive = false;
  private voxThreshold = 0.045;
  private voxHangoverTimer: number | null = null;
  private dspEnabled = true;
  private muted = false;
  private volume = 0.92;
  private rogerPreset: RogerBeepPreset = 'classic';

  private playbackSource: AudioBufferSourceNode | null = null;
  private playbackProgressTimer: number | null = null;
  private spectrumTimer: number | null = null;
  private callbacks: EngineCallbacks;

  public audioSessionActive = false;
  public mediaSessionActive = false;
  public wakeLockActive = false;
  public micPermission: 'granted' | 'denied' | 'prompt' | 'unknown' = 'unknown';
  public notificationPermission: NotificationPermission | 'unsupported' =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported';
  private nativeChannelsReady = false;

  constructor(callbacks: EngineCallbacks) {
    this.callbacks = callbacks;
    this.probePermissions();
    void this.probeNativeNotifications();
    this.setupVisibilityListener();
  }

  private async probePermissions() {
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      try {
        const res = await navigator.permissions.query({name: 'microphone' as PermissionName});
        this.micPermission = res.state as 'granted' | 'denied' | 'prompt';
        res.onchange = () => {
          this.micPermission = res.state as 'granted' | 'denied' | 'prompt';
          this.callbacks.onStateChange?.();
        };
        this.callbacks.onStateChange?.();
      } catch {
        this.micPermission = 'unknown';
      }
    }
  }

  private setupVisibilityListener() {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState === 'visible') {
        if (this.ctx && this.ctx.state === 'suspended') {
          try {
            await this.ctx.resume();
          } catch {
            // ignore
          }
        }
        if (this.wakeLockActive && !this.wakeLock) {
          await this.enableWakeLock(true);
        }
      }
    });
  }

  public getTargetSampleRate() {
    return TARGET_SAMPLE_RATE;
  }

  public async ensureAudioContext(): Promise<AudioContext> {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      this.ctx = new AudioCtx({latencyHint: 'interactive'});
      this.outputGain = this.ctx.createGain();
      this.outputGain.gain.value = this.muted ? 0 : this.volume;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.72;

      this.outputGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      this.startSpectrumLoop();
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    return this.ctx;
  }

  private startSpectrumLoop() {
    if (this.spectrumTimer) window.clearInterval(this.spectrumTimer);
    this.spectrumTimer = window.setInterval(() => {
      if (!this.analyser) return;
      const data = new Uint8Array(this.analyser.frequencyBinCount);
      this.analyser.getByteFrequencyData(data);
      const bars: number[] = [];
      const count = 20;
      const step = Math.max(1, Math.floor(data.length / count));
      for (let i = 0; i < count; i++) {
        const val = data[Math.min(data.length - 1, i * step)] / 255;
        bars.push(Number(val.toFixed(3)));
      }
      if (!this.isTransmitting) {
        this.callbacks.onSpectrum(bars);
      }
    }, 65);
  }

  public async activateBackgroundPersistence(channelName: string, frequency: string): Promise<boolean> {
    const ctx = await this.ensureAudioContext();

    // Create silent keep-alive MediaStream routed to an HTMLAudioElement so mobile/desktop OS
    // keeps the audio session & WebSocket alive when screen is locked or minimized.
    if (!this.keepAliveAudio) {
      try {
        const dest = ctx.createMediaStreamDestination();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 1;
        gain.gain.value = 0.0001; // Sub-audible heartbeat keep-alive
        osc.connect(gain);
        gain.connect(dest);
        osc.start();

        const audioEl = document.createElement('audio');
        audioEl.setAttribute('playsinline', 'true');
        audioEl.loop = true;
        audioEl.volume = 0.01;
        audioEl.srcObject = dest.stream;
        await audioEl.play();

        this.keepAliveOsc = osc;
        this.keepAliveGain = gain;
        this.keepAliveAudio = audioEl;
        this.audioSessionActive = true;
      } catch {
        this.audioSessionActive = ctx.state === 'running';
      }
    } else if (this.keepAliveAudio.paused) {
      try {
        await this.keepAliveAudio.play();
        this.audioSessionActive = true;
      } catch {
        // ignore
      }
    } else {
      this.audioSessionActive = true;
    }

    this.updateMediaSession(channelName, frequency, null);
    this.callbacks.onStateChange?.();
    return this.audioSessionActive;
  }

  public updateMediaSession(channelName: string, frequency: string, activeSpeakerName: string | null) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      this.mediaSessionActive = false;
      return;
    }
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: activeSpeakerName ? `${activeSpeakerName} falando...` : `${channelName} · Escuta Ativa`,
        artist: 'Everton Radio · Segundo Plano',
        album: `Frequência ${frequency} MHz`,
        artwork: [
          {src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png'},
          {src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png'},
        ],
      });
      navigator.mediaSession.playbackState = this.muted ? 'paused' : 'playing';

      navigator.mediaSession.setActionHandler('play', () => {
        this.setMuted(false);
        this.callbacks.onMediaToggleMute?.();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        this.setMuted(true);
        this.callbacks.onMediaToggleMute?.();
      });
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        this.callbacks.onMediaNextChannel?.();
      });
      navigator.mediaSession.setActionHandler('previoustrack', () => {
        this.callbacks.onMediaPrevChannel?.();
      });
      this.mediaSessionActive = true;
    } catch {
      this.mediaSessionActive = false;
    }
  }

  public async enableWakeLock(enable: boolean): Promise<boolean> {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
      this.wakeLockActive = false;
      this.callbacks.onStateChange?.();
      return false;
    }
    if (!enable) {
      if (this.wakeLock) {
        try {
          await this.wakeLock.release();
        } catch {
          // ignore
        }
        this.wakeLock = null;
      }
      this.wakeLockActive = false;
      this.callbacks.onStateChange?.();
      return false;
    }

    try {
      this.wakeLock = await navigator.wakeLock.request('screen');
      this.wakeLockActive = true;
      this.wakeLock.addEventListener('release', () => {
        this.wakeLock = null;
        if (document.visibilityState === 'hidden') return;
        this.wakeLockActive = false;
        this.callbacks.onStateChange?.();
      });
      this.callbacks.onStateChange?.();
      return true;
    } catch {
      this.wakeLockActive = false;
      this.callbacks.onStateChange?.();
      return false;
    }
  }

  private async probeNativeNotifications() {
    const ln = getNativeNotifications();
    if (!ln) return;
    try {
      const res = await ln.checkPermissions();
      this.notificationPermission = mapNativePermission(res.display);
      this.callbacks.onStateChange?.();
    } catch {
      // ignore
    }
  }

  private async ensureNativeChannels(ln: LocalNotificationsPlugin) {
    if (this.nativeChannelsReady || !ln.createChannel) return;
    try {
      await ln.createChannel({
        id: 'radio-voz',
        name: 'Chamadas de voz',
        description: 'Aviso quando alguém fala no canal',
        importance: 4,
        visibility: 1,
        vibration: true,
      });
      await ln.createChannel({
        id: 'radio-urgente',
        name: 'Alertas urgentes',
        description: 'Prioridade, alerta e chamada direta',
        importance: 5,
        visibility: 1,
        vibration: true,
      });
      this.nativeChannelsReady = true;
    } catch {
      // ignore
    }
  }

  public async requestNotifications(): Promise<NotificationPermission | 'unsupported'> {
    const ln = getNativeNotifications();
    if (ln) {
      try {
        const res = await ln.requestPermissions();
        this.notificationPermission = mapNativePermission(res.display);
        if (this.notificationPermission === 'granted') await this.ensureNativeChannels(ln);
      } catch {
        this.notificationPermission = 'denied';
      }
      this.callbacks.onStateChange?.();
      return this.notificationPermission;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    if (Notification.permission === 'default') {
      const res = await Notification.requestPermission();
      this.callbacks.onStateChange?.();
      return res;
    }
    return Notification.permission;
  }

  public notifyBackgroundEvent(title: string, body: string, urgent = false) {
    const ln = getNativeNotifications();
    if (ln) {
      if (this.notificationPermission !== 'granted') return;
      if (document.visibilityState === 'visible' && !urgent) return;
      void this.ensureNativeChannels(ln)
        .then(() =>
          ln.schedule({
            notifications: [
              {
                id: Date.now() % 2147483000,
                title,
                body,
                channelId: urgent ? 'radio-urgente' : 'radio-voz',
              },
            ],
          })
        )
        .catch(() => {});
      return;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    if (document.visibilityState === 'visible' && !urgent) return;

    try {
      new Notification(title, {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: urgent ? 'everton-urgent' : 'everton-ptt',
        silent: false,
      });
    } catch {
      // Some mobile browsers require ServiceWorkerRegistration.showNotification
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.ready
          .then((reg) => {
            reg.showNotification(title, {
              body,
              icon: '/pwa-192x192.png',
              tag: urgent ? 'everton-urgent' : 'everton-ptt',
            });
          })
          .catch(() => {});
      }
    }
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.outputGain && this.ctx) {
      this.outputGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = muted ? 'paused' : 'playing';
      } catch {
        // ignore
      }
    }
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.outputGain && this.ctx && !this.muted) {
      this.outputGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public setDspEnabled(enabled: boolean) {
    this.dspEnabled = enabled;
  }

  public setRogerPreset(preset: RogerBeepPreset) {
    this.rogerPreset = preset;
  }

  public setVoxConfig(armed: boolean, threshold: number) {
    this.voxArmed = armed;
    this.voxThreshold = threshold;
    if (!armed && this.voxActive) {
      this.voxActive = false;
      this.callbacks.onVoxTrigger?.(false);
    }
  }

  public async ensureMicrophone(): Promise<boolean> {
    const ctx = await this.ensureAudioContext();
    if (this.micStream && this.processor) {
      return true;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      this.micPermission = 'granted';
      this.micStream = stream;

      const source = ctx.createMediaStreamSource(stream);
      const highPass = ctx.createBiquadFilter();
      highPass.type = 'highpass';
      highPass.frequency.value = 120;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -24;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.15;

      const processor = ctx.createScriptProcessor(4096, 1, 1);
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      source.connect(highPass);
      highPass.connect(compressor);
      compressor.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);

      processor.onaudioprocess = (event) => {
        const input = event.inputBuffer.getChannelData(0);

        // Compute RMS level & pseudo-spectrum for responsive mic meter
        let sumSq = 0;
        for (let i = 0; i < input.length; i++) {
          sumSq += input[i] * input[i];
        }
        const rms = Math.sqrt(sumSq / input.length);
        const normalizedLevel = Math.min(1, rms * 4.5);

        if (this.voxArmed && !this.isTransmitting && normalizedLevel >= this.voxThreshold) {
          if (!this.voxActive) {
            this.voxActive = true;
            this.callbacks.onVoxTrigger?.(true);
          }
        }

        if (this.voxArmed && this.voxActive) {
          if (normalizedLevel >= this.voxThreshold * 0.7) {
            if (this.voxHangoverTimer) {
              window.clearTimeout(this.voxHangoverTimer);
              this.voxHangoverTimer = null;
            }
          } else if (!this.voxHangoverTimer) {
            this.voxHangoverTimer = window.setTimeout(() => {
              this.voxHangoverTimer = null;
              if (this.voxArmed && this.voxActive) {
                this.voxActive = false;
                this.callbacks.onVoxTrigger?.(false);
              }
            }, 950);
          }
        }

        if (!this.isTransmitting) return;

        // Visual spectrum bars from live mic frame
        const bars: number[] = [];
        const stride = Math.floor(input.length / 20);
        for (let b = 0; b < 20; b++) {
          let peak = 0;
          for (let j = 0; j < stride; j++) {
            const v = Math.abs(input[b * stride + j] || 0);
            if (v > peak) peak = v;
          }
          bars.push(Number(Math.min(1, peak * 3.2).toFixed(3)));
        }
        this.callbacks.onSpectrum(bars);

        // Apply simple noise gate if DSP enabled
        const processed = new Float32Array(input.length);
        if (this.dspEnabled && rms < 0.004) {
          processed.fill(0);
        } else {
          processed.set(input);
        }

        const pcm16 = downsampleFloat32(processed, ctx.sampleRate, TARGET_SAMPLE_RATE);
        const base64 = int16ToBase64(pcm16);
        this.seq += 1;
        this.callbacks.onChunk(base64, normalizedLevel, this.seq);
      };

      this.micSource = source;
      this.highPass = highPass;
      this.compressor = compressor;
      this.processor = processor;
      this.callbacks.onStateChange?.();
      return true;
    } catch {
      this.micPermission = 'denied';
      this.callbacks.onStateChange?.();
      return false;
    }
  }

  /** Solta o microfone (para o reconhecimento de voz poder usar). ensureMicrophone() abre de novo. */
  public releaseMicrophone() {
    this.isTransmitting = false;
    if (this.voxHangoverTimer) {
      window.clearTimeout(this.voxHangoverTimer);
      this.voxHangoverTimer = null;
    }
    this.voxActive = false;
    if (this.processor) this.processor.onaudioprocess = null;
    try {
      this.processor?.disconnect();
      this.compressor?.disconnect();
      this.highPass?.disconnect();
      this.micSource?.disconnect();
    } catch {
      // ignore
    }
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.micStream = null;
    this.micSource = null;
    this.highPass = null;
    this.compressor = null;
    this.processor = null;
  }

  public startTransmitCapture() {
    this.seq = 0;
    this.isTransmitting = true;
  }

  public stopTransmitCapture() {
    this.isTransmitting = false;
    this.callbacks.onSpectrum(Array(20).fill(0));
  }

  public playIncomingChunk(pcmBase64: string, sampleRate: number, ducked = false) {
    if (this.muted) return;
    if (!this.ctx || !this.outputGain) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const int16 = base64ToInt16(pcmBase64);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / (int16[i] < 0 ? 0x8000 : 0x7fff);
    }

    const buffer = this.ctx.createBuffer(1, float32.length, sampleRate);
    buffer.copyToChannel(float32, 0);

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;

    const chunkGain = this.ctx.createGain();
    chunkGain.gain.value = ducked ? 0.45 : 1.0;

    source.connect(chunkGain);
    chunkGain.connect(this.outputGain);

    const now = this.ctx.currentTime;
    if (this.nextPlayTime < now || this.nextPlayTime - now > 0.8) {
      this.nextPlayTime = now + 0.04;
    }
    source.start(this.nextPlayTime);
    this.nextPlayTime += buffer.duration;
  }

  public async playTone(
    kind: 'ptt-on' | 'roger' | 'priority-alert' | 'incoming-start' | 'ready'
  ) {
    if (this.muted && kind !== 'priority-alert' && kind !== 'ready') return;
    const ctx = await this.ensureAudioContext();
    if (!this.outputGain) return;

    const now = ctx.currentTime;

    if (kind === 'ready') {
      // aviso de "pronto": duas notas subindo, forte, direto na saida
      [0, 0.16].forEach((offset, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(idx === 0 ? 880 : 1320, now + offset);
        g.gain.setValueAtTime(0.0001, now + offset);
        g.gain.exponentialRampToValueAtTime(0.35, now + offset + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.2);
      });
      return;
    }

    if (kind === 'ptt-on') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.exponentialRampToValueAtTime(980, now + 0.06);
      g.gain.setValueAtTime(0.08, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.connect(g);
      g.connect(this.outputGain);
      osc.start(now);
      osc.stop(now + 0.08);
      return;
    }

    if (kind === 'incoming-start') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(880, now);
      g.gain.setValueAtTime(0.06, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(g);
      g.connect(this.outputGain);
      osc.start(now);
      osc.stop(now + 0.07);
      return;
    }

    if (kind === 'roger') {
      if (this.rogerPreset === 'silent') return;
      if (this.rogerPreset === 'classic') {
        const notes = [1180, 1520];
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + idx * 0.065);
          g.gain.setValueAtTime(0.09, now + idx * 0.065);
          g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.065 + 0.06);
          osc.connect(g);
          g.connect(this.outputGain!);
          osc.start(now + idx * 0.065);
          osc.stop(now + idx * 0.065 + 0.065);
        });
      } else {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(740, now);
        osc.frequency.exponentialRampToValueAtTime(520, now + 0.11);
        g.gain.setValueAtTime(0.07, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc.connect(g);
        g.connect(this.outputGain);
        osc.start(now);
        osc.stop(now + 0.13);
      }
      return;
    }

    if (kind === 'priority-alert') {
      [0, 0.16, 0.32].forEach((offset) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(920, now + offset);
        osc.frequency.linearRampToValueAtTime(1320, now + offset + 0.09);
        g.gain.setValueAtTime(0.11, now + offset);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.13);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.14);
      });
    }
  }

  public async playRecord(
    record: TransmissionRecord,
    speed: number,
    onProgress: (progress: number) => void,
    onEnded: () => void
  ) {
    this.stopRecordPlayback();
    const ctx = await this.ensureAudioContext();
    if (!this.outputGain) return;

    const int16 = base64ToInt16(record.pcmBase64);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / (int16[i] < 0 ? 0x8000 : 0x7fff);
    }

    const buffer = ctx.createBuffer(1, float32.length, record.sampleRate);
    buffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = speed;
    source.connect(this.outputGain);

    const startedAt = ctx.currentTime;
    const totalDuration = buffer.duration / speed;

    this.playbackSource = source;
    this.playbackProgressTimer = window.setInterval(() => {
      if (!this.ctx) return;
      const elapsed = this.ctx.currentTime - startedAt;
      onProgress(Math.min(1, Math.max(0, elapsed / totalDuration)));
    }, 50);

    source.onended = () => {
      this.stopRecordPlayback();
      onEnded();
    };

    source.start();
  }

  public stopRecordPlayback() {
    if (this.playbackProgressTimer) {
      window.clearInterval(this.playbackProgressTimer);
      this.playbackProgressTimer = null;
    }
    if (this.playbackSource) {
      try {
        this.playbackSource.onended = null;
        this.playbackSource.stop();
      } catch {
        // ignore
      }
      this.playbackSource = null;
    }
  }

  public dispose() {
    this.stopRecordPlayback();
    if (this.spectrumTimer) window.clearInterval(this.spectrumTimer);
    if (this.voxHangoverTimer) window.clearTimeout(this.voxHangoverTimer);
    this.processor?.disconnect();
    this.micSource?.disconnect();
    this.highPass?.disconnect();
    this.compressor?.disconnect();
    this.keepAliveOsc?.stop();
    this.keepAliveAudio?.pause();
    this.micStream?.getTracks().forEach((t) => t.stop());
    if (this.wakeLock) {
      this.wakeLock.release().catch(() => {});
    }
  }
}
