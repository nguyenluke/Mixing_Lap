import React, { useRef } from 'react';
import { Upload, Mic, Sliders } from 'lucide-react';
import {
  BusState,
  ChannelState,
  FeedbackTelemetry,
  MicPolarPattern,
  ScribbleColor,
  SendsOnFadersMode,
  WavesPluginSlot,
} from '../types';
import {
  HardwareFader,
  MiniEQThumb,
  PeakHoldMeter,
  RotaryKnob,
} from './ConsoleHardware';

const SCRIBBLE_STYLES: Record<ScribbleColor, { bar: string; text: string }> = {
  red: { bar: 'bg-red-500', text: 'text-red-300' },
  orange: { bar: 'bg-orange-500', text: 'text-orange-300' },
  yellow: { bar: 'bg-amber-400', text: 'text-amber-200' },
  green: { bar: 'bg-emerald-500', text: 'text-emerald-300' },
  cyan: { bar: 'bg-sky-400', text: 'text-sky-200' },
  blue: { bar: 'bg-blue-500', text: 'text-blue-300' },
  magenta: { bar: 'bg-fuchsia-500', text: 'text-fuchsia-300' },
  purple: { bar: 'bg-purple-500', text: 'text-purple-300' },
  white: { bar: 'bg-slate-200', text: 'text-white' },
};

/* Compact Horizontal Send Bar (like Studio One / Reaper / Logic Send Slots) */
const SendSlotBar: React.FC<{
  label: string;
  value: number;
  max: number;
  colorClass: string;
  onChange: (v: number) => void;
}> = ({ label, value, max, colorClass, onChange }) => {
  const dragRef = useRef<{ startX: number; startVal: number } | null>(null);
  const pct = Math.max(0, Math.min(100, (value / max) * 100));

  return (
    <div
      onDoubleClick={() => onChange(0)}
      onPointerDown={(e) => {
        dragRef.current = { startX: e.clientX, startVal: value };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!dragRef.current) return;
        const dx = e.clientX - dragRef.current.startX;
        const next = Math.max(0, Math.min(max, dragRef.current.startVal + (dx / 75) * max));
        onChange(+next.toFixed(2));
      }}
      onPointerUp={() => {
        dragRef.current = null;
      }}
      className="relative h-[16px] w-full rounded-[2px] bg-[#070a10] border border-zinc-800 overflow-hidden cursor-ew-resize select-none touch-none"
      title={`${label} Send (drag left/right, double-click to zero)`}
    >
      <div className={`h-full ${colorClass} opacity-45`} style={{ width: `${pct}%` }} />
      <div className="absolute inset-0 px-1 flex items-center justify-between text-[9px] font-mono">
        <span className="text-zinc-300 font-semibold">{label}</span>
        <span className="text-zinc-200">{Math.round((value / 1.0) * 100)}%</span>
      </div>
    </div>
  );
};

function sendLinearToDb(val: number): number {
  if (val <= 0.002) return -60;
  return Math.max(-60, Math.min(10, +(20 * Math.log10(val)).toFixed(1)));
}

function sendDbToLinear(db: number, maxLin = 1.2): number {
  if (db <= -59) return 0;
  return Math.max(0, Math.min(maxLin, +Math.pow(10, db / 20).toFixed(3)));
}

interface ConsoleStripProps {
  channel: ChannelState;
  isSelected: boolean;
  blindEarMode: boolean;
  sendsOnFaders?: SendsOnFadersMode;
  levelDb: number;
  gainReductionDb: number;
  onSelect: () => void;
  onOpenPlugin: (slot: WavesPluginSlot) => void;
  onUpdate: (updater: (ch: ChannelState) => ChannelState) => void;
  onToggleLiveMic: () => void;
  onUploadFile: (file: File) => void;
}

export const ConsoleStrip: React.FC<ConsoleStripProps> = React.memo(({
  channel,
  isSelected,
  blindEarMode,
  sendsOnFaders = 'off',
  levelDb,
  gainReductionDb,
  onSelect,
  onOpenPlugin,
  onUpdate,
  onToggleLiveMic,
  onUploadFile,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const scribble = SCRIBBLE_STYLES[channel.color];
  const isLiveMic = channel.voiceProfileId === 'live-user-mic';

  return (
    <div
      className={`w-[98px] shrink-0 flex flex-col justify-between bg-[#141820] border transition select-none ${
        isSelected
          ? 'border-sky-400 shadow-[inset_0_0_12px_rgba(56,189,248,0.12)]'
          : 'border-zinc-800/90 hover:border-zinc-700'
      }`}
    >
      {/* 1. Top Preamp / Input Section */}
      <div className="p-1.5 space-y-1 border-b border-zinc-800/90">
        {/* Input Source & Custom Stem / Live Mic Mini Buttons */}
        <div className="flex items-center justify-between gap-0.5">
          {channel.isVocalMic ? (
            <button
              onClick={() => {
                const order: MicPolarPattern[] = ['cardioid', 'supercardioid', 'omni'];
                const next = order[(order.indexOf(channel.micPolar) + 1) % order.length];
                onUpdate((c) => ({ ...c, micPolar: next }));
              }}
              className="px-1 py-0.5 rounded-[2px] bg-[#090c12] border border-zinc-800 text-[8px] font-mono text-zinc-300 hover:border-sky-400 uppercase flex-1 truncate"
              title="Click to cycle Mic Polar Pattern (Cardioid / Supercardioid / Omni)"
            >
              {channel.micPolar === 'supercardioid' ? 'SUP-C' : channel.micPolar.slice(0, 4)}
            </button>
          ) : (
            <span className="px-1 py-0.5 rounded-[2px] bg-[#090c12] border border-zinc-800/80 text-[8px] font-mono text-zinc-500 flex-1 text-center">
              LINE/DI
            </span>
          )}

          <button
            onClick={onToggleLiveMic}
            className={`p-0.5 rounded-[2px] border ${
              isLiveMic
                ? 'bg-emerald-500 text-zinc-950 border-emerald-300'
                : 'bg-[#090c12] text-zinc-500 border-zinc-800 hover:text-zinc-200'
            }`}
            title="Toggle Live Physical Microphone Input on this strip"
          >
            <Mic className="w-2.5 h-2.5" />
          </button>

          <button
            onClick={() => fileRef.current?.click()}
            className="p-0.5 rounded-[2px] bg-[#090c12] text-zinc-500 border border-zinc-800 hover:text-sky-300"
            title="Load custom WAV/MP3 stem into this channel"
          >
            <Upload className="w-2.5 h-2.5" />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadFile(f);
            }}
          />
        </div>

        {/* Trim Rotary Encoder + Polarity & HPF Buttons */}
        <div className="flex items-center justify-between pt-0.5">
          <RotaryKnob
            label="GAIN"
            value={channel.trimDb}
            min={-6}
            max={44}
            defaultValue={24}
            step={0.5}
            size={36}
            color="#f87171"
            formatValue={(v) => `${v > 0 ? '+' : ''}${Math.round(v)}`}
            onChange={(v) => onUpdate((c) => ({ ...c, trimDb: v }))}
          />

          <div className="flex flex-col gap-1">
            <button
              onClick={() => onUpdate((c) => ({ ...c, phaseInvert: !c.phaseInvert }))}
              className={`px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold border ${
                channel.phaseInvert
                  ? 'bg-amber-400 text-zinc-950 border-amber-300'
                  : 'bg-[#090c12] text-zinc-500 border-zinc-800 hover:text-zinc-300'
              }`}
              title="180° Polarity Invert"
            >
              Ø
            </button>
            <button
              onClick={() => onUpdate((c) => ({ ...c, hpfEnabled: !c.hpfEnabled }))}
              className={`px-1 py-0.5 rounded-[2px] text-[8px] font-mono font-bold border ${
                channel.hpfEnabled
                  ? 'bg-sky-500/25 text-sky-300 border-sky-400/70'
                  : 'bg-[#090c12] text-zinc-500 border-zinc-800 hover:text-zinc-300'
              }`}
              title={`High-Pass Filter (${channel.hpfFreq} Hz)`}
            >
              LC
            </button>
          </div>
        </div>
      </div>

      {/* 2. Waves SuperRack Insert Slots (Mini EQ + Quick Plugin Slot Pills + GR Bar) */}
      <div className="p-1.5 space-y-1 border-b border-zinc-800/90">
        <MiniEQThumb
          hpfEnabled={channel.hpfEnabled}
          hpfFreq={channel.hpfFreq}
          peq={channel.eqEnabled ? channel.peq : []}
          blindEarMode={blindEarMode}
          isSelected={isSelected}
          onClick={() => onOpenPlugin('f6-eq')}
        />

        {/* Waves Insert Rack Quick Buttons (73 Pre, F6 EQ, CLA-76, R-DS) */}
        <div className="grid grid-cols-4 gap-0.5 text-[8px] font-mono font-bold">
          <button
            onClick={() => onOpenPlugin('preamp')}
            className={`py-0.5 rounded-[1px] border ${
              channel.hpfEnabled || channel.analogDrive > 0.05
                ? 'bg-red-500/25 text-red-200 border-red-500/50'
                : 'bg-[#080b11] text-zinc-500 border-zinc-800 hover:text-zinc-200'
            }`}
            title="Open Waves W-73 Preamp & Filters"
          >
            73
          </button>
          <button
            onClick={() => onOpenPlugin('f6-eq')}
            className={`py-0.5 rounded-[1px] border ${
              channel.eqEnabled
                ? 'bg-sky-500/25 text-sky-200 border-sky-400/60'
                : 'bg-[#080b11] text-zinc-500 border-zinc-800 hover:text-zinc-200'
            }`}
            title="Open Waves F6-RTA Surgical EQ"
          >
            F6
          </button>
          <button
            onClick={() => onOpenPlugin('cla76-comp')}
            className={`py-0.5 rounded-[1px] border ${
              channel.compEnabled
                ? 'bg-amber-500/25 text-amber-200 border-amber-400/60'
                : 'bg-[#080b11] text-zinc-500 border-zinc-800 hover:text-zinc-200'
            }`}
            title="Open Waves CLA-76 FET Compressor & Gate"
          >
            76
          </button>
          <button
            onClick={() => onOpenPlugin('r-deesser')}
            className={`py-0.5 rounded-[1px] border ${
              channel.deEsserEnabled
                ? 'bg-blue-500/25 text-blue-200 border-blue-400/60'
                : 'bg-[#080b11] text-zinc-500 border-zinc-800 hover:text-zinc-200'
            }`}
            title="Open Waves R-DeEsser"
          >
            DS
          </button>
        </div>

        {/* Compressor GR Horizontal Mini Bar */}
        <div className="h-[4px] w-full bg-[#070a10] rounded-[1px] border border-zinc-800/80 overflow-hidden flex justify-end">
          <div
            className="h-full bg-amber-400 transition-all duration-75"
            style={{
              width: `${Math.min(100, (channel.compEnabled ? gainReductionDb : 0) * 8)}%`,
            }}
          />
        </div>
      </div>

      {/* 3. Studio One / WING Send Slots (Wedge + H-Verb + H-Delay) + Pan */}
      <div className="p-1.5 space-y-1 border-b border-zinc-800/90">
        <SendSlotBar
          label="MON"
          value={channel.wedgeSend}
          max={1.2}
          colorClass="bg-amber-400"
          onChange={(v) => onUpdate((c) => ({ ...c, wedgeSend: v }))}
        />
        <SendSlotBar
          label="VRB"
          value={channel.fxSend}
          max={1.0}
          colorClass="bg-purple-400"
          onChange={(v) => onUpdate((c) => ({ ...c, fxSend: v }))}
        />
        <SendSlotBar
          label="DLY"
          value={channel.delaySend}
          max={1.0}
          colorClass="bg-teal-400"
          onChange={(v) => onUpdate((c) => ({ ...c, delaySend: v }))}
        />

        <div className="pt-0.5 flex justify-center">
          <RotaryKnob
            label="PAN"
            value={channel.pan}
            min={-1}
            max={1}
            defaultValue={0}
            bipolar
            step={0.05}
            size={32}
            color="#38bdf8"
            formatValue={(v) =>
              Math.abs(v) < 0.04
                ? 'C'
                : v < 0
                  ? `L${Math.round(Math.abs(v) * 64)}`
                  : `R${Math.round(v * 64)}`
            }
            onChange={(v) => onUpdate((c) => ({ ...c, pan: v }))}
          />
        </div>
      </div>

      {/* 4. Illuminated Console Buttons (SELECT, BYP [No Change], SOLO/PFL, MUTE) */}
      <div className="px-1.5 pt-1.5 space-y-1">
        <div className="grid grid-cols-3 gap-1">
          <button
            onClick={onSelect}
            className={`col-span-2 py-0.5 rounded-[2px] text-[9px] font-mono font-black tracking-wider border transition ${
              isSelected
                ? 'bg-sky-400 text-zinc-950 border-sky-200 shadow-[0_0_8px_rgba(56,189,248,0.5)]'
                : 'bg-[#0b0e14] text-zinc-400 border-zinc-800 hover:text-zinc-200'
            }`}
          >
            SELECT
          </button>
          <button
            onClick={() => onUpdate((c) => ({ ...c, channelBypass: !c.channelBypass }))}
            className={`py-0.5 rounded-[2px] text-[8px] font-mono font-black border transition ${
              channel.channelBypass
                ? 'bg-purple-500 text-white border-purple-300'
                : 'bg-[#0b0e14] text-zinc-500 border-zinc-800 hover:text-purple-300'
            }`}
            title="Toggle this channel between With Changes and No Change (Raw)"
          >
            {channel.channelBypass ? 'RAW' : 'BYP'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1">
          <button
            onClick={() => onUpdate((c) => ({ ...c, soloPFL: !c.soloPFL }))}
            className={`py-0.5 rounded-[2px] text-[9px] font-mono font-black border transition ${
              channel.soloPFL
                ? 'bg-amber-400 text-zinc-950 border-amber-200 shadow-[0_0_8px_rgba(251,191,36,0.55)]'
                : 'bg-[#0b0e14] text-zinc-400 border-zinc-800 hover:text-amber-300'
            }`}
            title="Solo / Pre-Fader Cue Listen"
          >
            SOLO
          </button>
          <button
            onClick={() => onUpdate((c) => ({ ...c, muted: !c.muted }))}
            className={`py-0.5 rounded-[2px] text-[9px] font-mono font-black border transition ${
              channel.muted
                ? 'bg-red-600 text-white border-red-400 shadow-[0_0_8px_rgba(239,68,68,0.6)]'
                : 'bg-[#0b0e14] text-zinc-400 border-zinc-800 hover:text-red-300'
            }`}
          >
            MUTE
          </button>
        </div>
      </div>

      {/* 5. Calibrated 3D Motorized Fader (Supports SENDS ON FADERS Flip!) + Peak-Hold Meter */}
      {(() => {
        const activeFaderDb =
          sendsOnFaders === 'wedge'
            ? sendLinearToDb(channel.wedgeSend)
            : sendsOnFaders === 'hverb'
              ? sendLinearToDb(channel.fxSend)
              : sendsOnFaders === 'hdelay'
                ? sendLinearToDb(channel.delaySend)
                : channel.faderDb;

        const activeCap: 'silver' | 'amber' | 'red' | 'cyan' =
          sendsOnFaders === 'wedge'
            ? 'amber'
            : sendsOnFaders === 'hverb'
              ? 'red'
              : sendsOnFaders === 'hdelay'
                ? 'cyan'
                : 'silver';

        return (
          <>
            <div className="px-1.5 py-1.5 flex items-center justify-around">
              <HardwareFader
                valueDb={activeFaderDb}
                height={166}
                capColor={activeCap}
                onChange={(db) => {
                  if (sendsOnFaders === 'wedge') {
                    onUpdate((c) => ({ ...c, wedgeSend: sendDbToLinear(db, 1.2) }));
                  } else if (sendsOnFaders === 'hverb') {
                    onUpdate((c) => ({ ...c, fxSend: sendDbToLinear(db, 1.0) }));
                  } else if (sendsOnFaders === 'hdelay') {
                    onUpdate((c) => ({ ...c, delaySend: sendDbToLinear(db, 1.0) }));
                  } else {
                    onUpdate((c) => ({ ...c, faderDb: db }));
                  }
                }}
              />
              <PeakHoldMeter levelDb={levelDb} height={166} muted={channel.muted} />
            </div>

            <div className="text-center font-mono text-[10px] text-zinc-300 pb-1">
              {sendsOnFaders !== 'off' ? (
                <span className="text-amber-300 font-bold">
                  {activeFaderDb <= -59 ? '-∞' : `${activeFaderDb > 0 ? '+' : ''}${activeFaderDb.toFixed(1)}`}
                </span>
              ) : channel.faderDb <= -59 ? (
                '-∞'
              ) : (
                `${channel.faderDb > 0 ? '+' : ''}${channel.faderDb.toFixed(1)}`
              )}
            </div>
          </>
        );
      })()}

      {/* 6. Behringer WING / X32 Backlit Color LCD Scribble Strip */}
      <div className="bg-[#07090e] border-t border-zinc-800">
        <div className={`h-[4px] w-full ${scribble.bar}`} />
        <div className="px-1.5 py-1 text-center">
          <div className="text-[8px] font-mono text-zinc-500 leading-none flex justify-between">
            <span>CH0{channel.index}</span>
            <span className="text-zinc-400 uppercase">{channel.subgroup.slice(0, 3)}</span>
          </div>
          <div className={`text-[10px] font-mono font-bold truncate mt-0.5 ${scribble.text}`}>
            {channel.customFileName ? channel.customFileName.slice(0, 9) : channel.shortTag}
          </div>
        </div>
      </div>
    </div>
  );
});

/* ============================================================================
 * MASTER / AUX / FX BUS HARDWARE STRIP
 * ========================================================================== */
interface MasterBusStripProps {
  busTag: string;
  title: string;
  pluginButtonLabel?: string;
  capColor: 'amber' | 'cyan' | 'red';
  scribbleColor: ScribbleColor;
  faderDb: number;
  muted: boolean;
  levelLeftDb: number;
  levelRightDb?: number;
  feedback?: FeedbackTelemetry;
  onOpenGEQ?: () => void;
  onChangeFader: (db: number) => void;
  onToggleMute: () => void;
}

export const MasterBusStrip: React.FC<MasterBusStripProps> = ({
  busTag,
  title,
  pluginButtonLabel = '31-GEQ',
  capColor,
  scribbleColor,
  faderDb,
  muted,
  levelLeftDb,
  levelRightDb,
  feedback,
  onOpenGEQ,
  onChangeFader,
  onToggleMute,
}) => {
  const scribble = SCRIBBLE_STYLES[scribbleColor];

  return (
    <div className="w-[98px] shrink-0 flex flex-col justify-between bg-[#161b24] border border-zinc-700/80 select-none">
      <div className="p-1.5 space-y-1.5 border-b border-zinc-800">
        <div className="text-[9px] font-mono font-bold text-center text-zinc-300 bg-[#090c12] py-1 rounded-[2px] border border-zinc-800">
          {busTag}
        </div>

        {onOpenGEQ && (
          <button
            onClick={onOpenGEQ}
            className="w-full py-1.5 px-1 rounded-[2px] bg-[#0b0f17] hover:bg-zinc-800 border border-zinc-700 text-[9px] font-mono font-bold text-sky-300 flex items-center justify-center gap-1 transition"
          >
            <Sliders className="w-3 h-3" />
            <span>{pluginButtonLabel}</span>
          </button>
        )}

        {feedback && (
          <div
            className={`py-1 px-1 rounded-[2px] text-[8px] font-mono font-bold text-center border ${
              feedback.activeState === 'howling'
                ? 'bg-red-950 border-red-500 text-red-300 animate-pulse'
                : feedback.activeState === 'ringing'
                  ? 'bg-amber-950 border-amber-500 text-amber-300'
                  : 'bg-emerald-950/60 border-emerald-700/50 text-emerald-300'
            }`}
          >
            {feedback.activeState === 'howling'
              ? 'FB HOWL!'
              : feedback.activeState === 'ringing'
                ? 'FB RING'
                : 'STABLE'}
          </div>
        )}
      </div>

      <div className="px-1.5 pt-2">
        <button
          onClick={onToggleMute}
          className={`w-full py-1 rounded-[2px] text-[9px] font-mono font-black border transition ${
            muted
              ? 'bg-red-600 text-white border-red-400 shadow-[0_0_8px_rgba(239,68,68,0.6)]'
              : 'bg-[#0b0e14] text-zinc-400 border-zinc-800 hover:text-red-300'
          }`}
        >
          MUTE
        </button>
      </div>

      <div className="px-1.5 py-1.5 flex items-center justify-around">
        <HardwareFader
          valueDb={faderDb}
          height={166}
          capColor={capColor}
          onChange={onChangeFader}
        />
        <PeakHoldMeter
          levelDb={levelLeftDb}
          levelRightDb={levelRightDb}
          height={166}
          muted={muted}
        />
      </div>

      <div className="text-center font-mono text-[10px] text-zinc-200 font-bold pb-1">
        {faderDb <= -59 ? '-∞' : `${faderDb > 0 ? '+' : ''}${faderDb.toFixed(1)}`}
      </div>

      <div className="bg-[#07090e] border-t border-zinc-800">
        <div className={`h-[4px] w-full ${scribble.bar}`} />
        <div className="px-1.5 py-1 text-center">
          <div className="text-[8px] font-mono text-zinc-500 leading-none">{busTag}</div>
          <div className={`text-[10px] font-mono font-bold truncate mt-0.5 ${scribble.text}`}>
            {title}
          </div>
        </div>
      </div>
    </div>
  );
};
