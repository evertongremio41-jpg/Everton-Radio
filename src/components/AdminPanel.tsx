import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  ArrowLeft,
  Ban,
  Building2,
  CheckCircle2,
  CreditCard,
  Home,
  KeyRound,
  Link2,
  LogOut,
  RefreshCw,
  Search,
  Shield,
  Smartphone,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import type {
  ChannelFormPayload,
  CommercialConfig,
  PaymentRequest,
  PlanTier,
  PublicAccount,
  RadioChannel,
} from '../types/radio';
import {calculatePlanQuote, formatBRL} from '../utils/pricing';
import {formatRemainingTime} from './AccountModal';
import {ChannelManagerView} from './ChannelManagerView';
import {ChannelEditorModal} from './ChannelModals';

interface AdminPanelProps {
  onBackToApp: () => void;
}

type AdminTab = 'accounts' | 'payments' | 'channels' | 'sales';
type AccountFilter = 'all' | 'trial' | 'active' | 'blocked' | 'family' | 'enterprise';

export const AdminPanel: React.FC<AdminPanelProps> = ({onBackToApp}) => {
  const [adminToken, setAdminToken] = useState<string>('');
  const [needsSetup, setNeedsSetup] = useState(false);
  const [hasEnvPasscode, setHasEnvPasscode] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [tab, setTab] = useState<AdminTab>('accounts');
  const [accounts, setAccounts] = useState<PublicAccount[]>([]);
  const [payments, setPayments] = useState<PaymentRequest[]>([]);
  const [channels, setChannels] = useState<RadioChannel[]>([]);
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
    paymentNote: '',
  });

  const [filter, setFilter] = useState<AccountFilter>('all');
  const [search, setSearch] = useState('');
  const [grantTarget, setGrantTarget] = useState<PublicAccount | null>(null);
  const [grantDays, setGrantDays] = useState(30);
  const [grantDevices, setGrantDevices] = useState(2);
  const [grantTier, setGrantTier] = useState<PlanTier>('family');
  const [confirmDeleteAccId, setConfirmDeleteAccId] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingChannel, setEditingChannel] = useState<RadioChannel | null>(null);
  const [savedPins, setSavedPins] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem('everton_radio_admin_pins');
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3800);
    return () => window.clearTimeout(t);
  }, [toast]);

  const adminHeaders = useCallback(
    (extra?: Record<string, string>): Record<string, string> => {
      const base: Record<string, string> = {'Content-Type': 'application/json', ...extra};
      if (adminToken) base.Authorization = `Bearer ${adminToken}`;
      return base;
    },
    [adminToken]
  );

  const loadOverview = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/overview', {
        headers: adminHeaders(),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        accounts: PublicAccount[];
        channels: RadioChannel[];
        commercial: CommercialConfig;
        payments?: PaymentRequest[];
      };
      setAccounts(data.accounts);
      setChannels(data.channels);
      setCommercial(data.commercial);
      if (Array.isArray(data.payments)) setPayments(data.payments);
    } catch {
      // ignore
    }
  }, [adminHeaders]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/status');
        const data = (await res.json()) as {
          needsSetup: boolean;
          isAuthenticated: boolean;
          hasEnvPasscode: boolean;
          adminEmail: string | null;
        };
        if (!active) return;
        setNeedsSetup(data.needsSetup);
        setHasEnvPasscode(data.hasEnvPasscode);
        setIsAuthenticated(data.isAuthenticated);
        if (data.adminEmail) setEmail(data.adminEmail);
      } catch {
        // ignore
      } finally {
        if (active) setCheckingAuth(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    void loadOverview();
    const timer = window.setInterval(() => {
      void loadOverview();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [isAuthenticated, loadOverview]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/admin/setup' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({email, password}),
      });
      const data = (await res.json()) as {token?: string; error?: string};
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Falha na autenticação administrativa.');
        setSubmitting(false);
        return;
      }
      setAdminToken(data.token);
      setNeedsSetup(false);
      setIsAuthenticated(true);
      setPassword('');
    } catch {
      setAuthError('Erro de rede ao conectar.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogoutAdmin = async () => {
    await fetch('/api/admin/logout', {method: 'POST', headers: adminHeaders()}).catch(() => {});
    setAdminToken('');
    setIsAuthenticated(false);
  };

  const handleToggleBlock = async (acc: PublicAccount) => {
    const nextBlocked = !acc.manuallyBlocked;
    const res = await fetch(`/api/admin/accounts/${acc.id}/block`, {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({blocked: nextBlocked}),
    });
    if (res.ok) {
      showToast(
        nextBlocked
          ? `Conta "${acc.name}" bloqueada imediatamente.`
          : `Conta "${acc.name}" desbloqueada.`
      );
      void loadOverview();
    }
  };

  const handleGrant = async (
    acc: PublicAccount,
    days: number,
    maxDevices: number,
    mode: 'subscription' | 'trial',
    tier?: PlanTier
  ) => {
    const res = await fetch(`/api/admin/accounts/${acc.id}/grant`, {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        days,
        maxDevices,
        mode,
        tier: maxDevices > 5 ? 'enterprise' : tier || acc.planTier || 'family',
      }),
    });
    if (res.ok) {
      showToast(
        mode === 'trial'
          ? `Teste estendido por +${days} dias para "${acc.name}".`
          : `Liberado ${days} dias (${maxDevices} aparelhos) para "${acc.name}".`
      );
      setGrantTarget(null);
      void loadOverview();
    }
  };

  const handleClearDevices = async (acc: PublicAccount) => {
    const res = await fetch(`/api/admin/accounts/${acc.id}/clear-devices`, {
      method: 'POST',
      headers: adminHeaders(),
    });
    if (res.ok) {
      showToast(`Aparelhos de "${acc.name}" desvinculados.`);
      void loadOverview();
    }
  };

  const handleApproveDevice = async (accountId: string, deviceId: string, label: string) => {
    const res = await fetch(`/api/admin/accounts/${accountId}/devices/${deviceId}/approve`, {
      method: 'POST',
      headers: adminHeaders(),
    });
    if (res.ok) {
      showToast(`Aparelho "${label}" aprovado e liberado!`);
      void loadOverview();
    }
  };

  const handleRevokeDevice = async (accountId: string, deviceId: string, label: string) => {
    const res = await fetch(`/api/admin/accounts/${accountId}/devices/${deviceId}/revoke`, {
      method: 'POST',
      headers: adminHeaders(),
    });
    if (res.ok) {
      showToast(`Acesso de "${label}" pausado.`);
      void loadOverview();
    }
  };

  const handleRemoveAccountDevice = async (accountId: string, deviceId: string, label: string) => {
    const res = await fetch(`/api/admin/accounts/${accountId}/devices/${deviceId}`, {
      method: 'DELETE',
      headers: adminHeaders(),
    });
    if (res.ok) {
      showToast(`Aparelho "${label}" removido da conta.`);
      void loadOverview();
    }
  };

  const handleDeleteAccount = async (id: string) => {
    const res = await fetch(`/api/admin/accounts/${id}`, {
      method: 'DELETE',
      headers: adminHeaders(),
    });
    if (res.ok) {
      setConfirmDeleteAccId(null);
      showToast('Conta removida.');
      void loadOverview();
    }
  };

  const handleApprovePayment = async (pay: PaymentRequest) => {
    const res = await fetch(`/api/admin/payments/${pay.id}/approve`, {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({days: commercial.subscriptionDays || 30}),
    });
    if (res.ok) {
      showToast(
        `PIX de "${pay.accountName}" confirmado! Assinatura ativada por +${
          commercial.subscriptionDays || 30
        } dias (${pay.devices} ap.).`
      );
      void loadOverview();
    }
  };

  const handleRejectPayment = async (pay: PaymentRequest) => {
    const res = await fetch(`/api/admin/payments/${pay.id}/reject`, {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({}),
    });
    if (res.ok) {
      showToast(`Aviso de PIX de "${pay.accountName}" recusado.`);
      void loadOverview();
    }
  };

  const handleSaveCommercial = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/commercial', {
      method: 'PUT',
      headers: adminHeaders(),
      body: JSON.stringify(commercial),
    });
    if (res.ok) {
      showToast('Configurações de plano e pagamento salvas.');
      void loadOverview();
    }
  };

  const handleSaveChannel = async (payload: ChannelFormPayload, editingId?: string) => {
    if (editingId) {
      const res = await fetch(`/api/admin/channels/${editingId}`, {
        method: 'PUT',
        headers: adminHeaders(),
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        if (payload.clearPin || payload.pin) {
          setSavedPins((prev) => {
            const next = {...prev};
            if (payload.clearPin) delete next[editingId];
            else if (payload.pin) next[editingId] = payload.pin;
            localStorage.setItem('everton_radio_admin_pins', JSON.stringify(next));
            return next;
          });
        }
        showToast(`Canal "${payload.name}" atualizado.`);
        void loadOverview();
      }
    } else {
      const res = await fetch('/api/admin/channels', {
        method: 'POST',
        headers: adminHeaders(),
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = (await res.json()) as {channel?: RadioChannel};
        if (data.channel && payload.pin) {
          setSavedPins((prev) => {
            const next = {...prev, [data.channel!.id]: payload.pin!};
            localStorage.setItem('everton_radio_admin_pins', JSON.stringify(next));
            return next;
          });
        }
        showToast(`Canal "${payload.name}" criado.`);
        void loadOverview();
      }
    }
  };

  const stats = useMemo(() => {
    const total = accounts.length;
    const trials = accounts.filter((a) => a.access.status === 'active_trial').length;
    const active = accounts.filter((a) => a.access.status === 'active_subscription').length;
    const blocked = accounts.filter((a) => !a.access.allowed).length;
    return {total, trials, active, blocked};
  }, [accounts]);

  const pendingDevicesList = useMemo(() => {
    const list: Array<{account: PublicAccount; device: PublicAccount['devices'][number]}> = [];
    for (const acc of accounts) {
      for (const dev of acc.devices) {
        if (!dev.approved) list.push({account: acc, device: dev});
      }
    }
    return list;
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((a) => {
      if (filter === 'trial' && a.access.status !== 'active_trial') return false;
      if (filter === 'active' && a.access.status !== 'active_subscription') return false;
      if (filter === 'blocked' && a.access.allowed) return false;
      if (filter === 'family' && a.planTier !== 'family') return false;
      if (filter === 'enterprise' && a.planTier !== 'enterprise') return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.phone.toLowerCase().includes(q)
      );
    });
  }, [accounts, filter, search]);

  if (checkingAuth) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#0B0F14] text-sm text-slate-400">
        Verificando acesso administrativo...
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="flex min-h-[100dvh] flex-col justify-between bg-[#0B0F14] px-4 py-8 text-slate-100">
        <div className="mx-auto flex w-full max-w-md items-center justify-between">
          <span className="font-display text-lg font-bold text-white">
            Everton Radio · Admin
          </span>
          <button
            type="button"
            onClick={onBackToApp}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/10 bg-[#121821] px-3 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Voltar ao Rádio</span>
          </button>
        </div>

        <form
          onSubmit={handleAuthSubmit}
          className="mx-auto my-8 w-full max-w-md rounded-2xl border border-white/10 bg-[#121821] p-6 sm:p-8"
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-orange-500/30 bg-orange-500/10 text-orange-400">
            <Shield className="h-5 w-5" />
          </div>

          <h1 className="mt-4 font-display text-2xl font-bold text-white">
            {needsSetup ? 'Configurar Painel Administrativo' : 'Acesso Administrativo'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            {needsSetup
              ? 'Crie seu e-mail e senha mestre para gerenciar clientes, liberar assinaturas e bloquear contas.'
              : hasEnvPasscode
              ? 'Informe o código administrativo configurado no servidor.'
              : 'Entre com suas credenciais administrativas para gerenciar assinaturas e canais.'}
          </p>

          <div className="mt-6 space-y-4">
            {(!hasEnvPasscode || needsSetup) && (
              <div>
                <label htmlFor="adm-email" className="block text-xs font-medium text-slate-300">
                  E-mail do Administrador
                </label>
                <input
                  id="adm-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="seuemail@dominio.com"
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 text-sm text-white focus:border-orange-500 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label htmlFor="adm-pass" className="block text-xs font-medium text-slate-300">
                {needsSetup ? 'Crie sua senha mestre (mínimo 6 caracteres)' : 'Senha Administrativa'}
              </label>
              <input
                id="adm-pass"
                type="password"
                required
                minLength={hasEnvPasscode ? 1 : 6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 text-sm text-white focus:border-orange-500 focus:outline-none"
              />
            </div>

            {authError && (
              <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full min-h-[46px] items-center justify-center gap-2 rounded-xl bg-orange-500 px-5 text-sm font-semibold text-slate-950 hover:bg-orange-400 cursor-pointer"
            >
              <KeyRound className="h-4 w-4" />
              <span>
                {submitting
                  ? 'Entrando...'
                  : needsSetup
                  ? 'Salvar e Entrar no Admin'
                  : 'Entrar no Painel Admin'}
              </span>
            </button>
          </div>
        </form>

        <div />
      </div>
    );
  }

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[#0B0F14] text-slate-100">
      {/* Admin Header */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-white/8 bg-[#0E141B] px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <Shield className="h-5 w-5 text-orange-400 shrink-0" />
          <span className="font-display text-lg font-bold text-white whitespace-nowrap">
            Admin · Everton Radio
          </span>
        </div>

        <nav className="hidden items-center gap-6 text-sm font-medium md:flex">
          {(
            [
              {id: 'accounts', label: 'Contas e Assinaturas'},
              {
                id: 'payments',
                label:
                  payments.filter((p) => p.status === 'pending').length > 0
                    ? `Pagamentos PIX (${payments.filter((p) => p.status === 'pending').length})`
                    : 'Pagamentos PIX',
              },
              {id: 'channels', label: 'Canais e Links'},
              {id: 'sales', label: 'Planos e PIX'},
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`whitespace-nowrap cursor-pointer ${
                tab === item.id
                  ? 'text-orange-400 underline decoration-orange-500/60 underline-offset-8'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onBackToApp}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/10 bg-[#1A222E] px-3 text-xs font-medium text-slate-200 hover:bg-[#232D3D] whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Ir para o Rádio</span>
          </button>
          <button
            type="button"
            onClick={() => void handleLogoutAdmin()}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#121821] text-slate-400 hover:text-white cursor-pointer"
            title="Sair do Admin"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Mobile Tab Switcher */}
      <div className="flex border-b border-white/8 bg-[#0E141B] p-2 gap-1 md:hidden">
        {(
          [
            {id: 'accounts', label: 'Contas'},
            {
              id: 'payments',
              label:
                payments.filter((p) => p.status === 'pending').length > 0
                  ? `PIX (${payments.filter((p) => p.status === 'pending').length})`
                  : 'PIX',
            },
            {id: 'channels', label: 'Canais'},
            {id: 'sales', label: 'Preços'},
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`flex-1 min-h-[36px] rounded-lg text-xs font-semibold cursor-pointer ${
              tab === item.id ? 'bg-orange-500 text-slate-950' : 'text-slate-400'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {tab === 'accounts' && (
          <div className="space-y-6">
            {pendingDevicesList.length > 0 && (
              <div className="rounded-2xl border border-orange-500/35 bg-orange-500/10 p-4 space-y-3">
                <div>
                  <p className="text-sm font-bold text-orange-200">
                    {pendingDevicesList.length} familiar(es)/aparelho(s) aguardando sua aprovação
                  </p>
                  <p className="mt-0.5 text-xs text-orange-200/80">
                    Todo aparelho adicionado além do titular precisa da sua confirmação para
                    entrar no ar.
                  </p>
                </div>
                <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-[#0B0F14]">
                  {pendingDevicesList.map(({account: acc, device: dev}) => (
                    <div
                      key={`${acc.id}-${dev.deviceId}`}
                      className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white">
                          {dev.label}{' '}
                          <span className="font-normal text-slate-400">
                            · Conta: {acc.name} ({acc.email})
                          </span>
                        </p>
                        <p className="font-mono text-[11px] text-slate-400">
                          Vagas da conta: {acc.devices.filter((d) => d.approved).length}/
                          {acc.maxDevices} aprovados · {acc.planName}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void handleApproveDevice(acc.id, dev.deviceId, dev.label)
                          }
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-xs font-semibold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Aprovar Familiar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleRemoveAccountDevice(acc.id, dev.deviceId, dev.label)
                          }
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-red-500/35 bg-red-500/10 px-3 text-xs font-semibold text-red-300 hover:bg-red-500/20 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Recusar</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {payments.some((p) => p.status === 'pending') && (
              <div className="flex flex-col gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-bold text-amber-200">
                    {payments.filter((p) => p.status === 'pending').length} pagamento(s) PIX
                    aguardando sua confirmação
                  </p>
                  <p className="mt-0.5 text-xs text-amber-200/80">
                    Confira o recebimento na sua conta bancária e ative em 1 clique — o aparelho do
                    cliente libera automaticamente.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('payments')}
                  className="min-h-[38px] rounded-xl bg-amber-400 px-4 text-xs font-bold text-slate-950 hover:bg-amber-300 cursor-pointer shrink-0"
                >
                  Ver Pagamentos PIX
                </button>
              </div>
            )}
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h1 className="font-display text-2xl font-bold text-white">
                  Gerenciar Clientes e Assinaturas
                </h1>
                <p className="mt-1 text-sm text-slate-400">
                  Contas expiram automaticamente após 4 dias de teste ou ao final do plano.
                  Libere ou bloqueie qualquer conta em 1 clique.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    const signupUrl = window.location.origin;
                    try {
                      await navigator.clipboard.writeText(signupUrl);
                      setToast(
                        'Link do app copiado! Envie para o cliente criar a conta, testar 4 dias e criar os canais dele.'
                      );
                    } catch {
                      setToast(`Link do app: ${signupUrl}`);
                    }
                  }}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-orange-500/35 bg-orange-500/10 px-4 text-xs font-semibold text-orange-300 hover:bg-orange-500/20 whitespace-nowrap cursor-pointer"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  <span>Copiar Link para Clientes</span>
                </button>
                <button
                  type="button"
                  onClick={() => void loadOverview()}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-white/10 bg-[#121821] px-4 text-xs font-semibold text-slate-200 hover:bg-[#1A222E] whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Atualizar Lista</span>
                </button>
              </div>
            </div>

            {/* 4 KPI Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-white/8 bg-[#121821] p-4">
                <p className="text-xs text-slate-400">Total de Contas</p>
                <p className="mt-1 font-mono text-2xl font-bold text-white">{stats.total}</p>
              </div>
              <div className="rounded-xl border border-white/8 bg-[#121821] p-4">
                <p className="text-xs text-slate-400">Teste 4 Dias</p>
                <p className="mt-1 font-mono text-2xl font-bold text-orange-400">{stats.trials}</p>
              </div>
              <div className="rounded-xl border border-white/8 bg-[#121821] p-4">
                <p className="text-xs text-slate-400">Assinantes Ativos</p>
                <p className="mt-1 font-mono text-2xl font-bold text-emerald-400">
                  {stats.active}
                </p>
              </div>
              <div className="rounded-xl border border-white/8 bg-[#121821] p-4">
                <p className="text-xs text-slate-400">Bloqueadas / Expiradas</p>
                <p className="mt-1 font-mono text-2xl font-bold text-red-400">{stats.blocked}</p>
              </div>
            </div>

            {/* Search & Filter */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por nome, e-mail ou WhatsApp..."
                  className="w-full min-h-[42px] rounded-xl border border-white/10 bg-[#121821] pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1 rounded-xl border border-white/8 bg-[#121821] p-1 overflow-x-auto">
                {(
                  [
                    {id: 'all', label: 'Todas'},
                    {id: 'trial', label: 'Teste 4d'},
                    {id: 'active', label: 'Assinantes'},
                    {id: 'blocked', label: 'Bloqueadas'},
                    {id: 'family', label: 'Familiar'},
                    {id: 'enterprise', label: 'Empresa'},
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilter(f.id)}
                    className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                      filter === f.id
                        ? 'bg-orange-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Accounts List */}
            {filteredAccounts.length === 0 ? (
              <div className="rounded-2xl border border-white/8 bg-[#121821] p-12 text-center">
                <Users className="mx-auto h-8 w-8 text-slate-500" />
                <p className="mt-3 text-sm font-medium text-slate-200">
                  Nenhuma conta encontrada
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Quando clientes criarem conta no aplicativo, eles aparecerão aqui com controle
                  automático de 4 dias grátis e 2 aparelhos.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/8 rounded-2xl border border-white/8 bg-[#121821]">
                {filteredAccounts.map((acc) => {
                  const statusLabel =
                    acc.access.status === 'blocked_admin'
                      ? 'Bloqueado manualmente'
                      : acc.access.status === 'expired_trial'
                      ? 'Teste 4d expirado'
                      : acc.access.status === 'expired_subscription'
                      ? 'Assinatura vencida'
                      : acc.access.status === 'active_subscription'
                      ? `Assinante · ${formatRemainingTime(acc.access.remainingMs)}`
                      : `Teste grátis · ${formatRemainingTime(acc.access.remainingMs)}`;

                  const statusColor = !acc.access.allowed
                    ? 'text-red-400'
                    : acc.access.status === 'active_subscription'
                    ? 'text-emerald-400'
                    : 'text-orange-400';

                  return (
                    <div
                      key={acc.id}
                      className="flex flex-col gap-3 p-4 sm:px-6"
                    >
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-display text-base font-semibold text-white">
                              {acc.name}
                            </h3>
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-semibold ${
                                acc.planTier === 'enterprise'
                                  ? 'text-amber-300'
                                  : 'text-emerald-300'
                              }`}
                            >
                              {acc.planTier === 'enterprise' ? (
                                <Building2 className="h-3.5 w-3.5" />
                              ) : (
                                <Home className="h-3.5 w-3.5" />
                              )}
                              {acc.planTier === 'enterprise' ? 'Empresa' : 'Familiar'}
                            </span>
                            <span className={`text-xs font-semibold ${statusColor}`}>
                              · {statusLabel}
                            </span>
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                            <span>{acc.email}</span>
                            {acc.phone && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">{acc.phone}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-slate-300">
                              {acc.devices.filter((d) => d.approved).length}/{acc.maxDevices}{' '}
                              aprovados ({acc.devices.length} vinculados)
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-orange-300">
                              {formatBRL(acc.monthlyPrice)}/mês
                            </span>
                            {(acc.onlineCount ?? 0) > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-emerald-400">
                                  {acc.onlineCount} online agora
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              void handleGrant(
                                acc,
                                30,
                                Math.max(2, acc.maxDevices),
                                'subscription',
                                acc.planTier
                              )
                            }
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 whitespace-nowrap cursor-pointer"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Liberar +30d ({Math.max(2, acc.maxDevices)} Ap.)</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setGrantTarget(acc);
                              setGrantDays(30);
                              setGrantDevices(Math.max(2, acc.maxDevices));
                              setGrantTier(acc.planTier || 'family');
                            }}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/10 bg-[#1A222E] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#232D3D] whitespace-nowrap cursor-pointer"
                          >
                            <CreditCard className="h-3.5 w-3.5 text-slate-400" />
                            <span>Plano/Dias</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleToggleBlock(acc)}
                            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                              acc.manuallyBlocked
                                ? 'border border-emerald-500/35 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20'
                                : 'border border-red-500/35 bg-red-500/12 text-red-300 hover:bg-red-500/20'
                            }`}
                          >
                            {acc.manuallyBlocked ? (
                              <>
                                <Unlock className="h-3.5 w-3.5" />
                                <span>Desbloquear</span>
                              </>
                            ) : (
                              <>
                                <Ban className="h-3.5 w-3.5" />
                                <span>Bloquear</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleClearDevices(acc)}
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#1A222E] text-slate-400 hover:text-white cursor-pointer"
                            title="Desvincular aparelhos desta conta"
                          >
                            <Smartphone className="h-4 w-4" />
                          </button>

                          {confirmDeleteAccId === acc.id ? (
                            <button
                              type="button"
                              onClick={() => void handleDeleteAccount(acc.id)}
                              className="min-h-[36px] rounded-lg bg-red-600 px-2.5 text-xs font-semibold text-white hover:bg-red-500 cursor-pointer"
                            >
                              Confirmar
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAccId(acc.id)}
                              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#1A222E] text-slate-400 hover:border-red-500/40 hover:text-red-400 cursor-pointer"
                              title="Excluir conta"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {acc.devices.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-2 border-t border-white/6 pt-3">
                          {acc.devices.map((dev, idx) => (
                            <div
                              key={dev.deviceId}
                              className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${
                                dev.approved
                                  ? 'border-white/10 bg-[#0B0F14] text-slate-300'
                                  : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                              }`}
                            >
                              <Smartphone className="h-3 w-3 shrink-0" />
                              <span className="font-medium">
                                #{idx + 1} {dev.label}
                              </span>
                              <span
                                className={
                                  dev.approved ? 'text-emerald-400 font-semibold' : 'text-amber-300 font-semibold'
                                }
                              >
                                · {dev.approved ? (dev.isPrimary ? 'Titular' : 'Aprovado') : 'Pendente'}
                              </span>
                              {!dev.approved ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleApproveDevice(acc.id, dev.deviceId, dev.label)
                                  }
                                  className="rounded bg-emerald-500 px-2 py-0.5 text-[10px] font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                                >
                                  Aprovar
                                </button>
                              ) : !dev.isPrimary ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleRevokeDevice(acc.id, dev.deviceId, dev.label)
                                  }
                                  className="rounded border border-amber-500/30 px-1.5 py-0.5 text-[10px] text-amber-300 hover:bg-amber-500/15 cursor-pointer"
                                  title="Pausar este aparelho"
                                >
                                  Pausar
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() =>
                                  void handleRemoveAccountDevice(acc.id, dev.deviceId, dev.label)
                                }
                                className="text-slate-500 hover:text-red-400 cursor-pointer"
                                title="Remover aparelho"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'payments' && (
          <div className="space-y-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h1 className="font-display text-2xl font-bold text-white">
                  Ativação de Assinaturas após Pagamento PIX
                </h1>
                <p className="mt-1 text-sm text-slate-400">
                  Quando o cliente lê seu QR Code PIX e clica em &ldquo;Já Paguei&rdquo;, o pedido
                  aparece aqui. Confirme o PIX no seu banco e clique em Ativar para liberar{' '}
                  <strong className="text-white">{commercial.subscriptionDays || 30} dias</strong>{' '}
                  automaticamente no aparelho dele.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadOverview()}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-white/10 bg-[#121821] px-4 text-xs font-semibold text-slate-200 hover:bg-[#1A222E] whitespace-nowrap cursor-pointer shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Atualizar</span>
              </button>
            </div>

            {payments.length === 0 ? (
              <div className="rounded-2xl border border-white/8 bg-[#121821] p-12 text-center">
                <CreditCard className="mx-auto h-8 w-8 text-slate-500" />
                <p className="mt-3 text-sm font-medium text-slate-200">
                  Nenhum pagamento PIX informado ainda
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Assim que um cliente pagar o QR Code e informar o pagamento, ele aparecerá aqui
                  para liberação em 1 clique.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/8 rounded-2xl border border-white/8 bg-[#121821]">
                {payments.map((pay) => {
                  const statusText =
                    pay.status === 'pending'
                      ? 'Aguardando confirmação'
                      : pay.status === 'approved'
                      ? 'Confirmado e ativado'
                      : 'Recusado';
                  const statusStyle =
                    pay.status === 'pending'
                      ? 'text-amber-300'
                      : pay.status === 'approved'
                      ? 'text-emerald-400'
                      : 'text-red-400';

                  return (
                    <div
                      key={pay.id}
                      className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-base font-semibold text-white">
                            {pay.accountName}
                          </h3>
                          <span className="font-mono text-sm font-bold text-orange-400">
                            {formatBRL(pay.amount)}
                          </span>
                          <span className={`text-xs font-semibold ${statusStyle}`}>
                            · {statusText}
                          </span>
                        </div>
                        <p className="text-xs text-slate-300">
                          {pay.planName} · {pay.accountEmail}
                          {pay.accountPhone ? ` · ${pay.accountPhone}` : ''}
                        </p>
                        <p className="text-xs text-slate-400">
                          Comprovante/Pagador:{' '}
                          <strong className="text-slate-200">{pay.payerNote}</strong> ·{' '}
                          {new Date(pay.createdAt).toLocaleString('pt-BR')}
                        </p>
                      </div>

                      {pay.status === 'pending' && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleApprovePayment(pay)}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-xs font-semibold text-slate-950 hover:bg-emerald-400 whitespace-nowrap cursor-pointer"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            <span>
                              Confirmar PIX e Ativar (+{commercial.subscriptionDays || 30}d)
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRejectPayment(pay)}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-red-500/35 bg-red-500/10 px-3.5 text-xs font-semibold text-red-300 hover:bg-red-500/20 whitespace-nowrap cursor-pointer"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            <span>Recusar</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'channels' && (
          <ChannelManagerView
            channels={channels}
            activeChannelId="geral"
            savedPins={savedPins}
            isAdmin
            onCreateNew={() => {
              setEditingChannel(null);
              setEditorOpen(true);
            }}
            onEdit={(ch) => {
              setEditingChannel(ch);
              setEditorOpen(true);
            }}
            onToggleSuspend={async (ch) => {
              const res = await fetch(`/api/admin/channels/${ch.id}`, {
                method: 'PUT',
                headers: adminHeaders(),
                body: JSON.stringify({suspended: !ch.suspended}),
              });
              if (res.ok) {
                showToast(
                  ch.suspended ? `Canal "${ch.name}" reativado.` : `Canal "${ch.name}" suspenso.`
                );
                void loadOverview();
              }
            }}
            onDelete={async (id) => {
              const res = await fetch(`/api/admin/channels/${id}`, {
                method: 'DELETE',
                headers: adminHeaders(),
              });
              if (res.ok) {
                showToast('Canal removido.');
                void loadOverview();
              }
            }}
            onTuneIn={() => onBackToApp()}
            onImportChannels={async (items) => {
              const res = await fetch('/api/admin/channels/import', {
                method: 'POST',
                headers: adminHeaders(),
                body: JSON.stringify({channels: items}),
              });
              if (res.ok) {
                const data = (await res.json()) as {importedCount?: number};
                const count = data.importedCount ?? 0;
                showToast(
                  count > 0
                    ? `${count} canais restaurados com sucesso.`
                    : 'Todos os canais do arquivo já existiam.'
                );
                void loadOverview();
              }
            }}
            onToast={showToast}
          />
        )}

        {tab === 'sales' && (
          <form
            onSubmit={handleSaveCommercial}
            className="mx-auto max-w-3xl space-y-6 rounded-2xl border border-white/8 bg-[#121821] p-6"
          >
            <div>
              <h2 className="font-display text-xl font-bold text-white">
                Preços Automáticos (Familiar até 5 · Empresa 6+) e QR Code PIX
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Quando o cliente informa a quantidade de aparelhos, o valor e o QR Code PIX são
                gerados automaticamente. Acima de 5 aparelhos o sistema trava no plano Empresa.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Familiar · Base 2 aparelhos (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={1}
                  value={commercial.familyBasePrice}
                  onChange={(e) =>
                    setCommercial({...commercial, familyBasePrice: Number(e.target.value) || 0})
                  }
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 font-mono text-sm text-white focus:border-orange-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Familiar · Extra 3º ao 5º (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={commercial.familyExtraPrice}
                  onChange={(e) =>
                    setCommercial({...commercial, familyExtraPrice: Number(e.target.value) || 0})
                  }
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 font-mono text-sm text-white focus:border-orange-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Empresa · Por aparelho 6+ (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={1}
                  value={commercial.enterprisePerDevicePrice}
                  onChange={(e) =>
                    setCommercial({
                      ...commercial,
                      enterprisePerDevicePrice: Number(e.target.value) || 0,
                    })
                  }
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 font-mono text-sm text-white focus:border-orange-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Live Pricing Preview Table */}
            <div className="rounded-xl border border-white/8 bg-[#0B0F14] p-4">
              <p className="text-xs font-semibold text-slate-300">
                Simulação automática exibida para o cliente:
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                {[2, 3, 5, 6, 10].map((qty) => {
                  const q = calculatePlanQuote(qty, qty > 5 ? 'enterprise' : 'family', commercial);
                  return (
                    <div
                      key={qty}
                      className="rounded-lg border border-white/8 bg-[#121821] p-2.5 text-center"
                    >
                      <p className="text-[11px] font-semibold text-slate-300">
                        {qty} ap. · {q.tier === 'family' ? 'Familiar' : 'Empresa'}
                      </p>
                      <p className="mt-0.5 font-mono text-xs font-bold text-orange-400">
                        {formatBRL(q.monthlyPrice)}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Chave PIX (QR Code automático)
                </label>
                <input
                  type="text"
                  value={commercial.pixKey}
                  onChange={(e) => setCommercial({...commercial, pixKey: e.target.value})}
                  placeholder="Chave aleatória, CPF, CNPJ ou e-mail"
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 font-mono text-sm text-white focus:border-orange-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  WhatsApp para comprovante (com DDD)
                </label>
                <input
                  type="text"
                  value={commercial.whatsappNumber}
                  onChange={(e) =>
                    setCommercial({...commercial, whatsappNumber: e.target.value})
                  }
                  placeholder="Ex.: 5551985803243"
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 font-mono text-sm text-white focus:border-orange-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Nome do recebedor no PIX (máx. 25 letras)
                </label>
                <input
                  type="text"
                  maxLength={25}
                  value={commercial.merchantName}
                  onChange={(e) => setCommercial({...commercial, merchantName: e.target.value})}
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 text-sm text-white focus:border-orange-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Cidade no PIX (máx. 15 letras)
                </label>
                <input
                  type="text"
                  maxLength={15}
                  value={commercial.merchantCity}
                  onChange={(e) => setCommercial({...commercial, merchantCity: e.target.value})}
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 text-sm text-white focus:border-orange-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Dias liberados ao ativar PIX
                </label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={commercial.subscriptionDays}
                  onChange={(e) =>
                    setCommercial({
                      ...commercial,
                      subscriptionDays: Math.max(1, Math.min(365, Number(e.target.value) || 30)),
                    })
                  }
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 font-mono text-sm text-white focus:border-orange-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Instrução na tela de cobrança
              </label>
              <input
                type="text"
                value={commercial.paymentNote}
                onChange={(e) => setCommercial({...commercial, paymentNote: e.target.value})}
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 text-sm text-white focus:border-orange-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="min-h-[44px] rounded-xl bg-orange-500 px-6 text-sm font-semibold text-slate-950 hover:bg-orange-400 cursor-pointer"
              >
                Salvar Planos e PIX
              </button>
            </div>
          </form>
        )}
      </main>

      {/* Grant Custom Plan Modal */}
      {grantTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#121821] p-6">
            <h3 className="font-display text-lg font-semibold text-white">
              Liberar Acesso · {grantTarget.name}
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              Familiar aceita até 5 aparelhos. Acima de 5 aparelhos muda automaticamente para Empresa.
            </p>

            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300">Duração (dias)</label>
                <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                  {[4, 30, 90, 365].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setGrantDays(d)}
                      className={`min-h-[38px] rounded-lg font-mono text-xs font-semibold cursor-pointer ${
                        grantDays === d
                          ? 'bg-orange-500 text-slate-950'
                          : 'border border-white/10 bg-[#0B0F14] text-slate-300'
                      }`}
                    >
                      {d}d
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={grantDevices > 5}
                  onClick={() => setGrantTier('family')}
                  className={`min-h-[36px] rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-45 ${
                    grantTier === 'family' && grantDevices <= 5
                      ? 'bg-emerald-500 text-slate-950'
                      : 'border border-white/10 bg-[#0B0F14] text-slate-300'
                  }`}
                >
                  Familiar (até 5)
                </button>
                <button
                  type="button"
                  onClick={() => setGrantTier('enterprise')}
                  className={`min-h-[36px] rounded-lg text-xs font-semibold cursor-pointer ${
                    grantTier === 'enterprise' || grantDevices > 5
                      ? 'bg-orange-500 text-slate-950'
                      : 'border border-white/10 bg-[#0B0F14] text-slate-300'
                  }`}
                >
                  Empresa
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Quantidade de aparelhos (mín. 2)
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    type="number"
                    min={2}
                    max={100}
                    value={grantDevices}
                    onChange={(e) => {
                      const val = Math.max(2, Math.min(100, Number(e.target.value) || 2));
                      setGrantDevices(val);
                      if (val > 5) setGrantTier('enterprise');
                    }}
                    className="h-10 w-24 rounded-lg border border-white/10 bg-[#0B0F14] px-3 font-mono text-sm font-bold text-white"
                  />
                  <div className="flex flex-wrap gap-1">
                    {[2, 5, 10, 20].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => {
                          setGrantDevices(n);
                          if (n > 5) setGrantTier('enterprise');
                          else setGrantTier('family');
                        }}
                        className={`h-8 rounded-lg px-2.5 text-xs font-semibold cursor-pointer ${
                          grantDevices === n
                            ? 'bg-emerald-500 text-slate-950'
                            : 'border border-white/10 bg-[#0B0F14] text-slate-300'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setGrantTarget(null)}
                className="min-h-[40px] rounded-xl border border-white/10 px-4 text-xs font-medium text-slate-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleGrant(
                    grantTarget,
                    grantDays,
                    grantDevices,
                    grantDays === 4 ? 'trial' : 'subscription',
                    grantDevices > 5 ? 'enterprise' : grantTier
                  )
                }
                className="min-h-[40px] rounded-xl bg-orange-500 px-4 text-xs font-semibold text-slate-950 hover:bg-orange-400 cursor-pointer"
              >
                Liberar Agora
              </button>
            </div>
          </div>
        </div>
      )}

      <ChannelEditorModal
        open={editorOpen}
        editingChannel={editingChannel}
        onClose={() => {
          setEditorOpen(false);
          setEditingChannel(null);
        }}
        onSubmit={(payload, id) => void handleSaveChannel(payload, id)}
      />

      {toast && (
        <div className="fixed bottom-4 right-4 z-50 rounded-xl border border-white/12 bg-[#1A222E] px-4 py-3 text-xs font-medium text-slate-100 shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
};
