import { WALL_ABSORPTION_COEFFS } from '../presets/roomPresets';
import { MicPolarPattern, Point2D, RoomConfig, RoomModePeak, StageLayout } from '../types';

const SPEED_OF_SOUND = 343; // m/s at 20°C

export interface RoomAcousticMetrics {
  volumeM3: number;
  rt60Low: number;
  rt60Mid: number;
  rt60High: number;
  stageToListenerMeters: number;
  stageDelayMs: number;
  modes: RoomModePeak[];
}

export function polygonAreaFactor(poly: Point2D[]): number {
  if (!poly || poly.length < 3) return 0.75;
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    area += poly[i].x * poly[j].y - poly[j].x * poly[i].y;
  }
  // Normalized bounding box is ~0.8 x 0.8 = 0.64; normalize relative to full rect
  return Math.max(0.35, Math.min(1.0, Math.abs(area / 2) / 0.64));
}

export function computeRoomMetrics(
  room: RoomConfig,
  layout: StageLayout,
  leadMicPolar: MicPolarPattern = 'cardioid',
  extraResonances: { freq: number; gainDb: number }[] = []
): RoomAcousticMetrics {
  const areaScale = polygonAreaFactor(room.polygon);
  const floorArea = room.length * room.width * areaScale;
  const volumeM3 = Math.max(25, floorArea * room.height);
  const wallArea = 2 * (room.length + room.width) * room.height + 2 * floorArea;

  const mat = WALL_ABSORPTION_COEFFS[room.wallMaterial];
  const crowdFactor = (room.crowdPercent / 100) * floorArea * 0.42;

  const calcSabine = (alpha: number) => {
    if (room.wallMaterial === 'open-air') return 0.18;
    const totalSabins = Math.max(4, wallArea * alpha + crowdFactor);
    return Math.max(0.18, Math.min(4.2, (0.161 * volumeM3) / totalSabins));
  };

  const rt60Mid = room.measuredRT60 ?? calcSabine(mat.mid);
  const rt60Low = room.measuredRT60 ? room.measuredRT60 * 1.28 : calcSabine(mat.low);
  const rt60High = room.measuredRT60 ? room.measuredRT60 * 0.74 : calcSabine(mat.high);

  // Compute stage-to-listener real distance
  const stageCenter: Point2D = { x: 0.5, y: 0.16 };
  const dx = (layout.listenerPos.x - stageCenter.x) * room.width;
  const dy = (layout.listenerPos.y - stageCenter.y) * room.length;
  const stageToListenerMeters = Math.max(1.2, Math.hypot(dx, dy));
  const stageDelayMs = (stageToListenerMeters / SPEED_OF_SOUND) * 1000;

  // Axial standing wave modes + shape reflections + wedge/PA coupling
  const modes: RoomModePeak[] = [];

  if (room.measuredPeaks && room.measuredPeaks.length > 0) {
    room.measuredPeaks.forEach((pk) => {
      modes.push({
        freq: pk.freq,
        gainDb: pk.gainDb,
        q: 18,
        source: 'scanned',
      });
    });
  } else if (room.wallMaterial !== 'open-air') {
    // Low-mid room standing waves scaled into audible 90..360 Hz region
    const fLen = (SPEED_OF_SOUND / (2 * room.length)) * Math.ceil(110 / (SPEED_OF_SOUND / (2 * room.length)));
    const fWid = (SPEED_OF_SOUND / (2 * room.width)) * Math.ceil(145 / (SPEED_OF_SOUND / (2 * room.width)));
    const fCeil = (SPEED_OF_SOUND / (2 * room.height)) * Math.ceil(180 / (SPEED_OF_SOUND / (2 * room.height)));

    const reflBoost = (1 - mat.low) * (1 - (room.crowdPercent / 100) * 0.35);
    modes.push(
      { freq: Math.round(fLen), gainDb: +(4.5 + reflBoost * 5.0).toFixed(1), q: 14, source: 'axial-mode' },
      { freq: Math.round(fWid), gainDb: +(3.8 + reflBoost * 4.5).toFixed(1), q: 16, source: 'axial-mode' },
      { freq: Math.round(fCeil), gainDb: +(3.5 + reflBoost * 4.0).toFixed(1), q: 15, source: 'axial-mode' }
    );

    // Shape-specific mid/high flutter resonance
    if (room.shape === 'l-shape') {
      modes.push({ freq: 1600, gainDb: 6.2, q: 22, source: 'pa-coupling' });
    } else if (room.shape === 'cathedral') {
      modes.push({ freq: 500, gainDb: 6.8, q: 18, source: 'axial-mode' });
    } else if (room.wallMaterial === 'concrete') {
      modes.push({ freq: 3150, gainDb: 7.2, q: 26, source: 'pa-coupling' });
    }
  }

  // Mic-to-Wedge physical proximity & polar rejection peak (CH6 Lead Vocal center stage)
  const ch1Mic = layout.micPositions['ch6'] ?? layout.micPositions['ch1'] ?? { x: 0.5, y: 0.16 };
  const wDx = (layout.wedgePos.x - ch1Mic.x) * room.width;
  const wDy = (layout.wedgePos.y - ch1Mic.y) * room.length;
  const wedgeDistM = Math.max(0.45, Math.hypot(wDx, wDy));

  // Polar rejection: wedge directly downstage (y > mic.y, x ~ mic.x) hits rear null of cardioid
  const offAxisHoriz = Math.abs(wDx) / wedgeDistM; // 0 = directly in front of mic rear null, 1 = 90 deg side
  let polarBonusDb = 0;
  if (leadMicPolar === 'omni') {
    polarBonusDb = 6.5; // Omni hears wedge loudly!
  } else if (leadMicPolar === 'cardioid') {
    polarBonusDb = -2.5 + offAxisHoriz * 5.5;
  } else if (leadMicPolar === 'supercardioid') {
    // Supercardioid rejects sides well, slight lobe straight at 180 deg
    polarBonusDb = offAxisHoriz < 0.18 ? 0.5 : -4.0 + offAxisHoriz * 3.5;
  }

  // Comb peak frequency based on wedge path length mapped into realistic 800..4000 Hz wedge ring zone
  const rawComb = SPEED_OF_SOUND / wedgeDistM;
  const harmonicMult = Math.max(2, Math.round(2450 / rawComb));
  const wedgePeakFreq = Math.min(5000, Math.max(630, Math.round(rawComb * harmonicMult)));
  const distBoostDb = Math.max(0, (2.2 - wedgeDistM) * 3.8);

  modes.push({
    freq: wedgePeakFreq,
    gainDb: +(4.8 + distBoostDb + polarBonusDb).toFixed(1),
    q: 28,
    distanceMeters: +wedgeDistM.toFixed(2),
    source: 'wedge-comb',
  });

  // PA spill into lead mic if mic walks in front of PA line!
  const paLineY = (layout.paLeft.y + layout.paRight.y) / 2;
  if (ch1Mic.y > paLineY - 0.02) {
    const inFrontBoost = Math.min(12, (ch1Mic.y - paLineY + 0.04) * 45);
    modes.push({
      freq: 1000,
      gainDb: +(5.0 + inFrontBoost).toFixed(1),
      q: 24,
      source: 'pa-coupling',
    });
  }

  extraResonances.forEach((res) => {
    modes.push({
      freq: res.freq,
      gainDb: res.gainDb,
      q: 26,
      source: 'wedge-comb',
    });
  });

  return {
    volumeM3,
    rt60Low,
    rt60Mid,
    rt60High,
    stageToListenerMeters,
    stageDelayMs,
    modes,
  };
}

/**
 * Generates a realistic stereo Impulse Response AudioBuffer for ConvolverNode
 * from either a real scanned room IR or procedural geometric early reflections + diffuse decay.
 */
export function buildRoomImpulseResponse(
  ctx: AudioContext,
  room: RoomConfig,
  metrics: RoomAcousticMetrics,
  layout: StageLayout
): AudioBuffer {
  const sr = ctx.sampleRate;

  // Use captured real-room IR if user scanned via Hand-Clap!
  if (room.capturedIR && room.capturedIR.length > 512) {
    const len = Math.min(room.capturedIR.length, Math.floor(sr * 3.0));
    const buf = ctx.createBuffer(2, len, sr);
    const chL = buf.getChannelData(0);
    const chR = buf.getChannelData(1);
    let peak = 0.001;
    for (let i = 0; i < len; i++) {
      peak = Math.max(peak, Math.abs(room.capturedIR[i]));
    }
    for (let i = 0; i < len; i++) {
      const v = (room.capturedIR[i] / peak) * 0.45;
      chL[i] = v;
      // Slight decorrelation for stereo realism
      chR[i] = i > 17 ? (room.capturedIR[i - 17] / peak) * 0.45 : v;
    }
    return buf;
  }

  // Cap procedural convolution IR to 1.15s max to keep real-time FFT CPU load ultra-light!
  const maxRt = Math.min(1.15, Math.max(metrics.rt60Low, metrics.rt60Mid, 0.22));
  const lengthSamples = Math.max(Math.floor(sr * 0.25), Math.floor(sr * maxRt));
  const buffer = ctx.createBuffer(2, lengthSamples, sr);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  // Geometric early reflections from left/right/ceiling/back walls
  const distLeftWall = Math.max(1.0, layout.listenerPos.x * room.width * 2);
  const distRightWall = Math.max(1.0, (1 - layout.listenerPos.x) * room.width * 2);
  const distBackWall = Math.max(1.2, (1 - layout.listenerPos.y) * room.length * 2);
  const distCeiling = Math.max(1.5, room.height * 1.6);

  const earlyTaps = [
    { delayS: distLeftWall / SPEED_OF_SOUND, gainL: 0.45, gainR: 0.12 },
    { delayS: distRightWall / SPEED_OF_SOUND, gainL: 0.12, gainR: 0.45 },
    { delayS: distCeiling / SPEED_OF_SOUND, gainL: 0.28, gainR: 0.28 },
    { delayS: distBackWall / SPEED_OF_SOUND, gainL: 0.22, gainR: 0.24 },
  ];

  const reflScale = room.wallMaterial === 'open-air' ? 0.08 : 0.65;
  for (const tap of earlyTaps) {
    const idx = Math.min(lengthSamples - 1, Math.floor(tap.delayS * sr));
    if (idx > 0) {
      left[idx] += tap.gainL * reflScale;
      right[idx] += tap.gainR * reflScale;
    }
  }

  // Frequency-dependent diffuse tail (3-band filtered noise: low/mid/high decay rates)
  let lpL = 0;
  let lpR = 0;
  const preDelaySamples = Math.floor(0.014 * sr);

  for (let i = preDelaySamples; i < lengthSamples; i++) {
    const t = i / sr;
    const envLow = Math.exp((-6.91 * t) / metrics.rt60Low);
    const envMid = Math.exp((-6.91 * t) / metrics.rt60Mid);
    const envHigh = Math.exp((-6.91 * t) / metrics.rt60High);

    const whiteL = Math.random() * 2 - 1;
    const whiteR = Math.random() * 2 - 1;

    // Simple 1-pole split into low & high components
    lpL = lpL * 0.88 + whiteL * 0.12;
    lpR = lpR * 0.88 + whiteR * 0.12;
    const hpL = whiteL - lpL;
    const hpR = whiteR - lpR;

    const diffuseScale = room.wallMaterial === 'open-air' ? 0.03 : 0.16;
    left[i] += (lpL * envLow * 1.25 + whiteL * envMid * 0.55 + hpL * envHigh * 0.45) * diffuseScale;
    right[i] += (lpR * envLow * 1.25 + whiteR * envMid * 0.55 + hpR * envHigh * 0.45) * diffuseScale;
  }

  return buffer;
}

/**
 * Computes 3D HRTF coordinates relative to listener facing stage (-Z is forward toward stage)
 */
export function computeRelative3DCoords(
  source: Point2D,
  listener: Point2D,
  room: RoomConfig,
  elevationMeters: number
): { x: number; y: number; z: number; distanceM: number } {
  const x = (source.x - listener.x) * room.width;
  // Stage is at smaller y (top), so source in front of listener has negative z in Web Audio RHS
  const z = (source.y - listener.y) * room.length;
  const y = elevationMeters;
  const distanceM = Math.max(0.8, Math.hypot(x, y, z));
  return { x, y, z, distanceM };
}
