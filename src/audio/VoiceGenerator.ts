import { StageNoiseConfig } from '../types';
import { setParamSmooth } from './dspParamUtils';

function createPinkNoiseBuffer(ctx: AudioContext, seconds = 4): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
    b6 = white * 0.115926;
  }
  return buf;
}

/**
 * Generates realistic continuous venue environmental noises (HVAC rumble, 60 Hz hum, Crowd murmur)
 */
export class StageNoiseGenerator {
  readonly output: GainNode;
  private ctx: AudioContext;
  private hvacGain: GainNode;
  private humGain: GainNode;
  private crowdGain: GainNode;
  private started = false;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.output = ctx.createGain();
    this.hvacGain = ctx.createGain();
    this.humGain = ctx.createGain();
    this.crowdGain = ctx.createGain();

    this.hvacGain.gain.value = 0;
    this.humGain.gain.value = 0;
    this.crowdGain.gain.value = 0;

    this.hvacGain.connect(this.output);
    this.humGain.connect(this.output);
    this.crowdGain.connect(this.output);
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    const pink = createPinkNoiseBuffer(this.ctx, 5);

    const hvacSrc = this.ctx.createBufferSource();
    hvacSrc.buffer = pink;
    hvacSrc.loop = true;
    const hvacLP = this.ctx.createBiquadFilter();
    hvacLP.type = 'lowpass';
    hvacLP.frequency.value = 95;
    hvacLP.Q.value = 1.4;
    hvacSrc.connect(hvacLP);
    hvacLP.connect(this.hvacGain);
    hvacSrc.start();

    const osc60 = this.ctx.createOscillator();
    osc60.type = 'sine';
    osc60.frequency.value = 60;
    const osc180 = this.ctx.createOscillator();
    osc180.type = 'sine';
    osc180.frequency.value = 180;
    const g180 = this.ctx.createGain();
    g180.gain.value = 0.35;
    osc60.connect(this.humGain);
    osc180.connect(g180);
    g180.connect(this.humGain);
    osc60.start();
    osc180.start();

    const crowdSrc = this.ctx.createBufferSource();
    crowdSrc.buffer = pink;
    crowdSrc.loop = true;
    const crowdBP = this.ctx.createBiquadFilter();
    crowdBP.type = 'bandpass';
    crowdBP.frequency.value = 780;
    crowdBP.Q.value = 0.75;
    crowdSrc.connect(crowdBP);
    crowdBP.connect(this.crowdGain);
    crowdSrc.start(0, 1.3);
  }

  updateConfig(cfg: StageNoiseConfig): void {
    const now = this.ctx.currentTime;
    setParamSmooth(this.hvacGain.gain, cfg.hvacLevel * 0.25, now, 0.06);
    setParamSmooth(this.humGain.gain, cfg.hum60Hz * 0.032, now, 0.06);
    setParamSmooth(this.crowdGain.gain, cfg.crowdLevel * 0.15, now, 0.08);
  }
}
