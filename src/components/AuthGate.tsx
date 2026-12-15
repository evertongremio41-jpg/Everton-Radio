import React, {useMemo, useState} from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Home,
  LogIn,
  Minus,
  Plus,
  Radio,
  Shield,
  Smartphone,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type {CommercialConfig, PlanTier, PublicAccount} from '../types/radio';
import {calculatePlanQuote, formatBRL} from '../utils/pricing';

interface AuthGateProps {
  commercial: CommercialConfig;
  deviceId: string;
  deviceLabel: string;
  onAuthenticated: (
    token: string,
    account: PublicAccount,
    commercial: CommercialConfig,
    deviceLimitError?: string | null,
    deviceErrorCode?: string | null
  ) => void;
  onOpenAdmin: () => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  commercial,
  deviceId,
  deviceLabel,
  onAuthenticated,
  onOpenAdmin,
}) => {
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [requestedDevices, setRequestedDevices] = useState<number>(
    Math.max(2, commercial.minDevices || 2)
  );
  const [requestedTier, setRequestedTier] = useState<PlanTier>('family');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [deviceConflict, setDeviceConflict] = useState<{
    token: string;
    account: PublicAccount;
  } | null>(null);

  const quote = useMemo(
    () => calculatePlanQuote(requestedDevices, requestedTier, commercial),
    [requestedDevices, requestedTier, commercial]
  );

  const updateDeviceCount = (nextVal: number) => {
    const clamped = Math.max(2, Math.min(100, Math.round(nextVal) || 2));
    setRequestedDevices(clamped);
    if (clamped > (commercial.familyMaxDevices || 5)) {
      setRequestedTier('enterprise');
    }
  };

  const handleSelectTier = (tier: PlanTier) => {
    if (tier === 'family') {
      setRequestedTier('family');
      if (requestedDevices > (commercial.familyMaxDevices || 5)) {
        setRequestedDevices(commercial.familyMaxDevices || 5);
      }
    } else {
      setRequestedTier('enterprise');
      if (requestedDevices <= (commercial.familyMaxDevices || 5)) {
        setRequestedDevices(6);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const body =
        mode === 'register'
          ? {
              name,
              email,
              phone,
              password,
              deviceId,
              deviceLabel,
              requestedDevices: quote.devices,
              requestedTier: quote.tier,
            }
          : {email, password, deviceId, deviceLabel};

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body),
      });

      const data = (await res.json()) as {
        error?: string;
        code?: string;
        token?: string;
        account?: PublicAccount;
        commercial?: CommercialConfig;
        deviceLimitError?: string | null;
        deviceErrorCode?: string | null;
      };

      if (res.status === 409 && data.code === 'DEVICE_LIMIT' && data.token && data.account) {
        setDeviceConflict({token: data.token, account: data.account});
        setError(data.error || 'Limite de aparelhos atingido.');
        setLoading(false);
        return;
      }

      if (!res.ok || !data.token || !data.account) {
        setError(data.error || 'Não foi possível concluir o acesso.');
        setLoading(false);
        return;
      }

      onAuthenticated(
        data.token,
        data.account,
        data.commercial || commercial,
        data.deviceLimitError || null,
        data.deviceErrorCode || null
      );
    } catch {
      setError('Falha de conexão com o servidor.');
    } finally {
      setLoading(false);
    }
  };

  const handleReplaceDevice = async (targetDeviceId: string) => {
    if (!deviceConflict) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/devices/remove', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${deviceConflict.token}`,
        },
        body: JSON.stringify({
          targetDeviceId,
          registerDeviceId: deviceId,
          registerDeviceLabel: deviceLabel,
        }),
      });
      const data = (await res.json()) as {
        account?: PublicAccount;
        error?: string;
        deviceLimitError?: string | null;
        deviceErrorCode?: string | null;
      };
      if (!res.ok || !data.account) {
        setError(data.error || 'Não foi possível substituir o aparelho.');
        setLoading(false);
        return;
      }
      onAuthenticated(
        deviceConflict.token,
        data.account,
        commercial,
        data.deviceLimitError || null,
        data.deviceErrorCode || null
      );
    } catch {
      setError('Erro ao desvincular aparelho.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] flex-col justify-between bg-[#0B0F14] px-4 py-8 text-slate-100">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <span className="font-display text-xl font-bold tracking-tight text-white">
          Everton Radio
        </span>
        <button
          type="button"
          onClick={onOpenAdmin}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/10 bg-[#121821] px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-orange-500/40 hover:text-white cursor-pointer"
        >
          <Shield className="h-3.5 w-3.5 text-orange-400" />
          <span>Painel Admin</span>
        </button>
      </div>

      <main className="mx-auto my-8 grid w-full max-w-5xl grid-cols-1 items-stretch gap-8 lg:grid-cols-2">
        {/* Left Value Summary */}
        <div className="flex flex-col justify-center space-y-6">
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl [text-wrap:balance]">
              Comunicação instantânea em segundo plano para família e empresas
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-400 sm:text-base">
              Crie sua conta com <strong className="text-white">4 dias grátis</strong> e escolha a
              quantidade de aparelhos (mínimo <strong className="text-white">2</strong>). Planos{' '}
              <strong className="text-white">Familiares</strong> atendem até 5 pessoas; acima de 5
              aparelhos o sistema aplica automaticamente o plano{' '}
              <strong className="text-white">Empresa</strong>.
            </p>
          </div>

          <div className="divide-y divide-white/8 rounded-2xl border border-white/8 bg-[#121821]">
            <div className="flex items-start gap-3.5 p-4">
              <Home className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Plano Familiar · 2 até 5 aparelhos
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  A partir de {formatBRL(commercial.familyBasePrice || 29.9)}/mês para 2 aparelhos
                  (+{formatBRL(commercial.familyExtraPrice ?? 10)} por aparelho extra até 5).
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 p-4">
              <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-orange-400" />
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Plano Empresa · Acima de 5 aparelhos
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  {formatBRL(commercial.enterprisePerDevicePrice || 16.9)} por aparelho/mês,
                  com validação automática por aparelho e canais exclusivos por equipe.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 p-4">
              <Radio className="mt-0.5 h-5 w-5 shrink-0 text-slate-300" />
              <div>
                <h2 className="text-sm font-semibold text-white">
                  4 dias grátis + bloqueio automático e PIX com QR Code
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Teste completo por 4 dias. Ao vencer, gere o QR Code PIX exato pela quantidade de
                  aparelhos.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-slate-300" />
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Áudio em 2º plano e tela bloqueada
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Funciona minimizado com controles de fone Bluetooth, VOX mãos-livres e histórico.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right Auth Card */}
        <div className="flex flex-col justify-center rounded-2xl border border-white/10 bg-[#121821] p-6 sm:p-8">
          {deviceConflict ? (
            <div className="space-y-4">
              <h2 className="font-display text-xl font-bold text-white">
                Limite de {deviceConflict.account.maxDevices} aparelhos atingido
              </h2>
              <p className="text-sm text-slate-400">
                Sua conta já está conectada em {deviceConflict.account.devices.length} aparelho(s).
                Desconecte um aparelho antigo abaixo para entrar neste dispositivo:
              </p>

              <div className="divide-y divide-white/8 rounded-xl border border-white/10 bg-[#0B0F14]">
                {deviceConflict.account.devices.map((dev) => (
                  <div
                    key={dev.deviceId}
                    className="flex items-center justify-between gap-3 p-3.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-white">{dev.label}</p>
                      <p className="font-mono text-[11px] text-slate-400">
                        Último uso: {new Date(dev.lastSeenAt).toLocaleString('pt-BR')}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void handleReplaceDevice(dev.deviceId)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-orange-400 cursor-pointer shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Substituir</span>
                    </button>
                  </div>
                ))}
              </div>

              {error && <p className="text-xs text-red-400">{error}</p>}

              <button
                type="button"
                onClick={() => {
                  const tokenToClear = deviceConflict.token;
                  setDeviceConflict(null);
                  setError(null);
                  void fetch('/api/auth/logout', {
                    method: 'POST',
                    headers: {Authorization: `Bearer ${tokenToClear}`},
                  }).catch(() => {});
                }}
                className="w-full min-h-[42px] rounded-xl border border-white/10 text-xs font-medium text-slate-300 hover:bg-white/5 cursor-pointer"
              >
                Voltar
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/8 bg-[#0B0F14] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'register'
                      ? 'bg-orange-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Criar Conta (4 Dias Grátis)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'login'
                      ? 'bg-orange-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Já Tenho Conta
                </button>
              </div>

              <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                {mode === 'register' && (
                  <>
                    {/* Tier + Device Count Live Selector */}
                    <div className="rounded-xl border border-white/10 bg-[#0B0F14] p-3.5 space-y-3">
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleSelectTier('family')}
                          disabled={quote.forcedEnterprise}
                          className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                            quote.tier === 'family'
                              ? 'bg-emerald-500 text-slate-950'
                              : 'border border-white/10 bg-[#121821] text-slate-300'
                          }`}
                        >
                          <Home className="h-3.5 w-3.5" />
                          <span>Familiar (até 5)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectTier('enterprise')}
                          className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                            quote.tier === 'enterprise'
                              ? 'bg-orange-500 text-slate-950'
                              : 'border border-white/10 bg-[#121821] text-slate-300'
                          }`}
                        >
                          <Building2 className="h-3.5 w-3.5" />
                          <span>Empresa (6+)</span>
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <label
                            htmlFor="reg-devices"
                            className="block text-xs font-medium text-slate-300"
                          >
                            Quantos aparelhos? (mín. 2)
                          </label>
                          <p className="text-[11px] text-slate-500">
                            {quote.forcedEnterprise
                              ? 'Acima de 5 aparelhos → Plano Empresa automático'
                              : quote.tier === 'family'
                              ? 'Uso familiar limitado a 5 aparelhos'
                              : 'Plano comercial / empresarial'}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => updateDeviceCount(requestedDevices - 1)}
                            disabled={requestedDevices <= 2}
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#121821] text-white hover:bg-[#1A222E] disabled:opacity-40 cursor-pointer"
                            aria-label="Diminuir aparelhos"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <input
                            id="reg-devices"
                            type="number"
                            min={2}
                            max={100}
                            value={requestedDevices}
                            onChange={(e) => updateDeviceCount(Number(e.target.value))}
                            className="h-9 w-14 rounded-lg border border-white/10 bg-[#121821] text-center font-mono text-sm font-bold text-white focus:border-orange-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => updateDeviceCount(requestedDevices + 1)}
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#121821] text-white hover:bg-[#1A222E] cursor-pointer"
                            aria-label="Aumentar aparelhos"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between border-t border-white/8 pt-2.5">
                        <span className="flex items-center gap-1.5 text-xs text-slate-300">
                          <Smartphone className="h-3.5 w-3.5 text-orange-400" />
                          <span>{quote.planName}</span>
                        </span>
                        <div className="text-right">
                          <span className="font-mono text-sm font-bold text-white">
                            {formatBRL(quote.monthlyPrice)}
                          </span>
                          <span className="text-[11px] text-slate-400">/mês após 4d</span>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-400">
                        Teste grátis de 4 dias libera 2 aparelhos. Novos familiares adicionados e
                        planos acima de 2 aparelhos são aprovados pelo administrador.
                      </p>
                    </div>

                    <div>
                      <label htmlFor="auth-name" className="block text-xs font-medium text-slate-300">
                        {quote.tier === 'enterprise'
                          ? 'Nome da empresa ou responsável'
                          : 'Seu nome ou indicativo no rádio'}
                      </label>
                      <input
                        id="auth-name"
                        type="text"
                        required
                        minLength={2}
                        maxLength={32}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={
                          quote.tier === 'enterprise'
                            ? 'Ex.: Transportadora Silva'
                            : 'Ex.: Everton Base, Família'
                        }
                        className="mt-1.5 w-full min-h-[42px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label htmlFor="auth-phone" className="block text-xs font-medium text-slate-300">
                        WhatsApp (para suporte e liberação)
                      </label>
                      <input
                        id="auth-phone"
                        type="tel"
                        maxLength={24}
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="Ex.: 51 99999-9999"
                        className="mt-1.5 w-full min-h-[42px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300">
                    E-mail
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@empresa.com"
                    className="mt-1.5 w-full min-h-[42px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="auth-pass" className="block text-xs font-medium text-slate-300">
                    Senha (mínimo 6 caracteres)
                  </label>
                  <input
                    id="auth-pass"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••"
                    className="mt-1.5 w-full min-h-[42px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
                  />
                </div>

                {error && (
                  <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full min-h-[48px] items-center justify-center gap-2 rounded-xl bg-orange-500 px-5 text-sm font-semibold text-slate-950 transition-colors hover:bg-orange-400 disabled:opacity-50 cursor-pointer"
                >
                  {mode === 'register' ? (
                    <UserPlus className="h-4 w-4" />
                  ) : (
                    <LogIn className="h-4 w-4" />
                  )}
                  <span>
                    {loading
                      ? 'Validando...'
                      : mode === 'register'
                      ? `Testar 4 Dias Grátis (${quote.devices} Aparelhos)`
                      : 'Entrar no Everton Radio'}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            </>
          )}
        </div>
      </main>

      <footer className="mx-auto flex w-full max-w-5xl items-center justify-between text-xs text-slate-500">
        <span>Everton Radio · Push-to-Talk Profissional</span>
        <span className="font-mono">Aparelho: {deviceLabel}</span>
      </footer>
    </div>
  );
};
