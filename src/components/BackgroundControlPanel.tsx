import React from 'react';
import {
  Bell,
  CheckCircle2,
  Headphones,
  Mic,
  Radio,
  ShieldCheck,
  Smartphone,
  Sun,
} from 'lucide-react';
import type {BackgroundReadiness} from '../types/radio';
import {PWAInstallButton} from './PWAInstallButton';

interface BackgroundControlPanelProps {
  readiness: BackgroundReadiness;
  wsConnected: boolean;
  onActivateAll: () => void;
  onToggleWakeLock: () => void;
  onRequestNotifications: () => void;
  onRequestMic: () => void;
}

export const BackgroundControlPanel: React.FC<BackgroundControlPanelProps> = ({
  readiness,
  wsConnected,
  onActivateAll,
  onToggleWakeLock,
  onRequestNotifications,
  onRequestMic,
}) => {
  const allCoreReady =
    readiness.audioSessionActive &&
    wsConnected &&
    readiness.micPermission === 'granted';

  const layers = [
    {
      id: 'audio',
      icon: Radio,
      title: 'Sessão de Áudio em Segundo Plano',
      detail: readiness.audioSessionActive
        ? 'Ativa — stream silencioso mantém o navegador desperto com tela bloqueada'
        : 'Aguardando ativação manual para manter áudio contínuo ao minimizar',
      ready: readiness.audioSessionActive,
      actionLabel: readiness.audioSessionActive ? 'Ativa' : 'Ativar',
      onAction: onActivateAll,
    },
    {
      id: 'media',
      icon: Headphones,
      title: 'Controles na Tela de Bloqueio e Bluetooth',
      detail: readiness.mediaSessionSupported
        ? readiness.mediaSessionActive
          ? 'Integrado — botões do fone e tela bloqueada controlam o canal'
          : 'Disponível — será vinculado ao ativar a sessão de áudio'
        : 'Indisponível neste navegador',
      ready: readiness.mediaSessionActive,
      actionLabel: readiness.mediaSessionActive ? 'Vinculado' : 'Ativar',
      onAction: onActivateAll,
    },
    {
      id: 'mic',
      icon: Mic,
      title: 'Microfone e Captura com DSP',
      detail:
        readiness.micPermission === 'granted'
          ? 'Autorizado — filtro de ruído e compressor prontos para PTT e VOX'
          : readiness.micPermission === 'denied'
          ? 'Permissão negada no navegador — libere nas configurações do site'
          : 'Necessário para transmitir voz no canal ou usar o modo mãos-livres',
      ready: readiness.micPermission === 'granted',
      actionLabel: readiness.micPermission === 'granted' ? 'Liberado' : 'Autorizar',
      onAction: onRequestMic,
    },
    {
      id: 'notif',
      icon: Bell,
      title: 'Alertas com App Minimizado',
      detail:
        readiness.notificationPermission === 'granted'
          ? 'Ativo — chamadas prioritárias disparam notificação instantânea'
          : readiness.notificationPermission === 'denied'
          ? 'Bloqueado pelo navegador'
          : 'Receba avisos quando alguém chamar com o app em segundo plano',
      ready: readiness.notificationPermission === 'granted',
      actionLabel:
        readiness.notificationPermission === 'granted' ? 'Ativo' : 'Permitir',
      onAction: onRequestNotifications,
    },
    {
      id: 'sw',
      icon: Smartphone,
      title: 'Service Worker e Modo Aplicativo (PWA)',
      detail: readiness.serviceWorkerActive
        ? 'Instalado no dispositivo — cache offline e inicialização rápida ativos'
        : 'Carregando registro em segundo plano do navegador',
      ready: readiness.serviceWorkerActive,
      actionLabel: readiness.serviceWorkerActive ? 'Pronto' : 'Aguardando',
      onAction: undefined,
    },
  ];

  return (
    <section className="mx-auto w-full max-w-4xl space-y-6">
      <div className="flex flex-col gap-4 border-b border-white/8 pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-white">
            Operação 100% em Segundo Plano
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-400 max-w-2xl">
            O Everton Radio combina sessão de áudio persistente, Media Session na tela de bloqueio,
            WebSocket com reconexão automática e Service Worker para continuar recebendo e
            reproduzindo chamadas mesmo com o celular bloqueado ou o app minimizado.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onActivateAll}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              allCoreReady
                ? 'border border-emerald-500/30 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20'
                : 'bg-orange-500 text-slate-950 hover:bg-orange-400'
            }`}
          >
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              {allCoreReady ? 'Segundo Plano Ativo' : 'Ativar Segundo Plano'}
            </span>
          </button>
        </div>
      </div>

      <div className="divide-y divide-white/8 rounded-2xl border border-white/8 bg-[#121821]">
        {layers.map((layer) => {
          const Icon = layer.icon;
          return (
            <div
              key={layer.id}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
            >
              <div className="flex items-start gap-3.5">
                <div
                  className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                    layer.ready
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                      : 'border-white/10 bg-[#1A222E] text-slate-400'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-100">
                      {layer.title}
                    </h3>
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                    {layer.detail}
                  </p>
                </div>
              </div>

              {layer.onAction ? (
                <button
                  type="button"
                  onClick={layer.onAction}
                  disabled={layer.ready}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    layer.ready
                      ? 'border border-emerald-500/25 bg-emerald-500/10 text-emerald-300 cursor-default'
                      : 'border border-white/12 bg-[#1A222E] text-slate-100 hover:bg-[#232D3D] cursor-pointer'
                  }`}
                >
                  {layer.ready && <CheckCircle2 className="h-3.5 w-3.5" />}
                  <span>{layer.actionLabel}</span>
                </button>
              ) : (
                <span
                  className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                    layer.ready ? 'text-emerald-400' : 'text-slate-500'
                  }`}
                >
                  {layer.actionLabel}
                </span>
              )}
            </div>
          );
        })}

        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-start gap-3.5">
            <div
              className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                readiness.wakeLockActive
                  ? 'border-orange-500/30 bg-orange-500/10 text-orange-400'
                  : 'border-white/10 bg-[#1A222E] text-slate-400'
              }`}
            >
              <Sun className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Manter Tela Desperta (Modo Painel / Veículo)
              </h3>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                {readiness.wakeLockSupported
                  ? 'Impede o desligamento automático da tela durante operação contínua no suporte'
                  : 'Wake Lock não suportado neste navegador'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleWakeLock}
            disabled={!readiness.wakeLockSupported}
            className={`inline-flex min-h-[40px] items-center justify-center rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              !readiness.wakeLockSupported
                ? 'border border-white/8 bg-[#161D27] text-slate-600 cursor-not-allowed'
                : readiness.wakeLockActive
                ? 'bg-orange-500 text-slate-950 hover:bg-orange-400 cursor-pointer'
                : 'border border-white/12 bg-[#1A222E] text-slate-100 hover:bg-[#232D3D] cursor-pointer'
            }`}
          >
            {readiness.wakeLockActive ? 'Tela Travada Ativa' : 'Manter Tela Ativa'}
          </button>
        </div>
      </div>
    </section>
  );
};
