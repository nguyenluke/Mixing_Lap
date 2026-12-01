/**
 * Sample-accurate 48 kHz Pro Live Console Noise Gate (Waves C1 / SSL Gate style)
 * Supports Threshold (dB), Range/Floor (dB), Attack (ms), Hold (ms), Release (ms), and 3 dB Hysteresis.
 */
class ProGateProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'enabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'thresholdDb', defaultValue: -55, minValue: -80, maxValue: 0, automationRate: 'k-rate' },
      { name: 'rangeDb', defaultValue: -24, minValue: -70, maxValue: 0, automationRate: 'k-rate' },
      { name: 'attackMs', defaultValue: 0.5, minValue: 0.05, maxValue: 50, automationRate: 'k-rate' },
      { name: 'holdMs', defaultValue: 45, minValue: 1, maxValue: 600, automationRate: 'k-rate' },
      { name: 'releaseMs', defaultValue: 140, minValue: 10, maxValue: 1500, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    this.env = 1.0;
    this.holdCounter = 0;
    this.isOpen = false;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !input.length || !output || !output.length) return true;

    const enabled = parameters.enabled[0] > 0.5;
    if (!enabled) {
      for (let ch = 0; ch < output.length; ch++) {
        const inCh = input[Math.min(ch, input.length - 1)];
        output[ch].set(inCh);
      }
      this.env = 1.0;
      return true;
    }

    const threshDb = parameters.thresholdDb[0];
    const openLin = Math.pow(10, threshDb / 20);
    const closeLin = Math.pow(10, (threshDb - 3.0) / 20); // 3 dB hysteresis prevents drum chatter!
    const floorLin = Math.pow(10, parameters.rangeDb[0] / 20);

    const sr = sampleRate || 48000;
    const attSamples = Math.max(1, (parameters.attackMs[0] / 1000) * sr);
    const holdSamples = Math.max(1, Math.round((parameters.holdMs[0] / 1000) * sr));
    const relSamples = Math.max(1, (parameters.releaseMs[0] / 1000) * sr);

    const attCoeff = 1 - Math.exp(-2.2 / attSamples);
    const relCoeff = 1 - Math.exp(-2.2 / relSamples);

    const in0 = input[0];
    const n = in0.length;

    for (let i = 0; i < n; i++) {
      const absSample = Math.abs(in0[i]);

      if (absSample >= openLin) {
        this.isOpen = true;
        this.holdCounter = holdSamples;
      } else if (this.isOpen) {
        if (absSample >= closeLin) {
          this.holdCounter = holdSamples;
        } else if (this.holdCounter > 0) {
          this.holdCounter--;
        } else {
          this.isOpen = false;
        }
      }

      const targetGain = this.isOpen ? 1.0 : floorLin;
      const coeff = targetGain > this.env ? attCoeff : relCoeff;
      this.env += (targetGain - this.env) * coeff;

      for (let ch = 0; ch < output.length; ch++) {
        const src = input[Math.min(ch, input.length - 1)];
        output[ch][i] = src[i] * this.env;
      }
    }

    return true;
  }
}

registerProcessor('pro-gate-processor', ProGateProcessor);
