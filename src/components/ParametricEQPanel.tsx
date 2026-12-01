import React, { useEffect, useRef, useState } from 'react';
import { EyeOff, RotateCcw } from 'lucide-react';
import { DEFAULT_PEQ_BANDS } from '../presets/songSessions';
import { ChannelState, FeedbackTelemetry, PEQBand } from '../types';
import { RotaryKnob } from './ConsoleHardware';

interface ParametricEQPanelProps {
  channel: ChannelState;
  blindEarMode: boolean;
  rtaSpectrum: Float32Array;
  sampleRate: number;
  gainReductionDb: number;
  feedback: FeedbackTelemetry;
  onUpdateChannel: (updater: (ch: ChannelState) => ChannelState) => void;
}

const BAND_COLORS = ['#38bdf8', '#10b981', '#f59e0b', '#d946ef'];

function freqToX(freq: number, width: number): number {
  const minLog = Math.log10(20);
  const maxLog = Math.log10(20000);
  return ((Math.log10(Math.max(20, Math.min(20000, freq))) - minLog) / (maxLog - minLog)) * width;
}

function xToFreq(x: number, width: number): number {
  const minLog = Math.log10(20);
  const maxLog = Math.log10(20000);
  const norm = Math.max(0, Math.min(1, x / width));
  return Math.round(Math.pow(10, minLog + norm * (maxLog - minLog)));
}

function dbToY(db: number, height: number): number {
  return height * 0.5 - (db / 18) * (height * 0.43);
}

function yToDb(y: number, height: number): number {
  const db = ((height * 0.5 - y) / (height * 0.43)) * 18;
  return +Math.max(-15, Math.min(15, db)).toFixed(1);
}

function bandContributionDb(b: PEQBand, f: number): number {
  if (!b.enabled || Math.abs(b.gainDb) < 0.05) return 0;
  const oct = Math.abs(Math.log2(f / b.freq));
  if (b.type === 'lowshelf') {
    if (f <= b.freq) return b.gainDb;
    return oct < 1.2 ? b.gainDb * (1 - oct / 1.2) : 0;
  }
  if (b.type === 'highshelf') {
    if (f >= b.freq) return b.gainDb;
    return oct < 1.2 ? b.gainDb * (1 - oct / 1.2) : 0;
  }
  const bw = 1.4 / Math.max(0.4, b.q);
  return b.gainDb * Math.exp(-Math.pow(oct / (bw * 0.65), 2));
}

export const ParametricEQPanel: React.FC<ParametricEQPanelProps> = ({
  channel,
  blindEarMode,
  rtaSpectrum,
  sampleRate,
  gainReductionDb,
  feedback,
  onUpdateChannel,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dragBandIdx, setDragBandIdx] = useState<number | null>(null);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = window.devicePixelRatio || 1;
          const rect = canvas.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            if (
              canvas.width !== Math.round(rect.width * dpr) ||
              canvas.height !== Math.round(rect.height * dpr)
            ) {
              canvas.width = Math.round(rect.width * dpr);
              canvas.height = Math.round(rect.height * dpr);
            }
            ctx.save();
            ctx.scale(dpr, dpr);
            renderEQ(ctx, rect.width, rect.height);
            ctx.restore();
          }
        }
      }
      raf = requestAnimationFrame(draw);
    };

    const renderEQ = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      // Deep Logic Pro / FabFilter dark analyzer background
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#070a10');
      bg.addColorStop(1, '#0b1018');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Logarithmic Hz grid
      ctx.strokeStyle = 'rgba(39,46,63,0.7)';
      ctx.lineWidth = 1;
      [30, 60, 100, 200, 500, 1000, 2000, 5000, 10000, 16000].forEach((f) => {
        const gx = freqToX(f, w);
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
        if (!blindEarMode) {
          ctx.fillStyle = '#52525b';
          ctx.font = '9px monospace';
          ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, gx + 2, h - 4);
        }
      });

      // Horizontal dB lines (+12, +6, 0, -6, -12)
      [12, 6, 0, -6, -12].forEach((db) => {
        const gy = dbToY(db, h);
        ctx.strokeStyle = db === 0 ? 'rgba(148,163,184,0.35)' : 'rgba(39,46,63,0.55)';
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
        if (!blindEarMode && db !== 0) {
          ctx.fillStyle = '#52525b';
          ctx.font = '9px monospace';
          ctx.fillText(`${db > 0 ? '+' : ''}${db}`, w - 24, gy - 2);
        }
      });

      if (!blindEarMode) {
        // Real-Time FFT Spectrum Analyzer Fill
        const binHz = sampleRate / (rtaSpectrum.length * 2);
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let px = 0; px <= w; px += 3) {
          const f = xToFreq(px, w);
          const bin = Math.min(rtaSpectrum.length - 1, Math.max(1, Math.round(f / binHz)));
          const db = rtaSpectrum[bin];
          const norm = Math.max(0, Math.min(1, (db + 96) / 76));
          ctx.lineTo(px, h - norm * h * 0.88);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        const rtaGrad = ctx.createLinearGradient(0, 0, 0, h);
        rtaGrad.addColorStop(0, 'rgba(56,189,248,0.25)');
        rtaGrad.addColorStop(1, 'rgba(56,189,248,0.02)');
        ctx.fillStyle = rtaGrad;
        ctx.fill();

        // Individual Band Shaded Fills (Logic Pro / WING Touchscreen style!)
        channel.peq.forEach((b, idx) => {
          if (!b.enabled || Math.abs(b.gainDb) < 0.2) return;
          ctx.beginPath();
          ctx.moveTo(0, h * 0.5);
          for (let px = 0; px <= w; px += 4) {
            const f = xToFreq(px, w);
            const py = dbToY(bandContributionDb(b, f), h);
            ctx.lineTo(px, py);
          }
          ctx.lineTo(w, h * 0.5);
          ctx.closePath();
          ctx.fillStyle = `${BAND_COLORS[idx]}22`;
          ctx.fill();
        });

        // Feedback danger frequency marker
        if (feedback.activeState !== 'stable') {
          const fx = freqToX(feedback.worstFreqHz, w);
          ctx.strokeStyle = feedback.activeState === 'howling' ? '#ef4444' : '#f59e0b';
          ctx.setLineDash([4, 3]);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(fx, 0);
          ctx.lineTo(fx, h);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Composite Master EQ + HPF Curve
        ctx.beginPath();
        for (let px = 0; px <= w; px += 2) {
          const f = xToFreq(px, w);
          let totalDb = 0;
          if (channel.hpfEnabled && f < channel.hpfFreq) {
            totalDb -= 18 * Math.log2(channel.hpfFreq / Math.max(20, f));
          }
          channel.peq.forEach((b) => {
            totalDb += bandContributionDb(b, f);
          });
          const py = dbToY(Math.max(-18, Math.min(18, totalDb)), h);
          if (px === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Draggable Band Handles
        channel.peq.forEach((b, idx) => {
          const bx = freqToX(b.freq, w);
          const by = dbToY(b.gainDb, h);
          ctx.fillStyle = BAND_COLORS[idx];
          ctx.beginPath();
          ctx.arc(bx, by, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#090d16';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        });
      } else {
        ctx.fillStyle = 'rgba(9,12,18,0.84)';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#fbbf24';
        ctx.font = 'bold 12px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('BLIND EAR TRAINING — SPECTRUM & CURVE MASKED', w * 0.5, h * 0.45);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '11px sans-serif';
        ctx.fillText(
          'Turn the hardware rotary encoders below (drag up/down) and mix purely with your ears!',
          w * 0.5,
          h * 0.63
        );
      }
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [channel, blindEarMode, rtaSpectrum, sampleRate, feedback]);

  const updateBand = (idx: number, patch: Partial<PEQBand>) => {
    onUpdateChannel((ch) => ({
      ...ch,
      peq: ch.peq.map((b, i) => (i === idx ? { ...b, ...patch } : b)),
    }));
  };

  return (
    <div className="flex flex-col justify-between h-full gap-2">
      {/* Top Channel Strip Touchscreen Header */}
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded bg-sky-500 text-zinc-950 font-mono font-black text-[11px]">
            CH {String(channel.index).padStart(2, '0')}
          </span>
          <span className="font-bold text-zinc-100">{channel.name}</span>
          <span className="text-[11px] text-zinc-500 hidden sm:inline">
            • WING Channel Strip EQ &amp; Dynamics
          </span>
          {blindEarMode && (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-mono flex items-center gap-1">
              <EyeOff className="w-3 h-3" />
              <span>BLIND</span>
            </span>
          )}
        </div>

        <button
          onClick={() => onUpdateChannel((ch) => ({ ...ch, peq: DEFAULT_PEQ_BANDS() }))}
          className="px-2 py-0.5 rounded bg-[#181c24] border border-zinc-700 text-zinc-300 hover:text-white flex items-center gap-1 text-[11px]"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset EQ</span>
        </button>
      </div>

      {/* Touchscreen Bezier EQ + FFT Analyzer */}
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
            setDragBandIdx(hit);
            e.currentTarget.setPointerCapture(e.pointerId);
          }
        }}
        onPointerMove={(e) => {
          if (dragBandIdx === null || blindEarMode) return;
          const r = e.currentTarget.getBoundingClientRect();
          updateBand(dragBandIdx, {
            freq: xToFreq(e.clientX - r.left, r.width),
            gainDb: yToDb(e.clientY - r.top, r.height),
          });
        }}
        onPointerUp={() => setDragBandIdx(null)}
        onWheel={(e) => {
          if (blindEarMode) return;
          const r = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - r.left;
          const nearest = channel.peq.reduce(
            (best, b, i) => {
              const d = Math.abs(freqToX(b.freq, r.width) - x);
              return d < best.d ? { i, d } : best;
            },
            { i: 1, d: 9999 }
          );
          if (nearest.d < 45) {
            e.preventDefault();
            const curQ = channel.peq[nearest.i].q;
            const nextQ = Math.max(0.4, Math.min(10, +(curQ + (e.deltaY < 0 ? 0.3 : -0.3)).toFixed(1)));
            updateBand(nearest.i, { q: nextQ });
          }
        }}
        className="w-full h-[126px] rounded border border-zinc-800 cursor-crosshair"
      />

      {/* Hardware Rotary Encoder Bank: Dynamics + 4-Band Parametric EQ */}
      <div className="grid grid-cols-12 gap-1.5 bg-[#0e1117] border border-zinc-800/90 rounded p-2">
        {/* Left 4 cols: HPF + Gate + Compressor Encoders */}
        <div className="col-span-12 md:col-span-4 border-b md:border-b-0 md:border-r border-zinc-800 pb-2 md:pb-0 md:pr-2 flex items-center justify-around">
          <div className="flex flex-col items-center">
            <RotaryKnob
              label="HPF CUT"
              value={channel.hpfFreq}
              min={20}
              max={350}
              defaultValue={90}
              step={2}
              size={38}
              color={channel.hpfEnabled ? '#38bdf8' : '#52525b'}
              formatValue={(v) =>
                !channel.hpfEnabled ? 'OFF' : blindEarMode ? 'ON' : `${Math.round(v)}Hz`
              }
              onChange={(v) => onUpdateChannel((c) => ({ ...c, hpfEnabled: true, hpfFreq: v }))}
            />
          </div>

          <RotaryKnob
            label="GATE"
            value={channel.gateThresholdDb}
            min={-80}
            max={-20}
            defaultValue={-70}
            step={1}
            size={38}
            color="#10b981"
            formatValue={(v) => (v <= -78 ? 'OFF' : `${Math.round(v)}dB`)}
            onChange={(v) => onUpdateChannel((c) => ({ ...c, gateThresholdDb: v }))}
          />

          <RotaryKnob
            label="COMP THR"
            value={channel.compThresholdDb}
            min={-42}
            max={0}
            defaultValue={-18}
            step={0.5}
            size={38}
            color="#f59e0b"
            formatValue={(v) => `${Math.round(v)}dB`}
            onChange={(v) => onUpdateChannel((c) => ({ ...c, compThresholdDb: v }))}
          />

          <RotaryKnob
            label="RATIO"
            value={channel.compRatio}
            min={1}
            max={10}
            defaultValue={3}
            step={0.2}
            size={38}
            color="#a855f7"
            formatValue={(v) => `${v.toFixed(1)}:1`}
            onChange={(v) => onUpdateChannel((c) => ({ ...c, compRatio: v }))}
          />

          {/* Gain Reduction Vertical Readout */}
          <div className="flex flex-col items-center h-12 justify-between">
            <span className="text-[8px] font-mono text-amber-400">GR</span>
            <div className="w-2 flex-1 bg-zinc-900 rounded-sm overflow-hidden my-0.5">
              <div
                className="w-full bg-amber-400 transition-all duration-75"
                style={{ height: `${Math.min(100, gainReductionDb * 7)}%` }}
              />
            </div>
            <span className="text-[8px] font-mono text-zinc-400">
              -{gainReductionDb.toFixed(0)}
            </span>
          </div>
        </div>

        {/* Right 8 cols: 4 Parametric EQ Bands (Freq + Gain + Q Knobs) */}
        <div className="col-span-12 md:col-span-8 grid grid-cols-4 gap-1.5">
          {channel.peq.map((band, idx) => {
            const minF = idx === 0 ? 35 : idx === 1 ? 110 : idx === 2 ? 550 : 2500;
            const maxF = idx === 0 ? 450 : idx === 1 ? 1800 : idx === 2 ? 6800 : 16500;
            return (
              <div
                key={band.id}
                className="bg-[#141821] border border-zinc-800/80 rounded px-1 py-1 flex items-center justify-around"
              >
                <RotaryKnob
                  label={`${band.label} HZ`}
                  value={band.freq}
                  min={minF}
                  max={maxF}
                  step={idx >= 2 ? 25 : 5}
                  size={36}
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
                  min={-15}
                  max={15}
                  defaultValue={0}
                  bipolar
                  step={0.5}
                  size={36}
                  color={BAND_COLORS[idx]}
                  formatValue={(v) =>
                    blindEarMode ? '***' : `${v > 0 ? '+' : ''}${v.toFixed(1)}`
                  }
                  onChange={(v) => updateBand(idx, { gainDb: v })}
                />
                {band.type === 'peaking' && (
                  <RotaryKnob
                    label="Q"
                    value={band.q}
                    min={0.4}
                    max={8}
                    defaultValue={2.0}
                    step={0.2}
                    size={32}
                    color={BAND_COLORS[idx]}
                    formatValue={(v) => v.toFixed(1)}
                    onChange={(v) => updateBand(idx, { q: v })}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
