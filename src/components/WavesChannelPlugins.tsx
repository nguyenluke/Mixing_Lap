import React, { useEffect, useRef, useState } from 'react';
import { Power, Headphones, RotateCcw } from 'lucide-react';
import { audioEngine } from '../audio/AudioContextManager';
import { DEFAULT_PEQ_BANDS } from '../presets/songSessions';
import { ChannelState, FeedbackTelemetry, MicPolarPattern, PEQBand } from '../types';
import { RotaryKnob } from './ConsoleHardware';

/* ============================================================================
 * SHARED WAVES SUPERRACK PLUGIN CHROME HEADER BAR
 * ========================================================================== */
export const WavesPluginShell: React.FC<{
  pluginCode: string;
  pluginSubtitle: string;
  channelLabel: string;
  enabled: boolean;
  onToggleEnabled: () => void;
  onReset: () => void;
  presets?: { label: string; apply: () => void }[];
  faceplateClass?: string;
  children: React.ReactNode;
}> = ({
  pluginCode,
  pluginSubtitle,
  channelLabel,
  enabled,
  onToggleEnabled,
  onReset,
  presets = [],
  faceplateClass = 'bg-[#1a1f29]',
  children,
}) => {
  return (
    <div className="rounded-[4px] overflow-hidden border border-zinc-700 shadow-2xl flex flex-col h-full select-none">
      {/* Authentic Waves Silver/Graphite Top Toolbar */}
      <div className="bg-gradient-to-b from-[#3b4252] via-[#2b303c] to-[#1f242d] border-b border-black/80 px-2.5 py-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2">
          <button
            onClick={onToggleEnabled}
            className={`px-2 py-0.5 rounded-[2px] font-mono font-black text-[10px] flex items-center gap-1 border transition ${
              enabled
                ? 'bg-sky-400 text-zinc-950 border-sky-200 shadow-[0_0_8px_rgba(56,189,248,0.6)]'
                : 'bg-zinc-900 text-zinc-500 border-zinc-700'
            }`}
            title="Plugin In / Bypass"
          >
            <Power className="w-3 h-3" />
            <span>{enabled ? 'IN' : 'BYP'}</span>
          </button>

          <div className="flex items-baseline gap-1.5">
            <span className="font-black tracking-wider text-white font-mono text-xs">
              WAVES <span className="text-sky-300">{pluginCode}</span>
            </span>
            <span className="text-[10px] text-zinc-300 hidden sm:inline">
              {pluginSubtitle}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {presets.length > 0 && (
            <select
              defaultValue=""
              onChange={(e) => {
                const idx = Number(e.target.value);
                if (!Number.isNaN(idx) && presets[idx]) {
                  presets[idx].apply();
                }
                e.target.value = '';
              }}
              className="bg-[#141820] border border-zinc-600 rounded-[2px] px-2 py-0.5 text-[10px] font-mono text-zinc-200"
            >
              <option value="" disabled>
                Load Preset...
              </option>
              {presets.map((p, i) => (
                <option key={p.label} value={i}>
                  {p.label}
                </option>
              ))}
            </select>
          )}

          <button
            onClick={onReset}
            className="px-1.5 py-0.5 rounded-[2px] bg-[#141820] hover:bg-zinc-800 border border-zinc-600 text-[10px] font-mono text-zinc-300 flex items-center gap-1"
            title="Reset plugin parameters to default"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            <span>RESET</span>
          </button>

          <span className="px-2 py-0.5 rounded-[2px] bg-black/60 border border-zinc-700 font-mono text-[10px] text-amber-300 font-bold">
            {channelLabel}
          </span>
        </div>
      </div>

      {/* Hardware Plugin Faceplate */}
      <div className={`flex-1 p-3 relative ${faceplateClass}`}>{children}</div>
    </div>
  );
};

/* ============================================================================
 * 1. WAVES SCHEPS 73 / SSL EV2 PREAMP, INPUT GAIN-STAGING & FILTERS
 * ========================================================================== */
export const WavesPreampPlugin: React.FC<{
  channel: ChannelState;
  inputLevelDb: number;
  blindEarMode: boolean;
  onUpdate: (updater: (c: ChannelState) => ChannelState) => void;
}> = ({ channel, inputLevelDb, blindEarMode, onUpdate }) => {
  const meterTicks = [-36, -24, -18, -12, -6, -2];

  return (
    <WavesPluginShell
      pluginCode="W-73 PREAMP"
      pluginSubtitle="Class-A Console Mic Preamp, Harmonic Drive & Filters"
      channelLabel={`CH 0${channel.index} • ${channel.shortTag}`}
      enabled={true}
      onToggleEnabled={() => {}}
      onReset={() =>
        onUpdate((c) => ({
          ...c,
          trimDb: 0,
          pad20Db: false,
          analogDrive: 0,
          phaseInvert: false,
          hpfEnabled: false,
          hpfFreq: 80,
          lpfEnabled: false,
          lpfFreq: 18000,
        }))
      }
      presets={[
        {
          label: 'Clean Vocal Mic (+26dB, HPF 95Hz)',
          apply: () =>
            onUpdate((c) => ({
              ...c,
              trimDb: 26,
              pad20Db: false,
              analogDrive: 0.15,
              hpfEnabled: true,
              hpfFreq: 95,
            })),
        },
        {
          label: 'Punchy Kick / Bass (+24dB, Warm Drive)',
          apply: () =>
            onUpdate((c) => ({
              ...c,
              trimDb: 24,
              pad20Db: false,
              analogDrive: 0.35,
              hpfEnabled: true,
              hpfFreq: 35,
            })),
        },
        {
          label: 'Zero Preamp (0dB Raw)',
          apply: () =>
            onUpdate((c) => ({
              ...c,
              trimDb: 0,
              analogDrive: 0,
              hpfEnabled: false,
              lpfEnabled: false,
            })),
        },
      ]}
      faceplateClass="bg-gradient-to-b from-[#2c3746] via-[#232c38] to-[#1b222c]"
    >
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 h-full items-center">
        {/* Left: Stepped Red Neve Preamp Gain + Live Input Gain-Staging Meter */}
        <div className="md:col-span-5 bg-[#19202a] border border-slate-600/60 rounded p-3 flex items-center justify-around shadow-inner">
          <RotaryKnob
            label="PREAMP GAIN"
            value={channel.trimDb}
            min={-12}
            max={48}
            defaultValue={24}
            step={1}
            size={64}
            color="#ef4444"
            formatValue={(v) => `${v > 0 ? '+' : ''}${Math.round(v)} dB`}
            onChange={(v) => onUpdate((c) => ({ ...c, trimDb: v }))}
          />

          <RotaryKnob
            label="THD DRIVE"
            value={Math.round(channel.analogDrive * 100)}
            min={0}
            max={100}
            defaultValue={0}
            step={2}
            size={52}
            color="#f59e0b"
            formatValue={(v) => `${Math.round(v)}%`}
            onChange={(v) => onUpdate((c) => ({ ...c, analogDrive: v / 100 }))}
          />

          {/* Gain-Staging Sweet-Spot Input Meter */}
          <div className="flex flex-col items-center">
            <span className="text-[9px] font-mono text-slate-300 mb-1">INPUT LVL</span>
            <div className="bg-[#0b0e14] border border-slate-700 rounded p-1.5 flex flex-col-reverse gap-1.5">
              {meterTicks.map((t) => {
                const lit = inputLevelDb >= t;
                const isSweet = t === -18 || t === -12;
                const col =
                  t >= -2
                    ? lit
                      ? 'bg-red-500'
                      : 'bg-red-950/40'
                    : isSweet
                      ? lit
                        ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]'
                        : 'bg-emerald-950/40'
                      : lit
                        ? 'bg-amber-300'
                        : 'bg-slate-800';
                return (
                  <div key={t} className="flex items-center gap-1.5">
                    <div className={`w-3.5 h-2 rounded-[1px] ${col}`} />
                    <span
                      className={`text-[8px] font-mono ${
                        isSweet ? 'text-emerald-300 font-bold' : 'text-slate-400'
                      }`}
                    >
                      {t}
                    </span>
                  </div>
                );
              })}
            </div>
            <span className="text-[8px] font-mono text-emerald-300 mt-1">
              AIM: -18..-12
            </span>
          </div>
        </div>

        {/* Center: Hardware Toggle Switches (PAD, PHASE, POLAR) */}
        <div className="md:col-span-3 bg-[#19202a] border border-slate-600/60 rounded p-3 flex flex-col justify-between gap-2">
          <span className="text-[9px] font-mono uppercase tracking-wider text-slate-300 text-center">
            MIC &amp; INPUT SWITCHES
          </span>
          <button
            onClick={() => onUpdate((c) => ({ ...c, pad20Db: !c.pad20Db }))}
            className={`py-1.5 rounded font-mono font-bold text-[10px] border transition ${
              channel.pad20Db
                ? 'bg-red-500 text-white border-red-300'
                : 'bg-[#0e131a] text-slate-300 border-slate-700'
            }`}
          >
            PAD -20 dB: {channel.pad20Db ? 'IN' : 'OUT'}
          </button>

          <button
            onClick={() => onUpdate((c) => ({ ...c, phaseInvert: !c.phaseInvert }))}
            className={`py-1.5 rounded font-mono font-bold text-[10px] border transition ${
              channel.phaseInvert
                ? 'bg-amber-400 text-zinc-950 border-amber-200'
                : 'bg-[#0e131a] text-slate-300 border-slate-700'
            }`}
          >
            Ø POLARITY: {channel.phaseInvert ? '180° INV' : '0° NORM'}
          </button>

          {channel.isVocalMic && (
            <select
              value={channel.micPolar}
              onChange={(e) =>
                onUpdate((c) => ({ ...c, micPolar: e.target.value as MicPolarPattern }))
              }
              className="bg-[#0e131a] border border-slate-700 rounded py-1 px-2 text-[10px] font-mono text-sky-300"
            >
              <option value="cardioid">Mic: Cardioid</option>
              <option value="supercardioid">Mic: Supercardioid</option>
              <option value="omni">Mic: Omnidirectional</option>
            </select>
          )}
        </div>

        {/* Right: 18dB/Oct High-Pass & Low-Pass Filter Section */}
        <div className="md:col-span-4 bg-[#19202a] border border-slate-600/60 rounded p-3 flex items-center justify-around">
          <div className="flex flex-col items-center gap-1.5">
            <RotaryKnob
              label="HPF (LO-CUT)"
              value={channel.hpfFreq}
              min={20}
              max={360}
              defaultValue={90}
              step={2}
              size={54}
              color={channel.hpfEnabled ? '#38bdf8' : '#475569'}
              formatValue={(v) =>
                !channel.hpfEnabled ? 'BYP' : blindEarMode ? 'ACTIVE' : `${Math.round(v)} Hz`
              }
              onChange={(v) => onUpdate((c) => ({ ...c, hpfEnabled: true, hpfFreq: v }))}
            />
            <button
              onClick={() => onUpdate((c) => ({ ...c, hpfEnabled: !c.hpfEnabled }))}
              className={`px-2.5 py-0.5 rounded text-[9px] font-mono font-bold border ${
                channel.hpfEnabled
                  ? 'bg-sky-400 text-zinc-950 border-sky-200'
                  : 'bg-[#0e131a] text-slate-400 border-slate-700'
              }`}
            >
              HPF {channel.hpfEnabled ? 'IN' : 'OFF'}
            </button>
          </div>

          <div className="flex flex-col items-center gap-1.5">
            <RotaryKnob
              label="LPF (HI-CUT)"
              value={channel.lpfFreq}
              min={2500}
              max={20000}
              defaultValue={18000}
              step={100}
              size={54}
              color={channel.lpfEnabled ? '#a855f7' : '#475569'}
              formatValue={(v) =>
                !channel.lpfEnabled
                  ? 'BYP'
                  : blindEarMode
                    ? 'ACTIVE'
                    : `${(v / 1000).toFixed(1)}k`
              }
              onChange={(v) => onUpdate((c) => ({ ...c, lpfEnabled: true, lpfFreq: v }))}
            />
            <button
              onClick={() => onUpdate((c) => ({ ...c, lpfEnabled: !c.lpfEnabled }))}
              className={`px-2.5 py-0.5 rounded text-[9px] font-mono font-bold border ${
                channel.lpfEnabled
                  ? 'bg-purple-400 text-zinc-950 border-purple-200'
                  : 'bg-[#0e131a] text-slate-400 border-slate-700'
              }`}
            >
              LPF {channel.lpfEnabled ? 'IN' : 'OFF'}
            </button>
          </div>
        </div>
      </div>
    </WavesPluginShell>
  );
};

/* ============================================================================
 * 2. WAVES F6-RTA SURGICAL PARAMETRIC EQ (WITH BAND-SOLO AUDITION!)
 * ========================================================================== */
const BAND_COLORS = ['#38bdf8', '#10b981', '#f59e0b', '#e879f9'];

function freqToX(freq: number, width: number): number {
  const minLog = Math.log10(20);
  const maxLog = Math.log10(20000);
  return ((Math.log10(Math.max(20, Math.min(20000, freq))) - minLog) / (maxLog - minLog)) * width;
}
function xToFreq(x: number, width: number): number {
  const minLog = Math.log10(20);
  const maxLog = Math.log10(20000);
  return Math.round(Math.pow(10, minLog + Math.max(0, Math.min(1, x / width)) * (maxLog - minLog)));
}
function dbToY(db: number, height: number): number {
  return height * 0.5 - (db / 18) * (height * 0.43);
}
function yToDb(y: number, height: number): number {
  return +Math.max(-16, Math.min(16, ((height * 0.5 - y) / (height * 0.43)) * 18)).toFixed(1);
}

function bandCurveDb(b: PEQBand, f: number): number {
  if (!b.enabled) return 0;
  const oct = Math.abs(Math.log2(f / b.freq));
  if (b.type === 'notch') {
    const bw = 0.6 / Math.max(0.5, b.q);
    return -15 * Math.exp(-Math.pow(oct / bw, 2));
  }
  if (Math.abs(b.gainDb) < 0.05) return 0;
  if (b.type === 'lowshelf') {
    return f <= b.freq ? b.gainDb : oct < 1.2 ? b.gainDb * (1 - oct / 1.2) : 0;
  }
  if (b.type === 'highshelf') {
    return f >= b.freq ? b.gainDb : oct < 1.2 ? b.gainDb * (1 - oct / 1.2) : 0;
  }
  const bw = 1.4 / Math.max(0.4, b.q);
  return b.gainDb * Math.exp(-Math.pow(oct / (bw * 0.65), 2));
}

export const WavesF6EQPlugin: React.FC<{
  channel: ChannelState;
  blindEarMode: boolean;
  rtaSpectrum: Float32Array;
  sampleRate: number;
  feedback: FeedbackTelemetry;
  onUpdate: (updater: (c: ChannelState) => ChannelState) => void;
}> = ({ channel, blindEarMode, rtaSpectrum, sampleRate, feedback, onUpdate }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [showPhase, setShowPhase] = useState<boolean>(true);

  useEffect(() => {
    let raf = 0;
    let lastTs = 0;
    const draw = (ts: number) => {
      raf = requestAnimationFrame(draw);
      if (ts - lastTs < 33) return; // Smooth 30fps without layout reflow
      lastTs = ts;

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (ctx && w > 0 && h > 0) {
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
          }
          ctx.save();
          ctx.scale(dpr, dpr);

            ctx.fillStyle = '#0d1117';
            ctx.fillRect(0, 0, w, h);

            // Waves F6 Precision Grid
            ctx.strokeStyle = 'rgba(71,85,105,0.28)';
            ctx.lineWidth = 1;
            [30, 60, 125, 250, 500, 1000, 2000, 4000, 8000, 16000].forEach((f) => {
              const gx = freqToX(f, w);
              ctx.beginPath();
              ctx.moveTo(gx, 0);
              ctx.lineTo(gx, h);
              ctx.stroke();
              if (!blindEarMode) {
                ctx.fillStyle = '#64748b';
                ctx.font = '9px monospace';
                ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, gx + 2, h - 3);
              }
            });
            [12, 6, 0, -6, -12].forEach((db) => {
              const gy = dbToY(db, h);
              ctx.strokeStyle = db === 0 ? 'rgba(148,163,184,0.45)' : 'rgba(71,85,105,0.25)';
              ctx.beginPath();
              ctx.moveTo(0, gy);
              ctx.lineTo(w, gy);
              ctx.stroke();
            });

            if (!blindEarMode) {
              // RTA Analyzer Bars
              const binHz = sampleRate / (rtaSpectrum.length * 2);
              ctx.beginPath();
              ctx.moveTo(0, h);
              for (let px = 0; px <= w; px += 3) {
                const f = xToFreq(px, w);
                const bin = Math.min(rtaSpectrum.length - 1, Math.max(1, Math.round(f / binHz)));
                const norm = Math.max(0, Math.min(1, (rtaSpectrum[bin] + 95) / 74));
                ctx.lineTo(px, h - norm * h * 0.88);
              }
              ctx.lineTo(w, h);
              ctx.closePath();
              ctx.fillStyle = 'rgba(56,189,248,0.16)';
              ctx.fill();

              // Shaded per-band fills
              channel.peq.forEach((b, idx) => {
                ctx.beginPath();
                ctx.moveTo(0, h * 0.5);
                for (let px = 0; px <= w; px += 4) {
                  ctx.lineTo(px, dbToY(bandCurveDb(b, xToFreq(px, w)), h));
                }
                ctx.lineTo(w, h * 0.5);
                ctx.closePath();
                ctx.fillStyle = `${BAND_COLORS[idx]}28`;
                ctx.fill();
              });

              if (feedback.activeState !== 'stable') {
                const fx = freqToX(feedback.worstFreqHz, w);
                ctx.strokeStyle = feedback.activeState === 'howling' ? '#ef4444' : '#f59e0b';
                ctx.setLineDash([3, 3]);
                ctx.beginPath();
                ctx.moveTo(fx, 0);
                ctx.lineTo(fx, h);
                ctx.stroke();
                ctx.setLineDash([]);
              }

              // Exact BiquadFilterNode.getFrequencyResponse() Magnitude & Phase Curves!
              const stripNode = audioEngine.getChannelStripNode(channel.id);
              const pts = 96;
              const freqGrid = new Float32Array(new ArrayBuffer(pts * 4));
              const magDb = new Float32Array(new ArrayBuffer(pts * 4));
              const phaseDeg = new Float32Array(new ArrayBuffer(pts * 4));
              for (let i = 0; i < pts; i++) {
                freqGrid[i] = xToFreq((i / (pts - 1)) * w, w);
              }
              if (stripNode) {
                stripNode.getExactEQResponse(freqGrid, magDb, phaseDeg);
              }

              // Optional Phase Shift Overlay (-180°..+180°)
              if (showPhase && stripNode) {
                ctx.beginPath();
                for (let i = 0; i < pts; i++) {
                  const px = (i / (pts - 1)) * w;
                  const py = h * 0.5 - (phaseDeg[i] / 180) * (h * 0.4);
                  if (i === 0 || Math.abs(phaseDeg[i] - phaseDeg[i - 1]) > 220) {
                    ctx.moveTo(px, py);
                  } else {
                    ctx.lineTo(px, py);
                  }
                }
                ctx.strokeStyle = 'rgba(251,191,36,0.42)';
                ctx.setLineDash([2, 2]);
                ctx.lineWidth = 1.2;
                ctx.stroke();
                ctx.setLineDash([]);
              }

              // Composite Exact Magnitude Curve
              ctx.beginPath();
              for (let i = 0; i < pts; i++) {
                const px = (i / (pts - 1)) * w;
                const valDb = stripNode ? magDb[i] : 0;
                const py = dbToY(Math.max(-18, Math.min(18, valDb)), h);
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.strokeStyle = channel.eqEnabled ? '#ffffff' : '#64748b';
              ctx.lineWidth = 2;
              ctx.stroke();

              // Draggable Band Nodes
              channel.peq.forEach((b, idx) => {
                const bx = freqToX(b.freq, w);
                const by = dbToY(b.gainDb, h);
                ctx.fillStyle = BAND_COLORS[idx];
                ctx.beginPath();
                ctx.arc(bx, by, 6.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = '#090d16';
                ctx.font = 'bold 8px monospace';
                ctx.textAlign = 'center';
                ctx.fillText(`${idx + 1}`, bx, by + 3);
              });
            } else {
              ctx.fillStyle = 'rgba(13,17,23,0.9)';
              ctx.fillRect(0, 0, w, h);
              ctx.fillStyle = '#fbbf24';
              ctx.font = 'bold 11px monospace';
              ctx.textAlign = 'center';
              ctx.fillText(
                'WAVES F6 • BLIND EAR MODE (HOLD 🎧 BAND LISTEN TO HUNT RESONANCES BY EAR!)',
                w * 0.5,
                h * 0.52
              );
            }
            ctx.restore();
        }
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [channel, blindEarMode, rtaSpectrum, sampleRate, feedback, showPhase]);

  const updateBand = (idx: number, patch: Partial<PEQBand>) => {
    onUpdate((c) => ({
      ...c,
      eqEnabled: true,
      peq: c.peq.map((b, i) => (i === idx ? { ...b, ...patch } : b)),
    }));
  };

  return (
    <WavesPluginShell
      pluginCode="F6-RTA"
      pluginSubtitle="Floating-Band Surgical Parametric Equalizer + RTA"
      channelLabel={`CH 0${channel.index} • ${channel.shortTag}`}
      enabled={channel.eqEnabled}
      onToggleEnabled={() => onUpdate((c) => ({ ...c, eqEnabled: !c.eqEnabled }))}
      onReset={() =>
        onUpdate((c) => ({ ...c, peq: DEFAULT_PEQ_BANDS(), soloEqBandIdx: null }))
      }
      presets={[
        {
          label: 'Lead Vocal Presence & Mud Cut',
          apply: () =>
            onUpdate((c) => ({
              ...c,
              eqEnabled: true,
              hpfEnabled: true,
              hpfFreq: 95,
              peq: [
                { id: 'low', label: 'LF', type: 'lowshelf', freq: 130, gainDb: -1.5, q: 0.8, enabled: true },
                { id: 'lmid', label: 'LMF', type: 'peaking', freq: 260, gainDb: -4.0, q: 2.4, enabled: true },
                { id: 'hmid', label: 'HMF', type: 'peaking', freq: 3200, gainDb: 2.5, q: 1.8, enabled: true },
                { id: 'high', label: 'HF', type: 'highshelf', freq: 9500, gainDb: 2.0, q: 0.9, enabled: true },
              ],
            })),
        },
        {
          label: 'Kick Sub Punch & Mid Scoop',
          apply: () =>
            onUpdate((c) => ({
              ...c,
              eqEnabled: true,
              peq: [
                { id: 'low', label: 'LF', type: 'peaking', freq: 60, gainDb: 4.5, q: 1.4, enabled: true },
                { id: 'lmid', label: 'LMF', type: 'peaking', freq: 320, gainDb: -5.5, q: 2.2, enabled: true },
                { id: 'hmid', label: 'HMF', type: 'peaking', freq: 3500, gainDb: 3.5, q: 2.0, enabled: true },
                { id: 'high', label: 'HF', type: 'highshelf', freq: 8000, gainDb: 0, q: 0.9, enabled: true },
              ],
            })),
        },
      ]}
      faceplateClass="bg-[#1b2028]"
    >
      <div className="flex flex-col justify-between h-full gap-2">
        <canvas
          ref={canvasRef}
          onPointerDown={(e) => {
            if (blindEarMode) return;
            const r = e.currentTarget.getBoundingClientRect();
            const x = e.clientX - r.left;
            const y = e.clientY - r.top;
            const hit = channel.peq.findIndex(
              (b) => Math.hypot(freqToX(b.freq, r.width) - x, dbToY(b.gainDb, r.height) - y) < 14
            );
            if (hit >= 0) {
              setDragIdx(hit);
              e.currentTarget.setPointerCapture(e.pointerId);
            }
          }}
          onPointerMove={(e) => {
            if (dragIdx === null || blindEarMode) return;
            const r = e.currentTarget.getBoundingClientRect();
            updateBand(dragIdx, {
              freq: xToFreq(e.clientX - r.left, r.width),
              gainDb: yToDb(e.clientY - r.top, r.height),
            });
          }}
          onPointerUp={() => setDragIdx(null)}
          className="w-full h-[112px] rounded border border-zinc-700 cursor-crosshair"
        />

        {/* Waves F6 4-Band Floating Control Modules (With Hold-to-Solo Band Listen!) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {channel.peq.map((band, idx) => {
            const minF = idx === 0 ? 30 : idx === 1 ? 100 : idx === 2 ? 500 : 2000;
            const maxF = idx === 0 ? 450 : idx === 1 ? 2000 : idx === 2 ? 7500 : 18000;
            const isSoloed = channel.soloEqBandIdx === idx;

            return (
              <div
                key={band.id}
                className="bg-[#12161d] border border-zinc-700/80 rounded p-1.5 flex flex-col gap-1"
              >
                <div className="flex items-center justify-between border-b border-zinc-800 pb-1">
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => updateBand(idx, { enabled: !band.enabled })}
                      style={{
                        backgroundColor: band.enabled ? BAND_COLORS[idx] : '#27272a',
                      }}
                      className="px-1.5 py-0.2 rounded-[2px] text-[9px] font-mono font-black text-zinc-950"
                    >
                      B{idx + 1}
                    </button>
                    <select
                      value={band.type}
                      onChange={(e) =>
                        updateBand(idx, { type: e.target.value as BiquadFilterType })
                      }
                      className="bg-[#090c11] border border-zinc-700 rounded text-[9px] font-mono text-zinc-300 px-1"
                    >
                      <option value="peaking">Bell</option>
                      <option value="lowshelf">LoShelf</option>
                      <option value="highshelf">HiShelf</option>
                      <option value="notch">Notch</option>
                    </select>
                  </div>

                  {/* Waves F6 Band Solo Audition Button */}
                  <button
                    onPointerDown={() => onUpdate((c) => ({ ...c, soloEqBandIdx: idx }))}
                    onPointerUp={() => onUpdate((c) => ({ ...c, soloEqBandIdx: null }))}
                    onPointerLeave={() => {
                      if (isSoloed) onUpdate((c) => ({ ...c, soloEqBandIdx: null }));
                    }}
                    className={`px-1.5 py-0.5 rounded-[2px] text-[9px] font-mono font-bold flex items-center gap-0.5 border ${
                      isSoloed
                        ? 'bg-amber-400 text-zinc-950 border-amber-200'
                        : 'bg-[#090c11] text-zinc-400 border-zinc-700 hover:text-amber-300'
                    }`}
                    title="Press & HOLD to solo only this EQ frequency slice!"
                  >
                    <Headphones className="w-2.5 h-2.5" />
                    <span>SOLO</span>
                  </button>
                </div>

                <div className="flex items-center justify-around pt-0.5">
                  <RotaryKnob
                    label="FREQ"
                    value={band.freq}
                    min={minF}
                    max={maxF}
                    step={idx >= 2 ? 25 : 5}
                    size={34}
                    color={BAND_COLORS[idx]}
                    formatValue={(v) =>
                      blindEarMode
                        ? '***'
                        : v >= 1000
                          ? `${(v / 1000).toFixed(1)}k`
                          : `${Math.round(v)}`
                    }
                    onChange={(v) => updateBand(idx, { freq: v })}
                  />
                  <RotaryKnob
                    label="GAIN"
                    value={band.gainDb}
                    min={-16}
                    max={16}
                    defaultValue={0}
                    bipolar
                    step={0.5}
                    size={34}
                    color={BAND_COLORS[idx]}
                    formatValue={(v) =>
                      blindEarMode ? '***' : `${v > 0 ? '+' : ''}${v.toFixed(1)}`
                    }
                    onChange={(v) => updateBand(idx, { gainDb: v })}
                  />
                  <RotaryKnob
                    label="Q"
                    value={band.q}
                    min={0.4}
                    max={10}
                    defaultValue={1.8}
                    step={0.2}
                    size={30}
                    color={BAND_COLORS[idx]}
                    formatValue={(v) => v.toFixed(1)}
                    onChange={(v) => updateBand(idx, { q: v })}
                  />
                  <RotaryKnob
                    label="DYN"
                    value={band.dynRangeDb ?? 0}
                    min={-12}
                    max={12}
                    defaultValue={0}
                    bipolar
                    step={0.5}
                    size={30}
                    color="#fbbf24"
                    formatValue={(v) =>
                      Math.abs(v) < 0.2 ? 'OFF' : `${v > 0 ? '+' : ''}${v.toFixed(0)}dB`
                    }
                    onChange={(v) => updateBand(idx, { dynRangeDb: v })}
                  />
                </div>
              </div>
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[9px] font-mono text-zinc-400">
          <span>DYN knob ducks/expands band dynamically on loud peaks (true F6 mode)</span>
          <button
            onClick={() => setShowPhase((p) => !p)}
            className={`px-2 py-0.5 rounded border ${
              showPhase
                ? 'border-amber-500/50 text-amber-300 bg-amber-500/10'
                : 'border-zinc-700 text-zinc-500'
            }`}
          >
            PHASE TRACE: {showPhase ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>
    </WavesPluginShell>
  );
};

/* ============================================================================
 * 3. WAVES CLA-76 BLACKFACE FET COMPRESSOR + C1 NOISE GATE (ANALOG VU NEEDLE!)
 * ========================================================================== */
export const WavesCLA76Plugin: React.FC<{
  channel: ChannelState;
  gainReductionDb: number;
  onUpdate: (updater: (c: ChannelState) => ChannelState) => void;
}> = ({ channel, gainReductionDb, onUpdate }) => {
  // VU Needle angle: 0 dB GR sits at +36 deg (right); -20 dB GR swings left to -42 deg!
  const grClamped = channel.compEnabled ? Math.min(20, gainReductionDb) : 0;
  const needleAngleDeg = 36 - (grClamped / 20) * 78;

  const ratios = [2, 4, 8, 12, 20];

  return (
    <WavesPluginShell
      pluginCode="CLA-76"
      pluginSubtitle="Blacky FET Limiting Amplifier + C1 Sidecar Gate"
      channelLabel={`CH 0${channel.index} • ${channel.shortTag}`}
      enabled={channel.compEnabled}
      onToggleEnabled={() => onUpdate((c) => ({ ...c, compEnabled: !c.compEnabled }))}
      onReset={() =>
        onUpdate((c) => ({
          ...c,
          compEnabled: false,
          compThresholdDb: -18,
          compRatio: 4,
          compAttackMs: 8,
          compReleaseMs: 120,
          compMakeupDb: 0,
          gateEnabled: false,
          gateThresholdDb: -60,
        }))
      }
      presets={[
        {
          label: 'CLA Lead Vocal In-Your-Face (4:1 Fast)',
          apply: () =>
            onUpdate((c) => ({
              ...c,
              compEnabled: true,
              compThresholdDb: -21,
              compRatio: 4,
              compAttackMs: 4,
              compReleaseMs: 85,
              compMakeupDb: 4.5,
            })),
        },
        {
          label: 'Punchy Live Kick / Snare Snap (8:1)',
          apply: () =>
            onUpdate((c) => ({
              ...c,
              compEnabled: true,
              compThresholdDb: -19,
              compRatio: 8,
              compAttackMs: 18,
              compReleaseMs: 65,
              compMakeupDb: 3.5,
              gateEnabled: true,
              gateThresholdDb: -42,
            })),
        },
        {
          label: 'Smooth Bass DI Glue (4:1)',
          apply: () =>
            onUpdate((c) => ({
              ...c,
              compEnabled: true,
              compThresholdDb: -20,
              compRatio: 4,
              compAttackMs: 12,
              compReleaseMs: 150,
              compMakeupDb: 3.0,
            })),
        },
      ]}
      faceplateClass="bg-gradient-to-b from-[#16181d] via-[#0f1115] to-[#0a0b0e]"
    >
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 h-full items-center">
        {/* Left 5 cols: Brushed Aluminum Silver-Skirted 1176 Knobs */}
        <div className="md:col-span-5 bg-[#14171d] border border-zinc-700/70 rounded p-2.5 grid grid-cols-2 gap-2.5">
          <RotaryKnob
            label="THRESHOLD (IN)"
            value={channel.compThresholdDb}
            min={-44}
            max={0}
            defaultValue={-18}
            step={0.5}
            size={50}
            color="#e2e8f0"
            formatValue={(v) => `${v.toFixed(1)} dB`}
            onChange={(v) => onUpdate((c) => ({ ...c, compEnabled: true, compThresholdDb: v }))}
          />
          <RotaryKnob
            label="MAKEUP (OUT)"
            value={channel.compMakeupDb}
            min={-6}
            max={20}
            defaultValue={0}
            bipolar
            step={0.5}
            size={50}
            color="#38bdf8"
            formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`}
            onChange={(v) => onUpdate((c) => ({ ...c, compEnabled: true, compMakeupDb: v }))}
          />
          <RotaryKnob
            label="ATTACK (MS)"
            value={channel.compAttackMs}
            min={0.5}
            max={50}
            defaultValue={8}
            step={0.5}
            size={44}
            color="#fbbf24"
            formatValue={(v) => `${v.toFixed(1)} ms`}
            onChange={(v) => onUpdate((c) => ({ ...c, compEnabled: true, compAttackMs: v }))}
          />
          <RotaryKnob
            label="RELEASE (MS)"
            value={channel.compReleaseMs}
            min={50}
            max={900}
            defaultValue={120}
            step={10}
            size={44}
            color="#fbbf24"
            formatValue={(v) => `${Math.round(v)} ms`}
            onChange={(v) => onUpdate((c) => ({ ...c, compEnabled: true, compReleaseMs: v }))}
          />
        </div>

        {/* Center 2 cols: Iconic 1176 Push-Button Ratio Bank + Sidecar Gate */}
        <div className="md:col-span-3 flex flex-col justify-between gap-2 bg-[#14171d] border border-zinc-700/70 rounded p-2.5 h-full">
          <div>
            <div className="text-[9px] font-mono text-zinc-400 text-center mb-1">
              RATIO PUSH-BUTTONS
            </div>
            <div className="grid grid-cols-5 md:grid-cols-3 gap-1">
              {ratios.map((r) => {
                const active = Math.round(channel.compRatio) === r && channel.compEnabled;
                return (
                  <button
                    key={r}
                    onClick={() =>
                      onUpdate((c) => ({ ...c, compEnabled: true, compRatio: r }))
                    }
                    className={`py-1 rounded-[2px] font-mono font-bold text-[10px] border transition ${
                      active
                        ? 'bg-amber-300 text-zinc-950 border-white shadow-sm'
                        : 'bg-[#22262f] text-zinc-300 border-zinc-600 hover:bg-zinc-700'
                    }`}
                  >
                    {r}:1
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sample-Accurate 48kHz AudioWorklet Pro Gate Sidecar */}
          <div className="border-t border-zinc-800 pt-2 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[8px] font-mono text-emerald-300 font-bold">
                48kHz PRO GATE
              </span>
              <button
                onClick={() => onUpdate((c) => ({ ...c, gateEnabled: !c.gateEnabled }))}
                className={`px-2 py-0.5 rounded text-[8px] font-mono font-bold border ${
                  channel.gateEnabled
                    ? 'bg-emerald-400 text-zinc-950 border-emerald-200'
                    : 'bg-zinc-900 text-zinc-400 border-zinc-700'
                }`}
              >
                {channel.gateEnabled ? 'IN' : 'BYP'}
              </button>
            </div>
            <div className="flex items-center justify-around">
              <RotaryKnob
                label="THR"
                value={channel.gateThresholdDb}
                min={-78}
                max={-15}
                defaultValue={-50}
                step={1}
                size={32}
                color={channel.gateEnabled ? '#10b981' : '#52525b'}
                formatValue={(v) => `${Math.round(v)}dB`}
                onChange={(v) =>
                  onUpdate((c) => ({ ...c, gateEnabled: true, gateThresholdDb: v }))
                }
              />
              <RotaryKnob
                label="RANGE"
                value={channel.gateRangeDb ?? -24}
                min={-60}
                max={0}
                defaultValue={-24}
                step={2}
                size={32}
                color={channel.gateEnabled ? '#10b981' : '#52525b'}
                formatValue={(v) => `${Math.round(v)}dB`}
                onChange={(v) =>
                  onUpdate((c) => ({ ...c, gateEnabled: true, gateRangeDb: v }))
                }
              />
              <RotaryKnob
                label="HOLD"
                value={channel.gateHoldMs ?? 45}
                min={5}
                max={400}
                defaultValue={45}
                step={5}
                size={32}
                color={channel.gateEnabled ? '#10b981' : '#52525b'}
                formatValue={(v) => `${Math.round(v)}ms`}
                onChange={(v) =>
                  onUpdate((c) => ({ ...c, gateEnabled: true, gateHoldMs: v }))
                }
              />
            </div>
          </div>
        </div>

        {/* Right 4 cols: Warm Backlit Cream Analog Moving-Needle VU Meter! */}
        <div className="md:col-span-4 flex flex-col items-center justify-center">
          <div
            style={{
              background:
                'radial-gradient(circle at 50% 85%, #fef08a 0%, #f59e0b 65%, #b45309 100%)',
            }}
            className="w-full max-w-[235px] h-[138px] rounded-[6px] border-4 border-[#272b34] shadow-[inset_0_4px_18px_rgba(0,0,0,0.55)] relative overflow-hidden p-2"
          >
            <div className="text-[9px] font-mono font-bold text-amber-950 flex justify-between px-2">
              <span>GR (dB)</span>
              <span>CLA-76 VU</span>
            </div>

            {/* VU Scale Marks */}
            <svg viewBox="0 0 200 105" className="w-full h-full">
              <path
                d="M 24 82 A 88 88 0 0 1 176 82"
                fill="none"
                stroke="#451a03"
                strokeWidth={2}
              />
              {[
                { label: '-20', ang: -42 },
                { label: '-10', ang: -20 },
                { label: '-7', ang: -6 },
                { label: '-5', ang: 6 },
                { label: '-3', ang: 18 },
                { label: '-1', ang: 28 },
                { label: '0', ang: 36 },
              ].map((m) => {
                const rad = ((m.ang - 90) * Math.PI) / 180;
                const x = 100 + 74 * Math.cos(rad);
                const y = 102 + 74 * Math.sin(rad);
                return (
                  <text
                    key={m.label}
                    x={x}
                    y={y}
                    textAnchor="middle"
                    fontSize="8"
                    fontWeight="bold"
                    fill={m.label === '0' ? '#991b1b' : '#451a03'}
                  >
                    {m.label}
                  </text>
                );
              })}

              {/* Moving Coil Needle */}
              <g transform={`rotate(${needleAngleDeg}, 100, 104)`}>
                <line
                  x1={100}
                  y1={104}
                  x2={100}
                  y2={20}
                  stroke="#18181b"
                  strokeWidth={2.2}
                  strokeLinecap="round"
                />
              </g>
              <circle cx={100} cy={104} r={7} fill="#18181b" />
            </svg>

            <div className="absolute bottom-1 right-2 font-mono text-[10px] font-black text-amber-950">
              -{grClamped.toFixed(1)} dB
            </div>
          </div>
        </div>
      </div>
    </WavesPluginShell>
  );
};

/* ============================================================================
 * 4. WAVES R-DEESSER (RENAISSANCE SPLIT-BAND SIBILANCE TAMER)
 * ========================================================================== */
export const WavesRDeEsserPlugin: React.FC<{
  channel: ChannelState;
  deEssReductionDb: number;
  blindEarMode: boolean;
  onUpdate: (updater: (c: ChannelState) => ChannelState) => void;
}> = ({ channel, deEssReductionDb, blindEarMode, onUpdate }) => {
  const attenPct = Math.min(100, deEssReductionDb * 8);

  return (
    <WavesPluginShell
      pluginCode="R-DeEsser"
      pluginSubtitle="Renaissance Adaptive Sibilance Attenuator"
      channelLabel={`CH 0${channel.index} • ${channel.shortTag}`}
      enabled={channel.deEsserEnabled}
      onToggleEnabled={() =>
        onUpdate((c) => ({ ...c, deEsserEnabled: !c.deEsserEnabled }))
      }
      onReset={() =>
        onUpdate((c) => ({
          ...c,
          deEsserEnabled: false,
          deEsserFreqHz: 6200,
          deEsserThresholdDb: -22,
          deEsserListen: false,
        }))
      }
      presets={[
        {
          label: 'Female Lead Sibilance (6.5 kHz)',
          apply: () =>
            onUpdate((c) => ({
              ...c,
              deEsserEnabled: true,
              deEsserFreqHz: 6500,
              deEsserThresholdDb: -24,
            })),
        },
        {
          label: 'Male Vocal Harshness (5.2 kHz)',
          apply: () =>
            onUpdate((c) => ({
              ...c,
              deEsserEnabled: true,
              deEsserFreqHz: 5200,
              deEsserThresholdDb: -22,
            })),
        },
      ]}
      faceplateClass="bg-gradient-to-b from-[#1a273b] via-[#131d2e] to-[#0e1624]"
    >
      <div className="flex items-center justify-around h-full gap-4">
        <div className="space-y-3 text-center">
          <RotaryKnob
            label="SIBILANCE FREQ"
            value={channel.deEsserFreqHz}
            min={3500}
            max={9500}
            defaultValue={6200}
            step={100}
            size={62}
            color="#38bdf8"
            formatValue={(v) =>
              blindEarMode ? 'SWEEP' : `${(v / 1000).toFixed(2)} kHz`
            }
            onChange={(v) =>
              onUpdate((c) => ({ ...c, deEsserEnabled: true, deEsserFreqHz: v }))
            }
          />

          <button
            onClick={() =>
              onUpdate((c) => ({
                ...c,
                deEsserEnabled: true,
                deEsserListen: !c.deEsserListen,
              }))
            }
            className={`px-3 py-1.5 rounded font-mono font-bold text-[10px] flex items-center gap-1.5 border transition ${
              channel.deEsserListen
                ? 'bg-amber-400 text-zinc-950 border-amber-200'
                : 'bg-[#0b111c] text-sky-200 border-sky-700/60 hover:border-sky-400'
            }`}
          >
            <Headphones className="w-3.5 h-3.5" />
            <span>{channel.deEsserListen ? 'LISTENING: SIBILANCE ONLY' : 'SC MONITOR (SOLO "S")'}</span>
          </button>
        </div>

        <RotaryKnob
          label="THRESHOLD"
          value={channel.deEsserThresholdDb}
          min={-44}
          max={0}
          defaultValue={-22}
          step={0.5}
          size={62}
          color="#fbbf24"
          formatValue={(v) => `${v.toFixed(1)} dB`}
          onChange={(v) =>
            onUpdate((c) => ({ ...c, deEsserEnabled: true, deEsserThresholdDb: v }))
          }
        />

        {/* Renaissance Vertical Cyan Attenuation Meter */}
        <div className="bg-[#090d16] border border-sky-900/60 rounded p-3 flex flex-col items-center h-[145px] w-28 justify-between">
          <span className="text-[9px] font-mono text-sky-300 font-bold">ATTENUATION</span>
          <div className="w-6 flex-1 bg-slate-900 rounded overflow-hidden my-1 border border-slate-800 flex flex-col">
            <div
              className="w-full bg-gradient-to-b from-sky-300 to-blue-500 transition-all duration-75"
              style={{ height: `${channel.deEsserEnabled ? attenPct : 0}%` }}
            />
          </div>
          <span className="text-[10px] font-mono font-bold text-sky-200">
            -{(channel.deEsserEnabled ? deEssReductionDb : 0).toFixed(1)} dB
          </span>
        </div>
      </div>
    </WavesPluginShell>
  );
};
