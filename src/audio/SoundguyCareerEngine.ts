import {
  BusState,
  ChannelState,
  FeedbackTelemetry,
  GigPhase,
  OscillatorState,
  StageCommsMessage,
  StageCurveballType,
  StageNoiseConfig,
} from '../types';

export interface SoundguyTelemetry {
  splDba: number;
  bandHappyPct: number;
  crowdHappyPct: number;
  liveComms: StageCommsMessage;
}

export function evaluateSoundguyLiveShift(params: {
  gigPhase: GigPhase;
  curveball: StageCurveballType;
  isPlaying: boolean;
  oscillator: OscillatorState;
  masterLeftDb: number;
  masterRightDb: number;
  channels: ChannelState[];
  wedgeBus: BusState;
  mainBus: BusState;
  feedback: FeedbackTelemetry;
  noise: StageNoiseConfig;
}): SoundguyTelemetry {
  const peakMasterDb = Math.max(params.masterLeftDb, params.masterRightDb);

  // Calibrate realistic FOH SPL dBA: -60 dBFS -> ~64 dBA room ambient; 0 dBFS -> ~105 dBA loud concert PA
  const baseAmbient = 62 + params.noise.crowdLevel * 14 + params.noise.hvacLevel * 6;
  const paSpl =
    !params.mainBus.muted && (params.isPlaying || params.oscillator.mode !== 'off')
      ? Math.max(0, (peakMasterDb + 46) * 0.96)
      : 0;
  const splDba = +Math.min(112, Math.max(baseAmbient, baseAmbient + paSpl * 0.72)).toFixed(1);

  const lead = params.channels.find((c) => c.id === 'ch6') ?? params.channels[0];
  const gtr = params.channels.find((c) => c.id === 'ch5');

  // Band Monitor Happiness (Singer wants >= 65% wedge send without feedback!)
  let bandHappy = 85;
  if (params.feedback.activeState === 'howling') {
    bandHappy = 15;
  } else if (params.feedback.activeState === 'ringing') {
    bandHappy = 48;
  } else if (lead) {
    if (params.wedgeBus.muted || params.wedgeBus.faderDb < -20 || lead.wedgeSend < 0.42) {
      bandHappy = 42;
    } else if (lead.wedgeSend >= 0.65) {
      bandHappy = 96;
    } else {
      bandHappy = 78;
    }
  }

  // Crowd & Promoter Happiness
  let crowdHappy = 84;
  if (params.feedback.activeState === 'howling') {
    crowdHappy = 12;
  } else if (!params.isPlaying && params.gigPhase === '4-showtime') {
    crowdHappy = 45;
  } else {
    if (splDba > 102.5) crowdHappy -= 28; // Too loud for venue ordinance!
    else if (splDba < 78 && params.isPlaying) crowdHappy -= 22; // Too quiet in back!
    else if (splDba >= 89 && splDba <= 99.5) crowdHappy += 10; // Concert FOH sweet spot!

    if (lead && (lead.muted || lead.faderDb < -18)) crowdHappy -= 30;
    if (gtr && lead && !gtr.muted && gtr.faderDb > lead.faderDb + 4) crowdHappy -= 16;
  }
  crowdHappy = Math.max(10, Math.min(100, crowdHappy));

  // Priority Reactive Walkie-Talkie / Stage Talkback Message
  let liveComms: StageCommsMessage = {
    id: 'steady',
    sender: 'Stage Tech',
    mood: 'happy',
    text: 'FOH pocket sounds dialed! Vocals sitting clean above the band and monitors are rock steady.',
  };

  if (params.feedback.activeState === 'howling') {
    liveComms = {
      id: 'howl',
      sender: 'Lead Singer',
      mood: 'urgent',
      text: `OUCH!! Monitor/PA is howling! Pull down the ringing frequency on 31-Band GEQ (or hit SPACE Panic Mute)!`,
    };
  } else if (params.curveball === 'mic-cupped') {
    const tamedHonk = lead?.peq.some(
      (b) => b.enabled && b.gainDb <= -2.5 && b.freq >= 700 && b.freq <= 1350
    );
    liveComms = tamedHonk
      ? {
          id: 'cup-fixed',
          sender: 'Stage Tech',
          mood: 'happy',
          text: 'Nice save! Singer cupped the mic grille, and your ~950 Hz midrange cut + wedge control saved the mix!',
        }
      : {
          id: 'cup-warn',
          sender: 'Stage Tech',
          mood: 'warn',
          text: 'CURVEBALL: Lead Singer is cupping the mic grille! Expect +8 dB 950 Hz nasal honk & omni wedge ring—cut ~950 Hz on CH6 EQ!',
        };
  } else if (params.curveball === 'guitar-amp-creep') {
    liveComms = {
      id: 'amp-creep',
      sender: 'Lead Singer',
      mood: 'warn',
      text: 'CURVEBALL: Guitarist secretly cranked his stage amp (+5 dB)! Tuck CH5 Elec Gtr back or carve 400 Hz so my vocals cut through!',
    };
  } else if (params.curveball === 'di-ground-buzz') {
    liveComms = {
      id: 'buzz',
      sender: 'Guitarist',
      mood: 'warn',
      text: 'CURVEBALL: 60 Hz ground-loop hum started buzzing on stage! Engage LC (HPF) on vocal mics or click [Clear Curveball / Ground Lift].',
    };
  } else if (params.curveball === 'singer-front-pa') {
    liveComms = {
      id: 'front-pa',
      sender: 'Stage Tech',
      mood: 'urgent',
      text: 'CURVEBALL: Singer walked downstage right in front of the Main PA hang! Watch out for 1 kHz PA spill—notch 1 kHz on Main GEQ!',
    };
  } else if (params.gigPhase === '1-system-tune') {
    liveComms =
      params.oscillator.mode === 'pink-main'
        ? {
            id: 'pink-on',
            sender: 'Venue Manager',
            mood: 'info',
            text: 'Pink Noise flowing through Main PA! Open [MAIN PA 31-GEQ], listen to room boominess, and smooth peaks before band check.',
          }
        : {
            id: 'tune-prompt',
            sender: 'Venue Manager',
            mood: 'info',
            text: 'SHIFT STEP 1 (PA Tune): Click [OSC: PINK -> MAIN] on the right to hear this room with Pink Noise, then switch to Step 2!',
          };
  } else if (params.gigPhase === '2-line-check') {
    liveComms = {
      id: 'line-check',
      sender: 'Stage Tech',
      mood: 'info',
      text: 'SHIFT STEP 2 (Line Check): Press PLAY, SOLO each channel to check input GAIN trims, and turn on LC (Low-Cut) on CH6–CH8 mics.',
    };
  } else if (params.gigPhase === '3-monitor-check') {
    if (lead && lead.wedgeSend < 0.72) {
      liveComms = {
        id: 'more-me',
        sender: 'Lead Singer',
        mood: 'warn',
        text: `"Yo Soundguy! Can I get MORE OF MYSELF in my floor wedge? Push CH 06 WEDGE send to ~75% without making it ring!"`,
      };
    } else {
      liveComms = {
        id: 'mon-good',
        sender: 'Lead Singer',
        mood: 'happy',
        text: `"Perfect! My floor monitor is loud, clear, and zero feedback ring! Ready for Step 4: SHOWTIME!"`,
      };
    }
  } else if (splDba > 102.5 && params.isPlaying) {
    liveComms = {
      id: 'too-loud',
      sender: 'Venue Manager',
      mood: 'urgent',
      text: `SPL is ${splDba} dBA—over our 102 dBA venue ordinance limit! Pull Main L/R fader back 2–3 dB before we get fined!`,
    };
  } else if (params.feedback.activeState === 'ringing') {
    liveComms = {
      id: 'ring',
      sender: 'Stage Tech',
      mood: 'warn',
      text: 'Heads up—hearing metallic pre-feedback ring on the vocal mic. Find that pitch on the 31-Band GEQ before it takes off!',
    };
  }

  return {
    splDba,
    bandHappyPct: bandHappy,
    crowdHappyPct: crowdHappy,
    liveComms,
  };
}
