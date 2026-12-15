import React, {useEffect, useMemo, useState} from 'react';
import QRCode from 'qrcode';
import {Check, Copy, QrCode} from 'lucide-react';
import {buildPixBrCode} from '../utils/pix';
import {formatBRL} from '../utils/pricing';

interface PixQrCardProps {
  pixKey: string;
  amount: number;
  planLabel: string;
  merchantName?: string;
  merchantCity?: string;
  txid?: string;
}

export const PixQrCard: React.FC<PixQrCardProps> = ({
  pixKey,
  amount,
  planLabel,
  merchantName,
  merchantCity,
  txid,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);

  const brCode = useMemo(
    () =>
      buildPixBrCode({
        pixKey,
        amount,
        merchantName,
        merchantCity,
        txid,
      }),
    [pixKey, amount, merchantName, merchantCity, txid]
  );

  useEffect(() => {
    let cancelled = false;
    if (!brCode) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(brCode, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0B0F14',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [brCode]);

  if (!pixKey.trim()) return null;

  const copyText = async (text: string, which: 'code' | 'key') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'code') {
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 2200);
      } else {
        setCopiedKey(true);
        window.setTimeout(() => setCopiedKey(false), 2200);
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="rounded-xl border border-white/10 bg-[#121821] p-4">
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <div className="flex shrink-0 flex-col items-center rounded-xl bg-white p-2.5 shadow-md">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR Code PIX no valor de ${formatBRL(amount)}`}
              className="h-36 w-36 rounded-lg object-contain"
            />
          ) : (
            <div className="flex h-36 w-36 items-center justify-center text-slate-400">
              <QrCode className="h-10 w-10" />
            </div>
          )}
          <span className="mt-1.5 font-mono text-[11px] font-bold text-slate-900">
            {formatBRL(amount)}
          </span>
        </div>

        <div className="min-w-0 flex-1 space-y-3 text-center sm:text-left">
          <div>
            <p className="text-xs font-semibold text-emerald-400">
              QR Code PIX atualizado automaticamente
            </p>
            <p className="mt-0.5 text-sm font-bold text-white">{planLabel}</p>
            <p className="mt-0.5 text-xs text-slate-400">
              Escaneie com o aplicativo do seu banco ou copie o código PIX abaixo. O valor de{' '}
              <strong className="text-white">{formatBRL(amount)}</strong> já vai preenchido.
            </p>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => void copyText(brCode, 'code')}
              className="flex w-full min-h-[40px] items-center justify-center gap-2 rounded-lg bg-orange-500 px-3.5 text-xs font-semibold text-slate-950 hover:bg-orange-400 cursor-pointer"
            >
              {copiedCode ? (
                <Check className="h-4 w-4" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              <span>{copiedCode ? 'PIX Copia e Cola copiado!' : 'Copiar PIX Copia e Cola'}</span>
            </button>

            <div className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-[#0B0F14] px-3 py-2">
              <div className="min-w-0 text-left">
                <p className="text-[10px] text-slate-500">Chave aleatória PIX</p>
                <p className="truncate font-mono text-[11px] text-slate-300">{pixKey}</p>
              </div>
              <button
                type="button"
                onClick={() => void copyText(pixKey, 'key')}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-white/10 bg-[#1A222E] px-2.5 text-[11px] font-medium text-slate-200 hover:text-white cursor-pointer shrink-0"
              >
                {copiedKey ? (
                  <Check className="h-3 w-3 text-emerald-400" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedKey ? 'Copiada' : 'Chave'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
