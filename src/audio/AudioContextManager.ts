import {
  BusState,
  ChannelState,
  FeedbackTelemetry,
  HDelayConfig,
  HVerbConfig,
  ISO_31_FREQS,
  OscillatorState,
  RoomConfig,
  SSLBusCompConfig,
  SongSession,
  StageLayout,
  StageNoiseConfig,
  SubAlignConfig,
  SubgroupId,
  SubgroupState,
  TransportTelemetry,
} from '../types';
import { ChannelStripNode, dbToGain } from './ChannelStripNode';
import { FeedbackSimulator } from './FeedbackSimulator';
import {
  RoomAcousticMetrics,
  buildRoomImpulseResponse,
  computeRelative3DCoords,
  computeRoomMetrics,
} from './RoomAcousticsEngine';
import { StageNoiseGenerator } from './VoiceGenerator';
import { setParamSmooth } from './dspParamUtils';

class GraphicEQ31Chain {
  readonly input: GainNode;
  readonly output: GainNode;
  private filters: BiquadFilterNode[];
  private ctx: AudioContext;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.filters = ISO_31_FREQS.map((freq) => {
      const f = ctx.createBiquadFilter();
      f.type = 'peaking';
      f.frequency.value = freq;
      f.Q.value = 4.318;
      f.gain.value = 0;
      return f;
    });

    let prev: AudioNode = this.input;
    for (const f of this.filters) {
      prev.connect(f);
      prev = f;
    }
    prev.connect(this.output);
  }

  applyGains(gains: number[], bypass: boolean): void {
    const now = this.ctx.currentTime;
    for (let i = 0; i < this.filters.length; i++) {
      const g = bypass ? 0 : gains[i] ?? 0;
      setParamSmooth(this.filters[i].gain, g, now, 0.02, 0.02);
    }
  }
}

/**
 * Stereo Audio Subgroup with Waves SSL G-Master Buss Glue Compressor!
 */
class StereoSubgroupBus {
  readonly leftIn: GainNode;
  readonly rightIn: GainNode;
  readonly leftOut: GainNode;
  readonly rightOut: GainNode;
  private ctx: AudioContext;
  private merger: ChannelMergerNode;
  private sslComp: DynamicsCompressorNode;
  private makeupGain: GainNode;
  private faderGain: GainNode;
  private splitter: ChannelSplitterNode;
  private analyser: AnalyserNode;
  private buf = new Float32Array(new ArrayBuffer(256 * 4));

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.leftIn = ctx.createGain();
    this.rightIn = ctx.createGain();
    this.leftOut = ctx.createGain();
    this.rightOut = ctx.createGain();

    this.merger = ctx.createChannelMerger(2);
    this.sslComp = ctx.createDynamicsCompressor();
    this.sslComp.knee.value = 3;

    this.makeupGain = ctx.createGain();
    this.faderGain = ctx.createGain();
    this.splitter = ctx.createChannelSplitter(2);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;

    this.leftIn.connect(this.merger, 0, 0);
    this.rightIn.connect(this.merger, 0, 1);
    this.merger.connect(this.sslComp);
    this.sslComp.connect(this.makeupGain);
    this.makeupGain.connect(this.faderGain);
    this.faderGain.connect(this.analyser);
    this.faderGain.connect(this.splitter);
    this.splitter.connect(this.leftOut, 0);
    this.splitter.connect(this.rightOut, 1);
  }

  update(state: SubgroupState, bypass: boolean): void {
    const now = this.ctx.currentTime;
    const c = state.sslComp;
    const compOn = !bypass && c.enabled;
    setParamSmooth(this.sslComp.threshold, compOn ? c.thresholdDb : 0, now, 0.02, 0.1);
    setParamSmooth(this.sslComp.ratio, compOn ? c.ratio : 1, now, 0.02, 0.1);
    setParamSmooth(this.sslComp.attack, c.attackMs / 1000, now, 0.02, 0.0001);
    setParamSmooth(this.sslComp.release, c.releaseMs / 1000, now, 0.02, 0.005);
    setParamSmooth(this.makeupGain.gain, compOn ? Math.pow(10, c.makeupDb / 20) : 1, now, 0.02);

    const lin = state.muted ? 0 : dbToGain(state.faderDb);
    setParamSmooth(this.faderGain.gain, lin, now, 0.015);
  }

  sample(): { levelDb: number; sslGrDb: number } {
    this.analyser.getFloatTimeDomainData(this.buf);
    let peak = 0;
    for (let i = 0; i < this.buf.length; i += 2) {
      const a = Math.abs(this.buf[i]);
      if (a > peak) peak = a;
    }
    return {
      levelDb: 20 * Math.log10(Math.max(1e-5, peak)),
      sslGrDb: Math.abs(this.sslComp.reduction || 0),
    };
  }
}

class AlgorithmicHVerbBus {
  readonly input: GainNode;
  readonly output: GainNode;
  private ctx: AudioContext;
  private preDelay: DelayNode;
  private combFeedbacks: { delaySec: number; fbGain: GainNode }[] = [];
  private lowCut: BiquadFilterNode;
  private hiDamp: BiquadFilterNode;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();

    this.preDelay = ctx.createDelay(0.25);
    this.preDelay.delayTime.value = 0.024;

    this.lowCut = ctx.createBiquadFilter();
    this.lowCut.type = 'highpass';
    this.lowCut.frequency.value = 150;

    this.hiDamp = ctx.createBiquadFilter();
    this.hiDamp.type = 'lowpass';
    this.hiDamp.frequency.value = 7800;

    this.input.connect(this.preDelay);
    this.preDelay.connect(this.lowCut);
    this.lowCut.connect(this.hiDamp);

    const combSum = ctx.createGain();
    combSum.gain.value = 0.28;

    const combTimes = [0.0297, 0.0371, 0.0411, 0.0437];
    for (const dSec of combTimes) {
      const dNode = ctx.createDelay(0.1);
      dNode.delayTime.value = dSec;
      const fb = ctx.createGain();
      fb.gain.value = 0.78;

      this.hiDamp.connect(dNode);
      dNode.connect(fb);
      fb.connect(dNode);
      dNode.connect(combSum);

      this.combFeedbacks.push({ delaySec: dSec, fbGain: fb });
    }

    const ap1 = ctx.createBiquadFilter();
    ap1.type = 'allpass';
    ap1.frequency.value = 340;
    ap1.Q.value = 0.7;

    const ap2 = ctx.createBiquadFilter();
    ap2.type = 'allpass';
    ap2.frequency.value = 1150;
    ap2.Q.value = 0.7;

    combSum.connect(ap1);
    ap1.connect(ap2);
    ap2.connect(this.output);
  }

  update(cfg: HVerbConfig, fxMasterMuted: boolean, bypass: boolean): void {
    const now = this.ctx.currentTime;
    setParamSmooth(this.preDelay.delayTime, cfg.preDelayMs / 1000, now, 0.02, 0.001);
    setParamSmooth(this.lowCut.frequency, cfg.lowCutHz, now, 0.02, 2.0);
    setParamSmooth(this.hiDamp.frequency, cfg.hiDampHz, now, 0.02, 10.0);

    const safeDecay = Math.max(0.35, Math.min(4.5, cfg.decaySec));
    for (const c of this.combFeedbacks) {
      const g = Math.min(0.93, Math.pow(10, (-3 * c.delaySec) / safeDecay));
      setParamSmooth(c.fbGain.gain, g, now, 0.03, 0.002);
    }

    const active = cfg.enabled && !cfg.muted && !fxMasterMuted && !bypass;
    setParamSmooth(this.output.gain, active ? dbToGain(cfg.returnDb) * 0.85 : 0, now, 0.02);
  }
}

export class AudioContextManager {
  private ctx: AudioContext | null = null;
  private workletLoaded = false;
  private strips = new Map<string, ChannelStripNode>();
  private subgroups = new Map<SubgroupId, StereoSubgroupBus>();
  private bufferCache = new Map<string, AudioBuffer>();
  private channelBuffers = new Map<string, AudioBuffer | null>();

  private stageNoise: StageNoiseGenerator | null = null;
  // Real Inter-Microphone Stage Bleed Bus (Drums + Guitars -> 7.8ms stage air delay -> Vocal Mics!)
  private stageSpillDelay: DelayNode | null = null;
  private stageSpillTone: BiquadFilterNode | null = null;

  private wedgeGEQ: GraphicEQ31Chain | null = null;
  private mainStereoMerger: ChannelMergerNode | null = null;
  private mainStereoGEQ: GraphicEQ31Chain | null = null;
  private mainSSLComp: DynamicsCompressorNode | null = null;
  private mainSSLMakeup: GainNode | null = null;
  private mainStereoSplitter: ChannelSplitterNode | null = null;

  // PA System Processor (Flown Tops Crossover/Delay + Ground-Stacked Subwoofers!)
  private topsHighpassL: BiquadFilterNode | null = null;
  private topsHighpassR: BiquadFilterNode | null = null;
  private topsAlignDelayL: DelayNode | null = null;
  private topsAlignDelayR: DelayNode | null = null;
  private subLowpass: BiquadFilterNode | null = null;
  private subPhysicalOffsetDelay: DelayNode | null = null;
  private subGainNode: GainNode | null = null;

  // Dual-FFT Smaart Reference Analyser (Console Main Out Reference vs FOH Measurement Mic!)
  private smaartRefAnalyser: AnalyserNode | null = null;

  private hVerbBus: AlgorithmicHVerbBus | null = null;
  private hVerbMeter: AnalyserNode | null = null;

  private hDelayInput: GainNode | null = null;
  private hDelayHPF: BiquadFilterNode | null = null;
  private hDelayLPF: BiquadFilterNode | null = null;
  private hDelayNodeL: DelayNode | null = null;
  private hDelayNodeR: DelayNode | null = null;
  private hDelayFbL: GainNode | null = null;
  private hDelayFbR: GainNode | null = null;
  private hDelayReturnL: GainNode | null = null;
  private hDelayReturnR: GainNode | null = null;
  private hDelayMeter: AnalyserNode | null = null;

  private wedgeMasterGain: GainNode | null = null;
  private mainLeftMasterGain: GainNode | null = null;
  private mainRightMasterGain: GainNode | null = null;
  private mainLeftAnalyser: AnalyserNode | null = null;
  private mainRightAnalyser: AnalyserNode | null = null;

  private paLeftPanner: PannerNode | null = null;
  private paRightPanner: PannerNode | null = null;
  private stageWashDelay: DelayNode | null = null;
  private stageWashGain: GainNode | null = null;

  private roomConvolver: ConvolverNode | null = null;
  private roomWetGain: GainNode | null = null;
  private fohRoomMixBus: GainNode | null = null;
  private pflCueBus: GainNode | null = null;

  // Golden Ears Secret Quiz Filter (peaking boost/cut injected post-console for ear training!)
  private goldenEarsFilter: BiquadFilterNode | null = null;

  private feedbackSim: FeedbackSimulator | null = null;
  private masterSafetyLimiter: DynamicsCompressorNode | null = null;
  private panicMuteGain: GainNode | null = null;
  private rtaAnalyser: AnalyserNode | null = null;

  private testPinkMainGain: GainNode | null = null;
  private testPinkWedgeGain: GainNode | null = null;
  private testSineOsc: OscillatorNode | null = null;
  private testSineGain: GainNode | null = null;

  private rtaBuffer = new Float32Array(new ArrayBuffer(512 * 4));
  private smaartRefBuffer = new Float32Array(new ArrayBuffer(512 * 4));
  private meterTmp = new Float32Array(new ArrayBuffer(256 * 4));
  private lastIRSignature = '';
  private irDebounceTimer: number | null = null;
  private latestMetrics: RoomAcousticMetrics | null = null;

  private isPlaying = false;
  private loopEnabled = true;
  private isLoadingStems = false;
  private playStartCtxTime = 0;
  private playStartOffsetSec = 0;
  private songDurationSec = 30;
  private waveformPeaks: number[] = new Array(160).fill(0.18);

  ensureInitialized(initialChannels: ChannelState[]): AudioContext {
    if (this.ctx) {
      for (const ch of initialChannels) {
        if (!this.strips.has(ch.id)) {
          this.attachStrip(this.ctx, ch);
        }
      }
      return this.ctx;
    }

    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;

    // Load 48kHz sample-accurate Pro Gate AudioWorklet asynchronously
    if (ctx.audioWorklet && !this.workletLoaded) {
      ctx.audioWorklet
        .addModule('/pro-gate-worklet.js')
        .then(() => {
          this.workletLoaded = true;
          this.strips.forEach((s) => s.upgradeToAudioWorkletGate());
        })
        .catch(() => {});
    }

    this.stageNoise = new StageNoiseGenerator(ctx);
    this.stageNoise.start();

    // Real Stage Inter-Mic Bleed Matrix (~7.8 ms = 2.7m drum kit / guitar cab distance to vocal mic)
    this.stageSpillDelay = ctx.createDelay(0.1);
    this.stageSpillDelay.delayTime.value = 0.0078;
    this.stageSpillTone = ctx.createBiquadFilter();
    this.stageSpillTone.type = 'highshelf';
    this.stageSpillTone.frequency.value = 3800;
    this.stageSpillTone.gain.value = -3.0;
    this.stageSpillDelay.connect(this.stageSpillTone);

    // 3 Stereo Subgroups (Drums, Band, Vocals)
    (['drums', 'band', 'vocals'] as SubgroupId[]).forEach((gid) => {
      this.subgroups.set(gid, new StereoSubgroupBus(ctx));
    });

    this.wedgeGEQ = new GraphicEQ31Chain(ctx);

    this.mainStereoMerger = ctx.createChannelMerger(2);
    this.mainStereoGEQ = new GraphicEQ31Chain(ctx);
    this.mainSSLComp = ctx.createDynamicsCompressor();
    this.mainSSLComp.knee.value = 3;
    this.mainSSLMakeup = ctx.createGain();
    this.mainStereoSplitter = ctx.createChannelSplitter(2);

    this.smaartRefAnalyser = ctx.createAnalyser();
    this.smaartRefAnalyser.fftSize = 1024;
    this.smaartRefAnalyser.smoothingTimeConstant = 0.82;
    this.smaartRefBuffer = new Float32Array(new ArrayBuffer(this.smaartRefAnalyser.frequencyBinCount * 4));

    this.mainStereoMerger.connect(this.mainStereoGEQ.input);
    this.mainStereoGEQ.output.connect(this.mainSSLComp);
    this.mainSSLComp.connect(this.mainSSLMakeup);
    this.mainSSLMakeup.connect(this.smaartRefAnalyser);
    this.mainSSLMakeup.connect(this.mainStereoSplitter);

    // Connect Subgroups -> Main Stereo Merger
    this.subgroups.forEach((grp) => {
      grp.leftOut.connect(this.mainStereoMerger!, 0, 0);
      grp.rightOut.connect(this.mainStereoMerger!, 0, 1);
    });

    // FX 1: Algorithmic H-Verb
    this.hVerbBus = new AlgorithmicHVerbBus(ctx);
    this.hVerbMeter = ctx.createAnalyser();
    this.hVerbMeter.fftSize = 256;
    this.hVerbBus.output.connect(this.hVerbMeter);
    this.hVerbBus.output.connect(this.mainStereoMerger, 0, 0);
    this.hVerbBus.output.connect(this.mainStereoMerger, 0, 1);

    // FX 2: H-Delay
    this.hDelayInput = ctx.createGain();
    this.hDelayHPF = ctx.createBiquadFilter();
    this.hDelayHPF.type = 'highpass';
    this.hDelayHPF.frequency.value = 180;
    this.hDelayLPF = ctx.createBiquadFilter();
    this.hDelayLPF.type = 'lowpass';
    this.hDelayLPF.frequency.value = 4200;

    this.hDelayNodeL = ctx.createDelay(2.0);
    this.hDelayNodeR = ctx.createDelay(2.0);
    this.hDelayNodeL.delayTime.value = 0.28;
    this.hDelayNodeR.delayTime.value = 0.28;

    this.hDelayFbL = ctx.createGain();
    this.hDelayFbR = ctx.createGain();
    this.hDelayFbL.gain.value = 0.32;
    this.hDelayFbR.gain.value = 0.32;

    this.hDelayReturnL = ctx.createGain();
    this.hDelayReturnR = ctx.createGain();
    this.hDelayMeter = ctx.createAnalyser();
    this.hDelayMeter.fftSize = 256;

    this.hDelayInput.connect(this.hDelayHPF);
    this.hDelayHPF.connect(this.hDelayLPF);
    this.hDelayLPF.connect(this.hDelayNodeL);

    this.hDelayNodeL.connect(this.hDelayFbL);
    this.hDelayFbL.connect(this.hDelayNodeR);
    this.hDelayNodeR.connect(this.hDelayFbR);
    this.hDelayFbR.connect(this.hDelayLPF);

    this.hDelayNodeL.connect(this.hDelayReturnL);
    this.hDelayNodeR.connect(this.hDelayReturnR);
    this.hDelayReturnL.connect(this.hDelayMeter);
    this.hDelayReturnL.connect(this.mainStereoMerger, 0, 0);
    this.hDelayReturnR.connect(this.mainStereoMerger, 0, 1);

    this.wedgeMasterGain = ctx.createGain();
    this.mainLeftMasterGain = ctx.createGain();
    this.mainRightMasterGain = ctx.createGain();

    this.mainLeftAnalyser = ctx.createAnalyser();
    this.mainLeftAnalyser.fftSize = 256;
    this.mainRightAnalyser = ctx.createAnalyser();
    this.mainRightAnalyser.fftSize = 256;

    // PA System Crossover & Time Alignment (Flown Tops vs Ground Subs: 8.5 ms physical path offset!)
    this.topsHighpassL = ctx.createBiquadFilter();
    this.topsHighpassL.type = 'highpass';
    this.topsHighpassL.frequency.value = 85;
    this.topsHighpassR = ctx.createBiquadFilter();
    this.topsHighpassR.type = 'highpass';
    this.topsHighpassR.frequency.value = 85;

    this.topsAlignDelayL = ctx.createDelay(0.1);
    this.topsAlignDelayR = ctx.createDelay(0.1);
    this.topsAlignDelayL.delayTime.value = 0.0085; // Aligned default = 8.5 ms
    this.topsAlignDelayR.delayTime.value = 0.0085;

    this.subLowpass = ctx.createBiquadFilter();
    this.subLowpass.type = 'lowpass';
    this.subLowpass.frequency.value = 85;
    this.subPhysicalOffsetDelay = ctx.createDelay(0.1);
    this.subPhysicalOffsetDelay.delayTime.value = 0.0085; // Ground subs sit 2.9m closer to FOH than flown array!
    this.subGainNode = ctx.createGain();
    this.subGainNode.gain.value = 0.85;

    this.paLeftPanner = this.create3DPanner(ctx);
    this.paRightPanner = this.create3DPanner(ctx);

    this.stageWashDelay = ctx.createDelay(0.5);
    this.stageWashDelay.delayTime.value = 0.025;
    this.stageWashGain = ctx.createGain();
    this.stageWashGain.gain.value = 0.16;

    this.roomConvolver = ctx.createConvolver();
    this.roomWetGain = ctx.createGain();
    this.roomWetGain.gain.value = 0.32;

    this.fohRoomMixBus = ctx.createGain();
    this.pflCueBus = ctx.createGain();
    this.pflCueBus.gain.value = 0;

    this.goldenEarsFilter = ctx.createBiquadFilter();
    this.goldenEarsFilter.type = 'peaking';
    this.goldenEarsFilter.frequency.value = 1000;
    this.goldenEarsFilter.Q.value = 4.3;
    this.goldenEarsFilter.gain.value = 0;

    this.feedbackSim = new FeedbackSimulator(ctx, 6);

    this.masterSafetyLimiter = ctx.createDynamicsCompressor();
    this.masterSafetyLimiter.threshold.value = -3.0;
    this.masterSafetyLimiter.knee.value = 2.0;
    this.masterSafetyLimiter.ratio.value = 20.0;
    this.masterSafetyLimiter.attack.value = 0.001;
    this.masterSafetyLimiter.release.value = 0.08;

    this.panicMuteGain = ctx.createGain();
    this.panicMuteGain.gain.value = 1.0;

    this.rtaAnalyser = ctx.createAnalyser();
    this.rtaAnalyser.fftSize = 1024;
    this.rtaAnalyser.smoothingTimeConstant = 0.82;
    this.rtaBuffer = new Float32Array(new ArrayBuffer(this.rtaAnalyser.frequencyBinCount * 4));

    for (const ch of initialChannels) {
      this.attachStrip(ctx, ch);
    }

    this.wedgeGEQ.output.connect(this.wedgeMasterGain);
    this.wedgeMasterGain.connect(this.fohRoomMixBus);
    this.wedgeMasterGain.connect(this.feedbackSim.excitationInput);

    this.mainStereoSplitter.connect(this.mainLeftMasterGain, 0);
    this.mainStereoSplitter.connect(this.mainRightMasterGain, 1);

    this.mainLeftMasterGain.connect(this.mainLeftAnalyser);
    this.mainRightMasterGain.connect(this.mainRightAnalyser);

    // Tops Path: Main L/R -> Crossover HPF -> Tops Alignment Delay -> 3D PA Panners
    this.mainLeftMasterGain.connect(this.topsHighpassL);
    this.mainRightMasterGain.connect(this.topsHighpassR);
    this.topsHighpassL.connect(this.topsAlignDelayL);
    this.topsHighpassR.connect(this.topsAlignDelayR);
    this.topsAlignDelayL.connect(this.paLeftPanner);
    this.topsAlignDelayR.connect(this.paRightPanner);

    // Subwoofer Path: Main L+R -> Sub LPF -> Physical Sub Path -> Sub Level/Polarity -> FOH Room Bus
    this.mainLeftMasterGain.connect(this.subLowpass);
    this.mainRightMasterGain.connect(this.subLowpass);
    this.subLowpass.connect(this.subPhysicalOffsetDelay);
    this.subPhysicalOffsetDelay.connect(this.subGainNode);
    this.subGainNode.connect(this.fohRoomMixBus);

    this.mainLeftMasterGain.connect(this.roomConvolver);
    this.mainRightMasterGain.connect(this.roomConvolver);

    this.mainLeftMasterGain.connect(this.feedbackSim.excitationInput);
    this.mainRightMasterGain.connect(this.feedbackSim.excitationInput);

    this.stageNoise.output.connect(this.stageWashDelay);
    this.stageWashDelay.connect(this.stageWashGain);
    this.stageWashGain.connect(this.fohRoomMixBus);

    this.paLeftPanner.connect(this.fohRoomMixBus);
    this.paRightPanner.connect(this.fohRoomMixBus);

    this.roomConvolver.connect(this.roomWetGain);
    this.roomWetGain.connect(this.fohRoomMixBus);
    this.feedbackSim.output.connect(this.fohRoomMixBus);

    // FOH Room Bus -> RTA (Smaart Measurement Mic!) -> Golden Ears Trainer Filter -> Safety Limiter
    this.fohRoomMixBus.connect(this.rtaAnalyser);
    this.fohRoomMixBus.connect(this.goldenEarsFilter);
    this.goldenEarsFilter.connect(this.masterSafetyLimiter);
    this.pflCueBus.connect(this.masterSafetyLimiter);

    this.masterSafetyLimiter.connect(this.panicMuteGain);
    this.panicMuteGain.connect(ctx.destination);

    // Console Test Signal Generator
    const pinkBuf = this.createConsolePinkBuffer(ctx);
    const pinkSrc = ctx.createBufferSource();
    pinkSrc.buffer = pinkBuf;
    pinkSrc.loop = true;

    this.testPinkMainGain = ctx.createGain();
    this.testPinkMainGain.gain.value = 0;
    this.testPinkWedgeGain = ctx.createGain();
    this.testPinkWedgeGain.gain.value = 0;

    pinkSrc.connect(this.testPinkMainGain);
    pinkSrc.connect(this.testPinkWedgeGain);
    this.testPinkMainGain.connect(this.mainStereoMerger, 0, 0);
    this.testPinkMainGain.connect(this.mainStereoMerger, 0, 1);
    this.testPinkWedgeGain.connect(this.wedgeGEQ.input);
    pinkSrc.start();

    this.testSineOsc = ctx.createOscillator();
    this.testSineOsc.type = 'sine';
    this.testSineOsc.frequency.value = 1000;
    this.testSineGain = ctx.createGain();
    this.testSineGain.gain.value = 0;
    this.testSineOsc.connect(this.testSineGain);
    this.testSineGain.connect(this.masterSafetyLimiter);
    this.testSineOsc.start();

    return ctx;
  }

  private attachStrip(ctx: AudioContext, ch: ChannelState): void {
    const strip = new ChannelStripNode(ctx, ch);
    if (this.workletLoaded) {
      strip.upgradeToAudioWorkletGate();
    }
    this.stageNoise?.output.connect(strip.noiseBleedInput);

    // Connect Inter-Mic Stage Bleed Matrix!
    strip.stageSpillSourceOut.connect(this.stageSpillDelay!);
    this.stageSpillTone?.connect(strip.stageSpillInput);

    strip.wedgeSendOut.connect(this.wedgeGEQ!.input);
    strip.fxSendOut.connect(this.hVerbBus!.input);
    strip.delaySendOut.connect(this.hDelayInput!);

    const grp = this.subgroups.get(ch.subgroup) ?? this.subgroups.get('band')!;
    strip.mainLeftOut.connect(grp.leftIn);
    strip.mainRightOut.connect(grp.rightIn);

    strip.pflOut.connect(this.pflCueBus!);
    strip.stageDirectOut.connect(this.stageWashDelay!);
    this.strips.set(ch.id, strip);
  }

  getChannelStripNode(channelId: string): ChannelStripNode | undefined {
    return this.strips.get(channelId);
  }

  setGoldenEarsFilter(freqHz: number, gainDb: number): void {
    if (!this.goldenEarsFilter || !this.ctx) return;
    const now = this.ctx.currentTime;
    setParamSmooth(this.goldenEarsFilter.frequency, freqHz, now, 0.015, 0.5);
    setParamSmooth(this.goldenEarsFilter.gain, gainDb, now, 0.015, 0.05);
  }

  async loadSongSession(session: SongSession, channels: ChannelState[]): Promise<void> {
    const ctx = this.ensureInitialized(channels);
    const wasPlaying = this.isPlaying;
    this.stopAllSources();
    this.isLoadingStems = true;

    try {
      const uniqueUrls = Array.from(new Set(session.tracks.map((t) => t.stemUrl)));
      await Promise.all(
        uniqueUrls.map(async (url) => {
          if (this.bufferCache.has(url)) return;
          const resp = await fetch(url);
          if (!resp.ok) throw new Error(`Failed to fetch stem ${url}`);
          const arr = await resp.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arr);
          this.bufferCache.set(url, decoded);
        })
      );

      let maxDur = 0;
      for (const track of session.tracks) {
        const buf = this.bufferCache.get(track.stemUrl) ?? null;
        this.channelBuffers.set(track.channelId, buf);
        const strip = this.strips.get(track.channelId);
        if (strip) {
          strip.clearCustomAudio();
          strip.configureRoleFilter(track.roleFilter);
          await strip.enableLiveMic(false);
        }
        if (buf && !track.defaultMuted) {
          maxDur = Math.max(maxDur, buf.duration);
        }
      }

      this.songDurationSec = maxDur > 1 ? maxDur : session.durationHintSec;
      this.playStartOffsetSec = 0;
      this.computeSessionWaveform(session);
    } finally {
      this.isLoadingStems = false;
    }

    if (wasPlaying) {
      await this.play(channels, 0);
    }
  }

  /**
   * Batch loads a folder / multi-selection of WAV/MP3/OGG/FLAC stems across CH 1..8!
   */
  async batchLoadMultitrackFiles(
    mapping: { channelId: string; file: File }[],
    channels: ChannelState[]
  ): Promise<void> {
    this.ensureInitialized(channels);
    const wasPlaying = this.isPlaying;
    this.stopAllSources();
    this.isLoadingStems = true;

    try {
      let maxDur = 0;
      for (const item of mapping) {
        const strip = this.strips.get(item.channelId);
        if (strip) {
          const decoded = await strip.setCustomAudioFile(item.file);
          maxDur = Math.max(maxDur, decoded.duration);
        }
      }
      if (maxDur > 1) {
        this.songDurationSec = maxDur;
      }
      this.playStartOffsetSec = 0;
    } finally {
      this.isLoadingStems = false;
    }

    if (wasPlaying) {
      await this.play(channels, 0);
    }
  }

  async play(channels: ChannelState[], fromOffsetSec?: number): Promise<void> {
    const ctx = this.ensureInitialized(channels);
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const offset =
      fromOffsetSec !== undefined ? fromOffsetSec : this.getCurrentTimeSec();
    this.stopAllSources();

    const startWhen = ctx.currentTime + 0.012;
    this.playStartCtxTime = startWhen;
    this.playStartOffsetSec = offset;
    this.isPlaying = true;

    this.strips.forEach((strip, chId) => {
      const chState = channels.find((c) => c.id === chId);
      if (chState?.voiceProfileId === 'live-user-mic') {
        strip.enableLiveMic(true).catch(() => {});
      } else {
        const buf = this.channelBuffers.get(chId) ?? null;
        strip.startStemAt(buf, startWhen, offset, this.loopEnabled, this.songDurationSec);
      }
    });
  }

  pause(): void {
    if (!this.isPlaying) return;
    this.playStartOffsetSec = this.getCurrentTimeSec();
    this.isPlaying = false;
    this.stopAllSources();
    this.feedbackSim?.muteImmediately();
  }

  stopToZero(): void {
    this.isPlaying = false;
    this.playStartOffsetSec = 0;
    this.stopAllSources();
    this.feedbackSim?.muteImmediately();
  }

  async seekTo(targetSec: number, channels: ChannelState[]): Promise<void> {
    const clamped = Math.max(0, Math.min(this.songDurationSec - 0.05, targetSec));
    this.playStartOffsetSec = clamped;
    if (this.isPlaying) {
      await this.play(channels, clamped);
    }
  }

  async setLoopEnabled(enabled: boolean, channels: ChannelState[]): Promise<void> {
    this.loopEnabled = enabled;
    if (this.isPlaying) {
      await this.play(channels, this.getCurrentTimeSec());
    }
  }

  async setChannelLiveMic(
    channelId: string,
    useLiveMic: boolean,
    channels: ChannelState[]
  ): Promise<void> {
    const strip = this.strips.get(channelId);
    if (!strip) return;
    if (useLiveMic) {
      strip.stopStem();
      await strip.enableLiveMic(true);
    } else {
      await strip.enableLiveMic(false);
      if (this.isPlaying) {
        await this.play(channels, this.getCurrentTimeSec());
      }
    }
  }

  async uploadChannelCustomStem(
    channelId: string,
    file: File,
    channels: ChannelState[]
  ): Promise<void> {
    const strip = this.strips.get(channelId);
    if (!strip) return;
    const buf = await strip.setCustomAudioFile(file);
    this.songDurationSec = Math.max(this.songDurationSec, buf.duration);
    if (this.isPlaying) {
      await this.play(channels, this.getCurrentTimeSec());
    }
  }

  getCurrentTimeSec(): number {
    if (!this.isPlaying || !this.ctx) {
      return this.playStartOffsetSec;
    }
    const elapsed = Math.max(0, this.ctx.currentTime - this.playStartCtxTime);
    const raw = this.playStartOffsetSec + elapsed;
    if (this.loopEnabled && this.songDurationSec > 0.2) {
      return raw % this.songDurationSec;
    }
    if (raw >= this.songDurationSec) {
      this.stopToZero();
      return 0;
    }
    return raw;
  }

  getTransportTelemetry(): TransportTelemetry {
    return {
      isPlaying: this.isPlaying,
      currentTimeSec: this.getCurrentTimeSec(),
      durationSec: this.songDurationSec,
      loopEnabled: this.loopEnabled,
      isLoadingStems: this.isLoadingStems,
      waveformPeaks: this.waveformPeaks,
    };
  }

  private stopAllSources(): void {
    this.strips.forEach((s) => s.stopStem());
  }

  private computeSessionWaveform(session: SongSession): void {
    const bars = 160;
    const peaks = new Array(bars).fill(0.06);
    const activeBuffers = session.tracks
      .filter((t) => !t.defaultMuted)
      .map((t) => this.bufferCache.get(t.stemUrl))
      .filter((b): b is AudioBuffer => !!b);

    if (activeBuffers.length === 0) {
      this.waveformPeaks = peaks;
      return;
    }

    for (const buf of activeBuffers) {
      const data = buf.getChannelData(0);
      const totalSamples = Math.min(data.length, Math.floor(this.songDurationSec * buf.sampleRate));
      const step = Math.max(1, Math.floor(totalSamples / bars));
      for (let b = 0; b < bars; b++) {
        let localMax = 0;
        const start = b * step;
        const end = Math.min(totalSamples, start + step);
        for (let i = start; i < end; i += 64) {
          const a = Math.abs(data[i]);
          if (a > localMax) localMax = a;
        }
        peaks[b] += localMax / activeBuffers.length;
      }
    }

    const globalMax = Math.max(0.05, ...peaks);
    this.waveformPeaks = peaks.map((p) => Math.max(0.08, Math.min(1.0, p / globalMax)));
  }

  syncEngineState(params: {
    room: RoomConfig;
    layout: StageLayout;
    noise: StageNoiseConfig;
    channels: ChannelState[];
    subgroups: SubgroupState[];
    subAlign: SubAlignConfig;
    fxMasterMuted: boolean;
    hVerb: HVerbConfig;
    hDelay: HDelayConfig;
    songBpm: number;
    wedgeBus: BusState;
    mainBus: BusState;
    panicMuted: boolean;
    bypassAB: boolean;
    oscillator?: OscillatorState;
    extraDrillResonances?: { freq: number; gainDb: number }[];
  }): { metrics: RoomAcousticMetrics; feedback: FeedbackTelemetry } {
    const ctx = this.ensureInitialized(params.channels);
    const now = ctx.currentTime;

    const leadVocal = params.channels.find((c) => c.id === 'ch6') ?? params.channels[0];
    const effectivePolar = leadVocal?.micCupped ? 'omni' : leadVocal?.micPolar ?? 'cardioid';
    const metrics = computeRoomMetrics(
      params.room,
      params.layout,
      effectivePolar,
      params.extraDrillResonances ?? []
    );
    this.latestMetrics = metrics;

    const irSig = `${params.room.id}|${params.room.shape}|${params.room.length}|${params.room.width}|${params.room.height}|${params.room.wallMaterial}|${Math.round(params.room.crowdPercent / 10)}|${params.room.measuredRT60 ?? 'none'}|${params.room.capturedIR ? 'ir' : 'proc'}`;
    if (irSig !== this.lastIRSignature && this.roomConvolver) {
      const isInitial = this.lastIRSignature === '';
      this.lastIRSignature = irSig;
      if (isInitial) {
        this.roomConvolver.buffer = buildRoomImpulseResponse(ctx, params.room, metrics, params.layout);
      } else {
        if (this.irDebounceTimer !== null) window.clearTimeout(this.irDebounceTimer);
        this.irDebounceTimer = window.setTimeout(() => {
          if (this.roomConvolver && this.ctx) {
            this.roomConvolver.buffer = buildRoomImpulseResponse(
              this.ctx,
              params.room,
              metrics,
              params.layout
            );
          }
        }, 160);
      }
    }

    this.stageNoise?.updateConfig(params.noise);

    const anySolo = params.channels.some((c) => c.soloPFL);
    const bleedAmt = params.noise.stageBleedAmount ?? 0.35;
    for (const ch of params.channels) {
      this.strips.get(ch.id)?.applyState(ch, params.bypassAB, bleedAmt);
    }

    // Update 3 Subgroups + SSL G-Bus Compressors
    const grpMap: Record<string, { faderDb: number; muted: boolean }> = {};
    for (const sg of params.subgroups) {
      this.subgroups.get(sg.id)?.update(sg, params.bypassAB);
      grpMap[sg.id] = { faderDb: sg.faderDb, muted: sg.muted };
    }

    // Main Bus SSL G-Master Compressor
    const mSsl: SSLBusCompConfig = params.mainBus.sslComp ?? {
      enabled: false,
      thresholdDb: -12,
      ratio: 4,
      attackMs: 10,
      releaseMs: 300,
      makeupDb: 0,
    };
    const mSslOn = !params.bypassAB && mSsl.enabled;
    setParamSmooth(this.mainSSLComp?.threshold, mSslOn ? mSsl.thresholdDb : 0, now, 0.02, 0.1);
    setParamSmooth(this.mainSSLComp?.ratio, mSslOn ? mSsl.ratio : 1, now, 0.02, 0.1);
    setParamSmooth(this.mainSSLComp?.attack, mSsl.attackMs / 1000, now, 0.02, 0.0001);
    setParamSmooth(this.mainSSLComp?.release, mSsl.releaseMs / 1000, now, 0.02, 0.005);
    setParamSmooth(
      this.mainSSLMakeup?.gain,
      mSslOn ? Math.pow(10, mSsl.makeupDb / 20) : 1,
      now,
      0.02
    );

    setParamSmooth(this.fohRoomMixBus?.gain, anySolo ? 0.07 : 0.95, now, 0.02);
    setParamSmooth(this.pflCueBus?.gain, anySolo ? 0.95 : 0.0, now, 0.02);

    // FX 1 & FX 2 (honoring global FX MUTE footswitch!)
    this.hVerbBus?.update(params.hVerb, params.fxMasterMuted, params.bypassAB);

    const beatMs = 60000 / Math.max(60, params.songBpm);
    const effDelayMs =
      params.hDelay.syncMode === '1/4'
        ? beatMs
        : params.hDelay.syncMode === '1/8'
          ? beatMs * 0.5
          : params.hDelay.syncMode === '1/8D'
            ? beatMs * 0.75
            : params.hDelay.syncMode === '1/16'
              ? beatMs * 0.25
              : params.hDelay.timeMs;

    const dSecL = Math.max(0.025, Math.min(1.8, effDelayMs / 1000));
    const dSecR = params.hDelay.pingPong ? Math.min(1.8, dSecL * 1.02) : dSecL;
    setParamSmooth(this.hDelayNodeL?.delayTime, dSecL, now, 0.025, 0.001);
    setParamSmooth(this.hDelayNodeR?.delayTime, dSecR, now, 0.025, 0.001);
    setParamSmooth(this.hDelayHPF?.frequency, params.hDelay.hiPassHz, now, 0.02, 2.0);
    setParamSmooth(
      this.hDelayLPF?.frequency,
      params.hDelay.loFiAnalog > 0.3
        ? Math.min(params.hDelay.loPassHz, 2600)
        : params.hDelay.loPassHz,
      now,
      0.02,
      5.0
    );

    const fbGain = Math.min(0.86, params.hDelay.feedbackPct / 100);
    setParamSmooth(this.hDelayFbL?.gain, fbGain, now, 0.02, 0.005);
    setParamSmooth(this.hDelayFbR?.gain, fbGain, now, 0.02, 0.005);

    const dlyActive =
      params.hDelay.enabled && !params.hDelay.muted && !params.fxMasterMuted && !params.bypassAB;
    const dlyLin = dlyActive ? dbToGain(params.hDelay.returnDb) * 0.55 : 0;
    setParamSmooth(this.hDelayReturnL?.gain, dlyLin, now, 0.02);
    setParamSmooth(this.hDelayReturnR?.gain, dlyLin, now, 0.02);

    this.wedgeGEQ?.applyGains(params.wedgeBus.geq31, params.bypassAB);
    this.mainStereoGEQ?.applyGains(params.mainBus.geq31, params.bypassAB);

    const wedgeGain = params.wedgeBus.muted ? 0 : dbToGain(params.wedgeBus.faderDb);
    const mainGain = params.mainBus.muted ? 0 : dbToGain(params.mainBus.faderDb);

    const distToWedgeM = computeRelative3DCoords(
      params.layout.wedgePos,
      params.layout.listenerPos,
      params.room,
      -0.8
    ).distanceM;
    const wedgeAudibilityAtListener = distToWedgeM < 3.5 ? 0.95 : 0.25;

    setParamSmooth(this.wedgeMasterGain?.gain, wedgeGain * wedgeAudibilityAtListener, now, 0.02);
    setParamSmooth(this.mainLeftMasterGain?.gain, mainGain * 0.82, now, 0.02);
    setParamSmooth(this.mainRightMasterGain?.gain, mainGain * 0.82, now, 0.02);

    // PA System Crossover & Subwoofer Time Alignment!
    const xover = params.subAlign.subEnabled ? params.subAlign.crossoverHz : 25;
    setParamSmooth(this.topsHighpassL?.frequency, xover, now, 0.02, 1.0);
    setParamSmooth(this.topsHighpassR?.frequency, xover, now, 0.02, 1.0);
    setParamSmooth(this.subLowpass?.frequency, params.subAlign.crossoverHz, now, 0.02, 1.0);
    setParamSmooth(this.topsAlignDelayL?.delayTime, params.subAlign.mainDelayMs / 1000, now, 0.02, 0.0002);
    setParamSmooth(this.topsAlignDelayR?.delayTime, params.subAlign.mainDelayMs / 1000, now, 0.02, 0.0002);

    const subLin = params.subAlign.subEnabled
      ? Math.pow(10, params.subAlign.subLevelDb / 20) *
        0.55 *
        (params.subAlign.subPolarityInvert ? -1 : 1)
      : 0;
    setParamSmooth(this.subGainNode?.gain, subLin, now, 0.02);

    const panModel: PanningModelType = params.layout.binauralHRTF ? 'HRTF' : 'equalpower';
    this.updatePanner3D(this.paLeftPanner, params.layout.paLeft, params.layout.listenerPos, params.room, 1.8, panModel);
    this.updatePanner3D(this.paRightPanner, params.layout.paRight, params.layout.listenerPos, params.room, 1.8, panModel);

    setParamSmooth(
      this.stageWashDelay?.delayTime,
      Math.min(0.18, metrics.stageDelayMs / 1000),
      now,
      0.03,
      0.002
    );

    const wetAmount =
      params.room.wallMaterial === 'open-air'
        ? 0.04
        : Math.min(0.65, 0.14 + metrics.rt60Mid * 0.18);
    setParamSmooth(this.roomWetGain?.gain, wetAmount, now, 0.04);

    setParamSmooth(this.panicMuteGain?.gain, params.panicMuted ? 0 : 1, now, 0.008);

    const osc = params.oscillator ?? { mode: 'off', freqHz: 1000, levelDb: -18 };
    const oscAmp = params.panicMuted ? 0 : Math.pow(10, osc.levelDb / 20);
    setParamSmooth(this.testPinkMainGain?.gain, osc.mode === 'pink-main' ? oscAmp : 0, now, 0.02);
    setParamSmooth(this.testPinkWedgeGain?.gain, osc.mode === 'pink-wedge' ? oscAmp : 0, now, 0.02);
    setParamSmooth(this.testSineOsc?.frequency, osc.freqHz, now, 0.015, 0.5);
    setParamSmooth(this.testSineGain?.gain, osc.mode === 'sine-finder' ? oscAmp * 0.35 : 0, now, 0.02);

    const feedback = this.feedbackSim!.evaluateLoopPhysics(
      this.isPlaying || osc.mode === 'pink-main' || osc.mode === 'pink-wedge',
      params.panicMuted,
      metrics.modes,
      params.channels,
      params.wedgeBus,
      params.mainBus,
      grpMap
    );

    return { metrics, feedback };
  }

  sampleMeters(): {
    channels: Record<
      string,
      {
        inputDb: number;
        levelDb: number;
        gainReductionDb: number;
        deEssReductionDb: number;
      }
    >;
    subgroups: Record<SubgroupId, { levelDb: number; sslGrDb: number }>;
    mainSslGrDb: number;
    fxVerbDb: number;
    fxDelayDb: number;
    masterLeftDb: number;
    masterRightDb: number;
    rtaSpectrum: Float32Array;
    smaartRefSpectrum: Float32Array;
    sampleRate: number;
    transport: TransportTelemetry;
  } {
    const channels: Record<
      string,
      {
        inputDb: number;
        levelDb: number;
        gainReductionDb: number;
        deEssReductionDb: number;
      }
    > = {};
    this.strips.forEach((strip, id) => {
      channels[id] = strip.tickMeterAndGate();
    });

    const subgroups: Record<SubgroupId, { levelDb: number; sslGrDb: number }> = {
      drums: this.subgroups.get('drums')?.sample() ?? { levelDb: -60, sslGrDb: 0 },
      band: this.subgroups.get('band')?.sample() ?? { levelDb: -60, sslGrDb: 0 },
      vocals: this.subgroups.get('vocals')?.sample() ?? { levelDb: -60, sslGrDb: 0 },
    };

    const readPeakDb = (an: AnalyserNode | null): number => {
      if (!an) return -60;
      an.getFloatTimeDomainData(this.meterTmp);
      let peak = 0;
      for (let i = 0; i < this.meterTmp.length; i += 2) {
        const a = Math.abs(this.meterTmp[i]);
        if (a > peak) peak = a;
      }
      return 20 * Math.log10(Math.max(1e-5, peak));
    };

    const masterLeftDb = readPeakDb(this.mainLeftAnalyser);
    const masterRightDb = readPeakDb(this.mainRightAnalyser);
    const fxVerbDb = readPeakDb(this.hVerbMeter);
    const fxDelayDb = readPeakDb(this.hDelayMeter);
    const mainSslGrDb = Math.abs(this.mainSSLComp?.reduction || 0);

    if (this.rtaAnalyser) {
      this.rtaAnalyser.getFloatFrequencyData(this.rtaBuffer);
    }
    if (this.smaartRefAnalyser) {
      this.smaartRefAnalyser.getFloatFrequencyData(this.smaartRefBuffer);
    }

    return {
      channels,
      subgroups,
      mainSslGrDb,
      fxVerbDb,
      fxDelayDb,
      masterLeftDb,
      masterRightDb,
      rtaSpectrum: this.rtaBuffer,
      smaartRefSpectrum: this.smaartRefBuffer,
      sampleRate: this.ctx?.sampleRate ?? 48000,
      transport: this.getTransportTelemetry(),
    };
  }

  private createConsolePinkBuffer(ctx: AudioContext): AudioBuffer {
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.06;
      b6 = w * 0.115926;
    }
    return buf;
  }

  private create3DPanner(ctx: AudioContext): PannerNode {
    const p = ctx.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = 3.5;
    p.maxDistance = 80;
    p.rolloffFactor = 0.55;
    return p;
  }

  private updatePanner3D(
    panner: PannerNode | null,
    src: { x: number; y: number },
    listener: { x: number; y: number },
    room: RoomConfig,
    elevM: number,
    model: PanningModelType
  ): void {
    if (!panner || !this.ctx) return;
    if (panner.panningModel !== model) panner.panningModel = model;
    const coords = computeRelative3DCoords(src, listener, room, elevM);
    const now = this.ctx.currentTime;
    setParamSmooth(panner.positionX, coords.x, now, 0.03, 0.05);
    setParamSmooth(panner.positionY, coords.y, now, 0.03, 0.05);
    setParamSmooth(panner.positionZ, coords.z, now, 0.03, 0.05);
  }
}

export const audioEngine = new AudioContextManager();
