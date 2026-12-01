import React, { useEffect, useRef, useState } from 'react';
import { X, Radio, Hand, CheckCircle2, Sparkles } from 'lucide-react';
import { RoomAcousticScanner, ScannedRoomResult } from '../audio/RoomAcousticScanner';
import { ROOM_PRESETS, WALL_ABSORPTION_COEFFS } from '../presets/roomPresets';
import { Point2D, RoomConfig, WallMaterial } from '../types';

interface RoomBuilderModalProps {
  isOpen: boolean;
  initialTab: 'presets' | 'custom' | 'scan';
  currentRoom: RoomConfig;
  onSelectRoom: (room: RoomConfig) => void;
  onClose: () => void;
}

const SHAPE_TEMPLATES: { label: string; pts: Point2D[] }[] = [
  {
    label: 'Rectangle',
    pts: [
      { x: 0.12, y: 0.1 },
      { x: 0.88, y: 0.1 },
      { x: 0.88, y: 0.9 },
      { x: 0.12, y: 0.9 },
    ],
  },
  {
    label: 'L-Shape',
    pts: [
      { x: 0.1, y: 0.1 },
      { x: 0.6, y: 0.1 },
      { x: 0.6, y: 0.5 },
      { x: 0.9, y: 0.5 },
      { x: 0.9, y: 0.9 },
      { x: 0.1, y: 0.9 },
    ],
  },
  {
    label: 'Fan Hall',
    pts: [
      { x: 0.28, y: 0.1 },
      { x: 0.72, y: 0.1 },
      { x: 0.94, y: 0.9 },
      { x: 0.06, y: 0.9 },
    ],
  },
  {
    label: 'Hex Theater',
    pts: [
      { x: 0.28, y: 0.08 },
      { x: 0.72, y: 0.08 },
      { x: 0.92, y: 0.45 },
      { x: 0.8, y: 0.92 },
      { x: 0.2, y: 0.92 },
      { x: 0.08, y: 0.45 },
    ],
  },
];

export const RoomBuilderModal: React.FC<RoomBuilderModalProps> = ({
  isOpen,
  initialTab,
  currentRoom,
  onSelectRoom,
  onClose,
}) => {
  const [tab, setTab] = useState<'presets' | 'custom' | 'scan'>(initialTab);
  const [draft, setDraft] = useState<RoomConfig>(currentRoom);

  // Scanner state
  const scannerRef = useRef<RoomAcousticScanner | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState('Ready to measure your physical room');
  const [scanProgress, setScanProgress] = useState(0);
  const [liveMicPeak, setLiveMicPeak] = useState(0);
  const [scanResult, setScanResult] = useState<ScannedRoomResult | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  // Polygon vertex drag
  const polyCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragIdxRef = useRef<number | null>(null);

  useEffect(() => {
    setTab(initialTab);
    setDraft(currentRoom);
  }, [initialTab, currentRoom, isOpen]);

  useEffect(() => {
    if (tab !== 'custom' || !isOpen) return;
    const canvas = polyCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, w, h);

    if (draft.polygon.length >= 3) {
      ctx.beginPath();
      draft.polygon.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x * w, p.y * h);
        else ctx.lineTo(p.x * w, p.y * h);
      });
      ctx.closePath();
      ctx.fillStyle = 'rgba(56,189,248,0.14)';
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Draw draggable vertices
      draft.polygon.forEach((p) => {
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0284c7';
        ctx.stroke();
      });
    }
  }, [draft.polygon, tab, isOpen]);

  if (!isOpen) return null;

  const startSweepScan = async () => {
    setScanError(null);
    setScanResult(null);
    setScanning(true);
    const scanner = new RoomAcousticScanner();
    scannerRef.current = scanner;
    try {
      const res = await scanner.runSineSweepScan((stage, pct) => {
        setScanStatus(stage);
        setScanProgress(pct);
      });
      setScanResult(res);
      setScanStatus('Acoustic Sweep Complete!');
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Microphone access failed');
    } finally {
      setScanning(false);
    }
  };

  const startClapScan = async () => {
    setScanError(null);
    setScanResult(null);
    setScanning(true);
    const scanner = new RoomAcousticScanner();
    scannerRef.current = scanner;
    try {
      const res = await scanner.runHandClapScan((stage, pct, lvl) => {
        setScanStatus(stage);
        setScanProgress(pct);
        if (lvl !== undefined) setLiveMicPeak(lvl);
      });
      setScanResult(res);
      setScanStatus('Real-Room Impulse Response Captured!');
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Clap capture failed');
    } finally {
      setScanning(false);
      setLiveMicPeak(0);
    }
  };

  const applyScannedRoom = () => {
    if (!scanResult) return;
    onSelectRoom({
      id: `scanned-${Date.now()}`,
      name: `Scanned: ${scanResult.estimatedSizeLabel}`,
      description: `Measured RT60 ${scanResult.measuredRT60}s with live room resonant modes.`,
      shape: 'scanned-room',
      length: scanResult.estLength,
      width: scanResult.estWidth,
      height: scanResult.estHeight,
      wallMaterial: scanResult.measuredRT60 > 1.1 ? 'concrete' : 'brick-wood',
      crowdPercent: 10,
      polygon: SHAPE_TEMPLATES[0].pts,
      measuredRT60: scanResult.measuredRT60,
      measuredPeaks: scanResult.measuredPeaks,
      capturedIR: scanResult.capturedIR,
      capturedSampleRate: scanResult.sampleRate,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-console-surface border border-console-border rounded-2xl w-full max-w-3xl shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-console-border">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setTab('presets')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                tab === 'presets'
                  ? 'bg-sky-500 text-slate-950'
                  : 'bg-console-panel text-slate-300 hover:text-white'
              }`}
            >
              Venue Presets
            </button>
            <button
              onClick={() => setTab('custom')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                tab === 'custom'
                  ? 'bg-sky-500 text-slate-950'
                  : 'bg-console-panel text-slate-300 hover:text-white'
              }`}
            >
              Manual Custom Builder
            </button>
            <button
              onClick={() => setTab('scan')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                tab === 'scan'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-console-panel text-emerald-300 hover:bg-emerald-500/20'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Scan My Real Room</span>
            </button>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab 1: Presets */}
        {tab === 'presets' && (
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[70vh] overflow-y-auto">
            {ROOM_PRESETS.map((preset) => {
              const active = preset.id === currentRoom.id;
              return (
                <button
                  key={preset.id}
                  onClick={() => {
                    onSelectRoom(preset);
                    onClose();
                  }}
                  className={`p-3.5 rounded-xl border text-left transition flex flex-col justify-between gap-2 ${
                    active
                      ? 'bg-sky-500/15 border-sky-400'
                      : 'bg-console-panel border-console-border hover:border-slate-500'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-white">{preset.name}</span>
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-900 text-sky-300">
                        {preset.length}×{preset.width}×{preset.height}m
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">{preset.description}</p>
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 flex justify-between pt-1 border-t border-slate-800">
                    <span>Surface: {preset.wallMaterial}</span>
                    <span>Crowd: {preset.crowdPercent}%</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Tab 2: Manual Custom Room & Polygon Drawer */}
        {tab === 'custom' && (
          <div className="p-5 grid grid-cols-1 md:grid-cols-12 gap-5 max-h-[75vh] overflow-y-auto">
            <div className="md:col-span-6 space-y-3 text-xs">
              <div>
                <label className="text-slate-400 block mb-1">Custom Venue Name</label>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg bg-console-panel border border-console-border text-white"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-slate-400 block mb-1">Length: {draft.length}m</label>
                  <input
                    type="range"
                    min={6}
                    max={55}
                    value={draft.length}
                    onChange={(e) => setDraft({ ...draft, length: Number(e.target.value), measuredRT60: undefined })}
                    className="w-full accent-sky-400"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Width: {draft.width}m</label>
                  <input
                    type="range"
                    min={5}
                    max={40}
                    value={draft.width}
                    onChange={(e) => setDraft({ ...draft, width: Number(e.target.value), measuredRT60: undefined })}
                    className="w-full accent-sky-400"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Height: {draft.height}m</label>
                  <input
                    type="range"
                    min={2.6}
                    max={18}
                    step={0.2}
                    value={draft.height}
                    onChange={(e) => setDraft({ ...draft, height: Number(e.target.value), measuredRT60: undefined })}
                    className="w-full accent-sky-400"
                  />
                </div>
              </div>

              <div>
                <label className="text-slate-400 block mb-1">Wall &amp; Surface Material</label>
                <select
                  value={draft.wallMaterial}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      wallMaterial: e.target.value as WallMaterial,
                      measuredRT60: undefined,
                    })
                  }
                  className="w-full px-3 py-1.5 rounded-lg bg-console-panel border border-console-border text-white"
                >
                  {Object.entries(WALL_ABSORPTION_COEFFS).map(([key, info]) => (
                    <option key={key} value={key}>
                      {info.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex justify-between text-slate-400 mb-1">
                  <span>Audience Occupancy (Absorbs Reflections)</span>
                  <span className="font-mono text-white">{draft.crowdPercent}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={draft.crowdPercent}
                  onChange={(e) => setDraft({ ...draft, crowdPercent: Number(e.target.value) })}
                  className="w-full accent-sky-400"
                />
              </div>

              <button
                onClick={() => {
                  onSelectRoom({
                    ...draft,
                    id: `custom-${Date.now()}`,
                    shape: 'custom-polygon',
                  });
                  onClose();
                }}
                className="w-full py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold transition mt-2"
              >
                Apply Custom Venue Geometry
              </button>
            </div>

            <div className="md:col-span-6 flex flex-col justify-between space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300 font-semibold">Sculpt Room Wall Polygon (Drag Corners)</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SHAPE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    onClick={() => setDraft({ ...draft, polygon: tpl.pts.map((p) => ({ ...p })) })}
                    className="px-2 py-1 rounded bg-console-panel border border-console-border text-xs text-slate-300 hover:border-sky-400"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
              <canvas
                ref={polyCanvasRef}
                width={320}
                height={210}
                onPointerDown={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  const x = (e.clientX - r.left) / r.width;
                  const y = (e.clientY - r.top) / r.height;
                  const hitIdx = draft.polygon.findIndex((p) => Math.hypot(p.x - x, p.y - y) < 0.08);
                  if (hitIdx >= 0) {
                    dragIdxRef.current = hitIdx;
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }
                }}
                onPointerMove={(e) => {
                  if (dragIdxRef.current === null) return;
                  const r = e.currentTarget.getBoundingClientRect();
                  const x = Math.max(0.05, Math.min(0.95, (e.clientX - r.left) / r.width));
                  const y = Math.max(0.05, Math.min(0.95, (e.clientY - r.top) / r.height));
                  const idx = dragIdxRef.current;
                  setDraft((prev) => {
                    const nextPoly = prev.polygon.map((pt, i) => (i === idx ? { x, y } : pt));
                    return { ...prev, polygon: nextPoly };
                  });
                }}
                onPointerUp={() => {
                  dragIdxRef.current = null;
                }}
                className="w-full h-[210px] rounded-xl border border-console-border cursor-pointer"
              />
              <p className="text-[11px] text-slate-400">
                Drag white corner handles to match asymmetric clubs, alcoves, or wide stages.
              </p>
            </div>
          </div>
        )}

        {/* Tab 3: Real-Room Acoustic Scanner */}
        {tab === 'scan' && (
          <div className="p-5 space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-console-panel border border-console-border space-y-1.5">
              <div className="text-sm font-semibold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <span>Turn Your Real Physical Room Into the FOH Practice Venue</span>
              </div>
              <p className="text-slate-400 leading-relaxed">
                Unplug headphones briefly so your speakers &amp; microphone can hear the room. Choose either a
                <strong> 1.8s Sine Sweep</strong> (like Smaart/REW) or <strong>Clap Your Hands Once</strong> to capture
                your room&apos;s true RT60 reverb tail and standing-wave feedback resonances!
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                disabled={scanning}
                onClick={startSweepScan}
                className="p-4 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-50 border border-sky-400/50 text-left space-y-1 transition"
              >
                <div className="font-semibold text-sky-300 flex items-center gap-2 text-sm">
                  <Radio className="w-4 h-4" />
                  <span>1. Acoustic Sine-Sweep Scan</span>
                </div>
                <p className="text-slate-400">
                  Plays a gentle 65 Hz–10 kHz speaker sweep and measures room decay &amp; resonant peaks.
                </p>
              </button>

              <button
                disabled={scanning}
                onClick={startClapScan}
                className="p-4 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 border border-emerald-400/50 text-left space-y-1 transition"
              >
                <div className="font-semibold text-emerald-300 flex items-center gap-2 text-sm">
                  <Hand className="w-4 h-4" />
                  <span>2. Hand-Clap Impulse Capture</span>
                </div>
                <p className="text-slate-400">
                  Clap sharply once—captures your actual room&apos;s live Impulse Response for convolution!
                </p>
              </button>
            </div>

            {/* Live Progress / Clap Meter */}
            {(scanning || scanResult || scanError) && (
              <div className="p-3.5 rounded-xl bg-slate-950 border border-console-border space-y-2.5">
                <div className="flex justify-between items-center">
                  <span className="font-medium text-slate-200">{scanStatus}</span>
                  {scanning && (
                    <button
                      onClick={() => scannerRef.current?.cancel()}
                      className="px-2 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/40"
                    >
                      Cancel
                    </button>
                  )}
                </div>

                {scanning && (
                  <div className="space-y-1.5">
                    <div className="w-full h-2 rounded bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-400 transition-all duration-200"
                        style={{ width: `${scanProgress}%` }}
                      />
                    </div>
                    {liveMicPeak > 0 && (
                      <div className="flex items-center gap-2">
                        <span className="text-slate-400">Mic Input Peak:</span>
                        <div className="flex-1 h-2 rounded bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-amber-400 transition-all duration-75"
                            style={{ width: `${Math.round(liveMicPeak * 100)}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {scanError && <div className="text-red-400 font-medium">{scanError}</div>}

                {scanResult && (
                  <div className="space-y-3 pt-1">
                    <div className="grid grid-cols-3 gap-2 font-mono">
                      <div className="p-2 rounded bg-console-panel border border-console-border">
                        <div className="text-slate-400 text-[11px]">Measured RT60</div>
                        <div className="text-emerald-300 text-sm font-bold">{scanResult.measuredRT60} s</div>
                      </div>
                      <div className="p-2 rounded bg-console-panel border border-console-border">
                        <div className="text-slate-400 text-[11px]">Acoustic Match</div>
                        <div className="text-sky-300 text-xs font-semibold truncate">
                          {scanResult.estimatedSizeLabel}
                        </div>
                      </div>
                      <div className="p-2 rounded bg-console-panel border border-console-border">
                        <div className="text-slate-400 text-[11px]">Room Modes Found</div>
                        <div className="text-amber-300 text-xs font-semibold">
                          {scanResult.measuredPeaks.map((p) => `${p.freq}Hz`).join(', ')}
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={applyScannedRoom}
                      className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold flex items-center justify-center gap-2 transition"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Load My Scanned Room Into FOH Console (Put Headphones Back On!)</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
