import React from 'react';
import { CheckCircle2, Circle, Sparkles } from 'lucide-react';
import {
  ChannelState,
  HDelayConfig,
  HVerbConfig,
  StartMixPresetMode,
  WavesPluginSlot,
} from '../types';

interface FromScratchGuideBarProps {
  presetMode: StartMixPresetMode;
  channels: ChannelState[];
  selectedChannel: ChannelState;
  hVerb: HVerbConfig;
  hDelay: HDelayConfig;
  activePlugin: WavesPluginSlot;
  onApplyPresetMode: (mode: StartMixPresetMode) => void;
  onSelectPlugin: (slot: WavesPluginSlot) => void;
}

export const FromScratchGuideBar: React.FC<FromScratchGuideBarProps> = ({
  presetMode,
  channels,
  selectedChannel,
  hVerb,
  hDelay,
  activePlugin,
  onApplyPresetMode,
  onSelectPlugin,
}) => {
  // Check live progress across the 7 real-world FOH mixing workflow stages!
  const gainDone = channels.some((c) => c.trimDb >= 16);
  const fadersUp = channels.some((c) => !c.muted && c.faderDb > -35);
  const hpfDone = channels.some((c) => c.hpfEnabled && c.hpfFreq >= 60);
  const eqDone = channels.some(
    (c) => c.eqEnabled && c.peq.some((b) => Math.abs(b.gainDb) >= 1.0)
  );
  const compDone = channels.some((c) => c.compEnabled && c.compRatio >= 2);
  const deEssDone = channels.some((c) => c.deEsserEnabled);
  const fxDone =
    channels.some((c) => c.fxSend > 0.05 || c.delaySend > 0.05) &&
    (hVerb.enabled || hDelay.enabled);

  const steps: {
    id: string;
    label: string;
    done: boolean;
    slot: WavesPluginSlot;
    tip: string;
  }[] = [
    {
      id: 'gain',
      label: '1. Gain & Fader',
      done: gainDone && fadersUp,
      slot: 'preamp',
      tip: 'Press PLAY, raise channel Fader to 0 dB & turn up W-73 PREAMP GAIN until Input Meter hits -18 to -12 dB!',
    },
    {
      id: 'hpf',
      label: '2. HPF / Phase',
      done: hpfDone,
      slot: 'preamp',
      tip: 'Turn on HPF in W-73 Preamp (~80–120 Hz on vocals/guitars, ~35 Hz on Kick/Bass) to clean stage rumble.',
    },
    {
      id: 'eq',
      label: '3. F6-RTA EQ',
      done: eqDone,
      slot: 'f6-eq',
      tip: 'Hold the 🎧 Listen button on any F6 band to solo problem mud/boxiness, then cut 3–5 dB!',
    },
    {
      id: 'comp',
      label: '4. CLA-76 Comp',
      done: compDone,
      slot: 'cla76-comp',
      tip: 'Switch CLA-76 ON, pick 4:1 ratio, dial Threshold until the cream VU needle kisses -3 to -6 dB GR, then add Makeup!',
    },
    {
      id: 'deess',
      label: '5. R-DeEsser',
      done: deEssDone,
      slot: 'r-deesser',
      tip: 'Enable R-DeEsser on Lead Vocal (~5.5–6.8 kHz) to tame sharp "S" consonants before sending to monitors/FX.',
    },
    {
      id: 'fx',
      label: '6. H-Verb / Delay',
      done: fxDone,
      slot: 'h-fx',
      tip: 'Open H-Verb & H-Delay, turn them ON, and raise VERB / DLY sends on CH 06 Lead Vocal & CH 02 Snare!',
    },
    {
      id: 'wedge',
      label: '7. Wedge GEQ',
      done: channels.some((c) => c.wedgeSend >= 0.4),
      slot: 'geq31',
      tip: 'Send CH 06 to WEDGE monitor and notch any ringing frequency on the Waves GEQ-31!',
    },
  ];

  const activeTip =
    steps.find((s) => s.slot === activePlugin && !s.done)?.tip ??
    steps.find((s) => !s.done)?.tip ??
    `All signal-chain stages active on ${selectedChannel.shortTag}! Fine-tune your FOH balance by ear.`;

  return (
    <div className="bg-[#10141d] border-b border-zinc-800 px-2.5 py-1.5 flex flex-col gap-1 select-none">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Console Start Mode Switcher */}
        <div className="flex items-center gap-1">
          <span className="text-[10px] font-mono uppercase text-zinc-400 mr-1">
            DESK SETUP:
          </span>
          <button
            onClick={() => onApplyPresetMode('zero-scratch')}
            className={`px-2 py-0.5 rounded-[2px] text-[10px] font-mono font-bold border transition ${
              presetMode === 'zero-scratch'
                ? 'bg-amber-400 text-zinc-950 border-amber-200'
                : 'bg-[#090c12] text-zinc-300 border-zinc-800 hover:border-amber-400/60'
            }`}
            title="True Blank Console: Gain 0 dB, Faders -∞, EQ Flat, Comp/DeEss/FX OFF — set everything yourself!"
          >
            1. ZEROED FROM SCRATCH
          </button>
          <button
            onClick={() => onApplyPresetMode('raw-faders-up')}
            className={`px-2 py-0.5 rounded-[2px] text-[10px] font-mono font-bold border transition ${
              presetMode === 'raw-faders-up'
                ? 'bg-sky-400 text-zinc-950 border-sky-200'
                : 'bg-[#090c12] text-zinc-300 border-zinc-800 hover:border-sky-400/60'
            }`}
            title="Raw Unmixed Audio Audible: Faders up & rough gain, but 0% EQ, 0% Comp, 0% De-Esser, 0% FX!"
          >
            2. RAW UNMIXED (FADERS UP)
          </button>
          <button
            onClick={() => onApplyPresetMode('pro-reference')}
            className={`px-2 py-0.5 rounded-[2px] text-[10px] font-mono font-bold border transition ${
              presetMode === 'pro-reference'
                ? 'bg-emerald-400 text-zinc-950 border-emerald-200'
                : 'bg-[#090c12] text-zinc-300 border-zinc-800 hover:border-emerald-400/60'
            }`}
            title="Load full FOH Engineer Reference Chain (Gain + HPF + EQ + CLA-76 + DeEsser + H-Verb/Delay)"
          >
            3. PRO REFERENCE MIX
          </button>
        </div>

        {/* Interactive Signal-Chain Stepper */}
        <div className="flex flex-wrap items-center gap-1">
          {steps.map((st) => (
            <button
              key={st.id}
              onClick={() => onSelectPlugin(st.slot)}
              className={`px-2 py-0.5 rounded-[2px] text-[10px] font-mono flex items-center gap-1 border transition ${
                st.done
                  ? 'bg-emerald-950/50 border-emerald-600/50 text-emerald-300'
                  : activePlugin === st.slot
                    ? 'bg-sky-500/20 border-sky-400 text-sky-200 font-bold'
                    : 'bg-[#090c12] border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
              title={st.tip}
            >
              {st.done ? (
                <CheckCircle2 className="w-3 h-3 text-emerald-400" />
              ) : (
                <Circle className="w-2.5 h-2.5 text-zinc-600" />
              )}
              <span>{st.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Contextual Coaching Prompt for Current Step */}
      <div className="flex items-center gap-1.5 text-[11px] text-amber-200/90 bg-amber-500/[0.07] border border-amber-500/20 rounded px-2 py-0.5">
        <Sparkles className="w-3 h-3 text-amber-400 shrink-0" />
        <span className="truncate">{activeTip}</span>
      </div>
    </div>
  );
};
