import React, { useRef } from 'react';
import { Power } from 'lucide-react';
import { ChannelState, DelaySyncMode, HDelayConfig, HVerbConfig } from '../types';
import { RotaryKnob } from './ConsoleHardware';

interface WavesFXRackPluginProps {
  selectedChannel: ChannelState;
  songBpm: number;
  hVerb: HVerbConfig;
  hDelay: HDelayConfig;
  onUpdateChannel: (updater: (c: ChannelState) => ChannelState) => void;
  onUpdateHVerb: (patch: Partial<HVerbConfig>) => void;
  onUpdateHDelay: (patch: Partial<HDelayConfig>) => void;
}

const SYNC_MODES: DelaySyncMode[] = ['free', '1/4', '1/8', '1/8D', '1/16'];

export const WavesFXRackPlugin: React.FC<WavesFXRackPluginProps> = ({
  selectedChannel,
  songBpm,
  hVerb,
  hDelay,
  onUpdateChannel,
  onUpdateHVerb,
  onUpdateHDelay,
}) => {
  const lastTapRef = useRef<number>(0);

  const handleTapTempo = () => {
    const now = performance.now();
    const diff = now - lastTapRef.current;
    lastTapRef.current = now;
    if (diff > 90 && diff < 1500) {
      onUpdateHDelay({
        enabled: true,
        syncMode: 'free',
        timeMs: Math.round(diff),
      });
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 h-full select-none">
      {/* =====================================================================
          FX 1: WAVES H-REVERB HYBRID FIR REVERB
         ===================================================================== */}
      <div className="rounded-[4px] overflow-hidden border border-amber-700/50 bg-gradient-to-b from-[#251f19] via-[#1a1612] to-[#120f0d] flex flex-col justify-between shadow-xl">
        {/* Waves Hybrid Brass Header */}
        <div className="bg-gradient-to-r from-[#3a3024] via-[#2b231a] to-[#3a3024] border-b border-amber-900/60 px-2.5 py-1 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <button
              onClick={() => onUpdateHVerb({ enabled: !hVerb.enabled })}
              className={`px-2 py-0.5 rounded-[2px] font-mono font-black text-[10px] flex items-center gap-1 border ${
                hVerb.enabled
                  ? 'bg-amber-400 text-zinc-950 border-amber-200 shadow-[0_0_8px_rgba(251,191,36,0.6)]'
                  : 'bg-zinc-900 text-zinc-500 border-zinc-700'
              }`}
            >
              <Power className="w-3 h-3" />
              <span>{hVerb.enabled ? 'IN' : 'BYP'}</span>
            </button>
            <span className="font-mono font-black text-xs text-amber-200 tracking-wider">
              WAVES <span className="text-amber-400">H-REVERB</span>
            </span>
          </div>

          <div className="flex gap-1">
            {[
              { lbl: 'Plate', pre: 24, dec: 1.6, lc: 160, hd: 8500 },
              { lbl: 'Hall', pre: 42, dec: 2.8, lc: 130, hd: 6200 },
              { lbl: 'Room', pre: 10, dec: 0.75, lc: 110, hd: 9500 },
            ].map((p) => (
              <button
                key={p.lbl}
                onClick={() =>
                  onUpdateHVerb({
                    enabled: true,
                    presetName: p.lbl,
                    preDelayMs: p.pre,
                    decaySec: p.dec,
                    lowCutHz: p.lc,
                    hiDampHz: p.hd,
                  })
                }
                className="px-1.5 py-0.5 rounded-[2px] bg-black/50 hover:bg-amber-500/20 border border-amber-700/40 text-[9px] font-mono text-amber-200"
              >
                {p.lbl}
              </button>
            ))}
          </div>
        </div>

        {/* H-Reverb Knobs */}
        <div className="p-3 grid grid-cols-5 gap-1 items-center flex-1">
          <RotaryKnob
            label="PRE-DLY"
            value={hVerb.preDelayMs}
            min={0}
            max={140}
            defaultValue={24}
            step={2}
            size={44}
            color="#fbbf24"
            formatValue={(v) => `${Math.round(v)}ms`}
            onChange={(v) => onUpdateHVerb({ enabled: true, preDelayMs: v })}
          />
          <RotaryKnob
            label="DECAY"
            value={hVerb.decaySec}
            min={0.4}
            max={4.5}
            defaultValue={1.8}
            step={0.1}
            size={48}
            color="#f59e0b"
            formatValue={(v) => `${v.toFixed(1)}s`}
            onChange={(v) => onUpdateHVerb({ enabled: true, decaySec: v })}
          />
          <RotaryKnob
            label="LO-CUT"
            value={hVerb.lowCutHz}
            min={40}
            max={500}
            defaultValue={150}
            step={10}
            size={42}
            color="#38bdf8"
            formatValue={(v) => `${Math.round(v)}Hz`}
            onChange={(v) => onUpdateHVerb({ enabled: true, lowCutHz: v })}
          />
          <RotaryKnob
            label="HI-DAMP"
            value={hVerb.hiDampHz}
            min={1800}
            max={15000}
            defaultValue={7500}
            step={200}
            size={42}
            color="#a855f7"
            formatValue={(v) => `${(v / 1000).toFixed(1)}k`}
            onChange={(v) => onUpdateHVerb({ enabled: true, hiDampHz: v })}
          />
          <RotaryKnob
            label={`${selectedChannel.shortTag.slice(0, 4)} SND`}
            value={Math.round(selectedChannel.fxSend * 100)}
            min={0}
            max={100}
            defaultValue={0}
            step={2}
            size={44}
            color="#c084fc"
            formatValue={(v) => `${Math.round(v)}%`}
            onChange={(v) => {
              onUpdateHVerb({ enabled: true });
              onUpdateChannel((c) => ({ ...c, fxSend: v / 100 }));
            }}
          />
        </div>

        <div className="px-3 py-1 bg-black/40 border-t border-amber-900/30 flex justify-between text-[10px] font-mono text-amber-200/70">
          <span>FOH Tip: Keep Reverb LO-CUT ~150Hz so vocals stay crisp</span>
          <span>RTN: {hVerb.returnDb.toFixed(1)} dB</span>
        </div>
      </div>

      {/* =====================================================================
          FX 2: WAVES H-DELAY HYBRID ANALOG / TAP DELAY
         ===================================================================== */}
      <div className="rounded-[4px] overflow-hidden border border-teal-700/50 bg-gradient-to-b from-[#172326] via-[#111a1d] to-[#0b1113] flex flex-col justify-between shadow-xl">
        {/* Waves H-Delay Header */}
        <div className="bg-gradient-to-r from-[#1f3136] via-[#162428] to-[#1f3136] border-b border-teal-900/60 px-2.5 py-1 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <button
              onClick={() => onUpdateHDelay({ enabled: !hDelay.enabled })}
              className={`px-2 py-0.5 rounded-[2px] font-mono font-black text-[10px] flex items-center gap-1 border ${
                hDelay.enabled
                  ? 'bg-teal-400 text-zinc-950 border-teal-200 shadow-[0_0_8px_rgba(45,212,191,0.6)]'
                  : 'bg-zinc-900 text-zinc-500 border-zinc-700'
              }`}
            >
              <Power className="w-3 h-3" />
              <span>{hDelay.enabled ? 'IN' : 'BYP'}</span>
            </button>
            <span className="font-mono font-black text-xs text-teal-200 tracking-wider">
              WAVES <span className="text-teal-400">H-DELAY</span>
            </span>
          </div>

          <div className="flex items-center gap-1">
            {SYNC_MODES.map((m) => (
              <button
                key={m}
                onClick={() => onUpdateHDelay({ enabled: true, syncMode: m })}
                className={`px-1.5 py-0.5 rounded-[2px] font-mono text-[9px] font-bold border ${
                  hDelay.syncMode === m
                    ? 'bg-teal-400 text-zinc-950 border-teal-200'
                    : 'bg-black/50 text-teal-200 border-teal-800/50'
                }`}
              >
                {m.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {/* H-Delay Controls + Tap Pad */}
        <div className="p-3 grid grid-cols-5 gap-1 items-center flex-1">
          <RotaryKnob
            label="DELAY MS"
            value={hDelay.timeMs}
            min={40}
            max={1000}
            defaultValue={280}
            step={5}
            size={46}
            color="#2dd4bf"
            formatValue={(v) =>
              hDelay.syncMode !== 'free'
                ? `${hDelay.syncMode}@${songBpm}`
                : `${Math.round(v)}ms`
            }
            onChange={(v) =>
              onUpdateHDelay({ enabled: true, syncMode: 'free', timeMs: v })
            }
          />
          <RotaryKnob
            label="FEEDBACK"
            value={hDelay.feedbackPct}
            min={0}
            max={82}
            defaultValue={28}
            step={2}
            size={46}
            color="#fbbf24"
            formatValue={(v) => `${Math.round(v)}%`}
            onChange={(v) => onUpdateHDelay({ enabled: true, feedbackPct: v })}
          />
          <RotaryKnob
            label="HIPASS"
            value={hDelay.hiPassHz}
            min={50}
            max={900}
            defaultValue={220}
            step={15}
            size={40}
            color="#38bdf8"
            formatValue={(v) => `${Math.round(v)}Hz`}
            onChange={(v) => onUpdateHDelay({ enabled: true, hiPassHz: v })}
          />
          <RotaryKnob
            label="LOPASS"
            value={hDelay.loPassHz}
            min={1200}
            max={12000}
            defaultValue={3800}
            step={150}
            size={40}
            color="#a855f7"
            formatValue={(v) => `${(v / 1000).toFixed(1)}k`}
            onChange={(v) => onUpdateHDelay({ enabled: true, loPassHz: v })}
          />
          <RotaryKnob
            label={`${selectedChannel.shortTag.slice(0, 4)} DLY`}
            value={Math.round(selectedChannel.delaySend * 100)}
            min={0}
            max={100}
            defaultValue={0}
            step={2}
            size={44}
            color="#2dd4bf"
            formatValue={(v) => `${Math.round(v)}%`}
            onChange={(v) => {
              onUpdateHDelay({ enabled: true });
              onUpdateChannel((c) => ({ ...c, delaySend: v / 100 }));
            }}
          />
        </div>

        <div className="px-3 py-1 bg-black/40 border-t border-teal-900/40 flex items-center justify-between text-[10px] font-mono">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => onUpdateHDelay({ pingPong: !hDelay.pingPong })}
              className={`px-2 py-0.5 rounded-[2px] border font-bold ${
                hDelay.pingPong
                  ? 'bg-teal-400 text-zinc-950 border-teal-200'
                  : 'bg-zinc-900 text-zinc-400 border-zinc-700'
              }`}
            >
              PING-PONG
            </button>
            <button
              onClick={() =>
                onUpdateHDelay({ loFiAnalog: hDelay.loFiAnalog > 0.3 ? 0 : 0.7 })
              }
              className={`px-2 py-0.5 rounded-[2px] border font-bold ${
                hDelay.loFiAnalog > 0.3
                  ? 'bg-amber-400 text-zinc-950 border-amber-200'
                  : 'bg-zinc-900 text-zinc-400 border-zinc-700'
              }`}
            >
              LO-FI
            </button>
          </div>

          <button
            onClick={handleTapTempo}
            className="px-3 py-0.5 rounded-[2px] bg-teal-500/20 hover:bg-teal-500/35 active:bg-teal-400 active:text-zinc-950 border border-teal-400/60 text-teal-200 font-bold transition"
          >
            TAP TEMPO
          </button>
        </div>
      </div>
    </div>
  );
};
