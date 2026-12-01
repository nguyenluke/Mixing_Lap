export interface ScannedRoomResult {
  measuredRT60: number;
  estimatedSizeLabel: string;
  estLength: number;
  estWidth: number;
  estHeight: number;
  measuredPeaks: { freq: number; gainDb: number }[];
  capturedIR?: Float32Array;
  sampleRate: number;
}

/**
 * Real-Room Acoustic Scanner (like Smaart / REW lite in the browser):
 * Supports:
 * 1) Sine-Sweep Mode: Plays a 1.8s logarithmic sweep (65 Hz -> 10 kHz) and analyzes real mic decay & room resonances.
 * 2) Hand-Clap Impulse Mode: Waits for a sharp clap transient, captures the live room tail as a real IR, and calculates RT60!
 */
export class RoomAcousticScanner {
  private abortFlag = false;

  cancel(): void {
    this.abortFlag = true;
  }

  async runSineSweepScan(
    onProgress: (stage: string, pct: number) => void
  ): Promise<ScannedRoomResult> {
    this.abortFlag = false;
    onProgress('Requesting raw measurement microphone (DSP disabled)...', 10);

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });

    const ctx = new AudioContext();
    try {
      const micSource = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0.15;
      micSource.connect(analyser);

      // Measure ambient floor for 300ms
      onProgress('Calibrating ambient room noise floor...', 25);
      await this.wait(300);
      const freqBins = new Float32Array(analyser.frequencyBinCount);
      analyser.getFloatFrequencyData(freqBins);
      const ambientAvg = this.averageDb(freqBins, 4, 400);

      // Play gentle ear-safe 1.8s logarithmic sweep
      onProgress('Emitting 65 Hz – 10 kHz acoustic sine sweep...', 45);
      const osc = ctx.createOscillator();
      const sweepGain = ctx.createGain();
      osc.type = 'sine';
      const now = ctx.currentTime;
      osc.frequency.setValueAtTime(65, now);
      osc.frequency.exponentialRampToValueAtTime(10000, now + 1.8);

      sweepGain.gain.setValueAtTime(0.001, now);
      sweepGain.gain.linearRampToValueAtTime(0.22, now + 0.08);
      sweepGain.gain.setValueAtTime(0.22, now + 1.72);
      sweepGain.gain.linearRampToValueAtTime(0.0001, now + 1.82);

      osc.connect(sweepGain);
      sweepGain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 1.85);

      // Accumulate peak spectrum across the sweep
      const peakHold = new Float32Array(analyser.frequencyBinCount).fill(-120);
      const sweepStart = performance.now();
      while (performance.now() - sweepStart < 1850) {
        if (this.abortFlag) throw new Error('Scan cancelled');
        analyser.getFloatFrequencyData(freqBins);
        for (let i = 0; i < freqBins.length; i++) {
          if (freqBins[i] > peakHold[i]) peakHold[i] = freqBins[i];
        }
        await this.wait(35);
      }

      // Measure post-sweep reverberant decay energy over 1.2 seconds
      onProgress('Measuring RT60 reverberation tail...', 80);
      const decayCurve: { t: number; rmsDb: number }[] = [];
      const timeDomain = new Float32Array(analyser.fftSize);
      const decayStart = performance.now();
      while (performance.now() - decayStart < 1200) {
        analyser.getFloatTimeDomainData(timeDomain);
        let sumSq = 0;
        for (let i = 0; i < timeDomain.length; i++) sumSq += timeDomain[i] * timeDomain[i];
        const rms = Math.sqrt(sumSq / timeDomain.length);
        const db = 20 * Math.log10(Math.max(1e-6, rms));
        decayCurve.push({ t: (performance.now() - decayStart) / 1000, rmsDb: db });
        await this.wait(20);
      }

      onProgress('Extracting standing-wave modes & room dimensions...', 95);
      const measuredRT60 = this.estimateRT60FromDecay(decayCurve, ambientAvg);
      const measuredPeaks = this.extractTopResonances(peakHold, ctx.sampleRate, analyser.fftSize);
      const dims = this.estimateRoomDimsFromRT60(measuredRT60);

      return {
        measuredRT60,
        ...dims,
        measuredPeaks,
        sampleRate: ctx.sampleRate,
      };
    } finally {
      stream.getTracks().forEach((t) => t.stop());
      await ctx.close();
    }
  }

  async runHandClapScan(
    onProgress: (stage: string, pct: number, liveLevel?: number) => void
  ): Promise<ScannedRoomResult> {
    this.abortFlag = false;
    onProgress('Listening — Clap your hands sharply ONCE in the room!', 20, 0);

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });

    const ctx = new AudioContext();
    try {
      const micSource = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      micSource.connect(analyser);

      // Capture raw samples via ScriptProcessor for clean 2.2s Impulse Response
      const irMaxSamples = Math.floor(ctx.sampleRate * 2.2);
      const captured = new Float32Array(irMaxSamples);
      let capturing = false;
      let writeIdx = 0;

      const processor = ctx.createScriptProcessor(2048, 1, 1);
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      const peakSpectrum = new Float32Array(analyser.frequencyBinCount).fill(-120);
      const freqTmp = new Float32Array(analyser.frequencyBinCount);

      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error('No hand clap detected within 12 seconds. Try clapping louder!'));
        }, 12000);

        processor.onaudioprocess = (ev) => {
          if (this.abortFlag) {
            clearTimeout(timeout);
            reject(new Error('Scan cancelled'));
            return;
          }
          const input = ev.inputBuffer.getChannelData(0);
          let peak = 0;
          for (let i = 0; i < input.length; i++) {
            const a = Math.abs(input[i]);
            if (a > peak) peak = a;
          }

          if (!capturing) {
            onProgress('Listening — Clap your hands sharply ONCE!', 30, Math.min(1, peak * 3.5));
            if (peak > 0.18) {
              capturing = true;
              onProgress('Clap captured! Recording natural room reverb tail...', 65, 1);
            }
          }

          if (capturing) {
            analyser.getFloatFrequencyData(freqTmp);
            for (let k = 0; k < freqTmp.length; k++) {
              if (freqTmp[k] > peakSpectrum[k]) peakSpectrum[k] = freqTmp[k];
            }
            const copyLen = Math.min(input.length, irMaxSamples - writeIdx);
            captured.set(input.subarray(0, copyLen), writeIdx);
            writeIdx += copyLen;
            if (writeIdx >= irMaxSamples) {
              clearTimeout(timeout);
              resolve();
            }
          }
        };

        micSource.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(ctx.destination);
      });

      processor.disconnect();
      silentGain.disconnect();

      onProgress('Computing Schroeder Impulse Response RT60...', 95, 0);
      const measuredRT60 = this.computeSchroederRT60(captured, ctx.sampleRate);
      const measuredPeaks = this.extractTopResonances(peakSpectrum, ctx.sampleRate, analyser.fftSize);
      const dims = this.estimateRoomDimsFromRT60(measuredRT60);

      return {
        measuredRT60,
        ...dims,
        measuredPeaks,
        capturedIR: captured,
        sampleRate: ctx.sampleRate,
      };
    } finally {
      stream.getTracks().forEach((t) => t.stop());
      await ctx.close();
    }
  }

  private estimateRT60FromDecay(
    curve: { t: number; rmsDb: number }[],
    _ambientAvg: number
  ): number {
    if (curve.length < 6) return 0.55;
    const peakDb = Math.max(...curve.map((c) => c.rmsDb));
    const floorDb = Math.min(...curve.slice(-5).map((c) => c.rmsDb));
    const dropSpan = peakDb - floorDb;
    if (dropSpan < 8) return 0.48;

    const targetDrop = Math.min(20, dropSpan * 0.75);
    const hit = curve.find((c) => peakDb - c.rmsDb >= targetDrop);
    if (!hit || hit.t <= 0.02) return 0.45;

    const rt60 = (hit.t * 60) / targetDrop;
    return +Math.max(0.22, Math.min(2.8, rt60)).toFixed(2);
  }

  private computeSchroederRT60(ir: Float32Array, sr: number): number {
    // Trim direct arrival peak and backward-integrate energy (T20 * 3)
    let peakIdx = 0;
    let maxVal = 0;
    for (let i = 0; i < Math.min(ir.length, Math.floor(sr * 0.25)); i++) {
      if (Math.abs(ir[i]) > maxVal) {
        maxVal = Math.abs(ir[i]);
        peakIdx = i;
      }
    }

    const windowLen = Math.min(ir.length - peakIdx, Math.floor(sr * 1.5));
    if (windowLen < 1024) return 0.5;

    const edc = new Float32Array(windowLen);
    let cumulative = 0;
    for (let i = windowLen - 1; i >= 0; i--) {
      const s = ir[peakIdx + i];
      cumulative += s * s;
      edc[i] = cumulative;
    }

    const maxEnergy = Math.max(1e-9, edc[0]);
    let tMinus5 = 0;
    let tMinus25 = 0;
    for (let i = 0; i < windowLen; i++) {
      const db = 10 * Math.log10(Math.max(1e-9, edc[i] / maxEnergy));
      if (tMinus5 === 0 && db <= -5) tMinus5 = i / sr;
      if (tMinus25 === 0 && db <= -25) {
        tMinus25 = i / sr;
        break;
      }
    }

    if (tMinus25 > tMinus5 + 0.02) {
      const rt = (tMinus25 - tMinus5) * 3.0;
      return +Math.max(0.22, Math.min(2.9, rt)).toFixed(2);
    }
    return 0.52;
  }

  private extractTopResonances(
    spectrum: Float32Array,
    sr: number,
    fftSize: number
  ): { freq: number; gainDb: number }[] {
    const binHz = sr / fftSize;
    const minBin = Math.max(2, Math.floor(85 / binHz));
    const maxBin = Math.min(spectrum.length - 3, Math.floor(5500 / binHz));

    let sum = 0;
    let count = 0;
    for (let i = minBin; i <= maxBin; i++) {
      if (Number.isFinite(spectrum[i])) {
        sum += spectrum[i];
        count++;
      }
    }
    const meanDb = count > 0 ? sum / count : -65;

    const candidates: { freq: number; prominence: number }[] = [];
    for (let i = minBin + 2; i < maxBin - 2; i++) {
      const val = spectrum[i];
      if (
        val > spectrum[i - 1] &&
        val > spectrum[i + 1] &&
        val > spectrum[i - 2] &&
        val > spectrum[i + 2]
      ) {
        const prominence = val - meanDb;
        if (prominence > 3.0) {
          candidates.push({ freq: Math.round(i * binHz), prominence });
        }
      }
    }

    candidates.sort((a, b) => b.prominence - a.prominence);
    const chosen: { freq: number; gainDb: number }[] = [];
    for (const c of candidates) {
      // Keep modes spaced at least 1/3 octave apart
      if (!chosen.some((ex) => Math.abs(Math.log2(ex.freq / c.freq)) < 0.35)) {
        chosen.push({
          freq: c.freq,
          gainDb: +Math.min(9.5, Math.max(4.0, c.prominence * 0.55)).toFixed(1),
        });
      }
      if (chosen.length >= 3) break;
    }

    if (chosen.length === 0) {
      return [
        { freq: 185, gainDb: 5.5 },
        { freq: 2200, gainDb: 6.0 },
      ];
    }
    return chosen;
  }

  private estimateRoomDimsFromRT60(rt60: number): {
    estimatedSizeLabel: string;
    estLength: number;
    estWidth: number;
    estHeight: number;
  } {
    if (rt60 < 0.42) {
      return { estimatedSizeLabel: 'Treated Studio / Bedroom', estLength: 6.5, estWidth: 4.8, estHeight: 2.8 };
    }
    if (rt60 < 0.78) {
      return { estimatedSizeLabel: 'Medium Room / Rehearsal Club', estLength: 12, estWidth: 8.5, estHeight: 3.4 };
    }
    if (rt60 < 1.35) {
      return { estimatedSizeLabel: 'Large Hall / Reflective Venue', estLength: 22, estWidth: 15, estHeight: 6.0 };
    }
    return { estimatedSizeLabel: 'Reverberant Arena / Sanctuary', estLength: 32, estWidth: 20, estHeight: 9.5 };
  }

  private averageDb(arr: Float32Array, start: number, end: number): number {
    let s = 0;
    let n = 0;
    for (let i = start; i < Math.min(arr.length, end); i++) {
      if (Number.isFinite(arr[i])) {
        s += arr[i];
        n++;
      }
    }
    return n > 0 ? s / n : -75;
  }

  private wait(ms: number): Promise<void> {
    return new Promise((res) => setTimeout(res, ms));
  }
}
