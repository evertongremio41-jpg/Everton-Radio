import React, {useMemo, useState} from 'react';
import {
  Building2,
  Clock,
  Home,
  LogOut,
  MessageCircle,
  Minus,
  Plus,
  QrCode,
  Send,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import type {CommercialConfig, PlanTier, PublicAccount} from '../types/radio';
import {calculatePlanQuote, formatBRL} from '../utils/pricing';
import {PixQrCard} from './PixQrCard';

interface AccountModalProps {
  open: boolean;
  account: PublicAccount;
  commercial: CommercialConfig;
  currentDeviceId: string;
  onClose: () => void;
  onRemoveDevice: (targetDeviceId: string) => Promise<void>;
  onUpdatePlanQuote: (devices: number, tier: PlanTier) => Promise<void>;
  onNotifyPayment: (devices: number, tier: PlanTier, payerNote: string) => Promise<boolean>;
  onLogout: () => void;
}

export function formatRemainingTime(ms: number): string {
  if (ms <= 0) return 'Expirado';
  const totalHours = Math.floor(ms / (1000 * 60 * 60));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return `${days}d ${hours}h restantes`;
  const mins = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60));
  return `${hours}h ${mins}m restantes`;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  account,
  commercial,
  currentDeviceId,
  onClose,
  onRemoveDevice,
  onUpdatePlanQuote,
  onNotifyPayment,
  onLogout,
}) => {
  const [showCheckout, setShowCheckout] = useState(false);
  const [devicesInput, setDevicesInput] = useState<number>(Math.max(2, account.maxDevices || 2));
  const [tierInput, setTierInput] = useState<PlanTier>(account.planTier || 'family');
  const [payerNote, setPayerNote] = useState('');
  const [sendingPay, setSendingPay] = useState(false);

  const quote = useMemo(
    () => calculatePlanQuote(devicesInput, tierInput, commercial),
    [devicesInput, tierInput, commercial]
  );

  if (!open) return null;

  const isTrial = account.access.status === 'active_trial';
  const subDays = commercial.subscriptionDays || 30;
  const rawWaDigits = (commercial.whatsappNumber || '5551985803243').replace(/\D/g, '');
  const waDigits =
    rawWaDigits.length === 10 || rawWaDigits.length === 11
      ? `55${rawWaDigits}`
      : rawWaDigits || '5551985803243';
  const localWa = waDigits.startsWith('55') && waDigits.length >= 12 ? waDigits.slice(2) : waDigits;
  const formattedWa =
    localWa.length === 11
      ? `(${localWa.slice(0, 2)}) ${localWa.slice(2, 7)}-${localWa.slice(7)}`
      : localWa.length === 10
      ? `(${localWa.slice(0, 2)}) ${localWa.slice(2, 6)}-${localWa.slice(6)}`
      : waDigits;
  const whatsappUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(
    `Olá! Segue o comprovante do PIX de ${formatBRL(quote.monthlyPrice)} para o ${quote.planName} (${subDays} dias) no Everton Radio. Meu e-mail cadastrado é: ${account.email}`
  )}`;

  const updateQuote = (nextDevices: number, nextTier: PlanTier) => {
    const clamped = Math.max(2, Math.min(100, Math.round(nextDevices) || 2));
    const enforcedTier: PlanTier =
      clamped > (commercial.familyMaxDevices || 5) ? 'enterprise' : 'family';
    setDevicesInput(clamped);
    setTierInput(enforcedTier);
    void onUpdatePlanQuote(clamped, enforcedTier);
  };

  const handleConfirmPix = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingPay(true);
    await onNotifyPayment(quote.devices, quote.tier, payerNote);
    setSendingPay(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#121821] p-6 max-h-[90dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="font-display text-lg font-semibold text-white">
              Minha Conta e Pessoas
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              {account.name} · {account.email}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-white cursor-pointer"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 rounded-xl border border-white/10 bg-[#0B0F14] p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-400">
              {account.planTier === 'enterprise' ? (
                <Building2 className="h-3.5 w-3.5" />
              ) : (
                <Home className="h-3.5 w-3.5 text-emerald-400" />
              )}
              <span>{account.planName}</span>
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-xs text-slate-300">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              {formatRemainingTime(account.access.remainingMs)}
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>
              {account.access.expiresAt
                ? `${isTrial ? 'Teste encerra em: ' : 'Válido até: '}${new Date(
                    account.access.expiresAt
                  ).toLocaleString('pt-BR')}`
                : 'Plano ativo'}
            </span>
            <span className="font-mono font-semibold text-slate-200">
              {formatBRL(account.monthlyPrice)}/mês
            </span>
          </div>

          {account.latestPayment?.status === 'pending' && (
            <div className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
              PIX de {formatBRL(account.latestPayment.amount)} informado — aguardando confirmação
              para ativar +{subDays} dias.
            </div>
          )}
        </div>

        {/* Toggle PIX Payment / Upgrade Simulator */}
        <div className="mt-4">
          <button
            type="button"
            onClick={() => setShowCheckout((v) => !v)}
            className="flex w-full min-h-[40px] items-center justify-center gap-2 rounded-xl border border-orange-500/35 bg-orange-500/10 px-4 text-xs font-semibold text-orange-300 hover:bg-orange-500/20 cursor-pointer"
          >
            <QrCode className="h-4 w-4" />
            <span>
              {showCheckout
                ? 'Ocultar Pagamento PIX'
                : `Assinar / Renovar +${subDays} dias via PIX`}
            </span>
          </button>

          {showCheckout && (
            <div className="mt-3 space-y-3 rounded-xl border border-white/10 bg-[#0B0F14] p-4">
              

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-300">
                  Aparelhos:{' '}
                  <strong className="text-white">{formatBRL(quote.monthlyPrice)}/mês</strong>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateQuote(devicesInput - 1, tierInput)}
                    disabled={devicesInput <= 2}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#121821] text-white disabled:opacity-40 cursor-pointer"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="number"
                    min={2}
                    max={100}
                    value={devicesInput}
                    onChange={(e) => updateQuote(Number(e.target.value), tierInput)}
                    className="h-8 w-14 rounded-lg border border-white/10 bg-[#121821] text-center font-mono text-xs font-bold text-white"
                  />
                  <button
                    type="button"
                    onClick={() => updateQuote(devicesInput + 1, tierInput)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#121821] text-white cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <PixQrCard
                pixKey={commercial.pixKey}
                amount={quote.monthlyPrice}
                planLabel={quote.planName}
                merchantName={commercial.merchantName}
                merchantCity={commercial.merchantCity}
                txid={`EVR${account.id.replace(/[^a-zA-Z0-9]/g, '').slice(-10).toUpperCase()}`}
              />

              <form onSubmit={handleConfirmPix} className="space-y-2 pt-1">
                <input
                  type="text"
                  maxLength={140}
                  value={payerNote}
                  onChange={(e) => setPayerNote(e.target.value)}
                  placeholder="Nome do pagador / banco (opcional)"
                  className="w-full min-h-[38px] rounded-lg border border-white/10 bg-[#121821] px-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sendingPay}
                  className="flex w-full min-h-[38px] items-center justify-center gap-2 rounded-lg bg-emerald-500 px-3 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>
                    {sendingPay
                      ? 'Enviando...'
                      : `Já Paguei · Solicitar Ativação (+${subDays}d)`}
                  </span>
                </button>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex w-full min-h-[38px] items-center justify-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                >
                  <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>Enviar Comprovante · WhatsApp {formattedWa}</span>
                </a>
              </form>
            </div>
          )}
        </div>
        <div className="mt-5 flex items-center justify-between rounded-xl border border-white/10 bg-[#0B0F14] px-4 py-3 text-xs">
          <span className="text-slate-300">Canais criados por você</span>
          <span className="font-mono font-semibold text-white">
            {((account as typeof account & {channelLimit?: number}).channelLimit ?? 0) === 0
              ? 'não incluído no plano'
              : `${(account as typeof account & {channelsUsed?: number}).channelsUsed ?? 0} de ${
                  (account as typeof account & {channelLimit?: number}).channelLimit
                }`}
          </span>
        </div>

        <div className="mt-5 space-y-2.5 rounded-xl border border-white/10 bg-[#0B0F14] p-4">
          <p className="text-xs font-semibold text-white">Como adicionar uma pessoa</p>
          <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-slate-400">
            <li>A pessoa instala o app no celular dela.</li>
            <li>
              Entra com o e-mail{' '}
              <span className="font-mono text-slate-200">{account.email}</span> e a senha da conta.
            </li>
            <li>O aparelho entra sozinho enquanto houver vaga.</li>
          </ol>
          <div className="flex gap-2">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(
                `Instale o Everton Radio em ${window.location.origin} e entre com o e-mail ${account.email} e a senha que combinamos.`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex flex-1 min-h-[38px] items-center justify-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
            >
              <MessageCircle className="h-3.5 w-3.5 shrink-0" />
              <span>Convidar pelo WhatsApp</span>
            </a>
            <button
              type="button"
              onClick={() => void navigator.clipboard?.writeText(account.email)}
              className="min-h-[38px] rounded-lg border border-white/10 bg-[#121821] px-3 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              Copiar e-mail
            </button>
          </div>
        </div>


        <div className="mt-5">
          <div className="flex items-center justify-between">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Smartphone className="h-4 w-4 text-slate-400" />
              <span>
                Pessoas e aparelhos ({account.devices.length}/{account.maxDevices})
              </span>
            </h4>
            <span className="text-[11px] text-slate-500">
              {Math.max(0, account.maxDevices - account.devices.length)} vaga(s) livre(s)
            </span>
          </div>

          <div className="mt-2.5 divide-y divide-white/8 rounded-xl border border-white/10 bg-[#0B0F14]">
            {account.devices.map((dev) => {
              const isCurrent = dev.deviceId === currentDeviceId;
              const dx = dev as typeof dev & {person?: string; online?: boolean};
              return (
                <div
                  key={dev.deviceId}
                  className="flex items-center justify-between gap-3 p-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-xs font-medium text-white">
                        {dx.person || dev.label} {isCurrent ? '(Você)' : ''}
                      </p>
                      <span
                        className={`text-[10px] font-semibold ${
                          dev.approved ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        · {!dev.approved ? 'Pausado pelo administrador' : dx.online ? 'Online' : 'Liberado'}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-slate-500">
                      {dev.label} · {new Date(dev.lastSeenAt).toLocaleString('pt-BR')}
                    </p>
                  </div>
                  {!isCurrent && (
                    <button
                      type="button"
                      onClick={() => void onRemoveDevice(dev.deviceId)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-slate-400 hover:border-red-500/40 hover:text-red-400 cursor-pointer"
                      title="Remover esta pessoa"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-6 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 text-xs font-semibold text-red-300 hover:bg-red-500/20 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span>Sair da Conta</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl bg-[#1A222E] px-5 text-xs font-semibold text-white hover:bg-[#232D3D] cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
