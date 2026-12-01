import {
  BusState,
  ChannelState,
  FeedbackTelemetry,
  MixScoreReport,
  RoomConfig,
  StageNoiseConfig,
} from '../types';
import { RoomAcousticMetrics } from './RoomAcousticsEngine';

export function evaluateLiveMix(params: {
  room: RoomConfig;
  metrics: RoomAcousticMetrics | null;
  feedback: FeedbackTelemetry;
  channels: ChannelState[];
  wedgeBus: BusState;
  mainBus: BusState;
  noise: StageNoiseConfig;
}): MixScoreReport {
  const findings: MixScoreReport['findings'] = [];

  // 1. Feedback Stability & Margin Score
  let feedbackScore = 100;
  if (params.feedback.activeState === 'howling') {
    feedbackScore = 18;
    findings.push({
      type: 'fix',
      message: `Active feedback howl at ${params.feedback.worstFreqHz} Hz! Open [WEDGE 31-GEQ] or [MAIN 31-GEQ] and pull down ${params.feedback.worstFreqHz} Hz.`,
    });
  } else if (params.feedback.activeState === 'ringing') {
    feedbackScore = 58;
    findings.push({
      type: 'warn',
      message: `Metallic ringing near ${params.feedback.worstFreqHz} Hz (${params.feedback.gainBeforeFeedbackDb} dB margin). Cut ~4–6 dB near ${params.feedback.worstFreqHz} Hz.`,
    });
  } else {
    feedbackScore = params.feedback.gainBeforeFeedbackDb >= 8 ? 96 : 88;
    findings.push({
      type: 'good',
      message: `Clean Gain-Before-Feedback margin (+${params.feedback.gainBeforeFeedbackDb} dB) across stage wedges & FOH PA.`,
    });
  }

  const activeVocals = params.channels.filter((c) => c.isVocalMic && !c.muted && c.faderDb > -32);
  if (activeVocals.length === 0 || params.mainBus.muted || params.mainBus.faderDb < -35) {
    feedbackScore = Math.min(feedbackScore, 35);
    findings.push({
      type: 'fix',
      message: 'All vocal channels or Main FOH L/R are muted/down—bring CH 6 Lead Vocal up into the mix!',
    });
  }

  // 2. Vocal Clarity, HPF & Masking Pocket Score
  let clarityScore = 82;
  for (const ch of activeVocals) {
    if (!ch.hpfEnabled || ch.hpfFreq < 68) {
      clarityScore -= 14;
      findings.push({
        type: 'warn',
        message: `${ch.shortTag} (CH ${ch.index}): Enable HPF around 85–120 Hz to clear stage kick/bass bleed and plosive rumble.`,
      });
    } else if (ch.hpfFreq > 235) {
      clarityScore -= 12;
      findings.push({
        type: 'warn',
        message: `${ch.shortTag} (CH ${ch.index}): HPF (${ch.hpfFreq} Hz) is set too high, making the voice sound thin.`,
      });
    } else {
      clarityScore += 6;
    }

    if (ch.issueHint) {
      const fixed =
        ch.eqEnabled &&
        ch.peq.some(
          (b) =>
            b.enabled &&
            b.gainDb <= -2.0 &&
            Math.abs(Math.log2(b.freq / ch.issueHint!.freq)) < 0.6
        );
      if (fixed) {
        clarityScore += 8;
        findings.push({
          type: 'good',
          message: `${ch.shortTag}: Surgically cleaned up "${ch.issueHint.issueLabel}" around ${ch.issueHint.freq} Hz.`,
        });
      }
    }
  }

  // Check vocal-vs-band fader balance
  const leadCh = params.channels.find((c) => c.id === 'ch6');
  const gtrCh = params.channels.find((c) => c.id === 'ch5');
  if (leadCh && gtrCh && !leadCh.muted && !gtrCh.muted && gtrCh.faderDb > leadCh.faderDb + 3.5) {
    clarityScore -= 12;
    findings.push({
      type: 'warn',
      message: `Stage Guitar (CH 5) is louder than Lead Vocal (CH 6), burying the lyrics—tuck guitar back or dip 400 Hz.`,
    });
  }
  clarityScore = Math.max(20, Math.min(100, clarityScore));

  // 3. Dynamic Control (Vocal Compression)
  let dynamicsScore = 86;
  if (leadCh && !leadCh.muted) {
    if (!leadCh.compEnabled || leadCh.compRatio < 1.8 || leadCh.compThresholdDb > -8) {
      dynamicsScore -= 16;
      findings.push({
        type: 'warn',
        message: `CH 6 Lead Vocal CLA-76 Compressor is bypassed or too light—turn CLA-76 IN, select 4:1 ratio, and dial Threshold ~ -20 dB.`,
      });
    } else if (leadCh.compRatio <= 12 && leadCh.compThresholdDb >= -34) {
      dynamicsScore += 10;
    }
  }
  dynamicsScore = Math.max(25, Math.min(100, dynamicsScore));

  // 4. Surgical GEQ Restraint
  const heavyCuts = [...params.wedgeBus.geq31, ...params.mainBus.geq31].filter(
    (g) => Math.abs(g) > 4.5
  ).length;
  let surgicalRestraintScore = 96;
  if (heavyCuts > 7) {
    surgicalRestraintScore -= (heavyCuts - 6) * 7;
    findings.push({
      type: 'warn',
      message: `Over-carved 31-Band GEQ (${heavyCuts} deep cuts)! Keep GEQ notches surgical (2–4 problem frequencies) and use Bus Fader for overall level.`,
    });
  }
  surgicalRestraintScore = Math.max(25, Math.min(100, surgicalRestraintScore));

  const overallScore = Math.round(
    feedbackScore * 0.34 +
      clarityScore * 0.30 +
      dynamicsScore * 0.18 +
      surgicalRestraintScore * 0.18
  );

  return {
    overallScore,
    feedbackScore,
    clarityScore,
    dynamicsScore,
    surgicalRestraintScore,
    findings: findings.slice(0, 5),
  };
}

export function formatIsoFreq(hz: number): string {
  if (hz >= 1000) {
    return `${+(hz / 1000).toFixed(hz % 1000 === 0 ? 0 : 2)}k`;
  }
  return `${hz}`;
}
