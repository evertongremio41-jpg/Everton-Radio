// Reconhece a palavra "Everton" para o modo maos-livres.
// No APK usa os plugins nativos de voz do Android; no navegador usa os recursos do Chrome.

type NativeSpeech = {
  available(): Promise<{available: boolean}>;
  requestPermissions(): Promise<{speechRecognition?: string}>;
  start(options: {
    language?: string;
    maxResults?: number;
    partialResults?: boolean;
    popup?: boolean;
  }): Promise<unknown>;
  stop(): Promise<void>;
  isListening?(): Promise<{listening: boolean}>;
  addListener(
    eventName: string,
    listener: (data: {matches?: string[]; status?: string}) => void
  ): Promise<{remove: () => Promise<void>}>;
};

type NativeTts = {
  speak(options: {
    text: string;
    lang?: string;
    rate?: number;
    pitch?: number;
    volume?: number;
  }): Promise<void>;
};

type WebRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  abort(): void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((ev: {error?: string}) => void) | null;
  onresult:
    | ((ev: {
        resultIndex: number;
        results: ArrayLike<ArrayLike<{transcript: string}>>;
      }) => void)
    | null;
};

type WebRecognitionCtor = new () => WebRecognition;

function capacitorPlugin<T>(nome: string): T | null {
  if (typeof window === 'undefined') return null;
  const cap = (
    window as unknown as {
      Capacitor?: {isNativePlatform?: () => boolean; Plugins?: Record<string, unknown>};
    }
  ).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return (cap.Plugins?.[nome] as T | undefined) || null;
}

function nativeSpeech(): NativeSpeech | null {
  return capacitorPlugin<NativeSpeech>('SpeechRecognition');
}

function nativeTts(): NativeTts | null {
  return capacitorPlugin<NativeTts>('TextToSpeech');
}

function webCtor(): WebRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: WebRecognitionCtor;
    webkitSpeechRecognition?: WebRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

// "Everton" e as formas que o reconhecimento costuma escrever
const PADRAO_EVERTON = /\b(?:h?everton|evertom|evertao|everto|eberton|ivertom)\b/;

export function contemEverton(textos: string[]): boolean {
  return textos.some((t) => PADRAO_EVERTON.test(normalizar(t)));
}

function falarNoNavegador(texto: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        resolve();
        return;
      }
      const fala = new SpeechSynthesisUtterance(texto);
      fala.lang = 'pt-BR';
      fala.rate = 1.05;
      fala.onend = () => resolve();
      fala.onerror = () => resolve();
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(fala);
      window.setTimeout(resolve, 2500);
    } catch {
      resolve();
    }
  });
}

/** Fala "Pronto para gravar". No APK usa a voz nativa do Android. Nunca trava. */
export async function falarPronto(texto = 'Pronto para gravar'): Promise<void> {
  const tts = nativeTts();
  if (tts) {
    try {
      await Promise.race([
        tts.speak({text: texto, lang: 'pt-BR', rate: 1.0, pitch: 1.0, volume: 1.0}),
        new Promise<void>((resolve) => window.setTimeout(resolve, 4000)),
      ]);
      return;
    } catch {
      // tenta o outro jeito
    }
  }
  await falarNoNavegador(texto);
}

export class WakeWordListener {
  private active = false;
  private backend: 'native' | 'web' | null = null;
  private onWake: (() => void) | null = null;
  private onFail: ((motivo: string) => void) | null = null;
  private onHeard: ((texto: string) => void) | null = null;
  private recWeb: WebRecognition | null = null;
  private nativeHandles: Array<{remove: () => Promise<void>}> = [];
  private restartTimer: number | null = null;
  private watchdog: number | null = null;
  private falhasSeguidas = 0;
  private ultimaParada: Promise<void> = Promise.resolve();

  /** Comeca a ouvir. Devolve 'ok' ou o motivo de nao ter conseguido. */
  async start(opcoes: {
    onWake: () => void;
    onFail: (motivo: string) => void;
    onHeard?: (texto: string) => void;
  }): Promise<string> {
    this.stop();
    await this.settle();
    this.onWake = opcoes.onWake;
    this.onFail = opcoes.onFail;
    this.onHeard = opcoes.onHeard || null;
    this.falhasSeguidas = 0;

    const nativo = nativeSpeech();
    if (nativo) {
      try {
        const disp = await nativo.available();
        if (!disp.available) {
          return 'O reconhecimento de voz não está disponível neste aparelho.';
        }
        const perm = await nativo.requestPermissions();
        if (perm.speechRecognition && perm.speechRecognition !== 'granted') {
          return 'A permissão de voz foi negada.';
        }
        this.backend = 'native';
        this.active = true;
        this.nativeHandles = [
          await nativo.addListener('partialResults', (d) => this.verificar(d.matches || [])),
          await nativo.addListener('listeningState', (d) => {
            if (d.status === 'started') this.falhasSeguidas = 0;
            if (d.status === 'stopped') this.agendarReinicio();
          }),
        ];
      } catch {
        this.stop();
        return 'Não consegui iniciar o reconhecimento de voz neste aparelho.';
      }
      void this.iniciarNativo();
      this.iniciarVigia();
      return 'ok';
    }

    const Ctor = webCtor();
    if (!Ctor) return 'Este navegador não tem reconhecimento de voz.';
    this.backend = 'web';
    this.active = true;
    this.iniciarWeb(Ctor);
    return 'ok';
  }

  /** Espera o reconhecimento de voz soltar o microfone (ate 1,2 s). */
  settle(): Promise<void> {
    return Promise.race([
      this.ultimaParada,
      new Promise<void>((resolve) => window.setTimeout(resolve, 1200)),
    ]);
  }

  stop() {
    this.active = false;
    if (this.restartTimer) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.watchdog) {
      window.clearInterval(this.watchdog);
      this.watchdog = null;
    }
    const rec = this.recWeb;
    this.recWeb = null;
    if (rec) {
      rec.onstart = null;
      rec.onend = null;
      rec.onerror = null;
      rec.onresult = null;
      try {
        rec.abort();
      } catch {
        // ignore
      }
    }
    const handles = this.nativeHandles;
    this.nativeHandles = [];
    handles.forEach((h) => {
      void h.remove().catch(() => {});
    });
    if (this.backend === 'native') {
      const nativo = nativeSpeech();
      if (nativo) this.ultimaParada = nativo.stop().catch(() => {});
    }
    this.backend = null;
  }

  private verificar(textos: string[]) {
    if (!this.active) return;
    if (textos.length > 0 && textos[0]) this.onHeard?.(textos[0]);
    if (contemEverton(textos)) {
      const aviso = this.onWake;
      this.stop();
      aviso?.();
    }
  }

  private falhar(motivo: string) {
    const aviso = this.onFail;
    this.stop();
    aviso?.(motivo);
  }

  // a cada 2,5 s confere se ainda esta ouvindo; se nao, liga de novo
  private iniciarVigia() {
    if (this.watchdog) window.clearInterval(this.watchdog);
    this.watchdog = window.setInterval(async () => {
      if (!this.active || this.backend !== 'native' || this.restartTimer) return;
      const nativo = nativeSpeech();
      if (!nativo?.isListening) return;
      try {
        const r = await nativo.isListening();
        if (!r.listening && this.active && !this.restartTimer) void this.iniciarNativo();
      } catch {
        // ignore
      }
    }, 2500);
  }

  private agendarReinicio() {
    if (!this.active || this.restartTimer) return;
    this.falhasSeguidas += 1;
    if (this.falhasSeguidas > 8) {
      this.falhar('Não consegui manter o reconhecimento de voz ligado.');
      return;
    }
    const espera = Math.min(3000, 120 * 2 ** (this.falhasSeguidas - 1));
    this.restartTimer = window.setTimeout(() => {
      this.restartTimer = null;
      if (!this.active) return;
      if (this.backend === 'native') {
        void this.iniciarNativo();
      } else {
        const Ctor = webCtor();
        if (Ctor) this.iniciarWeb(Ctor);
      }
    }, espera);
  }

  private async iniciarNativo() {
    const nativo = nativeSpeech();
    if (!nativo || !this.active) return;
    try {
      await nativo.start({language: 'pt-BR', maxResults: 3, partialResults: true, popup: false});
    } catch {
      this.agendarReinicio();
    }
  }

  private iniciarWeb(Ctor: WebRecognitionCtor) {
    if (!this.active) return;
    const rec = new Ctor();
    rec.lang = 'pt-BR';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.onstart = () => {
      this.falhasSeguidas = 0;
    };
    rec.onresult = (ev) => {
      const textos: string[] = [];
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        for (let j = 0; j < ev.results[i].length; j++) {
          textos.push(ev.results[i][j].transcript);
        }
      }
      this.verificar(textos);
    };
    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        this.falhar('A permissão de voz foi negada.');
      }
    };
    rec.onend = () => {
      if (this.active) this.agendarReinicio();
    };
    this.recWeb = rec;
    try {
      rec.start();
    } catch {
      this.agendarReinicio();
    }
  }
}
