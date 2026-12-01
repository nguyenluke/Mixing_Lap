import React, { useRef } from 'react';
import { PEQBand } from '../types';

/* ============================================================================
 * 1. WING / DAW SVG ROTARY ENCODER KNOB WITH LED COLLAR RING
 * ========================================================================== */
interface RotaryKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  defaultValue?: number;
  step?: number;
  bipolar?: boolean;
  size?: number;
  color?: string;
  formatValue?: (v: number) => string;
  onChange: (next: number) => void;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180.0;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  if (Math.abs(endAngle - startAngle) < 0.5) return '';
  const s = Math.min(startAngle, endAngle);
  const e = Math.max(startAngle, endAngle);
  const start = polarToCartesian(cx, cy, r, e);
  const end = polarToCartesian(cx, cy, r, s);
  const largeArcFlag = e - s <= 180 ? '0' : '1';
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArcFlag} 0 ${end.x} ${end.y}`;
}

export const RotaryKnob: React.FC<RotaryKnobProps> = ({
  label,
  value,
  min,
  max,
  defaultValue,
  step = 0.1,
  bipolar = false,
  size = 42,
  color = '#38bdf8',
  formatValue,
  onChange,
}) => {
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null);
  const norm = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const angle = -135 + norm * 270;
  const cx = size / 2;
  const cy = size / 2;
  const rRing = size * 0.43;
  const rCap = size * 0.31;

  const arcStart = bipolar ? 0 : -135;
  const activeArc = describeArc(cx, cy, rRing, arcStart, angle);
  const bgArc = describeArc(cx, cy, rRing, -135, 135);
  const pointerTip = polarToCartesian(cx, cy, rCap * 0.82, angle);
  const pointerBase = polarToCartesian(cx, cy, rCap * 0.25, angle);

  return (
    <div className="flex flex-col items-center select-none group">
      <span className="text-[9px] uppercase tracking-wider text-zinc-400 font-semibold leading-none mb-0.5">
        {label}
      </span>
      <svg
        width={size}
        height={size}
        className="cursor-ns-resize touch-none"
        onDoubleClick={() => {
          if (defaultValue !== undefined) onChange(defaultValue);
        }}
        onPointerDown={(e) => {
          dragRef.current = { startY: e.clientY, startVal: value };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          const dy = dragRef.current.startY - e.clientY;
          const sensitivity = e.shiftKey ? 420 : 135;
          const raw = dragRef.current.startVal + (dy / sensitivity) * (max - min);
          const snapped = Math.round(raw / step) * step;
          onChange(Math.max(min, Math.min(max, +snapped.toFixed(3))));
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
      >
        <defs>
          <radialGradient id={`knobGrad-${label}`} cx="35%" cy="30%" r="70%">
            <stop offset="0%" stopColor="#3a4150" />
            <stop offset="65%" stopColor="#1b2029" />
            <stop offset="100%" stopColor="#0f1218" />
          </radialGradient>
        </defs>

        {/* Background LED Collar */}
        <path
          d={bgArc}
          fill="none"
          stroke="#1c222d"
          strokeWidth={2.6}
          strokeLinecap="round"
        />
        {/* Lit LED Collar */}
        {activeArc && (
          <path
            d={activeArc}
            fill="none"
            stroke={color}
            strokeWidth={2.8}
            strokeLinecap="round"
          />
        )}

        {/* Brushed Metallic Knob Cap */}
        <circle
          cx={cx}
          cy={cy}
          r={rCap}
          fill={`url(#knobGrad-${label})`}
          stroke="#475569"
          strokeWidth={1}
        />

        {/* Indicator Line */}
        <line
          x1={pointerBase.x}
          y1={pointerBase.y}
          x2={pointerTip.x}
          y2={pointerTip.y}
          stroke="#f8fafc"
          strokeWidth={1.8}
          strokeLinecap="round"
        />
      </svg>
      <span className="text-[9px] font-mono text-zinc-300 leading-none mt-0.5">
        {formatValue ? formatValue(value) : value.toFixed(1)}
      </span>
    </div>
  );
};

/* ============================================================================
 * 2. STUDIO ONE / LOGIC PRO / WING CALIBRATED 3D MOTORIZED FADER
 * ========================================================================== */
interface HardwareFaderProps {
  valueDb: number; // -60 to +10 dB
  height?: number;
  capColor?: 'silver' | 'amber' | 'red' | 'cyan';
  onChange: (db: number) => void;
}

const DB_TICKS = [
  { db: 10, label: '+10' },
  { db: 5, label: '5' },
  { db: 0, label: '0' },
  { db: -5, label: '5' },
  { db: -10, label: '10' },
  { db: -20, label: '20' },
  { db: -30, label: '30' },
  { db: -45, label: '45' },
  { db: -60, label: '∞' },
];

// Non-linear pro console fader law: top half gives fine resolution around 0 dB unity!
function dbToFaderPos(db: number): number {
  if (db <= -60) return 0;
  if (db >= 10) return 1;
  if (db >= -10) {
    // -10..+10 occupies upper 55% of fader travel (0.45 .. 1.0)
    return 0.45 + ((db + 10) / 20) * 0.55;
  }
  // -60..-10 occupies lower 45% (0.0 .. 0.45)
  return ((db + 60) / 50) * 0.45;
}

function faderPosToDb(pos: number): number {
  const p = Math.max(0, Math.min(1, pos));
  if (p >= 0.45) {
    return -10 + ((p - 0.45) / 0.55) * 20;
  }
  return -60 + (p / 0.45) * 50;
}

export const HardwareFader: React.FC<HardwareFaderProps> = ({
  valueDb,
  height = 176,
  capColor = 'silver',
  onChange,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startY: number; startPos: number } | null>(null);

  const pos = dbToFaderPos(valueDb);
  const capH = 28;
  const travel = height - capH;
  const topPx = (1 - pos) * travel;

  const capStyles: Record<string, string> = {
    silver:
      'linear-gradient(180deg, #64748b 0%, #cbd5e1 22%, #94a3b8 46%, #090d16 50%, #cbd5e1 55%, #64748b 82%, #334155 100%)',
    amber:
      'linear-gradient(180deg, #92400e 0%, #fbbf24 24%, #d97706 46%, #090d16 50%, #fbbf24 55%, #b45309 85%, #451a03 100%)',
    red:
      'linear-gradient(180deg, #7f1d1d 0%, #f87171 24%, #dc2626 46%, #090d16 50%, #f87171 55%, #991b1b 85%, #450a0a 100%)',
    cyan:
      'linear-gradient(180deg, #0c4a6e 0%, #7dd3fc 24%, #0284c7 46%, #090d16 50%, #7dd3fc 55%, #0369a1 85%, #082f49 100%)',
  };

  return (
    <div
      ref={trackRef}
      style={{ height }}
      className="relative w-11 select-none touch-none cursor-ns-resize flex justify-center"
      onDoubleClick={() => onChange(0)}
      onPointerDown={(e) => {
        dragRef.current = { startY: e.clientY, startPos: pos };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!dragRef.current) return;
        const dy = dragRef.current.startY - e.clientY;
        const nextPos = dragRef.current.startPos + dy / travel;
        const nextDb = faderPosToDb(nextPos);
        onChange(+nextDb.toFixed(1));
      }}
      onPointerUp={() => {
        dragRef.current = null;
      }}
    >
      {/* Calibrated dB Scale Etchings on Left */}
      {DB_TICKS.map((t) => {
        const y = capH / 2 + (1 - dbToFaderPos(t.db)) * travel;
        const isZero = t.db === 0;
        return (
          <div
            key={t.db}
            style={{ top: y }}
            className="absolute left-0 right-0 -translate-y-1/2 flex items-center pointer-events-none"
          >
            <span
              className={`text-[8px] font-mono w-4 text-right pr-0.5 leading-none ${
                isZero ? 'text-sky-300 font-bold' : 'text-zinc-500'
              }`}
            >
              {t.label}
            </span>
            <div
              className={`h-px flex-1 ${
                isZero ? 'bg-sky-400/60' : 'bg-zinc-700/60'
              }`}
            />
          </div>
        );
      })}

      {/* Deep Recessed Fader Track Slot */}
      <div
        style={{ top: capH / 2, bottom: capH / 2 }}
        className="absolute left-[23px] w-[5px] rounded-full bg-[#05070b] border border-zinc-800 shadow-inner"
      />

      {/* 3D Motorized Hardware Fader Cap */}
      <div
        style={{
          top: topPx,
          height: capH,
          background: capStyles[capColor],
        }}
        className="absolute left-[13px] w-[25px] rounded-[3px] border border-black/80 shadow-[0_4px_8px_rgba(0,0,0,0.75)] pointer-events-none"
      />
    </div>
  );
};

/* ============================================================================
 * 3. 22-SEGMENT PEAK-HOLD CONSOLE LED METER (MONO OR STEREO)
 * ========================================================================== */
interface PeakHoldMeterProps {
  levelDb: number;
  levelRightDb?: number;
  height?: number;
  muted?: boolean;
}

const LED_STEPS = [
  -52, -46, -40, -35, -30, -26, -22, -19, -16, -14, -12,
  -10, -8, -6, -4.5, -3, -2, -1, -0.3,
];

export const PeakHoldMeter: React.FC<PeakHoldMeterProps> = React.memo(({
  levelDb,
  levelRightDb,
  height = 176,
  muted = false,
}) => {
  const holdRef = useRef<{ l: number; r: number }>({ l: -60, r: -60 });

  const effL = muted ? -60 : levelDb;
  holdRef.current.l =
    effL >= holdRef.current.l ? effL : Math.max(-60, holdRef.current.l - 1.2);

  if (levelRightDb !== undefined) {
    const effR = muted ? -60 : levelRightDb;
    holdRef.current.r =
      effR >= holdRef.current.r ? effR : Math.max(-60, holdRef.current.r - 1.2);
  }

  const renderColumn = (lvl: number, hold: number, keyPrefix: string) => {
    const eff = muted ? -60 : lvl;
    return (
      <div
        style={{ height }}
        className="flex flex-col-reverse justify-between py-1 px-[2px] bg-[#06080d] rounded-[2px] border border-zinc-800/90"
      >
        {LED_STEPS.map((thresh, i) => {
          const lit = eff >= thresh;
          const isHold =
            !lit && hold >= thresh && (i === LED_STEPS.length - 1 || hold < LED_STEPS[i + 1]);
          let color = 'bg-zinc-900';
          if (lit || isHold) {
            if (thresh >= -3) color = 'bg-red-500';
            else if (thresh >= -12) color = 'bg-amber-400';
            else color = 'bg-emerald-400';
          }
          return <div key={`${keyPrefix}-${thresh}`} className={`w-[5px] h-[5px] rounded-[0.5px] ${color}`} />;
        })}
      </div>
    );
  };

  return (
    <div className="flex items-center gap-[2px]">
      {renderColumn(levelDb, holdRef.current.l, 'L')}
      {levelRightDb !== undefined && renderColumn(levelRightDb, holdRef.current.r, 'R')}
    </div>
  );
});

/* ============================================================================
 * 4. LOGIC PRO / STUDIO ONE / WING MINI CHANNEL EQ CURVE THUMBNAIL
 * ========================================================================== */
interface MiniEQThumbProps {
  hpfEnabled: boolean;
  hpfFreq: number;
  peq: PEQBand[];
  blindEarMode: boolean;
  isSelected: boolean;
  onClick: () => void;
}

export const MiniEQThumb: React.FC<MiniEQThumbProps> = ({
  hpfEnabled,
  hpfFreq,
  peq,
  blindEarMode,
  isSelected,
  onClick,
}) => {
  const w = 78;
  const h = 30;
  let pathD = '';

  if (!blindEarMode) {
    for (let px = 0; px <= w; px += 3) {
      const f = Math.pow(10, Math.log10(20) + (px / w) * (Math.log10(20000) - Math.log10(20)));
      let db = 0;
      if (hpfEnabled && f < hpfFreq) {
        db -= 16 * Math.log2(hpfFreq / Math.max(20, f));
      }
      for (const b of peq) {
        if (!b.enabled) continue;
        const oct = Math.abs(Math.log2(f / b.freq));
        if (b.type === 'lowshelf') {
          if (f <= b.freq) db += b.gainDb;
          else if (oct < 1.1) db += b.gainDb * (1 - oct / 1.1);
        } else if (b.type === 'highshelf') {
          if (f >= b.freq) db += b.gainDb;
          else if (oct < 1.1) db += b.gainDb * (1 - oct / 1.1);
        } else {
          const bw = 1.35 / Math.max(0.4, b.q);
          db += b.gainDb * Math.exp(-Math.pow(oct / (bw * 0.65), 2));
        }
      }
      const clamped = Math.max(-15, Math.min(15, db));
      const py = h * 0.5 - (clamped / 15) * (h * 0.42);
      pathD += px === 0 ? `M ${px} ${py.toFixed(1)}` : ` L ${px} ${py.toFixed(1)}`;
    }
  }

  return (
    <button
      onClick={onClick}
      title="Open Channel Parametric EQ & Dynamics"
      className={`w-full h-[32px] rounded-[3px] bg-[#070a10] border flex items-center justify-center overflow-hidden transition ${
        isSelected ? 'border-sky-400' : 'border-zinc-800 hover:border-zinc-600'
      }`}
    >
      {blindEarMode ? (
        <span className="text-[9px] font-mono text-amber-400/90 tracking-tight">EQ • EAR MODE</span>
      ) : (
        <svg width={w} height={h} className="block">
          <line x1={0} y1={h / 2} x2={w} y2={h / 2} stroke="#1e293b" strokeWidth={1} />
          <path d={pathD} fill="none" stroke="#38bdf8" strokeWidth={1.6} />
        </svg>
      )}
    </button>
  );
};
