import React, {useState} from 'react';
import {Download, Share, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({compact = false}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-orange-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-orange-400 active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>{compact ? 'Instalar' : 'Instalar App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/12 bg-[#1A222E] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-[#232D3D] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Share className="h-3.5 w-3.5 shrink-0 text-orange-400" />
          <span>{compact ? 'Instalar' : 'Instalar no iPhone'}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#121821] p-6">
              <div className="flex items-start justify-between gap-4">
                <h3 className="font-display text-lg font-semibold text-white">
                  Instalar Everton Radio no iOS
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-white cursor-pointer"
                  aria-label="Fechar guia"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-slate-300">
                Para manter o rádio ativo em segundo plano e na tela de bloqueio no iPhone ou iPad:
              </p>
              <ol className="mt-4 space-y-2.5 text-sm text-slate-200">
                <li className="flex gap-2.5">
                  <span className="font-mono text-xs text-orange-400">01.</span>
                  <span>
                    Toque no botão <strong>Compartilhar</strong> na barra do Safari.
                  </span>
                </li>
                <li className="flex gap-2.5">
                  <span className="font-mono text-xs text-orange-400">02.</span>
                  <span>
                    Role e selecione <strong>Adicionar à Tela de Início</strong>.
                  </span>
                </li>
                <li className="flex gap-2.5">
                  <span className="font-mono text-xs text-orange-400">03.</span>
                  <span>Abra o aplicativo Everton Radio direto da sua tela inicial.</span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full min-h-[44px] rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-orange-400 cursor-pointer"
              >
                Entendi
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
