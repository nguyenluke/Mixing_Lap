import React from 'react';
import { formatIsoFreq } from '../audio/MixCoachEvaluator';
import { BusState, FeedbackTelemetry, ISO_31_FREQS } from '../types';
import { WavesPluginShell } from './WavesChannelPlugins';

interface GraphicEQ31PanelProps {
  activeBus: 'wedge' | 'main';
  onSelectBus: (bus: 'wedge' | 'main') => void;
  wedgeBus: BusState;
  mainBus: BusState;
  blindEarMode: boolean;
  feedback: FeedbackTelemetry;
  onUpdateBusBand: (bus: 'wedge' | 'main', bandIdx: number, gainDb: number) => void;
  onFlattenBus: (bus: 'wedge' | 'main') => void;
}

export const GraphicEQ31Panel: React.FC<GraphicEQ31PanelProps> = ({
  activeBus,
  onSelectBus,
  wedgeBus,
  mainBus,
  blindEarMode,
  feedback,
  onUpdateBusBand,
  onFlattenBus,
}) => {
  const current = activeBus === 'wedge' ? wedgeBus : mainBus;

  return (
    <WavesPluginShell
      pluginCode="GEQ-31"
      pluginSubtitle="ISO 1/3-Octave Graphic Equalizer + X-FDBK Ring Finder"
      channelLabel={activeBus === 'wedge' ? 'AUX 1 • STAGE WEDGE' : 'MAIN L/R • FOH PA'}
      enabled={!current.muted}
      onToggleEnabled={() => {}}
      onReset={() => onFlattenBus(activeBus)}
      faceplateClass="bg-[#181c24]"
    >
      <div className="flex flex-col justify-between h-full gap-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => onSelectBus('wedge')}
              className={`px-2.5 py-0.5 rounded-[2px] font-mono text-[10px] font-bold border transition ${
                activeBus === 'wedge'
                  ? 'bg-amber-400 text-zinc-950 border-amber-200'
                  : 'bg-[#0c0f15] text-zinc-300 border-zinc-700 hover:text-white'
              }`}
            >
              AUX 1: STAGE WEDGE GEQ
            </button>
            <button
              onClick={() => onSelectBus('main')}
              className={`px-2.5 py-0.5 rounded-[2px] font-mono text-[10px] font-bold border transition ${
                activeBus === 'main'
                  ? 'bg-sky-400 text-zinc-950 border-sky-200'
                  : 'bg-[#0c0f15] text-zinc-300 border-zinc-700 hover:text-white'
              }`}
            >
              MAIN L/R: FOH PA GEQ
            </button>
          </div>

          <span className="text-[10px] font-mono text-zinc-400">
            {blindEarMode
              ? 'BLIND MODE: Feedback LEDs hidden — pull down howling pitch by ear (double-click to zero)'
              : 'ASSIST MODE: Amber/Red LEDs highlight room or monitor frequencies approaching feedback'}
          </span>
        </div>

        <div className="bg-[#0a0d13] border border-zinc-700/80 rounded px-2 py-2 overflow-x-auto flex-1 flex items-center">
          <div className="flex items-center justify-between min-w-[690px] w-full gap-0.5">
            {ISO_31_FREQS.map((freq, idx) => {
              const val = current.geq31[idx] ?? 0;
              const nearDanger =
                !blindEarMode &&
                feedback.activeModes.find(
                  (m) => m.loopGainDb >= -5.5 && Math.abs(Math.log2(m.freq / freq)) < 0.2
                );

              return (
                <div key={freq} className="flex flex-col items-center flex-1 select-none">
                  <div
                    className={`w-2 h-2 rounded-full mb-1 ${
                      nearDanger
                        ? nearDanger.loopGainDb >= 0
                          ? 'bg-red-500 animate-ping'
                          : 'bg-amber-400'
                        : Math.abs(val) > 0.5
                          ? 'bg-sky-400'
                          : 'bg-zinc-800'
                    }`}
                  />

                  <input
                    type="range"
                    min={-15}
                    max={12}
                    step={0.5}
                    value={val}
                    onDoubleClick={() => onUpdateBusBand(activeBus, idx, 0)}
                    onChange={(e) =>
                      onUpdateBusBand(activeBus, idx, Number(e.target.value))
                    }
                    className="console-fader-v h-[126px] accent-sky-400"
                    title={`${freq} Hz: ${val > 0 ? '+' : ''}${val} dB`}
                  />

                  <span
                    className={`mt-1 font-mono text-[8px] tracking-tighter ${
                      idx % 3 === 0 ? 'text-zinc-200 font-bold' : 'text-zinc-500'
                    }`}
                  >
                    {formatIsoFreq(freq)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </WavesPluginShell>
  );
};
