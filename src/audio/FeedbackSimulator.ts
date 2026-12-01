import { BusState, ChannelState, FeedbackTelemetry, ISO_31_FREQS, RoomModePeak } from '../types';
import { setParamSmooth } from './dspParamUtils';

interface ResonatorSlot {
  ringFilter: BiquadFilterNode;
  ringGain: GainNode;
  howlOsc: OscillatorNode;
  howlGain: GainNode;
}

const SPEED_OF_SOUND = 343;

/**
 * Closed-Loop Phase-Coherent Acoustic Feedback Simulator:
 * Evaluates both open-loop Magnitude AND Acoustic Phase Alignment cos(phi)!
 * Flipping Polarity (Ø) or moving a microphone 15 cm physically shifts constructive
 * phase reinforcement (0° / 360° wrap) to adjacent comb peaks, just like a real live stage!
 */
export class FeedbackSimulator {
  readonly excitationInput: GainNode;
  readonly output: GainNode;
  private ctx: AudioContext;
  private slots: ResonatorSlot[] = [];
  private softClipper: WaveShaperNode;
  private latestTelemetry: FeedbackTelemetry = {
    activeState: 'stable',
    worstFreqHz: 2500,
    loopGainDb: -18,
    gainBeforeFeedbackDb: 18,
    activeModes: [],
  };

  constructor(ctx: AudioContext, maxSlots = 6) {
    this.ctx = ctx;
    this.excitationInput = ctx.createGain();
    this.output = ctx.createGain();
    this.output.gain.value = 0.85;

    this.softClipper = ctx.createWaveShaper();
    this.softClipper.curve = this.makeSoftClipCurve();
    this.softClipper.oversample = '2x';
    this.softClipper.connect(this.output);

    for (let i = 0; i < maxSlots; i++) {
      const ringFilter = ctx.createBiquadFilter();
      ringFilter.type = 'bandpass';
      ringFilter.frequency.value = 1000;
      ringFilter.Q.value = 40;

      const ringGain = ctx.createGain();
      ringGain.gain.value = 0;

      const howlOsc = ctx.createOscillator();
      howlOsc.type = 'sine';
      howlOsc.frequency.value = 1000;

      const howlGain = ctx.createGain();
      howlGain.gain.value = 0;

      this.excitationInput.connect(ringFilter);
      ringFilter.connect(ringGain);
      ringGain.connect(this.softClipper);

      howlOsc.connect(howlGain);
      howlGain.connect(this.softClipper);
      howlOsc.start();

      this.slots.push({ ringFilter, ringGain, howlOsc, howlGain });
    }
  }

  getTelemetry(): FeedbackTelemetry {
    return this.latestTelemetry;
  }

  muteImmediately(): void {
    const now = this.ctx.currentTime;
    this.slots.forEach((s) => {
      setParamSmooth(s.ringGain.gain, 0, now, 0.015);
      setParamSmooth(s.howlGain.gain, 0, now, 0.015);
    });
    this.latestTelemetry = {
      ...this.latestTelemetry,
      activeState: 'stable',
      loopGainDb: -30,
      gainBeforeFeedbackDb: 30,
    };
  }

  evaluateLoopPhysics(
    isPlaying: boolean,
    isPanicMuted: boolean,
    modes: RoomModePeak[],
    channels: ChannelState[],
    wedgeBus: BusState,
    mainBus: BusState,
    subgroupGainsDb?: Record<string, { faderDb: number; muted: boolean }>
  ): FeedbackTelemetry {
    if (!isPlaying || isPanicMuted) {
      this.muteImmediately();
      return this.latestTelemetry;
    }

    const activeMics = channels.filter((c) => !c.muted && c.isVocalMic);
    if (activeMics.length === 0) {
      this.muteImmediately();
      return this.latestTelemetry;
    }

    const evaluated: { freq: number; loopGainDb: number; phaseDeg: number; source: string }[] = [];

    for (const mode of modes.slice(0, this.slots.length)) {
      let f = mode.freq;
      let hottestPathDb = -90;
      let bestPhaseDeg = 0;

      for (const ch of activeMics) {
        const distM = mode.distanceMeters ?? 1.45;
        // If phase is inverted (Ø), the constructive feedback peak shifts by half a wavelength (c / 2d)!
        const effectiveFreq =
          ch.phaseInvert && mode.source === 'wedge-comb'
            ? Math.round(f + SPEED_OF_SOUND / (2 * Math.max(0.5, distM) * 4))
            : f;

        const phaseRad =
          (2 * Math.PI * effectiveFreq * distM) / SPEED_OF_SOUND +
          (ch.phaseInvert ? Math.PI : 0);
        const phaseCoherenceDb = Math.cos(phaseRad) * 2.4; // +2.4 dB in-phase, -2.4 dB out-of-phase!
        const wrappedDeg = Math.round((((phaseRad * 180) / Math.PI) % 360 + 360) % 360);

        const preampDb = ch.trimDb - (ch.pad20Db ? 20 : 0);
        const bypass = !!ch.channelBypass;
        const hpfAttenDb =
          !bypass && ch.hpfEnabled && effectiveFreq < ch.hpfFreq
            ? -18 * Math.log2(ch.hpfFreq / Math.max(20, effectiveFreq))
            : 0;
        const peqDb = !bypass && ch.eqEnabled ? this.approxPEQGainAtFreq(ch, effectiveFreq) : 0;
        const compMakeup = !bypass && ch.compEnabled ? ch.compMakeupDb * 0.7 : 0;

        // Path A: Pre-Fader Stage Wedge Monitor Loop
        let wedgePathDb = -90;
        if (!wedgeBus.muted && ch.wedgeSend > 0.02 && wedgeBus.faderDb > -55) {
          const sendDb = 20 * Math.log10(ch.wedgeSend);
          const geqDb = this.approxGEQ31AtFreq(wedgeBus.geq31, effectiveFreq);
          const wedgeTypeBonus = mode.source === 'wedge-comb' ? 3.5 : -2.0;
          wedgePathDb =
            preampDb +
            compMakeup +
            hpfAttenDb +
            peqDb +
            phaseCoherenceDb +
            sendDb +
            wedgeBus.faderDb +
            geqDb +
            mode.gainDb +
            wedgeTypeBonus -
            35.5;
        }

        // Path B: Post-Fader + Subgroup -> Main FOH PA Loop
        let mainPathDb = -90;
        const grp = subgroupGainsDb?.[ch.subgroup] ?? { faderDb: 0, muted: false };
        if (!mainBus.muted && !grp.muted && ch.faderDb > -55 && mainBus.faderDb > -55) {
          const geqDb = this.approxGEQ31AtFreq(mainBus.geq31, effectiveFreq);
          const paBonus = mode.source !== 'wedge-comb' ? 2.0 : -3.5;
          mainPathDb =
            preampDb +
            compMakeup +
            hpfAttenDb +
            peqDb +
            phaseCoherenceDb +
            ch.faderDb +
            grp.faderDb +
            mainBus.faderDb +
            geqDb +
            mode.gainDb +
            paBonus -
            37.5;
        }

        const chWorst = Math.max(wedgePathDb, mainPathDb);
        if (chWorst > hottestPathDb) {
          hottestPathDb = chWorst;
          f = effectiveFreq;
          bestPhaseDeg = wrappedDeg > 180 ? wrappedDeg - 360 : wrappedDeg;
        }
      }

      evaluated.push({
        freq: f,
        loopGainDb: +hottestPathDb.toFixed(1),
        phaseDeg: bestPhaseDeg,
        source: mode.source,
      });
    }

    const now = this.ctx.currentTime;
    evaluated.forEach((ev, idx) => {
      const slot = this.slots[idx];
      setParamSmooth(slot.ringFilter.frequency, ev.freq, now, 0.025, 1.0);
      setParamSmooth(slot.howlOsc.frequency, ev.freq, now, 0.025, 1.0);

      if (ev.loopGainDb >= 0) {
        const excess = Math.min(10, ev.loopGainDb);
        const howlAmp = Math.min(0.22, 0.045 + excess * 0.018);
        setParamSmooth(slot.ringGain.gain, 2.4, now, 0.06, 0.02);
        setParamSmooth(slot.howlGain.gain, howlAmp, now, 0.12, 0.005);
      } else if (ev.loopGainDb >= -6.0) {
        const norm = (ev.loopGainDb + 6.0) / 6.0;
        setParamSmooth(slot.ringGain.gain, norm * 2.2, now, 0.05, 0.02);
        setParamSmooth(slot.howlGain.gain, 0, now, 0.07, 0.005);
      } else {
        setParamSmooth(slot.ringGain.gain, 0, now, 0.05, 0.02);
        setParamSmooth(slot.howlGain.gain, 0, now, 0.05, 0.005);
      }
    });

    for (let i = evaluated.length; i < this.slots.length; i++) {
      setParamSmooth(this.slots[i].ringGain.gain, 0, now, 0.05, 0.02);
      setParamSmooth(this.slots[i].howlGain.gain, 0, now, 0.05, 0.005);
    }

    evaluated.sort((a, b) => b.loopGainDb - a.loopGainDb);
    const worst = evaluated[0] ?? {
      freq: 2500,
      loopGainDb: -20,
      phaseDeg: 0,
      source: 'wedge-comb',
    };
    const state: FeedbackTelemetry['activeState'] =
      worst.loopGainDb >= 0 ? 'howling' : worst.loopGainDb >= -5.5 ? 'ringing' : 'stable';

    this.latestTelemetry = {
      activeState: state,
      worstFreqHz: worst.freq,
      loopGainDb: worst.loopGainDb,
      gainBeforeFeedbackDb: +(-worst.loopGainDb).toFixed(1),
      activeModes: evaluated,
    };
    return this.latestTelemetry;
  }

  private approxPEQGainAtFreq(ch: ChannelState, f: number): number {
    let totalDb = 0;
    for (const band of ch.peq) {
      if (!band.enabled) continue;
      const octDist = Math.abs(Math.log2(f / band.freq));
      if (band.type === 'notch') {
        const bw = 0.6 / Math.max(0.5, band.q);
        totalDb -= 15 * Math.exp(-Math.pow(octDist / bw, 2));
        continue;
      }
      const effGain = band.gainDb + (band.dynRangeDb && band.dynRangeDb < 0 ? band.dynRangeDb * 0.5 : 0);
      if (Math.abs(effGain) < 0.05) continue;
      if (band.type === 'lowshelf') {
        if (f <= band.freq) totalDb += effGain;
        else if (octDist < 1.2) totalDb += effGain * (1 - octDist / 1.2);
      } else if (band.type === 'highshelf') {
        if (f >= band.freq) totalDb += effGain;
        else if (octDist < 1.2) totalDb += effGain * (1 - octDist / 1.2);
      } else {
        const bwOct = 1.4 / Math.max(0.4, band.q);
        totalDb += effGain * Math.exp(-Math.pow(octDist / (bwOct * 0.65), 2));
      }
    }
    return totalDb;
  }

  private approxGEQ31AtFreq(geq: number[], f: number): number {
    let totalDb = 0;
    for (let i = 0; i < ISO_31_FREQS.length; i++) {
      const g = geq[i] ?? 0;
      if (Math.abs(g) < 0.1) continue;
      const octDist = Math.abs(Math.log2(f / ISO_31_FREQS[i]));
      if (octDist < 0.45) {
        totalDb += g * Math.exp(-Math.pow(octDist / 0.22, 2));
      }
    }
    return totalDb;
  }

  private makeSoftClipCurve(): Float32Array<ArrayBuffer> {
    const n = 2048;
    const curve = new Float32Array(new ArrayBuffer(n * 4));
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.tanh(x * 2.2) * 0.42;
    }
    return curve;
  }
}
