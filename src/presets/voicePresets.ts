import { DrillScenario } from '../types';

export const DRILL_SCENARIOS: DrillScenario[] = [
  {
    id: 'ring-out-wedge',
    title: 'Drill 1: Ring Out the Singer Stage Wedge',
    difficulty: 'Beginner',
    songSessionId: 'real-soul-rock',
    roomPresetId: 'jazz-club',
    blindEarMode: true,
    objective:
      'CH 6 Lead Singer wants loud floor wedge during the live rock song, pushing the monitor into metallic ring & feedback! Switch to [WEDGE 31-GEQ], identify the howling pitch BY EAR, and notch it out cleanly.',
    coachTips: [
      'Open the [WEDGE 31-GEQ] tab on the upper WING touchscreen.',
      'Listen carefully to the howling tone—pull down ONLY the 1–2 offending ISO bands until Gain-Before-Feedback > +6 dB.',
      'Double-click any GEQ fader you moved by mistake to snap it back to 0.0 dB!',
    ],
    setupOverrides: {
      crowdPercent: 20,
      wedgeSendLead: 0.96,
      trimLead: 32,
      hiddenResonances: [
        { freq: 2500, gainDb: 8.5 },
        { freq: 630, gainDb: 6.0 },
      ],
    },
  },
  {
    id: 'boomy-keynote',
    title: 'Drill 2: Clean Up Spoken Word in a Boomy Gym',
    difficulty: 'Intermediate',
    songSessionId: 'keynote-panel',
    roomPresetId: 'concrete-gym',
    blindEarMode: true,
    objective:
      'A live spoken-word reader (CH 6) is echoing inside a reverberant concrete gymnasium with AC rumble. Engage HPF and carve out low-mid room mud by ear so every word is crystal clear at FOH.',
    coachTips: [
      'Select CH 6 (READER) and raise HPF Low-Cut up to ~100–130 Hz to kill HVAC rumble.',
      'Sweep LMF on the 4-band Parametric EQ around 160–240 Hz and cut 4–6 dB of concrete boom.',
      'Keep FX Reverb send low in reverberant gyms!',
    ],
    setupOverrides: {
      crowdPercent: 25,
      hvacLevel: 0.5,
      wedgeSendLead: 0.42,
      trimLead: 29,
      hiddenResonances: [{ freq: 185, gainDb: 7.5 }],
    },
  },
  {
    id: 'full-band-foh',
    title: 'Drill 3: Mix Full Live Band + Real Lead Vocal',
    difficulty: 'Pro FOH',
    songSessionId: 'real-soul-rock',
    roomPresetId: 'l-shape-pub',
    blindEarMode: true,
    objective:
      'Mix the full 8-channel Soul-Rock Band in an asymmetric L-shaped pub! Carve space in Stage Guitar & Keys so CH 6 Lead Vocal sits upfront, set vocal compression, and keep the stage wedge feedback-free.',
    coachTips: [
      'Select CH 6 (LEAD VOX): set Compressor ~3.5:1 ratio and -18 dB threshold so vocal phrases stay upfront.',
      'Select CH 5 (ELEC GTR): dip ~350–500 Hz slightly so the guitar does not mask the singer.',
      'Switch the right panel to 2D Map and walk from FOH Booth to Front Row & Off-Axis to check coverage!',
    ],
    setupOverrides: {
      crowdPercent: 60,
      hvacLevel: 0.2,
      wedgeSendLead: 0.82,
      trimLead: 30,
      hiddenResonances: [
        { freq: 1600, gainDb: 7.0 },
        { freq: 315, gainDb: 5.5 },
      ],
    },
  },
];
