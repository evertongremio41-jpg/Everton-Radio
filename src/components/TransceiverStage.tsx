import React, {useEffect, useState} from 'react';
import {
  AlertTriangle,
  AudioWaveform,
  Lock,
  Mic,
  MicOff,
  Radio,
  Repeat,
  RotateCcw,
  ShieldAlert,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {PTTMode, RadioChannel, RogerBeepPreset} from '../types/radio';

interface TransceiverStageProps {
  channel: RadioChannel | undefined;
  myClientId: string | null;
  wsConnected: boolean;
  isTransmitting: boolean;
  pttMode: PTTMode;
  voxThreshold: number;
  dspEnabled: boolean;
  rogerPreset: RogerBeepPreset;
  echoMode: boolean;
  muted: boolean;
  volume: number;
  spectrumBars: number[];
  monitoredCount: number;
  hasLastRecord: boolean;
  audioSessionActive: boolean;
  txStartedAt: number | null;
  busySpeaker: string | null;
  onChangePttMode: (mode: PTTMode) => void;
  onChangeVoxThreshold: (val: number) => void;
  onStartTx: (priority?: boolean) => void;
  onStopTx: () => void;
  onToggleMute: () => void;
  onChangeVolume: (vol: number) => void;
  onToggleDsp: () => void;
  onCycleRoger: () => void;
  onToggleEcho: () => void;
  onReplayLast: () => void;
  onSendPriorityAlert: () => void;
  onActivateBackground: () => void;
}

export const TransceiverStage: React.FC<TransceiverStageProps> = ({
  channel,
  myClientId,
  wsConnected,
  isTransmitting,
  pttMode,
  voxThreshold,
  dspEnabled,
  rogerPreset,
  echoMode,
  muted,
  volume,
  spectrumBars,
  monitoredCount,
  hasLastRecord,
  audioSessionActive,
  txStartedAt,
  busySpeaker,
  onChangePttMode,
  onChangeVoxThreshold,
  onStartTx,
  onStopTx,
  onToggleMute,
  onChangeVolume,
  onToggleDsp,
  onCycleRoger,
  onToggleEcho,
  onReplayLast,
  onSendPriorityAlert,
  onActivateBackground,
}) => {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!isTransmitting || !txStartedAt) {
      setElapsedMs(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - txStartedAt);
    }, 80);
    return () => window.clearInterval(timer);
  }, [isTransmitting, txStartedAt]);

  const activeSpeaker = channel?.activeSpeaker ?? null;
  const isRemoteSpeaking =
    Boolean(activeSpeaker) && activeSpeaker?.clientId !== myClientId;
  const channelBusy = isRemoteSpeaking && !isTransmitting;

  const formattedTimer = `${Math.floor(elapsedMs / 60000)
    .toString()
    .padStart(2, '0')}:${((elapsedMs % 60000) / 1000).toFixed(1).padStart(4, '0')}`;

  const handlePttPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    if (pttMode === 'hold') {
      if (!isTransmitting) onStartTx(false);
    } else if (pttMode === 'latch') {
      if (isTransmitting) onStopTx();
      else onStartTx(false);
    }
  };

  const handlePttPointerUp = () => {
    if (pttMode === 'hold' && isTransmitting) {
      onStopTx();
    }
  };

  const rogerLabels: Record<RogerBeepPreset, string> = {
    classic: 'Bipe Clássico',
    chime: 'Bipe Suave',
    silent: 'Sem Bipe',
  };

  return (
    <div className="flex h-full flex-col justify-between">
      {/* Channel Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/8 px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="font-display truncate text-xl font-bold tracking-tight text-white sm:text-2xl">
              {channel ? channel.name : 'Selecione um canal'}
            </h1>
            {channel?.hasPin && (
              <Lock className="h-4 w-4 shrink-0 text-slate-400" aria-label="Canal com PIN" />
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="font-mono text-slate-300">
              {channel?.frequency ?? '462.5625'} MHz
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {channel?.memberCount ?? 0}{' '}
              {(channel?.memberCount ?? 0) === 1 ? 'ouvinte' : 'ouvintes'}
            </span>
            {monitoredCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-orange-400">
                  +{monitoredCount} em escuta dupla
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              {wsConnected && (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              )}
              <span className={wsConnected ? 'text-emerald-400' : 'text-amber-400'}>
                {wsConnected ? 'Rede Conectada' : 'Reconectando'}
              </span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!audioSessionActive && (
            <button
              type="button"
              onClick={onActivateBackground}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-orange-500/40 bg-orange-500/10 px-3.5 py-2 text-xs font-semibold text-orange-300 transition-colors hover:bg-orange-500/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Radio className="h-3.5 w-3.5 shrink-0" />
              <span>Manter em 2º Plano</span>
            </button>
          )}
          <button
            type="button"
            onClick={onSendPriorityAlert}
            disabled={!wsConnected || !channel}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/20 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            title="Disparar alerta sonoro e notificação para todos no canal"
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>Alerta</span>
          </button>
        </div>
      </div>

      {/* Live Speaker & Spectrum Monitor */}
      <div className="flex flex-1 flex-col items-center justify-center px-4 py-6 sm:px-8">
        <div className="w-full max-w-lg text-center">
          <div className="min-h-[54px] flex flex-col items-center justify-center">
            {isTransmitting ? (
              <div className="space-y-1">
                <div className="inline-flex items-center gap-2 text-sm font-semibold text-orange-400">
                  <span className="h-2 w-2 rounded-full bg-orange-500 animate-pulse" />
                  <span>Transmitindo ao vivo no canal</span>
                </div>
                <p className="font-mono text-xl font-semibold text-white">
                  {formattedTimer}
                </p>
              </div>
            ) : isRemoteSpeaking && activeSpeaker ? (
              <div className="space-y-1">
                <div className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-400">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>Recebendo áudio</span>
                </div>
                <p className="font-display text-lg font-bold text-white">
                  {activeSpeaker.callsign} falando agora
                </p>
              </div>
            ) : busySpeaker ? (
              <p className="text-sm font-medium text-amber-400">
                Canal ocupado por {busySpeaker} — use Interrupção Prioritária se for urgente
              </p>
            ) : (
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-300">
                  {pttMode === 'vox'
                    ? 'Modo Mãos-Livres (VOX) armado — fale para transmitir'
                    : pttMode === 'latch'
                    ? 'Modo Trava — toque uma vez para abrir o microfone'
                    : 'Canal livre — segure o botão ou barra de Espaço para falar'}
                </p>
                <p className="text-xs text-slate-500">
                  {channel?.description}
                </p>
              </div>
            )}
          </div>

          {/* 20-Band Real-Time Audio Spectrum */}
          <div
            className="mx-auto mt-5 flex h-12 max-w-md items-end justify-center gap-1.5 px-4"
            aria-hidden="true"
          >
            {spectrumBars.map((val, idx) => {
              const pct = Math.max(10, Math.round(val * 100));
              const barColor = isTransmitting
                ? 'bg-orange-500'
                : isRemoteSpeaking
                ? 'bg-emerald-400'
                : 'bg-slate-700/70';
              return (
                <div
                  key={idx}
                  className={`w-2 rounded-full transition-transform duration-75 ${barColor}`}
                  style={{height: `${pct}%`}}
                />
              );
            })}
          </div>

          {/* Mode Selector (Hold / Latch / VOX) */}
          <div className="mt-6 flex flex-col items-center gap-3">
            <div className="inline-flex items-center gap-1 rounded-xl border border-white/8 bg-[#121821] p-1">
              {(
                [
                  {id: 'hold', label: 'Segurar'},
                  {id: 'latch', label: 'Travar'},
                  {id: 'vox', label: 'Mãos-Livres VOX'},
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChangePttMode(m.id)}
                  className={`min-h-[36px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    pttMode === m.id
                      ? 'bg-orange-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {pttMode === 'vox' && (
              <div className="flex w-full max-w-xs items-center gap-3 text-xs text-slate-400">
                <span className="whitespace-nowrap">Sensibilidade VOX</span>
                <input
                  type="range"
                  min={0.015}
                  max={0.14}
                  step={0.005}
                  value={voxThreshold}
                  onChange={(e) => onChangeVoxThreshold(Number(e.target.value))}
                  className="h-1.5 flex-1 cursor-pointer accent-orange-500"
                />
              </div>
            )}
          </div>

          {/* Main Tactile Push-To-Talk Transceiver Button */}
          <div className="mt-7 flex flex-col items-center justify-center gap-4">
            <div className="relative flex items-center justify-center">
              <div
                className={`absolute -inset-4 rounded-full border transition-all duration-150 ${
                  isTransmitting
                    ? 'scale-105 border-orange-500/60 bg-orange-500/10'
                    : isRemoteSpeaking
                    ? 'scale-100 border-emerald-500/40 bg-emerald-500/5'
                    : 'scale-95 border-white/8'
                }`}
              />
              <button
                type="button"
                onPointerDown={handlePttPointerDown}
                onPointerUp={handlePttPointerUp}
                onPointerCancel={handlePttPointerUp}
                onPointerLeave={() => {
                  if (pttMode === 'hold' && isTransmitting) onStopTx();
                }}
                disabled={!wsConnected || !channel || pttMode === 'vox'}
                className={`relative flex h-44 w-44 select-none flex-col items-center justify-center rounded-full border-2 transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-orange-500 touch-none sm:h-48 sm:w-48 ${
                  pttMode === 'vox'
                    ? isTransmitting
                      ? 'border-orange-400 bg-orange-500 text-slate-950 shadow-xl shadow-orange-500/25'
                      : 'border-orange-500/40 bg-[#1A222E] text-orange-300'
                    : isTransmitting
                    ? 'scale-[0.96] border-orange-300 bg-orange-500 text-slate-950 shadow-2xl shadow-orange-500/30 cursor-pointer'
                    : channelBusy
                    ? 'border-emerald-500/40 bg-[#141D24] text-emerald-300 cursor-pointer'
                    : 'border-white/15 bg-[#18202C] text-slate-100 hover:border-orange-500/50 hover:bg-[#1E2836] active:scale-[0.96] cursor-pointer'
                }`}
                aria-label="Botão Push-to-Talk"
              >
                {pttMode === 'vox' ? (
                  <AudioWaveform className="h-11 w-11" />
                ) : isTransmitting ? (
                  <Mic className="h-12 w-12" />
                ) : channelBusy ? (
                  <Volume2 className="h-11 w-11" />
                ) : (
                  <Mic className="h-11 w-11 text-orange-400" />
                )}

                <span className="mt-2.5 font-display text-sm font-bold tracking-tight">
                  {pttMode === 'vox'
                    ? isTransmitting
                      ? 'VOX Transmitindo'
                      : 'VOX Ativo'
                    : pttMode === 'latch'
                    ? isTransmitting
                      ? 'Toque p/ Parar'
                      : 'Toque p/ Falar'
                    : isTransmitting
                    ? 'Solte p/ Enviar'
                    : channelBusy
                    ? 'Escutando'
                    : 'Segure p/ Falar'}
                </span>
              </button>
            </div>

            {channelBusy && (
              <button
                type="button"
                onPointerDown={() => onStartTx(true)}
                onPointerUp={onStopTx}
                onPointerCancel={onStopTx}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-red-500/35 bg-red-500/12 px-4 py-2 text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/25 cursor-pointer"
              >
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>Segurar para Interrupção Prioritária</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Pro-Radio Controls Bar */}
      <div className="border-t border-white/8 bg-[#0E141B] px-4 py-3.5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onReplayLast}
              disabled={!hasLastRecord}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/10 bg-[#161E29] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1E2938] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5 text-orange-400" />
              <span>Repetir Última</span>
            </button>

            <button
              type="button"
              onClick={onToggleDsp}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                dspEnabled
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-white/10 bg-[#161E29] text-slate-400 hover:text-slate-200'
              }`}
              title="Filtro de ruído de vento, compressor de voz e porta de silêncio"
            >
              <MicOff className="h-3.5 w-3.5" />
              <span>DSP Voz {dspEnabled ? 'Ativo' : 'Desligado'}</span>
            </button>

            <button
              type="button"
              onClick={onCycleRoger}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/10 bg-[#161E29] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1E2938] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Radio className="h-3.5 w-3.5 text-slate-400" />
              <span>{rogerLabels[rogerPreset]}</span>
            </button>

            <button
              type="button"
              onClick={onToggleEcho}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                echoMode
                  ? 'border-orange-500/40 bg-orange-500/12 text-orange-300'
                  : 'border-white/10 bg-[#161E29] text-slate-400 hover:text-slate-200'
              }`}
              title="Ouça sua própria voz voltando pelo servidor para testar microfone e segundo plano"
            >
              <Repeat className="h-3.5 w-3.5" />
              <span>Teste de Eco {echoMode ? 'Ativo' : 'Off'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onToggleMute}
              className={`flex h-10 w-10 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                muted
                  ? 'border-red-500/35 bg-red-500/12 text-red-300'
                  : 'border-white/10 bg-[#161E29] text-slate-200 hover:bg-[#1E2938]'
              }`}
              aria-label={muted ? 'Ativar áudio' : 'Silenciar receptor'}
              title={muted ? 'Ativar áudio' : 'Silenciar receptor'}
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => onChangeVolume(Number(e.target.value))}
              aria-label="Volume de saída"
              className="h-1.5 w-24 cursor-pointer accent-orange-500"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
