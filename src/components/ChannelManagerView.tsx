import React, {useRef, useState} from 'react';
import {
  Check,
  Copy,
  Download,
  Edit2,
  Link2,
  Lock,
  PauseCircle,
  PlayCircle,
  Plus,
  Radio,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type {RadioChannel} from '../types/radio';

interface ChannelManagerViewProps {
  channels: RadioChannel[];
  activeChannelId: string;
  savedPins: Record<string, string>;
  isAdmin?: boolean;
  onCreateNew: () => void;
  onEdit?: (ch: RadioChannel) => void;
  onToggleSuspend?: (ch: RadioChannel) => void;
  onDelete?: (channelId: string) => void;
  onTuneIn: (ch: RadioChannel) => void;
  onImportChannels?: (items: unknown[]) => void;
  onToast: (msg: string) => void;
}

export const ChannelManagerView: React.FC<ChannelManagerViewProps> = ({
  channels,
  activeChannelId,
  savedPins,
  isAdmin = false,
  onCreateNew,
  onEdit,
  onToggleSuspend,
  onDelete,
  onTuneIn,
  onImportChannels,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const publicChannels = channels.filter((c) => !c.isDirect);
  const filtered = publicChannels.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      (c.clientLabel || '').toLowerCase().includes(q) ||
      c.frequency.includes(q) ||
      c.description.toLowerCase().includes(q)
    );
  });

  const copyClientLink = async (ch: RadioChannel, exclusive: boolean) => {
    const url = new URL(window.location.origin);
    url.searchParams.set('canal', ch.id);
    if (exclusive) {
      url.searchParams.set('exclusivo', '1');
    }

    const pin = savedPins[ch.id];
    const textToCopy = exclusive && pin
      ? `${url.toString()}\nCanal: ${ch.name}\nPIN de acesso: ${pin}`
      : url.toString();

    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedId(`${ch.id}-${exclusive ? 'ex' : 'op'}`);
      window.setTimeout(() => setCopiedId(null), 2000);
      onToast(
        exclusive
          ? `Link exclusivo de "${ch.name}" copiado${pin ? ' (com PIN)' : ''}!`
          : `Link direto de "${ch.name}" copiado!`
      );
    } catch {
      onToast(`Copie este link: ${url.toString()}`);
    }
  };

  const handleExportJson = () => {
    const exportList = publicChannels.map((ch) => ({
      id: ch.id,
      name: ch.name,
      clientLabel: ch.clientLabel || '',
      description: ch.description,
      frequency: ch.frequency,
      pin: savedPins[ch.id] || undefined,
      suspended: Boolean(ch.suspended),
    }));
    const blob = new Blob([JSON.stringify(exportList, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `everton-radio-canais-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    onToast('Backup dos canais exportado em JSON.');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed) && onImportChannels) {
        onImportChannels(parsed);
      } else {
        onToast('Arquivo inválido. Use um backup exportado do Everton Radio.');
      }
    } catch {
      onToast('Não foi possível ler o arquivo JSON.');
    }
  };

  const totalActive = publicChannels.filter((c) => !c.suspended).length;
  const totalProtected = publicChannels.filter((c) => c.hasPin).length;

  return (
    <section className="mx-auto w-full max-w-5xl space-y-6">
      {/* Header & Primary Action */}
      <div className="flex flex-col gap-4 border-b border-white/8 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            {isAdmin ? 'Canais e Clientes · Everton Radio' : 'Meus Canais · Everton Radio'}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-400 max-w-2xl">
            {isAdmin
              ? 'Crie canais exclusivos com PIN e link isolado para cada cliente ou empresa. Quem acessa pelo link exclusivo vê apenas o próprio canal contratado.'
              : 'Crie seus próprios canais com PIN e compartilhe o link com os aparelhos da sua família ou equipe. Cada aparelho entra usando o login da conta (dentro do limite contratado).'}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono">
            <span>{publicChannels.length} canais criados</span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-400">{totalActive} ativos</span>
            <span aria-hidden="true">·</span>
            <span>{totalProtected} protegidos por PIN</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-white/10 bg-[#121821] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#1A222E] whitespace-nowrap cursor-pointer"
          >
            <Download className="h-4 w-4 text-slate-400" />
            <span>Exportar Backup</span>
          </button>
          {isAdmin && onImportChannels && (
            <>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-white/10 bg-[#121821] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#1A222E] whitespace-nowrap cursor-pointer"
              >
                <Upload className="h-4 w-4 text-slate-400" />
                <span>Importar</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportFile}
                className="hidden"
              />
            </>
          )}
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-orange-500 px-4 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-orange-400 whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Criar Novo Canal</span>
          </button>
        </div>
      </div>

      {/* Live Search */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por nome do canal, cliente ou frequência..."
          className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#121821] pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
        />
      </div>

      {/* Channels Table / List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-white/8 bg-[#121821] px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-200">
            Nenhum canal encontrado para "{search}"
          </p>
          <button
            type="button"
            onClick={() => setSearch('')}
            className="mt-3 text-xs font-semibold text-orange-400 hover:underline cursor-pointer"
          >
            Limpar busca
          </button>
        </div>
      ) : (
        <div className="divide-y divide-white/8 rounded-2xl border border-white/8 bg-[#121821]">
          {filtered.map((ch) => {
            const isActive = ch.id === activeChannelId;
            const pinValue = savedPins[ch.id];

            return (
              <div
                key={ch.id}
                className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3
                      className={`font-display text-base font-semibold ${
                        ch.suspended
                          ? 'text-slate-500 line-through'
                          : isActive
                          ? 'text-orange-400'
                          : 'text-white'
                      }`}
                    >
                      {ch.name}
                    </h3>
                    {ch.hasPin && (
                      <Lock
                        className="h-3.5 w-3.5 shrink-0 text-amber-400"
                        aria-label="Protegido por PIN"
                      />
                    )}
                    {ch.suspended && (
                      <span className="text-xs font-semibold text-red-400">
                        Suspenso
                      </span>
                    )}
                  </div>

                  <p className="mt-0.5 text-xs text-slate-400 truncate">
                    {ch.clientLabel ? `${ch.clientLabel} · ` : ''}
                    {ch.description}
                  </p>

                  <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400">
                    <span>{ch.frequency} MHz</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {ch.memberCount} {ch.memberCount === 1 ? 'ouvinte' : 'ouvintes'}
                    </span>
                    {pinValue && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-300">PIN: {pinValue}</span>
                      </>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void copyClientLink(ch, true)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-orange-500/35 bg-orange-500/10 px-3 py-1.5 text-xs font-semibold text-orange-300 transition-colors hover:bg-orange-500/20 whitespace-nowrap cursor-pointer"
                    title={
                      isAdmin
                        ? 'Gera link isolado para vender ao cliente (mostra apenas este canal)'
                        : 'Gera link isolado deste canal para os aparelhos da sua família ou equipe'
                    }
                  >
                    {copiedId === `${ch.id}-ex` ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Link2 className="h-3.5 w-3.5" />
                    )}
                    <span>{isAdmin ? 'Link Exclusivo' : 'Link do Canal'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void copyClientLink(ch, false)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/10 bg-[#1A222E] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#232D3D] whitespace-nowrap cursor-pointer"
                    title="Copiar link direto para este canal"
                  >
                    {copiedId === `${ch.id}-op` ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 text-slate-400" />
                    )}
                    <span>Link</span>
                  </button>

                  {!ch.suspended && (
                    <button
                      type="button"
                      onClick={() => onTuneIn(ch)}
                      className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                        isActive
                          ? 'border border-emerald-500/30 bg-emerald-500/12 text-emerald-300'
                          : 'border border-white/10 bg-[#1A222E] text-white hover:bg-[#232D3D]'
                      }`}
                    >
                      <Radio className="h-3.5 w-3.5" />
                      <span>{isActive ? 'No Ar' : 'Sintonizar'}</span>
                    </button>
                  )}

                  {isAdmin && onEdit && (
                    <button
                      type="button"
                      onClick={() => onEdit(ch)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#1A222E] text-slate-300 hover:text-white cursor-pointer"
                      aria-label="Editar canal"
                      title="Editar canal e PIN"
                    >
                      <Edit2 className="h-4 w-4" />
                    </button>
                  )}

                  {isAdmin && !ch.isSystem && onToggleSuspend && onDelete && (
                    <>
                      <button
                        type="button"
                        onClick={() => onToggleSuspend(ch)}
                        className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                          ch.suspended
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20'
                            : 'border-white/10 bg-[#1A222E] text-amber-400 hover:bg-amber-500/15'
                        }`}
                        aria-label={ch.suspended ? 'Reativar canal' : 'Suspender canal'}
                        title={
                          ch.suspended
                            ? 'Reativar canal para o cliente'
                            : 'Suspender canal (bloquear acesso)'
                        }
                      >
                        {ch.suspended ? (
                          <PlayCircle className="h-4 w-4" />
                        ) : (
                          <PauseCircle className="h-4 w-4" />
                        )}
                      </button>

                      {confirmDeleteId === ch.id ? (
                        <button
                          type="button"
                          onClick={() => {
                            onDelete(ch.id);
                            setConfirmDeleteId(null);
                          }}
                          className="min-h-[36px] rounded-lg bg-red-600 px-2.5 text-xs font-semibold text-white hover:bg-red-500 cursor-pointer whitespace-nowrap"
                        >
                          Confirmar
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(ch.id)}
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#1A222E] text-slate-400 hover:border-red-500/40 hover:text-red-400 cursor-pointer"
                          aria-label="Excluir canal"
                          title="Excluir canal"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
