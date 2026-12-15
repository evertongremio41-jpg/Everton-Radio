import React, {useEffect, useState} from 'react';
import {Lock, Plus, Save, UserCheck, X} from 'lucide-react';
import type {ChannelFormPayload, RadioChannel} from '../types/radio';

interface ChannelEditorModalProps {
  open: boolean;
  editingChannel: RadioChannel | null;
  onClose: () => void;
  onSubmit: (payload: ChannelFormPayload, editingId?: string) => void;
}

export const ChannelEditorModal: React.FC<ChannelEditorModalProps> = ({
  open,
  editingChannel,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [clientLabel, setClientLabel] = useState('');
  const [description, setDescription] = useState('');
  const [frequency, setFrequency] = useState('');
  const [pin, setPin] = useState('');
  const [clearPin, setClearPin] = useState(false);
  const [suspended, setSuspended] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingChannel) {
      setName(editingChannel.name);
      setClientLabel(editingChannel.clientLabel || '');
      setDescription(editingChannel.description);
      setFrequency(editingChannel.frequency);
      setPin('');
      setClearPin(false);
      setSuspended(Boolean(editingChannel.suspended));
    } else {
      setName('');
      setClientLabel('');
      setDescription('');
      setFrequency('');
      setPin('');
      setClearPin(false);
      setSuspended(false);
    }
  }, [open, editingChannel]);

  if (!open) return null;

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSubmit(
      {
        name: name.trim(),
        clientLabel: clientLabel.trim(),
        description: description.trim(),
        frequency: frequency.trim(),
        pin: pin.trim() || undefined,
        clearPin,
        suspended,
      },
      editingChannel?.id
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <form
        onSubmit={handleFormSubmit}
        className="w-full max-w-md rounded-2xl border border-white/10 bg-[#121821] p-6 max-h-[92dvh] overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-semibold text-white">
            {editingChannel ? 'Editar Canal' : 'Novo Canal Everton Radio'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-white cursor-pointer"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div>
            <label htmlFor="channel-name" className="block text-xs font-medium text-slate-300">
              Nome do canal
            </label>
            <input
              id="channel-name"
              type="text"
              required
              maxLength={42}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Frota Silva, Condomínio Solar, Eventos"
              className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="channel-client" className="block text-xs font-medium text-slate-300">
              Cliente / Empresa contratante (opcional)
            </label>
            <input
              id="channel-client"
              type="text"
              maxLength={40}
              value={clientLabel}
              onChange={(e) => setClientLabel(e.target.value)}
              placeholder="Ex.: Transportadora Silva · Plano Mensal"
              className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="channel-desc" className="block text-xs font-medium text-slate-300">
              Descrição do canal
            </label>
            <input
              id="channel-desc"
              type="text"
              maxLength={120}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Para qual equipe ou operação é este canal?"
              className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="channel-freq" className="block text-xs font-medium text-slate-300">
                Frequência (MHz)
              </label>
              <input
                id="channel-freq"
                type="text"
                maxLength={8}
                value={frequency}
                onChange={(e) => setFrequency(e.target.value)}
                placeholder="Auto (ex: 462.7500)"
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 font-mono text-sm text-white placeholder:font-sans placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="channel-pin" className="block text-xs font-medium text-slate-300">
                {editingChannel?.hasPin ? 'Novo PIN (deixe vazio p/ manter)' : 'PIN de acesso (opcional)'}
              </label>
              <input
                id="channel-pin"
                type="text"
                inputMode="numeric"
                maxLength={12}
                value={pin}
                disabled={clearPin}
                onChange={(e) => setPin(e.target.value)}
                placeholder={clearPin ? 'PIN removido' : 'Ex.: 4820'}
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 font-mono text-sm text-white placeholder:font-sans placeholder:text-slate-500 focus:border-orange-500 focus:outline-none disabled:opacity-40"
              />
            </div>
          </div>

          {editingChannel && editingChannel.hasPin && (
            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={clearPin}
                onChange={(e) => {
                  setClearPin(e.target.checked);
                  if (e.target.checked) setPin('');
                }}
                className="h-4 w-4 accent-orange-500"
              />
              <span>Remover proteção por PIN (tornar canal aberto)</span>
            </label>
          )}

          {editingChannel && !editingChannel.isSystem && (
            <label className="flex items-center justify-between rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 py-3 text-xs text-slate-200 cursor-pointer">
              <div>
                <p className="font-semibold">Suspender acesso ao canal</p>
                <p className="text-slate-400">
                  Bloqueia novas entradas e transmissões sem apagar o canal
                </p>
              </div>
              <input
                type="checkbox"
                checked={suspended}
                onChange={(e) => setSuspended(e.target.checked)}
                className="h-4 w-4 accent-red-500"
              />
            </label>
          )}
        </div>

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-white/10 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-white/5 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-orange-500 px-5 py-2 text-sm font-semibold text-slate-950 hover:bg-orange-400 cursor-pointer"
          >
            {editingChannel ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            <span>{editingChannel ? 'Salvar Alterações' : 'Criar Canal'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};

interface PinPromptModalProps {
  channelName: string | null;
  errorMsg: string | null;
  onClose: () => void;
  onSubmit: (pin: string) => void;
}

export const PinPromptModal: React.FC<PinPromptModalProps> = ({
  channelName,
  errorMsg,
  onClose,
  onSubmit,
}) => {
  const [pin, setPin] = useState('');
  if (!channelName) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pin.trim()) return;
    onSubmit(pin.trim());
    setPin('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#121821] p-6"
      >
        <div className="flex items-center gap-2.5 text-orange-400">
          <Lock className="h-5 w-5" />
          <h3 className="font-display text-lg font-semibold text-white">
            Canal Protegido
          </h3>
        </div>
        <p className="mt-2 text-sm text-slate-400">
          Informe o PIN para sintonizar <strong className="text-slate-200">{channelName}</strong>.
        </p>

        <input
          type="password"
          inputMode="numeric"
          autoFocus
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          placeholder="Digite o PIN"
          className="mt-4 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 font-mono text-sm text-white focus:border-orange-500 focus:outline-none"
        />

        {errorMsg && <p className="mt-2 text-xs text-red-400">{errorMsg}</p>}

        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-white/10 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-white/5 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="min-h-[44px] rounded-xl bg-orange-500 px-5 py-2 text-sm font-semibold text-slate-950 hover:bg-orange-400 cursor-pointer"
          >
            Entrar
          </button>
        </div>
      </form>
    </div>
  );
};

interface CallsignModalProps {
  open: boolean;
  currentCallsign: string;
  onClose: () => void;
  onSave: (newCallsign: string) => void;
}

export const CallsignModal: React.FC<CallsignModalProps> = ({
  open,
  currentCallsign,
  onClose,
  onSave,
}) => {
  const [value, setValue] = useState(currentCallsign);

  useEffect(() => {
    if (open) setValue(currentCallsign);
  }, [open, currentCallsign]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    onSave(value.trim());
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#121821] p-6"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-semibold text-white">
            Seu Indicativo no Rádio
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2 text-sm text-slate-400">
          Este nome aparece na tela e nas notificações quando você fala nos canais.
        </p>

        <input
          type="text"
          required
          maxLength={28}
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Ex.: Everton Base, Viatura 04"
          className="mt-4 w-full min-h-[44px] rounded-xl border border-white/10 bg-[#0B0F14] px-3.5 text-sm text-white focus:border-orange-500 focus:outline-none"
        />

        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-white/10 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-white/5 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-orange-500 px-5 py-2 text-sm font-semibold text-slate-950 hover:bg-orange-400 cursor-pointer"
          >
            <UserCheck className="h-4 w-4" />
            <span>Salvar</span>
          </button>
        </div>
      </form>
    </div>
  );
};
