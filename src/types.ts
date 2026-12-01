export type RoomShape =
  | 'rectangular'
  | 'l-shape'
  | 'fan-hall'
  | 'cathedral'
  | 'outdoor'
  | 'custom-polygon'
  | 'scanned-room';

export type WallMaterial =
  | 'concrete'
  | 'brick-wood'
  | 'glass-plaster'
  | 'acoustic-treated'
  | 'heavy-drapes'
  | 'open-air';

export type MicPolarPattern = 'cardioid' | 'supercardioid' | 'omni';

export type ScribbleColor =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'cyan'
  | 'blue'
  | 'magenta'
  | 'purple'
  | 'white';

export type SubgroupId = 'drums' | 'band' | 'vocals';

export type SendsOnFadersMode = 'off' | 'wedge' | 'hverb' | 'hdelay';

export interface Point2D {
  x: number;
  y: number;
}

export interface RoomModePeak {
  freq: number;
  gainDb: number;
  q: number;
  distanceMeters?: number;
  source: 'axial-mode' | 'wedge-comb' | 'pa-coupling' | 'scanned';
}

export interface RoomConfig {
  id: string;
  name: string;
  description: string;
  shape: RoomShape;
  length: number;
  width: number;
  height: number;
  wallMaterial: WallMaterial;
  crowdPercent: number;
  polygon: Point2D[];
  measuredRT60?: number;
  measuredPeaks?: { freq: number; gainDb: number }[];
  capturedIR?: Float32Array;
  capturedSampleRate?: number;
}

export interface StageLayout {
  listenerPos: Point2D & { label: string };
  paLeft: Point2D;
  paRight: Point2D;
  wedgePos: Point2D;
  micPositions: Record<string, Point2D>;
  viewMode: 'foh-3d' | 'blueprint-2d';
  binauralHRTF: boolean;
}

export interface StageNoiseConfig {
  hvacLevel: number;
  hum60Hz: number;
  crowdLevel: number;
  stageBleedAmount: number; // 0..1 Real drum/amp acoustic spill into open vocal mics!
  plosivesEnabled: boolean;
}

export interface PEQBand {
  id: string;
  label: string;
  type: BiquadFilterType;
  freq: number;
  gainDb: number;
  q: number;
  enabled: boolean;
  // Waves F6 Dynamic EQ Per-Band Parameters
  dynRangeDb?: number;     // -12 to +12 dB (0 = static EQ)
  dynThresholdDb?: number; // -45 to 0 dB
}

export type StemRoleFilter =
  | 'full'
  | 'kick-sub'
  | 'drums-top'
  | 'bass-warm'
  | 'vocal-double';

export interface SongTrackSpec {
  channelId: string;
  name: string;
  shortTag: string;
  color: ScribbleColor;
  subgroup: SubgroupId;
  isVocalMic: boolean;
  stemUrl: string;
  roleFilter: StemRoleFilter;
  defaultTrimDb: number;
  defaultFaderDb: number;
  defaultPan: number;
  defaultHpfEnabled: boolean;
  defaultHpfFreq: number;
  defaultWedgeSend: number;
  defaultFxSend: number;
  defaultDelaySend?: number;
  defaultMuted?: boolean;
  issueHint?: { freq: number; gainDb: number; issueLabel: string };
}

export interface SongSectionMarker {
  label: string;
  startSec: number;
  endSec: number;
}

export interface SongSession {
  id: string;
  title: string;
  subtitle: string;
  bpm: number;
  timeSignature: string;
  durationHintSec: number;
  sections: SongSectionMarker[];
  tracks: SongTrackSpec[];
}

export interface ChannelState {
  id: string;
  index: number;
  name: string;
  shortTag: string;
  color: ScribbleColor;
  subgroup: SubgroupId;
  isVocalMic: boolean;
  voiceProfileId: string;
  micPolar: MicPolarPattern;

  // Slot 1: Waves W-73 Preamp & Filters
  trimDb: number;
  pad20Db: boolean;
  analogDrive: number;
  phaseInvert: boolean;
  hpfEnabled: boolean;
  hpfFreq: number;
  lpfEnabled: boolean;
  lpfFreq: number;

  // Slot 2: Sample-Accurate AudioWorklet Pro Gate
  gateEnabled: boolean;
  gateThresholdDb: number;
  gateRangeDb: number;   // -60 to 0 dB floor
  gateAttackMs: number;  // 0.1 to 30 ms
  gateHoldMs: number;    // 5 to 500 ms
  gateReleaseMs: number; // 20 to 1000 ms

  // Slot 3: Waves F6-RTA Dynamic Parametric EQ
  eqEnabled: boolean;
  peq: PEQBand[];
  soloEqBandIdx: number | null;

  // Slot 4: Waves CLA-76 FET Dynamics
  compEnabled: boolean;
  compThresholdDb: number;
  compRatio: number;
  compAttackMs: number;
  compReleaseMs: number;
  compMakeupDb: number;

  // Slot 5: Waves R-DeEsser
  deEsserEnabled: boolean;
  deEsserFreqHz: number;
  deEsserThresholdDb: number;
  deEsserListen: boolean;

  // Sends
  wedgeSend: number;
  fxSend: number;
  delaySend: number;

  // Output Strip
  channelBypass?: boolean;
  faderDb: number;
  pan: number;
  muted: boolean;
  soloPFL: boolean;
  micCupped?: boolean;
  customFileName?: string;
  issueHint?: { freq: number; gainDb: number; issueLabel: string };
}

export interface SSLBusCompConfig {
  enabled: boolean;
  thresholdDb: number; // -30 to 0 dB
  ratio: 2 | 4 | 10;
  attackMs: 0.1 | 0.3 | 1 | 3 | 10 | 30;
  releaseMs: 100 | 300 | 600 | 1200;
  makeupDb: number;    // 0 to 15 dB
}

export interface SubgroupState {
  id: SubgroupId;
  name: string;
  shortTag: string;
  color: ScribbleColor;
  faderDb: number;
  muted: boolean;
  sslComp: SSLBusCompConfig;
}

export interface SubAlignConfig {
  subEnabled: boolean;
  subLevelDb: number;     // -18 to +12 dB
  crossoverHz: number;    // 60 to 125 Hz
  mainDelayMs: number;    // 0 to 25 ms (aligns flown tops to ground subs!)
  subPolarityInvert: boolean;
}

export interface HVerbConfig {
  enabled: boolean;
  presetName: string;
  preDelayMs: number;
  decaySec: number;
  lowCutHz: number;
  hiDampHz: number;
  erMixPct: number;
  returnDb: number;
  muted: boolean;
}

export type DelaySyncMode = 'free' | '1/4' | '1/8' | '1/8D' | '1/16';

export interface HDelayConfig {
  enabled: boolean;
  timeMs: number;
  syncMode: DelaySyncMode;
  feedbackPct: number;
  hiPassHz: number;
  loPassHz: number;
  pingPong: boolean;
  loFiAnalog: number;
  returnDb: number;
  muted: boolean;
}

export interface BusState {
  geq31: number[];
  faderDb: number;
  muted: boolean;
  sslComp?: SSLBusCompConfig;
}

export type StartMixPresetMode = 'zero-scratch' | 'raw-faders-up' | 'pro-reference';

export type WavesPluginSlot =
  | 'preamp'
  | 'f6-eq'
  | 'cla76-comp'
  | 'r-deesser'
  | 'ssl-bus'
  | 'h-fx'
  | 'geq31'
  | 'smaart-pa'
  | 'golden-ears'
  | 'coach';

export interface MidiMapping {
  ccKey: string; // e.g. "176:7" (status:data1)
  targetType: 'ch-fader' | 'ch-pan' | 'ch-mute' | 'ch-wedge' | 'main-fader' | 'grp-fader';
  targetId: string;
  label: string;
}

export interface GoldenEarsBandStat {
  attempts: number;
  hits: number;
  nearHits: number;
}

export interface GoldenEarsStats {
  totalRounds: number;
  streak: number;
  bestStreak: number;
  avgReactionSec: number;
  byFreq: Record<number, GoldenEarsBandStat>;
}

export interface TransportTelemetry {
  isPlaying: boolean;
  currentTimeSec: number;
  durationSec: number;
  loopEnabled: boolean;
  isLoadingStems: boolean;
  waveformPeaks: number[];
}

export interface FeedbackTelemetry {
  activeState: 'stable' | 'ringing' | 'howling';
  worstFreqHz: number;
  loopGainDb: number;
  gainBeforeFeedbackDb: number;
  activeModes: { freq: number; loopGainDb: number; phaseDeg: number; source: string }[];
}

export type OscillatorMode = 'off' | 'pink-main' | 'pink-wedge' | 'sine-finder';

export interface OscillatorState {
  mode: OscillatorMode;
  freqHz: number;
  levelDb: number;
}

export type GigPhase = 'free-mix' | '1-system-tune' | '2-line-check' | '3-monitor-check' | '4-showtime';

export interface StageCommsMessage {
  id: string;
  sender: 'Lead Singer' | 'Guitarist' | 'Stage Tech' | 'Venue Manager';
  mood: 'info' | 'happy' | 'warn' | 'urgent';
  text: string;
}

export type StageCurveballType =
  | 'none'
  | 'mic-cupped'
  | 'guitar-amp-creep'
  | 'di-ground-buzz'
  | 'singer-front-pa';

export interface DrillScenario {
  id: string;
  title: string;
  difficulty: 'Beginner' | 'Intermediate' | 'Pro FOH';
  songSessionId: string;
  roomPresetId: string;
  blindEarMode: boolean;
  objective: string;
  coachTips: string[];
  setupOverrides: {
    crowdPercent?: number;
    hvacLevel?: number;
    wedgeSendLead?: number;
    trimLead?: number;
    unmuteTalkChannel?: boolean;
    hiddenResonances?: { freq: number; gainDb: number }[];
  };
}

export interface MixScoreReport {
  overallScore: number;
  feedbackScore: number;
  clarityScore: number;
  dynamicsScore: number;
  surgicalRestraintScore: number;
  findings: { type: 'good' | 'warn' | 'fix'; message: string }[];
}

export const ISO_31_FREQS: number[] = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160,
  200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
  2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000,
];
