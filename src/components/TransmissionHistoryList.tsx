import React from 'react';
import {AlertTriangle, Download, Pause, Play, Radio} from 'lucide-react';
import {encodeWavBlob} from '../audio/BackgroundRadioEngine';
import type {TransmissionRecord} from '../types/radio';

interface TransmissionHistoryListProps {
  records: TransmissionRecord[];
  playingId: string | null;
  playbackProgress: number;
  playbackSpeed: 1 | 1.5 | 2;
  myClientId: string | null;
  onTogglePlay: (record: TransmissionRecord) => void;
  onChangeSpeed: (speed: 1 | 1.5 | 2) => void;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDuration(ms: number): string {
  const sec = Math.max(0.3, ms / 1000);
  return `${sec.toFixed(1)}s`;
}

export const TransmissionHistoryList: React.FC<TransmissionHistoryListProps> = ({
  records,
  playingId,
  playbackProgress,
  playbackSpeed,
  myClientId,
  onTogglePlay,
  onChangeSpeed,
}) => {
  const handleDownload = (rec: TransmissionRecord) => {
    const blob = encodeWavBlob(rec.pcmBase64, rec.sampleRate);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `everton-${rec.senderCallsign.toLowerCase().replace(/\s+/g, '-')}-${rec.startedAt}.wav`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-white/8 px-4 py-3.5">
        <div>
          <h2 className="font-display text-sm font-semibold text-white">
            Histórico do Canal
          </h2>
          <p className="text-xs text-slate-400">
            {records.length} {records.length === 1 ? 'transmissão salva' : 'transmissões salvas'}
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-[#0B0F14] p-1 border border-white/8">
          {([1, 1.5, 2] as const).map((spd) => (
            <button
              key={spd}
              type="button"
              onClick={() => onChangeSpeed(spd)}
              className={`min-h-[30px] rounded-md px-2 font-mono text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                playbackSpeed === spd
                  ? 'bg-orange-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {spd}x
            </button>
          ))}
        </div>
      </div>

      {records.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-[#1A222E] text-slate-400">
            <Radio className="h-6 w-6" />
          </div>
          <p className="mt-4 text-sm font-medium text-slate-200">
            Nenhuma gravação ainda neste canal
          </p>
          <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-slate-400">
            Toda transmissão Push-to-Talk fica gravada automaticamente aqui para você ouvir
            novamente quando precisar.
          </p>
        </div>
      ) : (
        <div className="flex-1 divide-y divide-white/6 overflow-y-auto">
          {records.map((rec) => {
            const isPlaying = playingId === rec.id;
            const isMine = rec.senderId === myClientId;
            return (
              <div
                key={rec.id}
                className={`px-4 py-3.5 transition-colors ${
                  isPlaying ? 'bg-orange-500/8' : 'hover:bg-white/[0.02]'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm font-medium text-slate-100">
                      <span className="truncate">
                        {isMine ? `${rec.senderCallsign} (Você)` : rec.senderCallsign}
                      </span>
                      {rec.priority && (
                        <AlertTriangle
                          className="h-3.5 w-3.5 shrink-0 text-red-400"
                          aria-label="Transmissão prioritária"
                        />
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-slate-400">
                      <span>{formatTime(rec.startedAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDuration(rec.durationMs)}</span>
                      {rec.priority && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans font-medium text-red-400">Prioritária</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onTogglePlay(rec)}
                      className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                        isPlaying
                          ? 'bg-orange-500 text-slate-950'
                          : 'border border-white/10 bg-[#1A222E] text-slate-100 hover:bg-[#232D3D]'
                      }`}
                      aria-label={isPlaying ? 'Pausar áudio' : 'Reproduzir áudio'}
                    >
                      {isPlaying ? (
                        <Pause className="h-4 w-4" />
                      ) : (
                        <Play className="h-4 w-4 translate-x-[1px]" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDownload(rec)}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#1A222E] text-slate-400 transition-colors hover:text-slate-100 cursor-pointer"
                      aria-label="Baixar áudio WAV"
                      title="Baixar áudio (.wav)"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Waveform bar track */}
                <div className="mt-3 flex h-6 items-end gap-[3px]">
                  {rec.waveform.map((amp, idx) => {
                    const barRatio = (idx + 1) / rec.waveform.length;
                    const activeBar = isPlaying && barRatio <= playbackProgress;
                    return (
                      <div
                        key={idx}
                        className={`flex-1 rounded-sm transition-colors ${
                          activeBar
                            ? 'bg-orange-400'
                            : isPlaying
                            ? 'bg-slate-600'
                            : 'bg-slate-700/70'
                        }`}
                        style={{height: `${Math.max(18, Math.round(amp * 100))}%`}}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
