import { ChannelState, PEQBand, StemRoleFilter } from '../types';
import { setParamSmooth } from './dspParamUtils';

export function dbToGain(db: number, minFloorDb = -59): number {
  if (db <= minFloorDb) return 0;
  return Math.pow(10, db / 20);
}

export class ChannelStripNode {
  readonly id: string;
  readonly stemInput: GainNode;
  readonly noiseBleedInput: GainNode;
  readonly stageSpillInput: GainNode;   // Receives delayed drum/amp stage bleed into vocal mics!
  readonly stageSpillSourceOut: GainNode; // Emits loud stage drum/guitar sound into bleed bus!
  readonly wedgeSendOut: GainNode;
  readonly fxSendOut: GainNode;
  readonly delaySendOut: GainNode;
  readonly mainLeftOut: GainNode;
  readonly mainRightOut: GainNode;
  readonly pflOut: GainNode;
  readonly stageDirectOut: GainNode;

  private ctx: AudioContext;
  private roleNodeA: BiquadFilterNode;
  private roleNodeB: BiquadFilterNode;
  private micCupFilter: BiquadFilterNode;
  private doubleDelay: DelayNode;

  private padGain: GainNode;
  private trimGain: GainNode;
  private driveShaper: WaveShaperNode;
  private inputMeterAnalyser: AnalyserNode;
  private polarityNode: GainNode;
  private hpfNode: BiquadFilterNode;
  private lpfNode: BiquadFilterNode;

  // Sample-accurate 48kHz AudioWorklet Gate (with fallback GainNode before module loads)
  private fallbackGateGain: GainNode;
  private workletGateNode: AudioWorkletNode | null = null;
  private eqHeadInput: GainNode;

  private peqNodes: BiquadFilterNode[];
  private cachedBands: PEQBand[] = [];
  private cachedEqEnabled = false;
  private cachedBypass = false;
  private bandSoloFilter: BiquadFilterNode;
  private normalEqPathGain: GainNode;
  private bandSoloPathGain: GainNode;

  private compressor: DynamicsCompressorNode;
  private compMakeupGain: GainNode;

  private deEssLowCross: BiquadFilterNode;
  private deEssHighCross: BiquadFilterNode;
  private deEssComp: DynamicsCompressorNode;
  private deEssLowMuteForListen: GainNode;

  private faderGain: GainNode;
  private panL: GainNode;
  private panR: GainNode;
  private muteGain: GainNode;
  private meterAnalyser: AnalyserNode;
  private meterBuf: Float32Array<ArrayBuffer>;
  private inputBuf: Float32Array<ArrayBuffer>;
  private gateThresholdLinear = 0;
  private gateRangeLinear = 0.05;
  private gateCurrentlyOpen = true;

  private activeSourceNode: AudioBufferSourceNode | null = null;
  private customBuffer: AudioBuffer | null = null;
  private liveMicStream: MediaStream | null = null;
  private liveMicSource: MediaStreamAudioSourceNode | null = null;
  private lastDrive = -1;

  // Reusable buffers for exact BiquadFilterNode.getFrequencyResponse()
  private tmpMag = new Float32Array(new ArrayBuffer(128 * 4));
  private tmpPhase = new Float32Array(new ArrayBuffer(128 * 4));

  constructor(ctx: AudioContext, initial: ChannelState) {
    this.ctx = ctx;
    this.id = initial.id;

    this.stemInput = ctx.createGain();
    this.noiseBleedInput = ctx.createGain();
    this.noiseBleedInput.gain.value = 0.12;

    this.stageSpillInput = ctx.createGain();
    this.stageSpillInput.gain.value = initial.isVocalMic ? 0.14 : 0;

    this.stageSpillSourceOut = ctx.createGain();
    this.stageSpillSourceOut.gain.value = !initial.isVocalMic ? 0.25 : 0;

    this.roleNodeA = ctx.createBiquadFilter();
    this.roleNodeB = ctx.createBiquadFilter();
    this.micCupFilter = ctx.createBiquadFilter();
    this.micCupFilter.type = 'peaking';
    this.micCupFilter.frequency.value = 960;
    this.micCupFilter.Q.value = 2.0;
    this.micCupFilter.gain.value = 0;
    this.doubleDelay = ctx.createDelay(0.1);

    this.padGain = ctx.createGain();
    this.trimGain = ctx.createGain();
    this.driveShaper = ctx.createWaveShaper();
    this.driveShaper.curve = this.buildDriveCurve(0);
    this.inputMeterAnalyser = ctx.createAnalyser();
    this.inputMeterAnalyser.fftSize = 128;
    this.inputBuf = new Float32Array(new ArrayBuffer(128 * 4));

    this.polarityNode = ctx.createGain();
    this.hpfNode = ctx.createBiquadFilter();
    this.hpfNode.type = 'highpass';
    this.hpfNode.Q.value = 0.707;

    this.lpfNode = ctx.createBiquadFilter();
    this.lpfNode.type = 'lowpass';
    this.lpfNode.Q.value = 0.707;
    this.lpfNode.frequency.value = 20000;

    this.fallbackGateGain = ctx.createGain();
    this.fallbackGateGain.gain.value = 1.0;
    this.eqHeadInput = ctx.createGain();

    this.peqNodes = initial.peq.map((b) => {
      const f = ctx.createBiquadFilter();
      f.type = b.type;
      f.frequency.value = b.freq;
      f.gain.value = b.gainDb;
      f.Q.value = b.q;
      return f;
    });
    this.bandSoloFilter = ctx.createBiquadFilter();
    this.bandSoloFilter.type = 'bandpass';
    this.bandSoloFilter.frequency.value = 1000;
    this.bandSoloFilter.Q.value = 3.0;
    this.normalEqPathGain = ctx.createGain();
    this.bandSoloPathGain = ctx.createGain();
    this.bandSoloPathGain.gain.value = 0;

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.knee.value = 5;
    this.compMakeupGain = ctx.createGain();

    this.deEssLowCross = ctx.createBiquadFilter();
    this.deEssLowCross.type = 'lowpass';
    this.deEssLowCross.frequency.value = 5500;
    this.deEssLowMuteForListen = ctx.createGain();

    this.deEssHighCross = ctx.createBiquadFilter();
    this.deEssHighCross.type = 'highpass';
    this.deEssHighCross.frequency.value = 5500;
    this.deEssComp = ctx.createDynamicsCompressor();
    this.deEssComp.ratio.value = 10;
    this.deEssComp.attack.value = 0.001;
    this.deEssComp.release.value = 0.045;
    this.deEssComp.knee.value = 3;

    this.wedgeSendOut = ctx.createGain();
    this.fxSendOut = ctx.createGain();
    this.delaySendOut = ctx.createGain();
    this.pflOut = ctx.createGain();
    this.faderGain = ctx.createGain();
    this.muteGain = ctx.createGain();
    this.panL = ctx.createGain();
    this.panR = ctx.createGain();
    this.mainLeftOut = ctx.createGain();
    this.mainRightOut = ctx.createGain();
    this.stageDirectOut = ctx.createGain();
    this.stageDirectOut.gain.value = 0.2;

    this.meterAnalyser = ctx.createAnalyser();
    this.meterAnalyser.fftSize = 256;
    this.meterBuf = new Float32Array(new ArrayBuffer(256 * 4));

    // Wire DSP Graph
    this.stemInput.connect(this.doubleDelay);
    this.doubleDelay.connect(this.roleNodeA);
    this.roleNodeA.connect(this.roleNodeB);
    this.roleNodeB.connect(this.micCupFilter);

    this.micCupFilter.connect(this.padGain);
    this.micCupFilter.connect(this.stageDirectOut);
    this.micCupFilter.connect(this.stageSpillSourceOut);

    this.noiseBleedInput.connect(this.padGain);
    this.stageSpillInput.connect(this.padGain);

    this.padGain.connect(this.trimGain);
    this.trimGain.connect(this.driveShaper);
    this.driveShaper.connect(this.inputMeterAnalyser);
    this.driveShaper.connect(this.polarityNode);
    this.polarityNode.connect(this.hpfNode);
    this.hpfNode.connect(this.lpfNode);

    // Gate Stage -> eqHeadInput
    this.lpfNode.connect(this.fallbackGateGain);
    this.fallbackGateGain.connect(this.eqHeadInput);

    let eqTail: AudioNode = this.eqHeadInput;
    for (const eq of this.peqNodes) {
      eqTail.connect(eq);
      eqTail = eq;
    }
    eqTail.connect(this.normalEqPathGain);

    this.eqHeadInput.connect(this.bandSoloFilter);
    this.bandSoloFilter.connect(this.bandSoloPathGain);

    this.normalEqPathGain.connect(this.compressor);
    this.bandSoloPathGain.connect(this.compressor);
    this.compressor.connect(this.compMakeupGain);

    this.compMakeupGain.connect(this.deEssLowCross);
    this.deEssLowCross.connect(this.deEssLowMuteForListen);

    this.compMakeupGain.connect(this.deEssHighCross);
    this.deEssHighCross.connect(this.deEssComp);

    const postInsertSum = ctx.createGain();
    this.deEssLowMuteForListen.connect(postInsertSum);
    this.deEssComp.connect(postInsertSum);

    postInsertSum.connect(this.meterAnalyser);
    postInsertSum.connect(this.pflOut);
    postInsertSum.connect(this.muteGain);

    this.muteGain.connect(this.wedgeSendOut);
    this.muteGain.connect(this.faderGain);

    this.faderGain.connect(this.fxSendOut);
    this.faderGain.connect(this.delaySendOut);
    this.faderGain.connect(this.panL);
    this.faderGain.connect(this.panR);
    this.panL.connect(this.mainLeftOut);
    this.panR.connect(this.mainRightOut);

    this.configureRoleFilter('full');
    this.applyState(initial, false);
  }

  /**
   * Upgrades channel gate from UI-rate fallback to sample-accurate 48kHz AudioWorkletProcessor!
   */
  upgradeToAudioWorkletGate(): void {
    if (this.workletGateNode) return;
    try {
      const wg = new AudioWorkletNode(this.ctx, 'pro-gate-processor');
      this.lpfNode.disconnect(this.fallbackGateGain);
      this.fallbackGateGain.disconnect(this.eqHeadInput);
      this.lpfNode.connect(wg);
      wg.connect(this.eqHeadInput);
      this.workletGateNode = wg;
    } catch {
      // Keep fallback gate cleanly if worklet unavailable
    }
  }

  /**
   * Computes exact complex transfer function (Magnitude dB + Phase Degrees) directly from Web Audio BiquadFilterNodes!
   */
  getExactEQResponse(
    freqs: Float32Array<ArrayBuffer>,
    magDbOut: Float32Array<ArrayBuffer>,
    phaseDegOut: Float32Array<ArrayBuffer>
  ): void {
    const n = freqs.length;
    if (this.tmpMag.length !== n) {
      this.tmpMag = new Float32Array(new ArrayBuffer(n * 4));
      this.tmpPhase = new Float32Array(new ArrayBuffer(n * 4));
    }
    magDbOut.fill(0);
    phaseDegOut.fill(0);

    const accumulate = (filter: BiquadFilterNode) => {
      filter.getFrequencyResponse(freqs, this.tmpMag, this.tmpPhase);
      for (let i = 0; i < n; i++) {
        magDbOut[i] += 20 * Math.log10(Math.max(1e-4, this.tmpMag[i]));
        phaseDegOut[i] += (this.tmpPhase[i] * 180) / Math.PI;
      }
    };

    accumulate(this.hpfNode);
    accumulate(this.lpfNode);
    for (const eq of this.peqNodes) {
      accumulate(eq);
    }
    for (let i = 0; i < n; i++) {
      // Wrap phase into [-180, 180]
      let p = phaseDegOut[i] % 360;
      if (p > 180) p -= 360;
      if (p < -180) p += 360;
      phaseDegOut[i] = p;
    }
  }

  private buildDriveCurve(drive: number): Float32Array<ArrayBuffer> {
    const n = 512;
    const curve = new Float32Array(new ArrayBuffer(n * 4));
    const k = 1 + drive * 3.2;
    const norm = Math.tanh(k);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = drive < 0.02 ? x : Math.tanh(x * k) / norm;
    }
    return curve;
  }

  configureRoleFilter(role: StemRoleFilter): void {
    this.doubleDelay.delayTime.value = role === 'vocal-double' ? 0.017 : 0.0;

    if (role === 'kick-sub') {
      this.roleNodeA.type = 'lowpass';
      this.roleNodeA.frequency.value = 112;
      this.roleNodeA.Q.value = 0.9;
      this.roleNodeB.type = 'peaking';
      this.roleNodeB.frequency.value = 58;
      this.roleNodeB.gain.value = 5.5;
      this.roleNodeB.Q.value = 1.6;
    } else if (role === 'drums-top') {
      this.roleNodeA.type = 'highpass';
      this.roleNodeA.frequency.value = 195;
      this.roleNodeA.Q.value = 0.75;
      this.roleNodeB.type = 'peaking';
      this.roleNodeB.frequency.value = 3200;
      this.roleNodeB.gain.value = 3.0;
      this.roleNodeB.Q.value = 1.2;
    } else if (role === 'bass-warm') {
      this.roleNodeA.type = 'highpass';
      this.roleNodeA.frequency.value = 68;
      this.roleNodeA.Q.value = 0.8;
      this.roleNodeB.type = 'lowpass';
      this.roleNodeB.frequency.value = 340;
      this.roleNodeB.Q.value = 0.85;
    } else if (role === 'vocal-double') {
      this.roleNodeA.type = 'highpass';
      this.roleNodeA.frequency.value = 160;
      this.roleNodeA.Q.value = 0.7;
      this.roleNodeB.type = 'peaking';
      this.roleNodeB.frequency.value = 2200;
      this.roleNodeB.gain.value = 2.0;
      this.roleNodeB.Q.value = 1.4;
    } else {
      this.roleNodeA.type = 'peaking';
      this.roleNodeA.frequency.value = 1000;
      this.roleNodeA.gain.value = 0;
      this.roleNodeB.type = 'peaking';
      this.roleNodeB.frequency.value = 1000;
      this.roleNodeB.gain.value = 0;
    }
  }

  async setCustomAudioFile(file: File): Promise<AudioBuffer> {
    const arr = await file.arrayBuffer();
    this.customBuffer = await this.ctx.decodeAudioData(arr);
    this.configureRoleFilter('full');
    return this.customBuffer;
  }

  clearCustomAudio(): void {
    this.customBuffer = null;
  }

  async enableLiveMic(enable: boolean): Promise<void> {
    if (!enable) {
      if (this.liveMicSource) {
        this.liveMicSource.disconnect();
        this.liveMicSource = null;
      }
      if (this.liveMicStream) {
        this.liveMicStream.getTracks().forEach((t) => t.stop());
        this.liveMicStream = null;
      }
      return;
    }
    if (this.liveMicSource) return;
    this.liveMicStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    this.liveMicSource = this.ctx.createMediaStreamSource(this.liveMicStream);
    this.liveMicSource.connect(this.stemInput);
  }

  startStemAt(
    buffer: AudioBuffer | null,
    whenCtxTime: number,
    offsetSec: number,
    loop: boolean,
    songLoopDurationSec: number
  ): void {
    this.stopStem();
    const chosen = this.customBuffer ?? buffer;
    if (!chosen) return;

    const src = this.ctx.createBufferSource();
    src.buffer = chosen;
    src.loop = loop;
    if (loop) {
      src.loopStart = 0;
      src.loopEnd = Math.min(chosen.duration, songLoopDurationSec);
    }

    const safeOffset = chosen.duration > 0.1 ? offsetSec % chosen.duration : 0;
    src.connect(this.stemInput);
    src.start(whenCtxTime, safeOffset);
    this.activeSourceNode = src;
  }

  stopStem(): void {
    if (this.activeSourceNode) {
      try {
        this.activeSourceNode.stop();
        this.activeSourceNode.disconnect();
      } catch {}
      this.activeSourceNode = null;
    }
  }

  applyState(state: ChannelState, globalBypassProcessing: boolean, stageBleedScale = 0.35): void {
    const bypassProcessing = globalBypassProcessing || !!state.channelBypass;
    this.cachedBypass = bypassProcessing;
    this.cachedEqEnabled = state.eqEnabled;
    this.cachedBands = state.peq;
    const now = this.ctx.currentTime;

    const polarSpillMult = !state.isVocalMic
      ? 0
      : state.micCupped || state.micPolar === 'omni'
        ? 1.85
        : state.micPolar === 'supercardioid'
          ? 0.62
          : 1.0;

    setParamSmooth(this.noiseBleedInput.gain, state.isVocalMic ? 0.16 * polarSpillMult : 0.02, now, 0.03);
    // Real drum & guitar amp stage bleed entering open vocal mics!
    setParamSmooth(
      this.stageSpillInput.gain,
      state.isVocalMic ? stageBleedScale * 0.22 * polarSpillMult : 0,
      now,
      0.03
    );
    setParamSmooth(
      this.stageSpillSourceOut.gain,
      !state.isVocalMic && !state.muted ? 0.28 : 0,
      now,
      0.03
    );

    setParamSmooth(this.micCupFilter.gain, state.micCupped ? 8.5 : 0, now, 0.03);
    setParamSmooth(this.padGain.gain, state.pad20Db ? 0.1 : 1.0, now, 0.012);
    const trimLinear = Math.pow(10, (state.trimDb - 24) / 20);
    setParamSmooth(this.trimGain.gain, trimLinear, now, 0.015);

    const effDrive = bypassProcessing ? 0 : state.analogDrive;
    if (Math.abs(effDrive - this.lastDrive) > 0.02) {
      this.lastDrive = effDrive;
      this.driveShaper.curve = this.buildDriveCurve(effDrive);
    }

    setParamSmooth(this.polarityNode.gain, !bypassProcessing && state.phaseInvert ? -1 : 1, now, 0.005);
    const effectiveHpf = !bypassProcessing && state.hpfEnabled ? state.hpfFreq : 18;
    const effectiveLpf = !bypassProcessing && state.lpfEnabled ? state.lpfFreq : 20000;
    setParamSmooth(this.hpfNode.frequency, effectiveHpf, now, 0.015, 0.5);
    setParamSmooth(this.lpfNode.frequency, effectiveLpf, now, 0.015, 5.0);

    // Pro AudioWorklet Gate Parameters
    const gateActive = !bypassProcessing && state.gateEnabled && state.gateThresholdDb > -78;
    if (this.workletGateNode) {
      const p = this.workletGateNode.parameters;
      setParamSmooth(p.get('enabled'), gateActive ? 1 : 0, now, 0.005);
      setParamSmooth(p.get('thresholdDb'), state.gateThresholdDb, now, 0.01, 0.2);
      setParamSmooth(p.get('rangeDb'), state.gateRangeDb ?? -24, now, 0.01, 0.2);
      setParamSmooth(p.get('attackMs'), state.gateAttackMs ?? 0.5, now, 0.01, 0.05);
      setParamSmooth(p.get('holdMs'), state.gateHoldMs ?? 45, now, 0.01, 1.0);
      setParamSmooth(p.get('releaseMs'), state.gateReleaseMs ?? 140, now, 0.01, 2.0);
    } else {
      this.gateThresholdLinear = gateActive ? Math.pow(10, state.gateThresholdDb / 20) : 0;
      this.gateRangeLinear = Math.pow(10, (state.gateRangeDb ?? -24) / 20);
      if (!gateActive && !this.gateCurrentlyOpen) {
        this.gateCurrentlyOpen = true;
        setParamSmooth(this.fallbackGateGain.gain, 1.0, now, 0.015);
      }
    }

    state.peq.forEach((band, idx) => {
      const node = this.peqNodes[idx];
      if (!node) return;
      if (node.type !== band.type) node.type = band.type;
      setParamSmooth(node.frequency, band.freq, now, 0.015, 0.5);
      setParamSmooth(node.Q, band.q, now, 0.015, 0.02);
      // If band has no dynamic range active, apply static gain immediately
      if (!band.dynRangeDb || Math.abs(band.dynRangeDb) < 0.1 || bypassProcessing || !state.eqEnabled) {
        const g = !bypassProcessing && state.eqEnabled && band.enabled ? band.gainDb : 0;
        setParamSmooth(node.gain, g, now, 0.015, 0.02);
      }
    });

    if (!bypassProcessing && state.soloEqBandIdx !== null && state.peq[state.soloEqBandIdx]) {
      const sb = state.peq[state.soloEqBandIdx];
      setParamSmooth(this.bandSoloFilter.frequency, sb.freq, now, 0.015, 0.5);
      setParamSmooth(this.bandSoloFilter.Q, Math.max(1.5, sb.q * 1.4), now, 0.015, 0.05);
      setParamSmooth(this.normalEqPathGain.gain, 0, now, 0.012);
      setParamSmooth(this.bandSoloPathGain.gain, 2.2, now, 0.012);
    } else {
      setParamSmooth(this.normalEqPathGain.gain, 1, now, 0.012);
      setParamSmooth(this.bandSoloPathGain.gain, 0, now, 0.012);
    }

    const compActive = !bypassProcessing && state.compEnabled;
    setParamSmooth(this.compressor.threshold, compActive ? state.compThresholdDb : 0, now, 0.02, 0.1);
    setParamSmooth(this.compressor.ratio, compActive ? state.compRatio : 1, now, 0.02, 0.05);
    setParamSmooth(this.compressor.attack, Math.max(0.0005, state.compAttackMs / 1000), now, 0.02, 0.0002);
    setParamSmooth(this.compressor.release, Math.max(0.04, state.compReleaseMs / 1000), now, 0.02, 0.005);
    const makeupLinear = compActive ? Math.pow(10, state.compMakeupDb / 20) : 1.0;
    setParamSmooth(this.compMakeupGain.gain, makeupLinear, now, 0.02);

    const deEssActive = !bypassProcessing && state.deEsserEnabled;
    setParamSmooth(this.deEssLowCross.frequency, state.deEsserFreqHz, now, 0.02, 5.0);
    setParamSmooth(this.deEssHighCross.frequency, state.deEsserFreqHz, now, 0.02, 5.0);
    setParamSmooth(this.deEssComp.threshold, deEssActive ? state.deEsserThresholdDb : 0, now, 0.02, 0.1);
    setParamSmooth(this.deEssComp.ratio, deEssActive ? 10 : 1, now, 0.02, 0.1);
    setParamSmooth(this.deEssLowMuteForListen.gain, deEssActive && state.deEsserListen ? 0 : 1, now, 0.012);

    setParamSmooth(this.muteGain.gain, state.muted ? 0 : 1, now, 0.012);
    setParamSmooth(this.wedgeSendOut.gain, state.wedgeSend, now, 0.015);
    setParamSmooth(this.fxSendOut.gain, bypassProcessing ? 0 : state.fxSend, now, 0.015);
    setParamSmooth(this.delaySendOut.gain, bypassProcessing ? 0 : state.delaySend, now, 0.015);
    setParamSmooth(this.faderGain.gain, dbToGain(state.faderDb), now, 0.015);

    const angle = ((state.pan + 1) * Math.PI) / 4;
    setParamSmooth(this.panL.gain, Math.cos(angle), now, 0.015);
    setParamSmooth(this.panR.gain, Math.sin(angle), now, 0.015);

    setParamSmooth(this.pflOut.gain, state.soloPFL ? 0.95 : 0, now, 0.012);
  }

  tickMeterAndGate(): {
    inputDb: number;
    levelDb: number;
    gainReductionDb: number;
    deEssReductionDb: number;
  } {
    this.inputMeterAnalyser.getFloatTimeDomainData(this.inputBuf);
    let inPeak = 0;
    for (let i = 0; i < this.inputBuf.length; i += 2) {
      const a = Math.abs(this.inputBuf[i]);
      if (a > inPeak) inPeak = a;
    }
    const inputDb = 20 * Math.log10(Math.max(1e-5, inPeak));

    this.meterAnalyser.getFloatTimeDomainData(this.meterBuf);
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < this.meterBuf.length; i += 2) {
      const v = this.meterBuf[i];
      sum += v * v;
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
    const rms = Math.sqrt(sum / (this.meterBuf.length / 2));

    // Fallback gate only if AudioWorklet hasn't attached yet
    if (!this.workletGateNode && this.gateThresholdLinear > 0.0002) {
      const shouldOpen = rms >= this.gateThresholdLinear;
      if (shouldOpen !== this.gateCurrentlyOpen) {
        this.gateCurrentlyOpen = shouldOpen;
        setParamSmooth(
          this.fallbackGateGain.gain,
          shouldOpen ? 1.0 : this.gateRangeLinear,
          this.ctx.currentTime,
          shouldOpen ? 0.006 : 0.07
        );
      }
    }

    // Waves F6 Dynamic EQ Envelope Modulation per Band!
    if (!this.cachedBypass && this.cachedEqEnabled) {
      const now = this.ctx.currentTime;
      this.cachedBands.forEach((b, idx) => {
        if (!b.enabled || !b.dynRangeDb || Math.abs(b.dynRangeDb) < 0.1) return;
        const thrDb = b.dynThresholdDb ?? -22;
        const overDb = Math.max(0, inputDb - thrDb);
        const norm = Math.min(1, overDb / 14);
        const dynGain = b.gainDb + b.dynRangeDb * norm;
        setParamSmooth(this.peqNodes[idx]?.gain, dynGain, now, 0.025, 0.1);
      });
    }

    const levelDb = 20 * Math.log10(Math.max(1e-5, peak));
    const gainReductionDb = Math.abs(this.compressor.reduction || 0);
    const deEssReductionDb = Math.abs(this.deEssComp.reduction || 0);
    return { inputDb, levelDb, gainReductionDb, deEssReductionDb };
  }
}
