// Ponte com o servico de segundo plano do Android (so existe dentro do APK).

type RadioServicePlugin = {
  start(options: {title?: string; text?: string; microphone?: boolean}): Promise<{started?: boolean}>;
  stop(): Promise<void>;
  batteryStatus(): Promise<{ignoring: boolean}>;
  requestBatteryExemption(): Promise<void>;
};

function plugin(): RadioServicePlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (
    window as unknown as {
      Capacitor?: {isNativePlatform?: () => boolean; Plugins?: Record<string, unknown>};
    }
  ).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return (cap.Plugins?.RadioService as RadioServicePlugin | undefined) || null;
}

/** Liga (ou atualiza) o servico que mantem o radio vivo com a tela apagada. */
export async function iniciarSegundoPlano(opcoes: {
  text?: string;
  microphone?: boolean;
}): Promise<boolean> {
  const p = plugin();
  if (!p) return false;
  try {
    const r = await p.start({
      title: 'Everton Rádio',
      text: opcoes.text || 'Rádio ativo em segundo plano',
      microphone: Boolean(opcoes.microphone),
    });
    return Boolean(r?.started);
  } catch {
    return false;
  }
}

export async function pararSegundoPlano(): Promise<void> {
  const p = plugin();
  if (!p) return;
  try {
    await p.stop();
  } catch {
    // ignore
  }
}

/** Pede ao Android, uma unica vez, para nao economizar bateria deste app. */
export async function pedirBateriaUmaVez(): Promise<void> {
  const p = plugin();
  if (!p) return;
  try {
    const chave = 'everton_radio_bateria_pedida';
    if (localStorage.getItem(chave)) return;
    localStorage.setItem(chave, '1');
    const estado = await p.batteryStatus();
    if (!estado.ignoring) await p.requestBatteryExemption();
  } catch {
    // ignore
  }
}
