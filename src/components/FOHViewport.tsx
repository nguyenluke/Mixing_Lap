import React, { useEffect, useRef, useState } from 'react';
import { Headphones, Compass, Eye, Map, Sliders, Radio } from 'lucide-react';
import { RoomAcousticMetrics } from '../audio/RoomAcousticsEngine';
import {
  ChannelState,
  FeedbackTelemetry,
  Point2D,
  RoomConfig,
  StageLayout,
  StageNoiseConfig,
} from '../types';

interface FOHViewportProps {
  room: RoomConfig;
  layout: StageLayout;
  metrics: RoomAcousticMetrics | null;
  feedback: FeedbackTelemetry;
  noise: StageNoiseConfig;
  channels: ChannelState[];
  isPlaying: boolean;
  masterLevelDb: number;
  blindEarMode: boolean;
  onUpdateLayout: (updater: (prev: StageLayout) => StageLayout) => void;
  onUpdateNoise: (updater: (prev: StageNoiseConfig) => StageNoiseConfig) => void;
  onOpenRoomModal: (initialTab?: 'presets' | 'custom' | 'scan') => void;
}

const WALK_PRESETS: { label: string; x: number; y: number }[] = [
  { label: 'FOH Booth', x: 0.5, y: 0.72 },
  { label: 'Front Row', x: 0.5, y: 0.38 },
  { label: 'Off-Axis Left', x: 0.2, y: 0.58 },
  { label: 'Back / Balcony', x: 0.5, y: 0.88 },
  { label: 'Stage Wedge', x: 0.5, y: 0.21 },
];

export const FOHViewport: React.FC<FOHViewportProps> = ({
  room,
  layout,
  metrics,
  feedback,
  noise,
  channels,
  isPlaying,
  masterLevelDb,
  blindEarMode,
  onUpdateLayout,
  onUpdateNoise,
  onOpenRoomModal,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragTargetRef = useRef<'listener' | 'wedge' | 'mic1' | 'paL' | 'paR' | null>(null);
  const [showNoiseDrawer, setShowNoiseDrawer] = useState(false);

  // Smooth animation loop for First-Person FOH 3D View & 2D Interactive Venue Blueprint
  useEffect(() => {
    let rafId = 0;
    let phase = 0;
    let lastDrawTime = 0;

    const render = (ts: number) => {
      rafId = requestAnimationFrame(render);
      // Cap stage animation at ~24fps (or ~8fps when paused) and avoid getBoundingClientRect reflow!
      const minInterval = isPlaying ? 40 : 125;
      if (ts - lastDrawTime < minInterval) return;
      lastDrawTime = ts;

      phase += 0.06;
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        const cw = canvas.clientWidth;
        const ch = canvas.clientHeight;
        if (ctx && cw > 0 && ch > 0) {
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
            canvas.width = Math.round(cw * dpr);
            canvas.height = Math.round(ch * dpr);
          }
          ctx.save();
          ctx.scale(dpr, dpr);
          if (layout.viewMode === 'foh-3d') {
            drawFirstPersonFOH(ctx, cw, ch, phase);
          } else {
            drawBlueprint2D(ctx, cw, ch, phase);
          }
          ctx.restore();
        }
      }
    };

    const drawFirstPersonFOH = (
      ctx: CanvasRenderingContext2D,
      w: number,
      h: number,
      t: number
    ) => {
      // Immersive dark venue perspective looking from listenerPos toward the lit stage!
      const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
      bgGrad.addColorStop(0, '#070a10');
      bgGrad.addColorStop(0.58, '#111827');
      bgGrad.addColorStop(1, '#090c12');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Camera parallax based on where the FOH engineer walked!
      const camOffsetX = (0.5 - layout.listenerPos.x) * w * 0.42;
      const distNorm = Math.max(0.15, Math.min(1.0, (layout.listenerPos.y - 0.12) / 0.8));
      const stageScale = 1.32 - distNorm * 0.58; // Closer to stage = bigger stage!

      const cx = w * 0.5 + camOffsetX;
      const horizonY = h * 0.46;
      const stageW = Math.min(w * 0.88, 290 * stageScale);
      const stageH = 68 * stageScale;
      const stageTopY = horizonY - stageH * 0.45;

      // Room architectural ceiling / wall perspective ribs
      ctx.strokeStyle = room.wallMaterial === 'open-air' ? 'rgba(56,189,248,0.08)' : 'rgba(148,163,184,0.14)';
      ctx.lineWidth = 1;
      for (let i = 1; i <= 4; i++) {
        const k = i / 4;
        const rw = stageW + (w - stageW) * k;
        const rh = stageH * 1.9 + (h - stageH) * k;
        ctx.strokeRect(cx - rw / 2, horizonY - rh * 0.52, rw, rh * 0.9);
      }

      // Stage spotlight cones
      const audioEnergy = isPlaying ? Math.max(0.08, Math.min(1, (masterLevelDb + 48) / 45)) : 0.05;
      const spotColors = ['rgba(56,189,248,', 'rgba(168,85,247,', 'rgba(245,158,11,'];
      [-0.28, 0, 0.28].forEach((offset, idx) => {
        const sx = cx + offset * stageW;
        const topY = Math.max(8, stageTopY - 55 * stageScale);
        const coneGrad = ctx.createLinearGradient(sx, topY, sx, stageTopY + stageH);
        coneGrad.addColorStop(0, `${spotColors[idx]}${(0.16 + audioEnergy * 0.18).toFixed(2)})`);
        coneGrad.addColorStop(1, `${spotColors[idx]}0.0)`);

        ctx.beginPath();
        ctx.moveTo(sx - 6, topY);
        ctx.lineTo(sx + 6, topY);
        ctx.lineTo(sx + 48 * stageScale + Math.sin(t + idx) * 6, stageTopY + stageH);
        ctx.lineTo(sx - 48 * stageScale + Math.sin(t + idx) * 6, stageTopY + stageH);
        ctx.closePath();
        ctx.fillStyle = coneGrad;
        ctx.fill();
      });

      // Stage deck platform
      ctx.fillStyle = '#1e2638';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - stageW * 0.46, stageTopY + stageH * 0.55);
      ctx.lineTo(cx + stageW * 0.46, stageTopY + stageH * 0.55);
      ctx.lineTo(cx + stageW * 0.56, stageTopY + stageH * 0.92);
      ctx.lineTo(cx - stageW * 0.56, stageTopY + stageH * 0.92);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Left & Right Flown Line-Array PA Hangs
      [-0.52, 0.52].forEach((side) => {
        const px = cx + side * stageW;
        const py = stageTopY - 12 * stageScale;
        const boxW = 18 * stageScale;
        const boxH = 42 * stageScale;
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = isPlaying ? '#38bdf8' : '#475569';
        ctx.lineWidth = 1.5;
        ctx.fillRect(px - boxW / 2, py, boxW, boxH);
        ctx.strokeRect(px - boxW / 2, py, boxW, boxH);

        // Acoustic wave arcs radiating from PA hangs when playing
        if (isPlaying) {
          for (let ring = 1; ring <= 2; ring++) {
            const r = ((t * 18 + ring * 18) % 36) * stageScale;
            ctx.beginPath();
            ctx.arc(px, py + boxH * 0.5, r, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(56,189,248,${Math.max(0, 0.35 - r / 90).toFixed(2)})`;
            ctx.stroke();
          }
        }
      });

      // Performers on stage (Full 8-Channel Band: Keys, Bass, Drums, Lead Vox, Guitar)
      const performers = [
        { ch: channels[3], xOff: -0.36, yBack: 0.56, label: 'KEYS' },
        { ch: channels[2], xOff: -0.18, yBack: 0.58, label: 'BASS' },
        { ch: channels[0], xOff: 0.0, yBack: 0.48, label: 'DRUMS' },
        { ch: channels[5], xOff: 0.0, yBack: 0.75, label: 'LEAD VOX' },
        { ch: channels[4], xOff: 0.26, yBack: 0.62, label: 'GTR' },
      ];
      performers.forEach(({ ch, xOff, yBack, label }) => {
        if (!ch) return;
        const px = cx + xOff * stageW;
        const footY = stageTopY + stageH * yBack;
        const active = isPlaying && !ch.muted;
        const bob = active ? Math.sin(t * 2.4 + xOff * 6) * 2.2 : 0;

        ctx.fillStyle = active ? '#e2e8f0' : '#475569';
        ctx.beginPath();
        ctx.arc(px, footY - 24 * stageScale + bob, 4.8 * stageScale, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.roundRect(
          px - 6 * stageScale,
          footY - 18 * stageScale + bob,
          12 * stageScale,
          17 * stageScale,
          3
        );
        ctx.fill();

        ctx.fillStyle = active ? '#38bdf8' : '#64748b';
        ctx.font = '9px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(label, px, footY - 31 * stageScale);
      });

      // Center Stage Floor Wedge Monitor (pulses warning/danger during feedback!)
      const wedgeX = cx + (layout.wedgePos.x - 0.5) * stageW * 1.4;
      const wedgeY = stageTopY + stageH * 0.84;
      const fbColor =
        feedback.activeState === 'howling'
          ? '#ef4444'
          : feedback.activeState === 'ringing'
            ? '#f59e0b'
            : '#10b981';
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = fbColor;
      ctx.lineWidth = 2;
      ctx.fillRect(wedgeX - 14 * stageScale, wedgeY - 6 * stageScale, 28 * stageScale, 10 * stageScale);
      ctx.strokeRect(wedgeX - 14 * stageScale, wedgeY - 6 * stageScale, 28 * stageScale, 10 * stageScale);

      if (feedback.activeState !== 'stable' && isPlaying) {
        const pulseR = 14 + ((t * 24) % 28);
        ctx.beginPath();
        ctx.arc(wedgeX, wedgeY, pulseR, 0, Math.PI * 2);
        ctx.strokeStyle = feedback.activeState === 'howling' ? 'rgba(239,68,68,0.75)' : 'rgba(245,158,11,0.65)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Crowd silhouettes between stage and FOH booth
      const crowdCount = Math.round((room.crowdPercent / 100) * 18);
      ctx.fillStyle = '#090d16';
      for (let i = 0; i < crowdCount; i++) {
        const frac = (i + 0.5) / Math.max(1, crowdCount);
        const hx = w * 0.14 + frac * w * 0.72;
        const hy = h * 0.76 + Math.sin(i * 3.7) * 12 + (isPlaying ? Math.sin(t * 2 + i) * 1.5 : 0);
        ctx.beginPath();
        ctx.arc(hx, hy, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(hx - 11, hy + 7, 22, 18);
      }

      // Foreground FOH Meter Bridge silhouette at very bottom so user feels behind the desk!
      ctx.fillStyle = '#0d131f';
      ctx.strokeStyle = '#283246';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(w * 0.16, h);
      ctx.lineTo(w * 0.21, h - 18);
      ctx.lineTo(w * 0.79, h - 18);
      ctx.lineTo(w * 0.84, h);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        `POV: ${layout.listenerPos.label.toUpperCase()} • ${metrics ? metrics.stageToListenerMeters.toFixed(1) : '12.0'}m FROM STAGE (${metrics ? metrics.stageDelayMs.toFixed(1) : '35.0'} ms DELAY)`,
        w * 0.5,
        h - 5
      );
    };

    const drawBlueprint2D = (
      ctx: CanvasRenderingContext2D,
      w: number,
      h: number,
      t: number
    ) => {
      ctx.fillStyle = '#090d16';
      ctx.fillRect(0, 0, w, h);

      // Subtle meter grid
      ctx.strokeStyle = 'rgba(51,65,85,0.28)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < w; gx += 28) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 0; gy < h; gy += 28) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      // Draw Venue Polygon
      if (room.polygon.length >= 3) {
        ctx.beginPath();
        room.polygon.forEach((pt, idx) => {
          const px = pt.x * w;
          const py = pt.y * h;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
        ctx.fillStyle = 'rgba(30,41,59,0.45)';
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Stage zone box
      ctx.fillStyle = 'rgba(56,189,248,0.08)';
      ctx.strokeStyle = 'rgba(56,189,248,0.35)';
      ctx.lineWidth = 1;
      ctx.fillRect(w * 0.3, h * 0.09, w * 0.4, h * 0.15);
      ctx.strokeRect(w * 0.3, h * 0.09, w * 0.4, h * 0.15);

      // PA Left & Right dispersion cones
      [
        { pt: layout.paLeft, lbl: 'PA-L' },
        { pt: layout.paRight, lbl: 'PA-R' },
      ].forEach(({ pt, lbl }) => {
        const px = pt.x * w;
        const py = pt.y * h;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - w * 0.16, py + h * 0.55);
        ctx.lineTo(px + w * 0.16, py + h * 0.55);
        ctx.closePath();
        ctx.fillStyle = isPlaying ? 'rgba(56,189,248,0.11)' : 'rgba(56,189,248,0.04)';
        ctx.fill();

        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(px - 7, py - 5, 14, 10);
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(lbl, px, py - 8);
      });

      // Lead Vocal Mic (CH6) + Polar Pickup Pattern Visualization
      const leadVocalCh = channels.find((c) => c.id === 'ch6') ?? channels[0];
      const mic1 = layout.micPositions['ch6'] ?? { x: 0.5, y: 0.15 };
      const mx = mic1.x * w;
      const my = mic1.y * h;
      const polar = leadVocalCh?.micPolar ?? 'cardioid';
      ctx.beginPath();
      const lobeR = polar === 'omni' ? 18 : polar === 'supercardioid' ? 14 : 16;
      ctx.arc(mx, polar === 'omni' ? my : my - 5, lobeR, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(16,185,129,0.5)';
      ctx.setLineDash([3, 2]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#10b981';
      ctx.beginPath();
      ctx.arc(mx, my, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#a7f3d0';
      ctx.fillText('LEAD MIC', mx, my - 9);

      // Stage Wedge Monitor (draggable!)
      const wx = layout.wedgePos.x * w;
      const wy = layout.wedgePos.y * h;
      const wedgeColor =
        feedback.activeState === 'howling'
          ? '#ef4444'
          : feedback.activeState === 'ringing'
            ? '#f59e0b'
            : '#fbbf24';
      ctx.fillStyle = wedgeColor;
      ctx.fillRect(wx - 8, wy - 5, 16, 10);
      ctx.fillText('WEDGE', wx, wy + 15);

      if (feedback.activeState !== 'stable' && isPlaying) {
        ctx.beginPath();
        ctx.arc(wx, wy, 12 + ((t * 20) % 20), 0, Math.PI * 2);
        ctx.strokeStyle = wedgeColor;
        ctx.stroke();
      }

      // Listener ("YOU / FOH") draggable avatar
      const lx = layout.listenerPos.x * w;
      const ly = layout.listenerPos.y * h;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(lx, ly, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10px monospace';
      ctx.fillText('YOU (DRAG)', lx, ly + 19);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [room, layout, metrics, feedback, channels, isPlaying, masterLevelDb]);

  // Drag interaction for 2D Venue Blueprint
  const getCanvasNorm = (e: React.PointerEvent<HTMLCanvasElement>): Point2D => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0.06, Math.min(0.94, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0.06, Math.min(0.94, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (layout.viewMode !== 'blueprint-2d') return;
    const pt = getCanvasNorm(e);
    const hit = (target: Point2D) => Math.hypot(pt.x - target.x, pt.y - target.y) < 0.065;

    if (hit(layout.listenerPos)) dragTargetRef.current = 'listener';
    else if (hit(layout.wedgePos)) dragTargetRef.current = 'wedge';
    else if (hit(layout.micPositions['ch6'] ?? { x: 0.5, y: 0.15 })) dragTargetRef.current = 'mic1';
    else if (hit(layout.paLeft)) dragTargetRef.current = 'paL';
    else if (hit(layout.paRight)) dragTargetRef.current = 'paR';
    else {
      // Clicking anywhere in room walks FOH engineer there!
      dragTargetRef.current = 'listener';
      onUpdateLayout((prev) => ({
        ...prev,
        listenerPos: { x: pt.x, y: pt.y, label: 'Custom Walk Spot' },
      }));
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragTargetRef.current || layout.viewMode !== 'blueprint-2d') return;
    const pt = getCanvasNorm(e);
    const target = dragTargetRef.current;

    onUpdateLayout((prev) => {
      if (target === 'listener') {
        return { ...prev, listenerPos: { x: pt.x, y: pt.y, label: 'Custom Walk Spot' } };
      }
      if (target === 'wedge') {
        return { ...prev, wedgePos: pt };
      }
      if (target === 'paL') {
        return { ...prev, paLeft: pt };
      }
      if (target === 'paR') {
        return { ...prev, paRight: pt };
      }
      return {
        ...prev,
        micPositions: { ...prev.micPositions, ch6: pt },
      };
    });
  };

  const handlePointerUp = () => {
    dragTargetRef.current = null;
  };

  return (
    <div className="bg-console-surface border border-console-border rounded-xl p-3 flex flex-col justify-between h-full">
      {/* Top Bar: Venue Info + View Mode + Room Builder / Scanner Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-console-border">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={() => onOpenRoomModal('presets')}
            className="px-2.5 py-1 rounded-lg bg-console-panel hover:bg-slate-800 border border-console-border text-xs font-semibold text-sky-400 flex items-center gap-1.5 transition"
          >
            <Compass className="w-3.5 h-3.5" />
            <span className="truncate max-w-[165px]">{room.name}</span>
          </button>
          <button
            onClick={() => onOpenRoomModal('scan')}
            className="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-medium flex items-center gap-1 transition"
            title="Scan your real physical room with microphone sine-sweep or hand clap!"
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Scan Room</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() =>
              onUpdateLayout((p) => ({
                ...p,
                viewMode: p.viewMode === 'foh-3d' ? 'blueprint-2d' : 'foh-3d',
              }))
            }
            className="px-2.5 py-1 rounded-lg bg-console-panel border border-console-border text-xs text-slate-200 hover:border-sky-400 flex items-center gap-1.5 transition"
          >
            {layout.viewMode === 'foh-3d' ? (
              <>
                <Map className="w-3.5 h-3.5 text-sky-400" />
                <span>2D Drag Map</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5 text-sky-400" />
                <span>FOH 1st-Person</span>
              </>
            )}
          </button>

          <button
            onClick={() => setShowNoiseDrawer((s) => !s)}
            className={`px-2 py-1 rounded-lg border text-xs flex items-center gap-1 transition ${
              showNoiseDrawer
                ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                : 'bg-console-panel border-console-border text-slate-300 hover:border-slate-500'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Stage Noise</span>
          </button>
        </div>
      </div>

      {/* Main Viewport Canvas + Optional Stage Noise Overlay */}
      <div className="relative my-2 flex-1 min-h-[185px]">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className={`w-full h-full rounded-lg border border-console-border ${
            layout.viewMode === 'blueprint-2d' ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
          }`}
        />

        {/* Acoustic Status Pill Overlay */}
        <div className="absolute top-2 left-2 flex flex-wrap items-center gap-1.5 pointer-events-none">
          <span className="px-2 py-0.5 rounded bg-slate-950/80 border border-slate-800 text-[11px] font-mono text-slate-300">
            {room.length}×{room.width}×{room.height}m • RT60 {metrics ? metrics.rt60Mid.toFixed(2) : '0.85'}s
          </span>
          <span
            className={`px-2 py-0.5 rounded border text-[11px] font-mono font-semibold ${
              feedback.activeState === 'howling'
                ? 'bg-red-950/90 border-red-500 text-red-300 animate-pulse'
                : feedback.activeState === 'ringing'
                  ? 'bg-amber-950/90 border-amber-500 text-amber-300'
                  : 'bg-emerald-950/85 border-emerald-600/50 text-emerald-300'
            }`}
          >
            {feedback.activeState === 'howling'
              ? blindEarMode
                ? 'HOWLING FEEDBACK!'
                : `HOWL @ ${feedback.worstFreqHz} Hz`
              : feedback.activeState === 'ringing'
                ? blindEarMode
                  ? 'RINGING DETECTED'
                  : `RING @ ${feedback.worstFreqHz} Hz`
                : blindEarMode
                  ? 'STABLE HEADROOM'
                  : `GBF +${feedback.gainBeforeFeedbackDb} dB`}
          </span>
        </div>

        {/* Stage Noise & Inter-Mic Spill Drawer */}
        {showNoiseDrawer && (
          <div className="absolute inset-x-2 bottom-2 bg-slate-950/95 border border-console-border rounded-lg p-2.5 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs shadow-xl">
            <div>
              <div className="flex justify-between text-emerald-300 mb-1">
                <span>Drum/Amp Bleed</span>
                <span className="font-mono text-white">
                  {Math.round((noise.stageBleedAmount ?? 0.35) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={noise.stageBleedAmount ?? 0.35}
                onChange={(e) =>
                  onUpdateNoise((n) => ({ ...n, stageBleedAmount: Number(e.target.value) }))
                }
                className="w-full accent-emerald-400"
                title="Real acoustic spill from stage drums & guitar cab into open vocal mics!"
              />
            </div>
            <div>
              <div className="flex justify-between text-slate-400 mb-1">
                <span>HVAC Rumble</span>
                <span className="font-mono text-slate-200">{Math.round(noise.hvacLevel * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={noise.hvacLevel}
                onChange={(e) => onUpdateNoise((n) => ({ ...n, hvacLevel: Number(e.target.value) }))}
                className="w-full accent-sky-400"
              />
            </div>
            <div>
              <div className="flex justify-between text-slate-400 mb-1">
                <span>60 Hz Hum</span>
                <span className="font-mono text-slate-200">{Math.round(noise.hum60Hz * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={noise.hum60Hz}
                onChange={(e) => onUpdateNoise((n) => ({ ...n, hum60Hz: Number(e.target.value) }))}
                className="w-full accent-sky-400"
              />
            </div>
            <div>
              <div className="flex justify-between text-slate-400 mb-1">
                <span>Crowd Floor</span>
                <span className="font-mono text-slate-200">{Math.round(noise.crowdLevel * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={noise.crowdLevel}
                onChange={(e) => onUpdateNoise((n) => ({ ...n, crowdLevel: Number(e.target.value) }))}
                className="w-full accent-sky-400"
              />
            </div>
          </div>
        )}
      </div>

      {/* Bottom Bar: Walk-the-Venue Quick Spots + 3D HRTF Headphone Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-console-border text-xs">
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-slate-400 mr-1 hidden sm:inline">Walk Venue:</span>
          {WALK_PRESETS.map((spot) => {
            const active = layout.listenerPos.label === spot.label;
            return (
              <button
                key={spot.label}
                onClick={() =>
                  onUpdateLayout((prev) => ({
                    ...prev,
                    listenerPos: { x: spot.x, y: spot.y, label: spot.label },
                  }))
                }
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition ${
                  active
                    ? 'bg-sky-500 text-slate-950 font-semibold'
                    : 'bg-console-panel text-slate-300 hover:text-white border border-console-border'
                }`}
              >
                {spot.label}
              </button>
            );
          })}
        </div>

        <button
          onClick={() => onUpdateLayout((p) => ({ ...p, binauralHRTF: !p.binauralHRTF }))}
          className={`px-2 py-0.5 rounded text-[11px] font-medium flex items-center gap-1 border transition ${
            layout.binauralHRTF
              ? 'bg-indigo-500/20 border-indigo-400 text-indigo-200'
              : 'bg-console-panel border-console-border text-slate-400'
          }`}
          title="3D Binaural Head-Related Transfer Function spatialization for headphones"
        >
          <Headphones className="w-3 h-3" />
          <span>3D HRTF: {layout.binauralHRTF ? 'ON' : 'OFF'}</span>
        </button>
      </div>
    </div>
  );
};
