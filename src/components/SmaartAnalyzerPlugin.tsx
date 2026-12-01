import React, { useEffect, useRef } from 'react';
import { SubAlignConfig } from '../types';
import { RotaryKnob } from './ConsoleHardware';
import { WavesPluginShell } from './WavesChannelPlugins';

interface SmaartAnalyzerPluginProps {
  subAlign: SubAlignConfig;
  rtaMeasSpectrum: Float32Array;
  smaartRefSpectrum: Float32Array;
  sampleRate: number;
  blindEarMode: boolean;
  onUpdateSubAlign: (patch: Partial<SubAlignConfig>) => void;
}

function freqToX(freq: number, width: number): number {
  const minLog = Math.log10(25);
  const maxLog = Math.log10(18000);
  return ((Math.log10(Math.max(25, Math.min(18000, freq))) - minLog) / (maxLog - minLog)) * width;
}
function xToFreq(x: number, width: number): number {
  const minLog = Math.log10(25);
  const maxLog = Math.log10(18000);
  return Math.pow(10, minLog + (x / width) * (maxLog - minLog));
}

/**
 * Dual-FFT Transfer Function & PA Subwoofer Alignment Processor (Smaart v9 / Lake Controller style):
 * Computes H(f) = Measurement_Mic_dB(f) - Console_Ref_dB(f) + Phase Alignment between Flown Tops & Ground Subs!
 */
export const SmaartAnalyzerPlugin: React.FC<SmaartAnalyzerPluginProps> = ({
  subAlign,
  rtaMeasSpectrum,
  smaartRefSpectrum,
  sampleRate,
  blindEarMode,
  onUpdateSubAlign,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Physical ground-sub offset in AudioContextManager is 8.5 ms!
  const timeErrorSec = (subAlign.mainDelayMs - 8.5) / 1000;
  const xoverPhaseRad =
    2 * Math.PI * subAlign.crossoverHz * timeErrorSec +
    (subAlign.subPolarityInvert ? Math.PI : 0);
  const couplingSumDb = +(20 * Math.log10(Math.max(0.15, Math.abs(2 * Math.cos(xoverPhaseRad / 2))))).toFixed(1);

  useEffect(() => {
    let raf = 0;
    let lastTs = 0;

    const draw = (ts: number) => {
      raf = requestAnimationFrame(draw);
      if (ts - lastTs < 42) return;
      lastTs = ts;

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!ctx || w === 0 || h === 0) return;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#070a10';
      ctx.fillRect(0, 0, w, h);

      const midSplitY = h * 0.54;

      // Grid
      ctx.strokeStyle = 'rgba(51,65,85,0.35)';
      ctx.lineWidth = 1;
      [31.5, 63, 85, 125, 250, 500, 1000, 2000, 4000, 8000, 16000].forEach((f) => {
        const gx = freqToX(f, w);
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
        if (!blindEarMode) {
          ctx.fillStyle = '#64748b';
          ctx.font = '8px monospace';
          ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, gx + 2, h - 3);
        }
      });

      // Divider between Magnitude TF (top) & Phase Trace (bottom)
      ctx.strokeStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(0, midSplitY);
      ctx.lineTo(w, midSplitY);
      ctx.stroke();

      // 0 dB & 0 deg center lines
      ctx.strokeStyle = 'rgba(148,163,184,0.3)';
      ctx.beginPath();
      ctx.moveTo(0, midSplitY * 0.5);
      ctx.lineTo(w, midSplitY * 0.5);
      ctx.moveTo(0, midSplitY + (h - midSplitY) * 0.5);
      ctx.lineTo(w, midSplitY + (h - midSplitY) * 0.5);
      ctx.stroke();

      if (!blindEarMode) {
        const binHz = sampleRate / (rtaMeasSpectrum.length * 2);

        // 1. TOP PANE: Dual-FFT Magnitude Transfer Function H(f) = Meas - Ref (Green Smaart Trace!)
        ctx.beginPath();
        for (let px = 0; px <= w; px += 3) {
          const f = xToFreq(px, w);
          const bin = Math.min(rtaMeasSpectrum.length - 1, Math.max(1, Math.round(f / binHz)));
          const refDb = smaartRefSpectrum[bin];
          const measDb = rtaMeasSpectrum[bin];

          let tfDb = refDb > -88 ? measDb - refDb : 0;
          // Model sub-to-top crossover interference notch/sum around crossoverHz
          if (subAlign.subEnabled) {
            const octFromXo = Math.abs(Math.log2(f / subAlign.crossoverHz));
            if (octFromXo < 0.7) {
              const localPhase =
                2 * Math.PI * f * timeErrorSec + (subAlign.subPolarityInvert ? Math.PI : 0);
              const combDb = 20 * Math.log10(Math.max(0.18, Math.abs(2 * Math.cos(localPhase / 2)))) - 3;
              tfDb += combDb * (1 - octFromXo / 0.7);
            }
          }

          const clamped = Math.max(-18, Math.min(18, tfDb));
          const py = midSplitY * 0.5 - (clamped / 18) * (midSplitY * 0.42);
          if (px === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 2;
        ctx.stroke();

        // 2. BOTTOM PANE: Wrapped Phase Trace (-180° .. +180°, Cyan Trace!)
        const phaseCenterY = midSplitY + (h - midSplitY) * 0.5;
        const phaseAmpY = (h - midSplitY) * 0.38;
        ctx.beginPath();
        let prevDeg = 0;
        for (let px = 0; px <= w; px += 3) {
          const f = xToFreq(px, w);
          // Phase slope across crossover + delay mismatch
          const rawDeg =
            (((2 * Math.PI * f * timeErrorSec + (subAlign.subPolarityInvert ? Math.PI : 0)) *
              180) /
              Math.PI) %
            360;
          let wrapped = rawDeg;
          if (wrapped > 180) wrapped -= 360;
          if (wrapped < -180) wrapped += 360;

          const py = phaseCenterY - (wrapped / 180) * phaseAmpY;
          if (px === 0 || Math.abs(wrapped - prevDeg) > 220) {
            ctx.moveTo(px, py);
          } else {
            ctx.lineTo(px, py);
          }
          prevDeg = wrapped;
        }
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Crossover vertical marker
        const xoX = freqToX(subAlign.crossoverHz, w);
        ctx.strokeStyle = '#f59e0b';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(xoX, 0);
        ctx.lineTo(xoX, h);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#10b981';
        ctx.font = 'bold 9px monospace';
        ctx.fillText('MAGNITUDE TF (dB)', 6, 11);
        ctx.fillStyle = '#38bdf8';
        ctx.fillText('PHASE (°)', 6, midSplitY + 11);
      } else {
        ctx.fillStyle = '#fbbf24';
        ctx.font = 'bold 11px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          'BLIND EAR PA ALIGNMENT — SWEEP TOPS DELAY UNTIL 85 Hz KICK/BASS LOCKS IN LOUDEST!',
          w * 0.5,
          h * 0.5
        );
      }

      ctx.restore();
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [subAlign, rtaMeasSpectrum, smaartRefSpectrum, sampleRate, blindEarMode, timeErrorSec]);

  return (
    <WavesPluginShell
      pluginCode="SMAART-TF"
      pluginSubtitle="Dual-FFT Transfer Function (Mag + Phase) & PA Subwoofer Delay Processor"
      channelLabel="FOH SYSTEM PROCESSOR"
      enabled={subAlign.subEnabled}
      onToggleEnabled={() => onUpdateSubAlign({ subEnabled: !subAlign.subEnabled })}
      onReset={() =>
        onUpdateSubAlign({
          subEnabled: true,
          subLevelDb: 0,
          crossoverHz: 85,
          mainDelayMs: 8.5,
          subPolarityInvert: false,
        })
      }
      presets={[
        {
          label: 'Misaligned PA Stack (0.0ms Delay + Phase Cancel Challenge!)',
          apply: () =>
            onUpdateSubAlign({
              subEnabled: true,
              mainDelayMs: 2.5,
              subPolarityInvert: true,
              crossoverHz: 85,
            }),
        },
        {
          label: 'Time-Aligned Flown Array + Ground Subs (8.5ms)',
          apply: () =>
            onUpdateSubAlign({
              subEnabled: true,
              mainDelayMs: 8.5,
              subPolarityInvert: false,
              crossoverHz: 85,
            }),
        },
      ]}
      faceplateClass="bg-[#12161f]"
    >
      <div className="flex flex-col justify-between h-full gap-2">
        <canvas
          ref={canvasRef}
          className="w-full h-[126px] rounded border border-zinc-700"
        />

        {/* Lake / Meyer PA System Alignment Controls */}
        <div className="bg-[#0c0f16] border border-zinc-800 rounded p-2 flex flex-wrap items-center justify-around gap-2">
          <RotaryKnob
            label="SUB LEVEL"
            value={subAlign.subLevelDb}
            min={-18}
            max={12}
            defaultValue={0}
            bipolar
            step={0.5}
            size={42}
            color="#f59e0b"
            formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}dB`}
            onChange={(v) => onUpdateSubAlign({ subEnabled: true, subLevelDb: v })}
          />

          <RotaryKnob
            label="X-OVER HZ"
            value={subAlign.crossoverHz}
            min={60}
            max={125}
            defaultValue={85}
            step={1}
            size={42}
            color="#f59e0b"
            formatValue={(v) => `${Math.round(v)}Hz`}
            onChange={(v) => onUpdateSubAlign({ subEnabled: true, crossoverHz: v })}
          />

          <RotaryKnob
            label="TOPS DELAY"
            value={subAlign.mainDelayMs}
            min={0}
            max={22}
            defaultValue={8.5}
            step={0.2}
            size={46}
            color="#38bdf8"
            formatValue={(v) => `${v.toFixed(1)}ms`}
            onChange={(v) => onUpdateSubAlign({ mainDelayMs: v })}
          />

          <button
            onClick={() =>
              onUpdateSubAlign({ subPolarityInvert: !subAlign.subPolarityInvert })
            }
            className={`px-2.5 py-1.5 rounded font-mono font-bold text-[10px] border transition ${
              subAlign.subPolarityInvert
                ? 'bg-amber-400 text-zinc-950 border-amber-200'
                : 'bg-[#161b26] text-zinc-300 border-zinc-700'
            }`}
          >
            SUB Ø: {subAlign.subPolarityInvert ? '180° INV' : '0° NORM'}
          </button>

          <div className="px-2.5 py-1 rounded bg-black/60 border border-zinc-800 font-mono text-[10px]">
            <div className="text-zinc-500 text-[8px]">X-OVER SUMMATION</div>
            <div
              className={`font-bold ${
                couplingSumDb >= 4.5
                  ? 'text-emerald-400'
                  : couplingSumDb >= 0
                    ? 'text-amber-300'
                    : 'text-red-400'
              }`}
            >
              {blindEarMode
                ? 'LISTEN TO LOWS'
                : `${couplingSumDb > 0 ? '+' : ''}${couplingSumDb} dB (${couplingSumDb >= 4.5 ? 'IN-PHASE' : 'COMB LOSS!'})`}
            </div>
          </div>
        </div>
      </div>
    </WavesPluginShell>
  );
};
