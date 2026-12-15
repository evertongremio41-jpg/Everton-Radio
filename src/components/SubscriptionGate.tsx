import React, {useMemo, useState} from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock,
  Home,
  Lock,
  LogOut,
  MessageCircle,
  Minus,
  Plus,
  RefreshCw,
  Send,
  Shield,
  Smartphone,
  Trash2,
} from 'lucide-react';
import type {CommercialConfig, PlanTier, PublicAccount} from '../types/radio';
import {calculatePlanQuote, formatBRL} from '../utils/pricing';
import {PixQrCard} from './PixQrCard';

interface SubscriptionGateProps {
  account: PublicAccount;
  commercial: CommercialConfig;
  deviceId: string;
  deviceLabel: string;
  deviceLimitError: string | null;
  deviceErrorCode?: string | null;
  onRefreshSession: () => Promise<void>;
  onRemoveDevice: (targetDeviceId: string) => Promise<void>;
  onUpdatePlanQuote: (devices: number, tier: PlanTier) => Promise<void>;
  onNotifyPayment: (devices: number, tier: PlanTier, payerNote: string) => Promise<boolean>;
  onLogout: () => void;
  onOpenAdmin: () => void;
}

export const SubscriptionGate: React.FC<SubscriptionGateProps> = ({
  account,
  commercial,
  deviceLabel,
  deviceLimitError,
  deviceErrorCode,
  onRefreshSession,
  onRemoveDevice,
  onUpdatePlanQuote,
  onNotifyPayment,
  onLogout,
  onOpenAdmin,
}) => {
  const [checking, setChecking] = useState(false);
  const [submittingPay, setSubmittingPay] = useState(false);
  const [payerNote, setPayerNote] = useState('');
  const [selectedDevices, setSelectedDevices] = useState<number>(
    Math.max(2, account.maxDevices || 2)
  );
  const [selectedTier, setSelectedTier] = useState<PlanTier>(account.planTier || 'family');

  const isDevicePending =
    Boolean(deviceLimitError) && deviceErrorCode === 'DEVICE_PENDING' && account.access.allowed;
  const isDeviceLimitOnly =
    Boolean(deviceLimitError) && !isDevicePending && account.access.allowed;

  const quote = useMemo(
    () => calculatePlanQuote(selectedDevices, selectedTier, commercial),
    [selectedDevices, selectedTier, commercial]
  );

  const syncQuote = (nextDevices: number, nextTier: PlanTier) => {
    const clamped = Math.max(2, Math.min(100, Math.round(nextDevices) || 2));
    const enforcedTier: PlanTier =
      clamped > (commercial.familyMaxDevices || 5) ? 'enterprise' : nextTier;
    setSelectedDevices(clamped);
    setSelectedTier(enforcedTier);
    void onUpdatePlanQuote(clamped, enforcedTier);
  };

  const handleConfirmPixPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingPay(true);
    await onNotifyPayment(quote.devices, quote.tier, payerNote);
    setSubmittingPay(false);
  };

  const statusHeadline = isDevicePending
    ? 'Familiar / Aparelho Aguardando Aprovação'
    : isDeviceLimitOnly
    ? `Limite de ${account.maxDevices} aparelhos atingido`
    : account.access.status === 'blocked_admin'
    ? 'Acesso Bloqueado pelo Administrador'
    : account.access.status === 'expired_subscription'
    ? 'Assinatura Encerrada'
    : 'Teste Grátis de 4 Dias Encerrado';

  const statusBody = isDevicePending
    ? deviceLimitError
    : isDeviceLimitOnly
    ? deviceLimitError
    : account.access.reason ||
      'Escolha a quantidade de aparelhos, faça o PIX e clique em informar pagamento para ativar.';

  const latestPayment = account.latestPayment;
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

  return (
    <div className="flex min-h-[100dvh] flex-col justify-between bg-[#0B0F14] px-4 py-8 text-slate-100">
      <div className="mx-auto flex w-full max-w-3xl items-center justify-between">
        <span className="font-display text-xl font-bold text-white">Everton Radio</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenAdmin}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/10 bg-[#121821] px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
          >
            <Shield className="h-3.5 w-3.5 text-orange-400" />
            <span>Admin</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/10 bg-[#121821] px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sair</span>
          </button>
        </div>
      </div>

      <main className="mx-auto my-6 w-full max-w-2xl rounded-2xl border border-white/10 bg-[#121821] p-6 sm:p-8">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-red-500/30 bg-red-500/10 text-red-400">
          {isDeviceLimitOnly ? (
            <Smartphone className="h-6 w-6" />
          ) : (
            <Lock className="h-6 w-6" />
          )}
        </div>

        <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-white">
          {statusHeadline}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">{statusBody}</p>

        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span className="font-medium text-slate-200">{account.name}</span>
          <span aria-hidden="true">·</span>
          <span>{account.email}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">
            {account.devices.length}/{account.maxDevices} aparelhos vinculados
          </span>
        </div>

        {isDevicePending ? (
          <div className="mt-6 space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 p-4">
              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-400 animate-pulse" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-amber-200">
                  Aparelho identificado: {deviceLabel}
                </p>
                <p className="mt-1 text-xs text-amber-200/80">
                  Por segurança contra uso acima do contratado, cada familiar ou aparelho extra
                  precisa ser aprovado pelo administrador no painel. Assim que ele clicar em
                  Aprovar, esta tela libera o rádio automaticamente em segundos.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <a
                href={`https://wa.me/${waDigits}?text=${encodeURIComponent(
                  `Olá! Adicionei um novo aparelho (${deviceLabel}) na conta ${account.email} no Everton Radio e aguardo aprovação.`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-1 min-h-[42px] items-center justify-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
              >
                <MessageCircle className="h-4 w-4 shrink-0" />
                <span>Avisar no WhatsApp {formattedWa}</span>
              </a>
              <button
                type="button"
                disabled={checking}
                onClick={async () => {
                  setChecking(true);
                  await onRefreshSession();
                  setChecking(false);
                }}
                className="flex flex-1 min-h-[42px] items-center justify-center gap-2 rounded-xl border border-white/12 bg-[#1A222E] px-4 text-xs font-semibold text-white hover:bg-[#232D3D] disabled:opacity-50 cursor-pointer"
              >
                {checking ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-orange-400" />
                )}
                <span>{checking ? 'Verificando...' : 'Verificar Aprovação Agora'}</span>
              </button>
            </div>
          </div>
        ) : isDeviceLimitOnly ? (
          <div className="mt-6 space-y-3">
            <p className="text-xs font-medium text-slate-300">
              Seu plano atual permite até {account.maxDevices} aparelho(s). Para liberar mais
              familiares/aparelhos, solicite aumento de plano via PIX ao administrador ou substitua
              um aparelho antigo abaixo (o novo aparelho também passará por aprovação):
            </p>
            <div className="divide-y divide-white/8 rounded-xl border border-white/10 bg-[#0B0F14]">
              {account.devices.map((dev) => (
                <div
                  key={dev.deviceId}
                  className="flex items-center justify-between gap-3 p-3.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-white">{dev.label}</p>
                    <p className="font-mono text-[11px] text-slate-400">
                      Visto em {new Date(dev.lastSeenAt).toLocaleString('pt-BR')} ·{' '}
                      {dev.approved ? 'Aprovado' : 'Pendente'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onRemoveDevice(dev.deviceId)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-orange-500 px-3 text-xs font-semibold text-slate-950 hover:bg-orange-400 cursor-pointer shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Substituir</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            {/* Pending / Rejected Payment Status Banner */}
            {latestPayment?.status === 'pending' && (
              <div className="flex items-start gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 p-4">
                <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-400 animate-pulse" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-amber-200">
                    Pagamento PIX informado · Aguardando confirmação ({formatBRL(latestPayment.amount)})
                  </p>
                  <p className="mt-0.5 text-xs text-amber-200/80">
                    {latestPayment.planName} · Nota: {latestPayment.payerNote}. Assim que o
                    administrador confirmar o recebimento, esta tela libera automaticamente em
                    segundos (+{subDays} dias).
                  </p>
                </div>
              </div>
            )}

            {latestPayment?.status === 'rejected' && (
              <div className="flex items-start gap-3 rounded-xl border border-red-500/35 bg-red-500/10 p-4">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-red-200">
                    Pagamento anterior não confirmado
                  </p>
                  <p className="mt-0.5 text-xs text-red-200/80">
                    {latestPayment.rejectionReason ||
                      'Verifique o PIX enviado e informe novamente abaixo.'}
                  </p>
                </div>
              </div>
            )}

            {/* Dynamic Plan & Device Calculator */}
            <div className="rounded-xl border border-white/10 bg-[#0B0F14] p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={quote.forcedEnterprise}
                  onClick={() => {
                    const nextDev = Math.min(selectedDevices, commercial.familyMaxDevices || 5);
                    syncQuote(nextDev, 'family');
                  }}
                  className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    quote.tier === 'family'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'border border-white/10 bg-[#121821] text-slate-300'
                  }`}
                >
                  <Home className="h-4 w-4" />
                  <span>Plano Familiar (até 5)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextDev = Math.max(selectedDevices, 6);
                    syncQuote(nextDev, 'enterprise');
                  }}
                  className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    quote.tier === 'enterprise'
                      ? 'bg-orange-500 text-slate-950'
                      : 'border border-white/10 bg-[#121821] text-slate-300'
                  }`}
                >
                  <Building2 className="h-4 w-4" />
                  <span>Plano Empresa (6+)</span>
                </button>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <label
                    htmlFor="checkout-devices"
                    className="block text-sm font-semibold text-white"
                  >
                    1. Escolha a quantidade de aparelhos
                  </label>
                  <p className="text-xs text-slate-400">
                    {quote.forcedEnterprise
                      ? 'Acima de 5 aparelhos, o sistema aplica automaticamente o Plano Empresa.'
                      : quote.tier === 'family'
                      ? 'Familiar cobre de 2 até 5 aparelhos (anti-burla ativo).'
                      : 'Plano empresarial com cobrança por aparelho.'}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => syncQuote(selectedDevices - 1, selectedTier)}
                    disabled={selectedDevices <= 2}
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#121821] text-white hover:bg-[#1A222E] disabled:opacity-40 cursor-pointer"
                    aria-label="Diminuir aparelhos"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <input
                    id="checkout-devices"
                    type="number"
                    min={2}
                    max={100}
                    value={selectedDevices}
                    onChange={(e) => syncQuote(Number(e.target.value), selectedTier)}
                    className="h-10 w-16 rounded-xl border border-white/10 bg-[#121821] text-center font-mono text-base font-bold text-white focus:border-orange-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => syncQuote(selectedDevices + 1, selectedTier)}
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#121821] text-white hover:bg-[#1A222E] cursor-pointer"
                    aria-label="Aumentar aparelhos"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[2, 3, 5, 6, 10, 20].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => syncQuote(preset, preset > 5 ? 'enterprise' : 'family')}
                    className={`min-h-[32px] rounded-lg px-2.5 font-mono text-xs font-semibold cursor-pointer ${
                      selectedDevices === preset
                        ? 'bg-orange-500 text-slate-950'
                        : 'border border-white/10 bg-[#121821] text-slate-300 hover:text-white'
                    }`}
                  >
                    {preset} ap. {preset <= 5 ? '(Fam)' : '(Emp)'}
                  </button>
                ))}
              </div>

              <div className="flex items-baseline justify-between border-t border-white/8 pt-4">
                <div>
                  <p className="text-xs text-slate-400">
                    {quote.planName} · Liberação de {subDays} dias
                  </p>
                  <p className="font-mono text-[11px] text-slate-500">
                    Média de {formatBRL(quote.unitAverage)}/mês por aparelho
                  </p>
                </div>
                <div className="text-right">
                  <span className="font-display text-2xl font-bold text-orange-400">
                    {formatBRL(quote.monthlyPrice)}
                  </span>
                  <span className="text-xs text-slate-400">/mês</span>
                </div>
              </div>
            </div>

            {/* 2. Live QR Code PIX */}
            <PixQrCard
              pixKey={commercial.pixKey}
              amount={quote.monthlyPrice}
              planLabel={`2. Pague via PIX · ${quote.planName}`}
              merchantName={commercial.merchantName}
              merchantCity={commercial.merchantCity}
              txid={`EVR${account.id.replace(/[^a-zA-Z0-9]/g, '').slice(-10).toUpperCase()}`}
            />

            {/* 3. Confirm Payment Submission to Admin Queue */}
            <form
              onSubmit={handleConfirmPixPaid}
              className="rounded-xl border border-emerald-500/25 bg-[#0B0F14] p-4 space-y-3"
            >
              <div>
                <p className="text-xs font-semibold text-emerald-300">
                  3. Ativação após o pagamento PIX
                </p>
                <p className="mt-0.5 text-xs text-slate-400">
                  Depois de pagar o QR Code acima, informe o nome do pagador ou código do banco e
                  clique abaixo para liberar sua assinatura de {subDays} dias:
                </p>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  maxLength={140}
                  value={payerNote}
                  onChange={(e) => setPayerNote(e.target.value)}
                  placeholder="Nome no PIX / Banco (ex.: João Silva - Nubank)"
                  className="flex-1 min-h-[42px] rounded-xl border border-white/10 bg-[#121821] px-3.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={submittingPay}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>
                    {submittingPay
                      ? 'Enviando...'
                      : latestPayment?.status === 'pending'
                      ? 'Atualizar Aviso de PIX'
                      : 'Já Paguei · Solicitar Ativação'}
                  </span>
                </button>
              </div>
            </form>

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-1 min-h-[42px] items-center justify-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
              >
                <MessageCircle className="h-4 w-4 shrink-0" />
                <span>Enviar Comprovante · WhatsApp {formattedWa}</span>
              </a>

              <button
                type="button"
                disabled={checking}
                onClick={async () => {
                  setChecking(true);
                  await onRefreshSession();
                  setChecking(false);
                }}
                className="flex flex-1 min-h-[42px] items-center justify-center gap-2 rounded-xl border border-white/12 bg-[#1A222E] px-4 text-xs font-semibold text-white hover:bg-[#232D3D] disabled:opacity-50 cursor-pointer"
              >
                {checking ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-orange-400" />
                )}
                <span>{checking ? 'Verificando...' : 'Verificar Ativação Agora'}</span>
              </button>
            </div>
          </div>
        )}
      </main>

      <footer className="mx-auto w-full max-w-3xl text-center text-xs text-slate-500">
        Everton Radio · Plano Familiar até 5 aparelhos · Acima de 5 aparelhos Plano Empresa
      </footer>
    </div>
  );
};
