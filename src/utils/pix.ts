function emvField(id: string, value: string): string {
  const len = value.length.toString().padStart(2, '0');
  return `${id}${len}${value}`;
}

function sanitizeAscii(input: string, maxLen: number): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 .\-/]/g, '')
    .trim()
    .toUpperCase()
    .slice(0, maxLen);
}

function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export interface PixPayloadParams {
  pixKey: string;
  amount: number;
  merchantName?: string;
  merchantCity?: string;
  txid?: string;
}

/**
 * Generates a valid Brazilian Central Bank BR Code (EMV QRCPS-MPM) PIX payload
 * with dynamic amount and CRC-16/CCITT-FALSE checksum.
 */
export function buildPixBrCode({
  pixKey,
  amount,
  merchantName = 'EVERTON RADIO',
  merchantCity = 'BRASIL',
  txid = 'EVERTONRADIO',
}: PixPayloadParams): string {
  const cleanKey = pixKey.trim();
  if (!cleanKey) return '';

  const cleanName = sanitizeAscii(merchantName, 25) || 'EVERTON RADIO';
  const cleanCity = sanitizeAscii(merchantCity, 15) || 'BRASIL';
  const cleanTxId =
    txid
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(0, 25) || 'EVERTONRADIO';

  const merchantAccountInfo =
    emvField('00', 'br.gov.bcb.pix') + emvField('01', cleanKey);

  const additionalData = emvField('05', cleanTxId);

  const amountStr = amount > 0 ? amount.toFixed(2) : '';

  const parts = [
    emvField('00', '01'),
    emvField('26', merchantAccountInfo),
    emvField('52', '0000'),
    emvField('53', '986'),
    ...(amountStr ? [emvField('54', amountStr)] : []),
    emvField('58', 'BR'),
    emvField('59', cleanName),
    emvField('60', cleanCity),
    emvField('62', additionalData),
    '6304',
  ];

  const rawWithoutCrc = parts.join('');
  return rawWithoutCrc + crc16Ccitt(rawWithoutCrc);
}
