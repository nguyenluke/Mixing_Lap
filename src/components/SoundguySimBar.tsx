import React from 'react';
import { Radio, Zap, RotateCcw, Save, Volume2, Users, Mic2 } from 'lucide-react';
import { SoundguyTelemetry } from '../audio/SoundguyCareerEngine';
import {
  GigPhase,
  OscillatorMode,
  OscillatorState,
  StageCurveballType,
} from '../types';

interface SoundguySimBarProps {
  gigPhase: GigPhase;
  curveball: StageCurveballType;
  oscillator: OscillatorState;
  telemetry: SoundguyTelemetry;
  hasScene1: boolean;
  hasScene2: boolean;
  onSetGigPhase: (phase: GigPhase) => void;
  onTriggerCurveball: () => void;
  onClearCurveball: () => void;
  onUpdateOscillator: (patch: Partial<OscillatorState>) => void;
  onSaveScene: (slot: 1 | 2) => void;
  onLoadScene: (slot: 1 | 2) => void;
  onZeroDesk: () => void;
}

const GIG_STEPS: { id: GigPhase; label: string }[] = [
  { id: 'free-mix', label: 'FREE MIX' },
  { id: '1-system-tune', label: '1. PA TUNE' },
  { id: '2-line-check', label: '2. LINE CHK' },
  { id: '3-monitor-check', label: '3. MONITORS' },
  { id: '4-showtime', label: '4. SHOWTIME' },
];

const OSC_CYCLE: { mode: OscillatorMode; label: string }[] = [
  { mode: 'off', label: 'OSC: OFF' },
  { mode: 'pink-main', label: 'PINK → MAIN' },
  { mode: 'pink-wedge', label: 'PINK → WEDGE' },
  { mode: 'sine-finder', label: 'TONE FINDER' },
];

export const SoundguySimBar: React.FC<SoundguySimBarProps> = ({
  gigPhase,
  curveball,
  oscillator,
  telemetry,
  hasScene1,
  hasScene2,
  onSetGigPhase,
  onTriggerCurveball,
  onClearCurveball,
  onUpdateOscillator,
  onSaveScene,
  onLoadScene,
  onZeroDesk,
}) => {
  const moodColors = {
    info: 'border-sky-500/40 bg-sky-950/30 text-sky-200',
    happy: 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200',
    warn: 'border-amber-500/50 bg-amber-950/40 text-amber-200',
    urgent: 'border-red-500 bg-red-950/60 text-red-200 animate-pulse',
  };

  const cycleOsc = () => {
    const idx = OSC_CYCLE.findIndex((o) => o.mode === oscillator.mode);
    const next = OSC_CYCLE[(idx + 1) % OSC_CYCLE.length];
    onUpdateOscillator({ mode: next.mode });
  };

  const currentOscLabel =
    OSC_CYCLE.find((o) => o.mode === oscillator.mode)?.label ?? 'OSC: OFF';

  return (
    <div className="bg-[#0e1219] border-b border-zinc-800 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] select-none">
      {/* 1. Soundguy Shift / Gig Progression Selector */}
      <div className="flex items-center gap-1 bg-[#080a0f] border border-zinc-800 rounded p-0.5">
        {GIG_STEPS.map((st) => {
          const active = gigPhase === st.id;
          return (
            <button
              key={st.id}
              onClick={() => onSetGigPhase(st.id)}
              className={`px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold transition ${
                active
                  ? 'bg-sky-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {st.label}
            </button>
          );
        })}
      </div>

      {/* 2. Live Stage Talkback / Musician Request Radio Ticker + Stage Curveball Trigger */}
      <div className="flex-1 min-w-[260px] flex items-center gap-1.5">
        <div
          className={`flex-1 px-2.5 py-1 rounded border flex items-center gap-2 min-w-0 ${
            moodColors[telemetry.liveComms.mood]
          }`}
        >
          <Radio className="w-3.5 h-3.5 shrink-0" />
          <span className="font-mono font-bold uppercase text-[10px] shrink-0">
            [{telemetry.liveComms.sender}]:
          </span>
          <span className="truncate text-[11px]">{telemetry.liveComms.text}</span>
        </div>

        {curveball === 'none' ? (
          <button
            onClick={onTriggerCurveball}
            className="px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-mono font-bold text-[10px] flex items-center gap-1 shrink-0 transition"
            title="Throw a realistic live gig problem (Mic Cupping, Guitar Amp Creep, DI Buzz, PA Spill)!"
          >
            <Zap className="w-3 h-3" />
            <span>CURVEBALL!</span>
          </button>
        ) : (
          <button
            onClick={onClearCurveball}
            className="px-2 py-1 rounded bg-red-500/25 hover:bg-red-500/40 border border-red-400 text-red-200 font-mono font-bold text-[10px] shrink-0 transition"
            title="Ask Stage Tech to reset onstage mishap"
          >
            CLEAR MISHAP
          </button>
        )}
      </div>

      {/* 3. Pro FOH Utilities: Pink Noise / Tone Finder + Console Scenes + Live SPL & Vibe */}
      <div className="flex flex-wrap items-center gap-1.5">
        {/* Console Signal Generator */}
        <div className="flex items-center gap-1 bg-[#080a0f] border border-zinc-800 rounded px-1.5 py-0.5">
          <button
            onClick={cycleOsc}
            className={`px-1.5 py-0.5 rounded-[2px] font-mono font-bold text-[10px] flex items-center gap-1 transition ${
              oscillator.mode !== 'off'
                ? 'bg-pink-500 text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
            title="Console Test Signal Generator: Pink Noise to Main PA / Wedge or Sine Pitch Finder"
          >
            <Volume2 className="w-3 h-3" />
            <span>{currentOscLabel}</span>
          </button>

          {oscillator.mode === 'sine-finder' && (
            <div className="flex items-center gap-1 pl-1 border-l border-zinc-800">
              <input
                type="range"
                min={60}
                max={8000}
                step={10}
                value={oscillator.freqHz}
                onChange={(e) => onUpdateOscillator({ freqHz: Number(e.target.value) })}
                className="w-16 accent-pink-400 h-1"
                title="Sweep reference tone to match feedback pitch by ear!"
              />
              <span className="font-mono text-[9px] text-pink-300 w-11 text-right">
                {oscillator.freqHz}Hz
              </span>
            </div>
          )}
        </div>

        {/* Console Scene Snapshots (Scene 1 / Scene 2 / Zero Desk) */}
        <div className="hidden 2xl:flex items-center gap-1 bg-[#080a0f] border border-zinc-800 rounded px-1.5 py-0.5 font-mono text-[10px]">
          <button
            onClick={() => (hasScene1 ? onLoadScene(1) : onSaveScene(1))}
            onContextMenu={(e) => {
              e.preventDefault();
              onSaveScene(1);
            }}
            className={`px-1.5 py-0.5 rounded-[2px] flex items-center gap-0.5 ${
              hasScene1 ? 'bg-sky-500/20 text-sky-300' : 'text-zinc-400 hover:text-white'
            }`}
            title="Click to Save/Recall Scene 1 (Right-click to overwrite)"
          >
            <Save className="w-2.5 h-2.5" />
            <span>SCN1</span>
          </button>
          <button
            onClick={() => (hasScene2 ? onLoadScene(2) : onSaveScene(2))}
            onContextMenu={(e) => {
              e.preventDefault();
              onSaveScene(2);
            }}
            className={`px-1.5 py-0.5 rounded-[2px] flex items-center gap-0.5 ${
              hasScene2 ? 'bg-purple-500/20 text-purple-300' : 'text-zinc-400 hover:text-white'
            }`}
            title="Click to Save/Recall Scene 2 (Right-click to overwrite)"
          >
            <Save className="w-2.5 h-2.5" />
            <span>SCN2</span>
          </button>
          <button
            onClick={onZeroDesk}
            className="px-1.5 py-0.5 rounded-[2px] text-zinc-400 hover:text-amber-300 flex items-center gap-0.5"
            title="Zero Console EQ & Reset Mix"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            <span>ZERO</span>
          </button>
        </div>

        {/* FOH SPL dBA Meter + Band & Crowd Vibe Readout */}
        <div className="flex items-center gap-2 bg-[#06080c] border border-zinc-800 rounded px-2 py-0.5 font-mono">
          <div title="FOH Sound Pressure Level (Sweet spot: 90–100 dBA, Venue Limit: 102 dBA)">
            <span className="text-[9px] text-zinc-500 mr-1">SPL</span>
            <span
              className={`font-bold text-xs ${
                telemetry.splDba > 102.5
                  ? 'text-red-400 animate-pulse'
                  : telemetry.splDba >= 89
                    ? 'text-emerald-400'
                    : 'text-zinc-300'
              }`}
            >
              {telemetry.splDba}
            </span>
            <span className="text-[9px] text-zinc-500 ml-0.5">dBA</span>
          </div>

          <div className="h-3 w-px bg-zinc-800" />

          <div className="flex items-center gap-1" title="On-Stage Band Monitor Satisfaction">
            <Mic2 className="w-3 h-3 text-amber-400" />
            <span className="text-[10px] text-amber-300 font-bold">
              {telemetry.bandHappyPct}%
            </span>
          </div>

          <div className="flex items-center gap-1" title="Audience & Venue Promoter Vibe">
            <Users className="w-3 h-3 text-sky-400" />
            <span className="text-[10px] text-sky-300 font-bold">
              {telemetry.crowdHappyPct}%
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
