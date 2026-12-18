const recentes = new Map<string, number>();

/** Avisa o administrador no Telegram. O token fica so no servidor (variaveis de ambiente). */
export function notifyAdmin(texto: string, chaveUnica?: string, janelaMs = 60 * 60 * 1000) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chat = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chat) return;
  if (chaveUnica) {
    const ultimo = recentes.get(chaveUnica) || 0;
    if (Date.now() - ultimo < janelaMs) return;
    recentes.set(chaveUnica, Date.now());
  }
  fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({chat_id: chat, text: texto}),
  }).catch(() => {});
}
