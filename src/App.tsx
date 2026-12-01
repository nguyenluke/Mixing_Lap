import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  ClipboardPaste,
  FolderOpen,
  Download,
  Upload,
  Sliders,
  VolumeX,
} from 'lucide-react';
import { audioEngine } from './audio/AudioContextManager';
import { midiManager } from './audio/MidiControllerManager';
import { evaluateLiveMix } from './audio/MixCoachEvaluator';
import { RoomAcousticMetrics } from './audio/RoomAcousticsEngine';
import { evaluateSoundguyLiveShift } from './audio/SoundguyCareerEngine';
import { ConsoleStrip, MasterBusStrip } from './components/ConsoleStrip';
import { DAWTransportBar } from './components/DAWTransportBar';
import { FOHViewport } from './components/FOHViewport';
import { FromScratchGuideBar } from './components/FromScratchGuideBar';
import { GoldenEarsTrainer } from './components/GoldenEarsTrainer';
import { GraphicEQ31Panel } from './components/GraphicEQ31Panel';
import { MixCoachDrawer } from './components/MixCoachDrawer';
import { RoomBuilderModal } from './components/RoomBuilderModal';
import { SmaartAnalyzerPlugin } from './components/SmaartAnalyzerPlugin';
import { SoundguySimBar } from './components/SoundguySimBar';
import {
  WavesCLA76Plugin,
  WavesF6EQPlugin,
  WavesPreampPlugin,
  WavesRDeEsserPlugin,
} from './components/WavesChannelPlugins';
import { WavesFXRackPlugin } from './components/WavesFXRackPlugin';
import { WavesSSLBusPlugin } from './components/WavesSSLBusPlugin';
import { ROOM_PRESETS } from './presets/roomPresets';
import { DEFAULT_PEQ_BANDS, SONG_SESSIONS } from './presets/songSessions';
import {
  BusState,
  ChannelState,
  DrillScenario,
  FeedbackTelemetry,
  GigPhase,
  HDelayConfig,
  HVerbConfig,
  ISO_31_FREQS,
  OscillatorState,
  RoomConfig,
  SSLBusCompConfig,
  SendsOnFadersMode,
  SongSession,
  StageCurveballType,
  StageLayout,
  StageNoiseConfig,
  StartMixPresetMode,
  SubAlignConfig,
  SubgroupId,
  SubgroupState,
  TransportTelemetry,
  WavesPluginSlot,
} from './types';

const DEFAULT_SSL = (): SSLBusCompConfig => ({
  enabled: false,
  thresholdDb: -14,
  ratio: 4,
  attackMs: 10,
  releaseMs: 300,
  makeupDb: 0,
});

const createDefaultSubgroups = (): SubgroupState[] => [
  { id: 'drums', name: 'Drums Subgroup', shortTag: 'DRUMS GRP', color: 'red', faderDb: 0, muted: false, sslComp: DEFAULT_SSL() },
  { id: 'band', name: 'Band Subgroup', shortTag: 'BAND GRP', color: 'green', faderDb: 0, muted: false, sslComp: DEFAULT_SSL() },
  { id: 'vocals', name: 'Vocals Subgroup', shortTag: 'VOX GRP', color: 'cyan', faderDb: 0, muted: false, sslComp: DEFAULT_SSL() },
];

function buildChannelsForMode(
  session: SongSession,
  mode: StartMixPresetMode
): ChannelState[] {
  return session.tracks.map((t, idx) => {
    const baseCommon = {
      id: t.channelId,
      index: idx + 1,
      name: t.name,
      shortTag: t.shortTag,
      color: t.color,
      subgroup: t.subgroup,
      isVocalMic: t.isVocalMic,
      voiceProfileId: 'song-stem',
      micPolar: 'cardioid' as const,
      pad20Db: false,
      phaseInvert: false,
      lpfEnabled: false,
      lpfFreq: 18000,
      gateRangeDb: -24,
      gateAttackMs: 0.5,
      gateHoldMs: 45,
      gateReleaseMs: 140,
      soloEqBandIdx: null,
      deEsserListen: false,
      muted: !!t.defaultMuted,
      soloPFL: false,
      issueHint: t.issueHint,
    };

    if (mode === 'zero-scratch') {
      return {
        ...baseCommon,
        trimDb: 0,
        analogDrive: 0,
        hpfEnabled: false,
        hpfFreq: 80,
        gateEnabled: false,
        gateThresholdDb: -55,
        eqEnabled: false,
        peq: DEFAULT_PEQ_BANDS(),
        compEnabled: false,
        compThresholdDb: -18,
        compRatio: 4,
        compAttackMs: 8,
        compReleaseMs: 120,
        compMakeupDb: 0,
        deEsserEnabled: false,
        deEsserFreqHz: 6200,
        deEsserThresholdDb: -22,
        wedgeSend: 0,
        fxSend: 0,
        delaySend: 0,
        faderDb: -60,
        pan: 0,
      };
    }

    if (mode === 'raw-faders-up') {
      return {
        ...baseCommon,
        trimDb: 22,
        analogDrive: 0,
        hpfEnabled: false,
        hpfFreq: 80,
        gateEnabled: false,
        gateThresholdDb: -55,
        eqEnabled: false,
        peq: DEFAULT_PEQ_BANDS(),
        compEnabled: false,
        compThresholdDb: -18,
        compRatio: 4,
        compAttackMs: 8,
        compReleaseMs: 120,
        compMakeupDb: 0,
        deEsserEnabled: false,
        deEsserFreqHz: 6200,
        deEsserThresholdDb: -22,
        wedgeSend: 0,
        fxSend: 0,
        delaySend: 0,
        faderDb: t.defaultMuted ? -60 : -4,
        pan: 0,
      };
    }

    const refPeq = DEFAULT_PEQ_BANDS();
    if (t.issueHint) {
      refPeq[1].freq = t.issueHint.freq;
      refPeq[1].gainDb = -3.5;
      refPeq[1].q = 2.2;
      refPeq[1].dynRangeDb = -2.5;
    }
    return {
      ...baseCommon,
      trimDb: t.defaultTrimDb,
      analogDrive: 0.15,
      hpfEnabled: t.defaultHpfEnabled,
      hpfFreq: t.defaultHpfFreq,
      gateEnabled: t.channelId === 'ch1' || t.channelId === 'ch2',
      gateThresholdDb: -46,
      eqEnabled: true,
      peq: refPeq,
      compEnabled: t.isVocalMic || t.channelId === 'ch1' || t.channelId === 'ch3',
      compThresholdDb: t.isVocalMic ? -20 : -18,
      compRatio: 4,
      compAttackMs: t.isVocalMic ? 5 : 14,
      compReleaseMs: 100,
      compMakeupDb: t.isVocalMic ? 3.5 : 2.0,
      deEsserEnabled: t.channelId === 'ch6',
      deEsserFreqHz: 6300,
      deEsserThresholdDb: -24,
      wedgeSend: t.defaultWedgeSend,
      fxSend: t.defaultFxSend,
      delaySend: t.channelId === 'ch6' ? 0.18 : 0,
      faderDb: t.defaultFaderDb,
      pan: t.defaultPan,
    };
  });
}

const createZeroBus = (faderDb = 0): BusState => ({
  geq31: ISO_31_FREQS.map(() => 0),
  faderDb,
  muted: false,
  sslComp: DEFAULT_SSL(),
});

const SUPERRACK_TABS: { id: WavesPluginSlot; label: string }[] = [
  { id: 'preamp', label: '1. W-73 PRE' },
  { id: 'f6-eq', label: '2. F6 DYN-EQ' },
  { id: 'cla76-comp', label: '3. CLA-76/GATE' },
  { id: 'r-deesser', label: '4. R-DEESSER' },
  { id: 'ssl-bus', label: '5. SSL G-BUS' },
  { id: 'h-fx', label: '6. H-VERB/DLY' },
  { id: 'geq31', label: '7. GEQ-31' },
  { id: 'smaart-pa', label: '8. SMAART/SUB' },
  { id: 'golden-ears', label: '9. GOLDEN EARS' },
  { id: 'coach', label: '10. COACH' },
];

const SHOWFILE_LOCAL_KEY = 'winglive_saved_scenes_v2';

export const App: React.FC = () => {
  const [session, setSession] = useState<SongSession>(SONG_SESSIONS[0]);
  const [presetMode, setPresetMode] = useState<StartMixPresetMode>('zero-scratch');
  const [room, setRoom] = useState<RoomConfig>(ROOM_PRESETS[0]);
  const [layout, setLayout] = useState<StageLayout>({
    listenerPos: { x: 0.5, y: 0.72, label: 'FOH Booth' },
    paLeft: { x: 0.28, y: 0.18 },
    paRight: { x: 0.72, y: 0.18 },
    wedgePos: { x: 0.5, y: 0.22 },
    micPositions: {
      ch6: { x: 0.5, y: 0.15 },
      ch7: { x: 0.62, y: 0.15 },
    },
    viewMode: 'foh-3d',
    binauralHRTF: false,
  });

  const [noise, setNoise] = useState<StageNoiseConfig>({
    hvacLevel: 0.12,
    hum60Hz: 0.0,
    crowdLevel: 0.1,
    stageBleedAmount: 0.35,
    plosivesEnabled: true,
  });

  const [channels, setChannels] = useState<ChannelState[]>(() =>
    buildChannelsForMode(SONG_SESSIONS[0], 'zero-scratch')
  );
  const [subgroups, setSubgroups] = useState<SubgroupState[]>(createDefaultSubgroups);
  const [subAlign, setSubAlign] = useState<SubAlignConfig>({
    subEnabled: true,
    subLevelDb: 0,
    crossoverHz: 85,
    mainDelayMs: 8.5,
    subPolarityInvert: false,
  });

  const [hVerb, setHVerb] = useState<HVerbConfig>({
    enabled: false,
    presetName: 'Plate',
    preDelayMs: 24,
    decaySec: 1.8,
    lowCutHz: 150,
    hiDampHz: 7800,
    erMixPct: 35,
    returnDb: -2.0,
    muted: false,
  });

  const [hDelay, setHDelay] = useState<HDelayConfig>({
    enabled: false,
    timeMs: 280,
    syncMode: '1/8',
    feedbackPct: 28,
    hiPassHz: 220,
    loPassHz: 3800,
    pingPong: true,
    loFiAnalog: 0,
    returnDb: -4.0,
    muted: false,
  });

  const [wedgeBus, setWedgeBus] = useState<BusState>(() => createZeroBus(0));
  const [mainBus, setMainBus] = useState<BusState>(() => createZeroBus(0));

  // Pro Console Modes: Sends on Faders, Global FX Mute, SSL Target, Channel Clipboard, MIDI
  const [sendsOnFaders, setSendsOnFaders] = useState<SendsOnFadersMode>('off');
  const [fxMasterMuted, setFxMasterMuted] = useState<boolean>(false);
  const [sslTargetBus, setSslTargetBus] = useState<SubgroupId | 'main'>('main');
  const [copiedChannel, setCopiedChannel] = useState<ChannelState | null>(null);
  const [midiStatus, setMidiStatus] = useState<string>('MIDI OFF');

  const [selectedChannelId, setSelectedChannelId] = useState<string>('ch6');
  const [activePlugin, setActivePlugin] = useState<WavesPluginSlot>('preamp');
  const [activeGEQBus, setActiveGEQBus] = useState<'wedge' | 'main'>('wedge');

  const [blindEarMode, setBlindEarMode] = useState(false);
  const [panicMuted, setPanicMuted] = useState(false);
  const [bypassAB, setBypassAB] = useState(false);
  const [activeDrill, setActiveDrill] = useState<DrillScenario | null>(null);

  const [gigPhase, setGigPhase] = useState<GigPhase>('free-mix');
  const [curveball, setCurveball] = useState<StageCurveballType>('none');
  const [oscillator, setOscillator] = useState<OscillatorState>({
    mode: 'off',
    freqHz: 1000,
    levelDb: -20,
  });

  type ScenePayload = {
    channels: ChannelState[];
    subgroups: SubgroupState[];
    wedgeBus: BusState;
    mainBus: BusState;
    hVerb: HVerbConfig;
    hDelay: HDelayConfig;
    subAlign: SubAlignConfig;
  };
  const [scene1, setScene1] = useState<ScenePayload | null>(null);
  const [scene2, setScene2] = useState<ScenePayload | null>(null);

  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [roomModalTab, setRoomModalTab] = useState<'presets' | 'custom' | 'scan'>('presets');

  const batchStemInputRef = useRef<HTMLInputElement | null>(null);
  const showfileInputRef = useRef<HTMLInputElement | null>(null);
  const sessionLoadedRef = useRef<string>('');

  const [metrics, setMetrics] = useState<RoomAcousticMetrics | null>(null);
  const [feedback, setFeedback] = useState<FeedbackTelemetry>({
    activeState: 'stable',
    worstFreqHz: 2500,
    loopGainDb: -20,
    gainBeforeFeedbackDb: 20,
    activeModes: [],
  });

  const [meterSnapshot, setMeterSnapshot] = useState<{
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
  }>({
    channels: {},
    subgroups: {
      drums: { levelDb: -60, sslGrDb: 0 },
      band: { levelDb: -60, sslGrDb: 0 },
      vocals: { levelDb: -60, sslGrDb: 0 },
    },
    mainSslGrDb: 0,
    fxVerbDb: -60,
    fxDelayDb: -60,
    masterLeftDb: -60,
    masterRightDb: -60,
    rtaSpectrum: new Float32Array(512).fill(-100),
    smaartRefSpectrum: new Float32Array(512).fill(-100),
    sampleRate: 48000,
    transport: {
      isPlaying: false,
      currentTimeSec: 0,
      durationSec: 30,
      loopEnabled: true,
      isLoadingStems: false,
      waveformPeaks: new Array(160).fill(0.2),
    },
  });

  // Load persisted Console Scenes from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(SHOWFILE_LOCAL_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.scene1) setScene1(parsed.scene1);
        if (parsed.scene2) setScene2(parsed.scene2);
      }
    } catch {}
  }, []);

  // Persist Console Scenes whenever updated
  useEffect(() => {
    try {
      localStorage.setItem(SHOWFILE_LOCAL_KEY, JSON.stringify({ scene1, scene2 }));
    } catch {}
  }, [scene1, scene2]);

  // Sync React state -> Web Audio DSP Engine
  useEffect(() => {
    const res = audioEngine.syncEngineState({
      room,
      layout,
      noise,
      channels,
      subgroups,
      subAlign,
      fxMasterMuted,
      hVerb,
      hDelay,
      songBpm: session.bpm,
      wedgeBus,
      mainBus,
      panicMuted,
      bypassAB,
      oscillator,
      extraDrillResonances: activeDrill?.setupOverrides.hiddenResonances,
    });
    setMetrics(res.metrics);
    setFeedback(res.feedback);
  }, [
    room,
    layout,
    noise,
    channels,
    subgroups,
    subAlign,
    fxMasterMuted,
    hVerb,
    hDelay,
    session.bpm,
    wedgeBus,
    mainBus,
    panicMuted,
    bypassAB,
    oscillator,
    activeDrill,
    meterSnapshot.transport.isPlaying,
  ]);

  useEffect(() => {
    audioEngine
      .loadSongSession(session, channels)
      .then(() => {
        sessionLoadedRef.current = session.id;
        setMeterSnapshot(audioEngine.sampleMeters());
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const activeAudio =
      meterSnapshot.transport.isPlaying ||
      oscillator.mode !== 'off' ||
      channels.some((c) => c.voiceProfileId === 'live-user-mic');
    const intervalMs = activeAudio ? 62 : 250;
    const id = window.setInterval(() => {
      setMeterSnapshot(audioEngine.sampleMeters());
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [meterSnapshot.transport.isPlaying, oscillator.mode, channels]);

  // Keyboard Shortcuts: SPACE = Panic Mute, B = With/No Change, M = FX Mute!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setPanicMuted((m) => !m);
      } else if (e.code === 'KeyB') {
        e.preventDefault();
        setBypassAB((b) => !b);
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        setFxMasterMuted((f) => !f);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleConnectMidi = async () => {
    const ok = await midiManager.connect(
      (mapping, norm) => {
        const db = +(norm * 70 - 60).toFixed(1);
        if (mapping.targetType === 'ch-fader') {
          setChannels((prev) =>
            prev.map((c) => (c.id === mapping.targetId ? { ...c, faderDb: db } : c))
          );
        } else if (mapping.targetType === 'main-fader') {
          setMainBus((b) => ({ ...b, faderDb: db }));
        }
      },
      () => {
        const learn = midiManager.getLearnTarget();
        const devs = midiManager.getDeviceNames();
        if (learn) {
          setMidiStatus(`MOVE MIDI FADER → ${learn.label}`);
        } else if (devs.length > 0) {
          setMidiStatus(`MIDI: ${devs[0].slice(0, 14)}`);
        } else {
          setMidiStatus('MIDI READY (0 DEV)');
        }
      }
    );
    if (!ok) {
      setMidiStatus('NO WEB MIDI');
    } else {
      // Arm MIDI Learn on currently selected channel fader!
      const sel = channels.find((c) => c.id === selectedChannelId);
      if (sel) {
        midiManager.armLearn({
          targetType: 'ch-fader',
          targetId: sel.id,
          label: `${sel.shortTag} Fader`,
        });
      }
    }
  };

  // Smart Batch Multitrack Stem Auto-Patcher (e.g. Cambridge-MT folder drop!)
  const handleBatchStemImport = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const usedChannelIds = new Set<string>();
    const assignments: { channelId: string; file: File }[] = [];

    const rules: { chId: string; rx: RegExp }[] = [
      { chId: 'ch1', rx: /kick|bd|sub/i },
      { chId: 'ch2', rx: /snare|drum|oh|overhead|hat|kit/i },
      { chId: 'ch3', rx: /bass/i },
      { chId: 'ch4', rx: /key|piano|rhodes|synth|organ|pad/i },
      { chId: 'ch5', rx: /gtr|guitar|acou|elec/i },
      { chId: 'ch6', rx: /lead|main.*vox|vocal/i },
      { chId: 'ch7', rx: /bgv|back|harm|choir|double/i },
      { chId: 'ch8', rx: /talk|mc|room|amb|other/i },
    ];

    const unassigned: File[] = [];
    for (const f of files.slice(0, 8)) {
      const hit = rules.find((r) => !usedChannelIds.has(r.chId) && r.rx.test(f.name));
      if (hit) {
        usedChannelIds.add(hit.chId);
        assignments.push({ channelId: hit.chId, file: f });
      } else {
        unassigned.push(f);
      }
    }

    for (const f of unassigned) {
      const free = channels.find((c) => !usedChannelIds.has(c.id));
      if (!free) break;
      usedChannelIds.add(free.id);
      assignments.push({ channelId: free.id, file: f });
    }

    const nextChannels = channels.map((c) => {
      const assigned = assignments.find((a) => a.channelId === c.id);
      if (assigned) {
        return {
          ...c,
          voiceProfileId: 'custom-file',
          customFileName: assigned.file.name,
          muted: false,
        };
      }
      return { ...c, muted: true };
    });

    setChannels(nextChannels);
    await audioEngine.batchLoadMultitrackFiles(assignments, nextChannels);
  };

  // Export & Import JSON Console Showfile
  const handleExportShowfile = () => {
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      room,
      layout,
      channels,
      subgroups,
      wedgeBus,
      mainBus,
      hVerb,
      hDelay,
      subAlign,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `winglive-showfile-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportShowfile = async (file: File) => {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (data.room) setRoom(data.room);
      if (data.layout) setLayout(data.layout);
      if (data.channels) setChannels(data.channels);
      if (data.subgroups) setSubgroups(data.subgroups);
      if (data.wedgeBus) setWedgeBus(data.wedgeBus);
      if (data.mainBus) setMainBus(data.mainBus);
      if (data.hVerb) setHVerb(data.hVerb);
      if (data.hDelay) setHDelay(data.hDelay);
      if (data.subAlign) setSubAlign(data.subAlign);
    } catch {}
  };

  const applyPresetMode = (mode: StartMixPresetMode, targetSession = session) => {
    setPresetMode(mode);
    const nextChannels = buildChannelsForMode(targetSession, mode);
    setChannels(nextChannels);
    setSubgroups(createDefaultSubgroups());
    setWedgeBus(createZeroBus(0));
    setMainBus(createZeroBus(0));
    setHVerb((v) => ({ ...v, enabled: mode === 'pro-reference', muted: false }));
    setHDelay((d) => ({ ...d, enabled: mode === 'pro-reference', muted: false }));
    setActivePlugin(mode === 'zero-scratch' ? 'preamp' : 'f6-eq');
    return nextChannels;
  };

  const handleSelectSession = async (nextSession: SongSession) => {
    setSession(nextSession);
    const nextChannels = applyPresetMode(presetMode, nextSession);
    setSelectedChannelId('ch6');
    await audioEngine.loadSongSession(nextSession, nextChannels);
    sessionLoadedRef.current = nextSession.id;
  };

  const handlePlayPause = async () => {
    if (meterSnapshot.transport.isPlaying) {
      audioEngine.pause();
    } else {
      setPanicMuted(false);
      if (sessionLoadedRef.current !== session.id) {
        await audioEngine.loadSongSession(session, channels);
        sessionLoadedRef.current = session.id;
      }
      await audioEngine.play(channels);
    }
    setMeterSnapshot(audioEngine.sampleMeters());
  };

  const handleStopZero = () => {
    audioEngine.stopToZero();
    setMeterSnapshot(audioEngine.sampleMeters());
  };

  const handleStartDrill = async (drill: DrillScenario | null) => {
    setActiveDrill(drill);
    if (!drill) return;

    const targetSession =
      SONG_SESSIONS.find((s) => s.id === drill.songSessionId) ?? SONG_SESSIONS[0];
    const targetRoom =
      ROOM_PRESETS.find((r) => r.id === drill.roomPresetId) ?? ROOM_PRESETS[0];

    setSession(targetSession);
    setRoom({
      ...targetRoom,
      crowdPercent: drill.setupOverrides.crowdPercent ?? targetRoom.crowdPercent,
    });
    setBlindEarMode(drill.blindEarMode);
    setWedgeBus(createZeroBus(0));
    setMainBus(createZeroBus(0));

    if (drill.setupOverrides.hvacLevel !== undefined) {
      setNoise((n) => ({ ...n, hvacLevel: drill.setupOverrides.hvacLevel! }));
    }

    const drillChannels = buildChannelsForMode(targetSession, 'raw-faders-up').map((c) => {
      if (c.id === 'ch6') {
        return {
          ...c,
          faderDb: 0,
          wedgeSend: drill.setupOverrides.wedgeSendLead ?? 0.8,
          trimDb: drill.setupOverrides.trimLead ?? 29,
        };
      }
      return c;
    });

    setPresetMode('raw-faders-up');
    setChannels(drillChannels);
    setSelectedChannelId('ch6');
    setActivePlugin(drill.id === 'ring-out-wedge' ? 'geq31' : 'f6-eq');

    await audioEngine.loadSongSession(targetSession, drillChannels);
    sessionLoadedRef.current = targetSession.id;
    setPanicMuted(false);
    await audioEngine.play(drillChannels, 0);
  };

  const handleSetGigPhase = async (phase: GigPhase) => {
    setGigPhase(phase);
    if (phase === '1-system-tune') {
      audioEngine.pause();
      setRoom((r) => ({ ...r, crowdPercent: 10 }));
      setNoise((n) => ({ ...n, crowdLevel: 0.03 }));
      setOscillator((o) => ({ ...o, mode: 'pink-main', levelDb: -20 }));
      setActiveGEQBus('main');
      setActivePlugin('smaart-pa');
    } else if (phase === '2-line-check') {
      setOscillator((o) => ({ ...o, mode: 'off' }));
      setActivePlugin('preamp');
      if (!meterSnapshot.transport.isPlaying) {
        await audioEngine.play(channels);
      }
    } else if (phase === '3-monitor-check') {
      setOscillator((o) => ({ ...o, mode: 'off' }));
      setSendsOnFaders('wedge');
      setActiveGEQBus('wedge');
      setActivePlugin('geq31');
      if (!meterSnapshot.transport.isPlaying) {
        await audioEngine.play(channels);
      }
    } else if (phase === '4-showtime') {
      setOscillator((o) => ({ ...o, mode: 'off' }));
      setSendsOnFaders('off');
      setRoom((r) => ({ ...r, crowdPercent: 85 }));
      setNoise((n) => ({ ...n, crowdLevel: 0.34 }));
      if (!meterSnapshot.transport.isPlaying) {
        await audioEngine.play(channels);
      }
    } else {
      setOscillator((o) => ({ ...o, mode: 'off' }));
    }
  };

  const handleTriggerCurveball = () => {
    const pool: StageCurveballType[] = [
      'mic-cupped',
      'guitar-amp-creep',
      'di-ground-buzz',
      'singer-front-pa',
    ];
    const picked = pool[Math.floor(Math.random() * pool.length)];
    setCurveball(picked);

    if (picked === 'mic-cupped') {
      setChannels((prev) =>
        prev.map((c) => (c.id === 'ch6' ? { ...c, micCupped: true } : c))
      );
    } else if (picked === 'guitar-amp-creep') {
      setChannels((prev) =>
        prev.map((c) =>
          c.id === 'ch5' ? { ...c, faderDb: Math.min(8, c.faderDb + 5.5) } : c
        )
      );
    } else if (picked === 'di-ground-buzz') {
      setNoise((n) => ({ ...n, hum60Hz: 0.75 }));
    } else if (picked === 'singer-front-pa') {
      setLayout((l) => ({
        ...l,
        micPositions: { ...l.micPositions, ch6: { x: 0.5, y: 0.22 } },
      }));
    }
  };

  const handleClearCurveball = () => {
    if (curveball === 'mic-cupped') {
      setChannels((prev) =>
        prev.map((c) => (c.id === 'ch6' ? { ...c, micCupped: false } : c))
      );
    } else if (curveball === 'di-ground-buzz') {
      setNoise((n) => ({ ...n, hum60Hz: 0 }));
    } else if (curveball === 'singer-front-pa') {
      setLayout((l) => ({
        ...l,
        micPositions: { ...l.micPositions, ch6: { x: 0.5, y: 0.15 } },
      }));
    }
    setCurveball('none');
  };

  const handleSaveScene = (slot: 1 | 2) => {
    const snap: ScenePayload = {
      channels: JSON.parse(JSON.stringify(channels)),
      subgroups: JSON.parse(JSON.stringify(subgroups)),
      wedgeBus: JSON.parse(JSON.stringify(wedgeBus)),
      mainBus: JSON.parse(JSON.stringify(mainBus)),
      hVerb: { ...hVerb },
      hDelay: { ...hDelay },
      subAlign: { ...subAlign },
    };
    if (slot === 1) setScene1(snap);
    else setScene2(snap);
  };

  const handleLoadScene = (slot: 1 | 2) => {
    const snap = slot === 1 ? scene1 : scene2;
    if (!snap) return;
    setChannels(JSON.parse(JSON.stringify(snap.channels)));
    if (snap.subgroups) setSubgroups(JSON.parse(JSON.stringify(snap.subgroups)));
    setWedgeBus(JSON.parse(JSON.stringify(snap.wedgeBus)));
    setMainBus(JSON.parse(JSON.stringify(snap.mainBus)));
    setHVerb({ ...snap.hVerb });
    setHDelay({ ...snap.hDelay });
    if (snap.subAlign) setSubAlign({ ...snap.subAlign });
  };

  const handlePasteChannel = () => {
    if (!copiedChannel) return;
    setChannels((prev) =>
      prev.map((c) =>
        c.id === selectedChannelId
          ? {
              ...c,
              trimDb: copiedChannel.trimDb,
              pad20Db: copiedChannel.pad20Db,
              analogDrive: copiedChannel.analogDrive,
              hpfEnabled: copiedChannel.hpfEnabled,
              hpfFreq: copiedChannel.hpfFreq,
              lpfEnabled: copiedChannel.lpfEnabled,
              lpfFreq: copiedChannel.lpfFreq,
              gateEnabled: copiedChannel.gateEnabled,
              gateThresholdDb: copiedChannel.gateThresholdDb,
              gateRangeDb: copiedChannel.gateRangeDb,
              gateHoldMs: copiedChannel.gateHoldMs,
              eqEnabled: copiedChannel.eqEnabled,
              peq: JSON.parse(JSON.stringify(copiedChannel.peq)),
              compEnabled: copiedChannel.compEnabled,
              compThresholdDb: copiedChannel.compThresholdDb,
              compRatio: copiedChannel.compRatio,
              compAttackMs: copiedChannel.compAttackMs,
              compReleaseMs: copiedChannel.compReleaseMs,
              compMakeupDb: copiedChannel.compMakeupDb,
              deEsserEnabled: copiedChannel.deEsserEnabled,
              deEsserFreqHz: copiedChannel.deEsserFreqHz,
              deEsserThresholdDb: copiedChannel.deEsserThresholdDb,
            }
          : c
      )
    );
  };

  const soundguyTelemetry = useMemo(
    () =>
      evaluateSoundguyLiveShift({
        gigPhase,
        curveball,
        isPlaying: meterSnapshot.transport.isPlaying,
        oscillator,
        masterLeftDb: meterSnapshot.masterLeftDb,
        masterRightDb: meterSnapshot.masterRightDb,
        channels,
        wedgeBus,
        mainBus,
        feedback,
        noise,
      }),
    [
      gigPhase,
      curveball,
      meterSnapshot.transport.isPlaying,
      oscillator,
      meterSnapshot.masterLeftDb,
      meterSnapshot.masterRightDb,
      channels,
      wedgeBus,
      mainBus,
      feedback,
      noise,
    ]
  );

  const scoreReport = useMemo(
    () =>
      evaluateLiveMix({
        room,
        metrics,
        feedback,
        channels,
        wedgeBus,
        mainBus,
        noise,
      }),
    [room, metrics, feedback, channels, wedgeBus, mainBus, noise]
  );

  const selectedChannel =
    channels.find((c) => c.id === selectedChannelId) ?? channels[5] ?? channels[0];
  const selMeter = meterSnapshot.channels[selectedChannel.id] ?? {
    inputDb: -60,
    levelDb: -60,
    gainReductionDb: 0,
    deEssReductionDb: 0,
  };

  return (
    <div className="min-h-screen bg-[#0a0c10] text-zinc-100 flex flex-col justify-between overflow-x-hidden">
      {/* 1. DAW / WING TRANSPORT & WAVEFORM TIMELINE */}
      <DAWTransportBar
        session={session}
        transport={meterSnapshot.transport}
        blindEarMode={blindEarMode}
        bypassAB={bypassAB}
        panicMuted={panicMuted}
        onSelectSession={handleSelectSession}
        onPlayPause={handlePlayPause}
        onStopZero={handleStopZero}
        onSeek={(sec) => audioEngine.seekTo(sec, channels)}
        onToggleLoop={() =>
          audioEngine.setLoopEnabled(!meterSnapshot.transport.loopEnabled, channels)
        }
        onToggleBlindEar={() => setBlindEarMode((b) => !b)}
        onToggleBypassAB={() => setBypassAB((b) => !b)}
        onTogglePanicMute={() => setPanicMuted((m) => !m)}
      />

      {/* 2. FROM-SCRATCH DESK SETUP & SIGNAL-CHAIN GUIDE */}
      <FromScratchGuideBar
        presetMode={presetMode}
        channels={channels}
        selectedChannel={selectedChannel}
        hVerb={hVerb}
        hDelay={hDelay}
        activePlugin={activePlugin}
        onApplyPresetMode={(m) => applyPresetMode(m)}
        onSelectPlugin={setActivePlugin}
      />

      {/* 3. SOUNDGUY SHIFT PROGRESSION, TALKBACK COMMS, PINK NOISE, SCENES & SPL */}
      <SoundguySimBar
        gigPhase={gigPhase}
        curveball={curveball}
        oscillator={oscillator}
        telemetry={soundguyTelemetry}
        hasScene1={!!scene1}
        hasScene2={!!scene2}
        onSetGigPhase={handleSetGigPhase}
        onTriggerCurveball={handleTriggerCurveball}
        onClearCurveball={handleClearCurveball}
        onUpdateOscillator={(patch) => setOscillator((o) => ({ ...o, ...patch }))}
        onSaveScene={handleSaveScene}
        onLoadScene={handleLoadScene}
        onZeroDesk={() => applyPresetMode('zero-scratch')}
      />

      {/* 4. UPPER RACK BRIDGE: WAVES SUPERRACK + SMAART + GOLDEN EARS (7 COLS) | FOH VENUE (5 COLS) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-1.5 p-1.5 flex-1">
        <div className="xl:col-span-7 bg-[#12161f] border border-zinc-800 rounded p-2 flex flex-col justify-between gap-2">
          {/* Waves SuperRack 10-Slot Pro Chainer Bar */}
          <div className="flex flex-wrap items-center justify-between gap-1 pb-1.5 border-b border-zinc-800">
            <div className="flex flex-wrap items-center gap-1">
              {SUPERRACK_TABS.map((slot) => {
                const isSel = activePlugin === slot.id;
                const isEngaged =
                  (slot.id === 'preamp' &&
                    (selectedChannel.trimDb > 5 || selectedChannel.hpfEnabled)) ||
                  (slot.id === 'f6-eq' && selectedChannel.eqEnabled) ||
                  (slot.id === 'cla76-comp' &&
                    (selectedChannel.compEnabled || selectedChannel.gateEnabled)) ||
                  (slot.id === 'r-deesser' && selectedChannel.deEsserEnabled) ||
                  (slot.id === 'ssl-bus' &&
                    (Boolean(mainBus.sslComp?.enabled) ||
                      subgroups.some((s) => s.sslComp.enabled))) ||
                  (slot.id === 'h-fx' && (hVerb.enabled || hDelay.enabled));

                return (
                  <button
                    key={slot.id}
                    onClick={() => setActivePlugin(slot.id)}
                    className={`px-1.5 py-1 rounded-[2px] text-[9px] font-mono font-bold flex items-center gap-1 border transition ${
                      isSel
                        ? 'bg-sky-400 text-zinc-950 border-white shadow-sm'
                        : 'bg-[#090c12] text-zinc-300 border-zinc-800 hover:border-zinc-600'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isEngaged
                          ? isSel
                            ? 'bg-zinc-950'
                            : 'bg-emerald-400'
                          : 'bg-zinc-700'
                      }`}
                    />
                    <span>{slot.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Channel Copy/Paste + Per-Channel With Changes <-> No Change */}
            <div className="flex items-center gap-1">
              <button
                onClick={() => setCopiedChannel(JSON.parse(JSON.stringify(selectedChannel)))}
                className="px-1.5 py-1 rounded-[2px] bg-[#090c12] hover:bg-zinc-800 border border-zinc-700 text-[9px] font-mono text-zinc-300 flex items-center gap-1"
                title="Copy selected channel Preamp, Gate, F6 EQ, CLA-76 & De-Esser chain"
              >
                <Copy className="w-2.5 h-2.5" />
                <span>COPY</span>
              </button>
              <button
                disabled={!copiedChannel}
                onClick={handlePasteChannel}
                className="px-1.5 py-1 rounded-[2px] bg-[#090c12] hover:bg-zinc-800 disabled:opacity-40 border border-zinc-700 text-[9px] font-mono text-sky-300 flex items-center gap-1"
                title={copiedChannel ? `Paste ${copiedChannel.shortTag} settings onto ${selectedChannel.shortTag}` : 'Copy a channel first'}
              >
                <ClipboardPaste className="w-2.5 h-2.5" />
                <span>PASTE</span>
              </button>

              <button
                onClick={() =>
                  setChannels((prev) =>
                    prev.map((c) =>
                      c.id === selectedChannel.id
                        ? { ...c, channelBypass: !c.channelBypass }
                        : c
                    )
                  )
                }
                className={`px-2 py-1 rounded-[2px] text-[9px] font-mono font-black border transition ${
                  selectedChannel.channelBypass || bypassAB
                    ? 'bg-amber-400 text-zinc-950 border-amber-200'
                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                }`}
              >
                {selectedChannel.channelBypass || bypassAB
                  ? `${selectedChannel.shortTag}: NO CHANGE`
                  : `${selectedChannel.shortTag}: WITH CHANGES`}
              </button>
            </div>
          </div>

          {/* Active Pro Rack Window */}
          <div className="flex-1 min-h-[255px]">
            {activePlugin === 'preamp' && (
              <WavesPreampPlugin
                channel={selectedChannel}
                inputLevelDb={meterSnapshot.transport.isPlaying ? selMeter.inputDb : -60}
                blindEarMode={blindEarMode}
                onUpdate={(updater) =>
                  setChannels((prev) =>
                    prev.map((c) => (c.id === selectedChannel.id ? updater(c) : c))
                  )
                }
              />
            )}

            {activePlugin === 'f6-eq' && (
              <WavesF6EQPlugin
                channel={selectedChannel}
                blindEarMode={blindEarMode}
                rtaSpectrum={meterSnapshot.rtaSpectrum}
                sampleRate={meterSnapshot.sampleRate}
                feedback={feedback}
                onUpdate={(updater) =>
                  setChannels((prev) =>
                    prev.map((c) => (c.id === selectedChannel.id ? updater(c) : c))
                  )
                }
              />
            )}

            {activePlugin === 'cla76-comp' && (
              <WavesCLA76Plugin
                channel={selectedChannel}
                gainReductionDb={
                  meterSnapshot.transport.isPlaying ? selMeter.gainReductionDb : 0
                }
                onUpdate={(updater) =>
                  setChannels((prev) =>
                    prev.map((c) => (c.id === selectedChannel.id ? updater(c) : c))
                  )
                }
              />
            )}

            {activePlugin === 'r-deesser' && (
              <WavesRDeEsserPlugin
                channel={selectedChannel}
                deEssReductionDb={
                  meterSnapshot.transport.isPlaying ? selMeter.deEssReductionDb : 0
                }
                blindEarMode={blindEarMode}
                onUpdate={(updater) =>
                  setChannels((prev) =>
                    prev.map((c) => (c.id === selectedChannel.id ? updater(c) : c))
                  )
                }
              />
            )}

            {activePlugin === 'ssl-bus' && (
              <WavesSSLBusPlugin
                targetBus={sslTargetBus}
                onSelectTargetBus={setSslTargetBus}
                subgroups={subgroups}
                mainSsl={mainBus.sslComp ?? DEFAULT_SSL()}
                grDb={
                  sslTargetBus === 'main'
                    ? meterSnapshot.mainSslGrDb
                    : meterSnapshot.subgroups[sslTargetBus]?.sslGrDb ?? 0
                }
                onUpdateSsl={(target, patch) => {
                  if (target === 'main') {
                    setMainBus((b) => ({
                      ...b,
                      sslComp: { ...(b.sslComp ?? DEFAULT_SSL()), ...patch },
                    }));
                  } else {
                    setSubgroups((prev) =>
                      prev.map((sg) =>
                        sg.id === target
                          ? { ...sg, sslComp: { ...sg.sslComp, ...patch } }
                          : sg
                      )
                    );
                  }
                }}
              />
            )}

            {activePlugin === 'h-fx' && (
              <WavesFXRackPlugin
                selectedChannel={selectedChannel}
                songBpm={session.bpm}
                hVerb={hVerb}
                hDelay={hDelay}
                onUpdateChannel={(updater) =>
                  setChannels((prev) =>
                    prev.map((c) => (c.id === selectedChannel.id ? updater(c) : c))
                  )
                }
                onUpdateHVerb={(patch) => setHVerb((v) => ({ ...v, ...patch }))}
                onUpdateHDelay={(patch) => setHDelay((d) => ({ ...d, ...patch }))}
              />
            )}

            {activePlugin === 'geq31' && (
              <GraphicEQ31Panel
                activeBus={activeGEQBus}
                onSelectBus={setActiveGEQBus}
                wedgeBus={wedgeBus}
                mainBus={mainBus}
                blindEarMode={blindEarMode}
                feedback={feedback}
                onUpdateBusBand={(bus, idx, gainDb) => {
                  const setFn = bus === 'wedge' ? setWedgeBus : setMainBus;
                  setFn((prev) => ({
                    ...prev,
                    geq31: prev.geq31.map((v, i) => (i === idx ? gainDb : v)),
                  }));
                }}
                onFlattenBus={(bus) => {
                  const setFn = bus === 'wedge' ? setWedgeBus : setMainBus;
                  setFn((prev) => ({ ...prev, geq31: ISO_31_FREQS.map(() => 0) }));
                }}
              />
            )}

            {activePlugin === 'smaart-pa' && (
              <SmaartAnalyzerPlugin
                subAlign={subAlign}
                rtaMeasSpectrum={meterSnapshot.rtaSpectrum}
                smaartRefSpectrum={meterSnapshot.smaartRefSpectrum}
                sampleRate={meterSnapshot.sampleRate}
                blindEarMode={blindEarMode}
                onUpdateSubAlign={(patch) => setSubAlign((s) => ({ ...s, ...patch }))}
              />
            )}

            {activePlugin === 'golden-ears' && (
              <GoldenEarsTrainer
                isPlaying={meterSnapshot.transport.isPlaying}
                onEnsurePlay={handlePlayPause}
              />
            )}

            {activePlugin === 'coach' && (
              <MixCoachDrawer
                activeDrill={activeDrill}
                scoreReport={scoreReport}
                bypassAB={bypassAB}
                onToggleBypassAB={() => setBypassAB((b) => !b)}
                onStartDrill={handleStartDrill}
              />
            )}
          </div>
        </div>

        {/* Right: First-Person FOH Booth View & 2D Venue Acoustic Stage */}
        <div className="xl:col-span-5 min-h-[295px]">
          <FOHViewport
            room={room}
            layout={layout}
            metrics={metrics}
            feedback={feedback}
            noise={noise}
            channels={channels}
            isPlaying={meterSnapshot.transport.isPlaying}
            masterLevelDb={Math.max(meterSnapshot.masterLeftDb, meterSnapshot.masterRightDb)}
            blindEarMode={blindEarMode}
            onUpdateLayout={setLayout}
            onUpdateNoise={setNoise}
            onOpenRoomModal={(tab = 'presets') => {
              setRoomModalTab(tab);
              setRoomModalOpen(true);
            }}
          />
        </div>
      </div>

      {/* 5. PRO FOH CONSOLE MASTER UTILITY DECK (SENDS ON FADERS, FX MUTE, BATCH STEMS, MIDI LEARN & SHOWFILES) */}
      <div className="bg-[#131720] border-t border-zinc-800 px-2.5 py-1 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono select-none">
        {/* Sends on Faders ("Flip to Faders") Bank */}
        <div className="flex items-center gap-1">
          <span className="text-zinc-400 font-bold mr-1">SENDS ON FADERS:</span>
          {(
            [
              { id: 'off', lbl: 'MAIN MIX', activeCls: 'bg-zinc-200 text-zinc-950' },
              {
                id: 'wedge',
                lbl: 'FLIP: AUX1 WEDGE',
                activeCls: 'bg-amber-400 text-zinc-950 animate-pulse',
              },
              {
                id: 'hverb',
                lbl: 'FLIP: H-VERB',
                activeCls: 'bg-purple-400 text-zinc-950 animate-pulse',
              },
              {
                id: 'hdelay',
                lbl: 'FLIP: H-DELAY',
                activeCls: 'bg-teal-400 text-zinc-950 animate-pulse',
              },
            ] as const
          ).map((sof) => (
            <button
              key={sof.id}
              onClick={() =>
                setSendsOnFaders((cur) =>
                  cur === sof.id && sof.id !== 'off' ? 'off' : sof.id
                )
              }
              className={`px-2 py-0.5 rounded-[2px] font-black border transition ${
                sendsOnFaders === sof.id
                  ? `${sof.activeCls} border-white`
                  : 'bg-[#090c12] text-zinc-400 border-zinc-800 hover:text-zinc-200'
              }`}
            >
              {sof.lbl}
            </button>
          ))}

          {/* FX MUTE Group Footswitch (Between-Songs Talk Mute!) */}
          <button
            onClick={() => setFxMasterMuted((m) => !m)}
            className={`ml-2 px-2.5 py-0.5 rounded-[2px] font-black border flex items-center gap-1 transition ${
              fxMasterMuted
                ? 'bg-red-600 text-white border-red-300 shadow-[0_0_8px_rgba(239,68,68,0.5)]'
                : 'bg-[#090c12] text-purple-300 border-purple-800/60 hover:border-purple-400'
            }`}
            title="Mute both H-Verb & H-Delay returns instantly when singer talks between songs (Shortcut: Key M)"
          >
            <VolumeX className="w-3 h-3" />
            <span>{fxMasterMuted ? 'FX MUTED [M]' : 'FX MUTE [M]'}</span>
          </button>
        </div>

        {/* Pro I/O: Batch Multitrack Import + Web MIDI Surface Learn + Showfile Save/Load */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => batchStemInputRef.current?.click()}
            className="px-2 py-0.5 rounded-[2px] bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-300 font-bold flex items-center gap-1"
            title="Select multiple WAV/MP3/FLAC multitrack stems at once (auto-patches Kick, Snare, Bass, Keys, Gtr, Vox!)"
          >
            <FolderOpen className="w-3 h-3" />
            <span>BATCH STEMS</span>
          </button>
          <input
            ref={batchStemInputRef}
            type="file"
            multiple
            accept="audio/*"
            className="hidden"
            onChange={(e) => handleBatchStemImport(e.target.files)}
          />

          <button
            onClick={handleConnectMidi}
            className="px-2 py-0.5 rounded-[2px] bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/40 text-indigo-300 font-bold flex items-center gap-1"
            title="Connect USB MIDI Controller & MIDI Learn selected channel fader"
          >
            <Sliders className="w-3 h-3" />
            <span>{midiStatus}</span>
          </button>

          <button
            onClick={handleExportShowfile}
            className="px-2 py-0.5 rounded-[2px] bg-[#090c12] hover:bg-zinc-800 border border-zinc-700 text-zinc-300 flex items-center gap-1"
            title="Save entire console mix, plugins, subgroups & room to a .json Showfile"
          >
            <Download className="w-3 h-3" />
            <span>SAVE SHOW</span>
          </button>

          <button
            onClick={() => showfileInputRef.current?.click()}
            className="px-2 py-0.5 rounded-[2px] bg-[#090c12] hover:bg-zinc-800 border border-zinc-700 text-zinc-300 flex items-center gap-1"
            title="Load a saved .json Console Showfile"
          >
            <Upload className="w-3 h-3" />
            <span>LOAD SHOW</span>
          </button>
          <input
            ref={showfileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImportShowfile(f);
            }}
          />
        </div>
      </div>

      {/* 6. LOWER HARDWARE MIXER BAY (8 INPUTS + 3 SUBGROUPS + 2 FX + WEDGE + MAIN FOH L/R) */}
      <section className="bg-[#0e1117] border-t border-zinc-800 px-1.5 py-1.5 overflow-x-auto">
        <div className="flex items-stretch justify-between min-w-[1530px] gap-[3px]">
          {/* 8 Input Strips */}
          <div className="flex items-stretch gap-[2px]">
            {channels.map((ch) => {
              const m = meterSnapshot.channels[ch.id] ?? {
                inputDb: -60,
                levelDb: -60,
                gainReductionDb: 0,
                deEssReductionDb: 0,
              };
              const activePlay =
                meterSnapshot.transport.isPlaying || ch.voiceProfileId === 'live-user-mic';
              return (
                <ConsoleStrip
                  key={ch.id}
                  channel={ch}
                  isSelected={ch.id === selectedChannelId}
                  blindEarMode={blindEarMode}
                  sendsOnFaders={sendsOnFaders}
                  levelDb={activePlay ? m.levelDb : -60}
                  gainReductionDb={activePlay ? m.gainReductionDb : 0}
                  onSelect={() => setSelectedChannelId(ch.id)}
                  onOpenPlugin={(slot) => {
                    setSelectedChannelId(ch.id);
                    setActivePlugin(slot);
                  }}
                  onUpdate={(updater) =>
                    setChannels((prev) =>
                      prev.map((item) => (item.id === ch.id ? updater(item) : item))
                    )
                  }
                  onToggleLiveMic={async () => {
                    const useLive = ch.voiceProfileId !== 'live-user-mic';
                    const nextChannels = channels.map((item) =>
                      item.id === ch.id
                        ? {
                            ...item,
                            voiceProfileId: useLive ? 'live-user-mic' : 'song-stem',
                          }
                        : item
                    );
                    setChannels(nextChannels);
                    await audioEngine.setChannelLiveMic(ch.id, useLive, nextChannels);
                  }}
                  onUploadFile={async (file) => {
                    const nextChannels = channels.map((item) =>
                      item.id === ch.id
                        ? {
                            ...item,
                            voiceProfileId: 'custom-file',
                            customFileName: file.name,
                          }
                        : item
                    );
                    setChannels(nextChannels);
                    await audioEngine.uploadChannelCustomStem(ch.id, file, nextChannels);
                  }}
                />
              );
            })}
          </div>

          <div className="w-[3px] bg-zinc-800 mx-0.5 rounded-full" />

          {/* 3 Audio Subgroup Strips (Drums, Band, Vocals w/ SSL G-Bus Comp!) */}
          <div className="flex items-stretch gap-[2px]">
            {subgroups.map((sg) => {
              const sgM = meterSnapshot.subgroups[sg.id] ?? { levelDb: -60, sslGrDb: 0 };
              return (
                <MasterBusStrip
                  key={sg.id}
                  busTag={`SUBGROUP`}
                  title={sg.shortTag}
                  pluginButtonLabel={sg.sslComp.enabled ? 'SSL: IN' : 'SSL COMP'}
                  capColor="amber"
                  scribbleColor={sg.color}
                  faderDb={sg.faderDb}
                  muted={sg.muted}
                  levelLeftDb={meterSnapshot.transport.isPlaying ? sgM.levelDb : -60}
                  onOpenGEQ={() => {
                    setSslTargetBus(sg.id);
                    setActivePlugin('ssl-bus');
                  }}
                  onChangeFader={(db) =>
                    setSubgroups((prev) =>
                      prev.map((x) => (x.id === sg.id ? { ...x, faderDb: db } : x))
                    )
                  }
                  onToggleMute={() =>
                    setSubgroups((prev) =>
                      prev.map((x) => (x.id === sg.id ? { ...x, muted: !x.muted } : x))
                    )
                  }
                />
              );
            })}
          </div>

          <div className="w-[3px] bg-zinc-800 mx-0.5 rounded-full" />

          {/* FX Returns + Monitor Bus + Main FOH Master */}
          <div className="flex items-stretch gap-[2px]">
            <MasterBusStrip
              busTag="FX 1 RTN"
              title="H-REVERB"
              pluginButtonLabel="H-VERB"
              capColor="red"
              scribbleColor="purple"
              faderDb={hVerb.returnDb}
              muted={hVerb.muted || !hVerb.enabled || fxMasterMuted}
              levelLeftDb={meterSnapshot.transport.isPlaying ? meterSnapshot.fxVerbDb : -60}
              onOpenGEQ={() => setActivePlugin('h-fx')}
              onChangeFader={(db) => setHVerb((v) => ({ ...v, enabled: true, returnDb: db }))}
              onToggleMute={() =>
                setHVerb((v) => ({ ...v, enabled: true, muted: !v.muted }))
              }
            />

            <MasterBusStrip
              busTag="FX 2 RTN"
              title="H-DELAY"
              pluginButtonLabel="H-DELAY"
              capColor="red"
              scribbleColor="cyan"
              faderDb={hDelay.returnDb}
              muted={hDelay.muted || !hDelay.enabled || fxMasterMuted}
              levelLeftDb={meterSnapshot.transport.isPlaying ? meterSnapshot.fxDelayDb : -60}
              onOpenGEQ={() => setActivePlugin('h-fx')}
              onChangeFader={(db) => setHDelay((d) => ({ ...d, enabled: true, returnDb: db }))}
              onToggleMute={() =>
                setHDelay((d) => ({ ...d, enabled: true, muted: !d.muted }))
              }
            />

            <MasterBusStrip
              busTag="AUX 1 MON"
              title="STAGE WEDGE"
              pluginButtonLabel="31-GEQ"
              capColor="amber"
              scribbleColor="yellow"
              faderDb={wedgeBus.faderDb}
              muted={wedgeBus.muted}
              levelLeftDb={
                meterSnapshot.transport.isPlaying ? meterSnapshot.masterLeftDb - 3 : -60
              }
              feedback={feedback}
              onOpenGEQ={() => {
                setActiveGEQBus('wedge');
                setActivePlugin('geq31');
              }}
              onChangeFader={(db) => setWedgeBus((b) => ({ ...b, faderDb: db }))}
              onToggleMute={() => setWedgeBus((b) => ({ ...b, muted: !b.muted }))}
            />

            <MasterBusStrip
              busTag="MAIN L/R"
              title="FOH LINE PA"
              pluginButtonLabel="31-GEQ"
              capColor="cyan"
              scribbleColor="white"
              faderDb={mainBus.faderDb}
              muted={mainBus.muted}
              levelLeftDb={meterSnapshot.transport.isPlaying ? meterSnapshot.masterLeftDb : -60}
              levelRightDb={
                meterSnapshot.transport.isPlaying ? meterSnapshot.masterRightDb : -60
              }
              onOpenGEQ={() => {
                setActiveGEQBus('main');
                setActivePlugin('geq31');
              }}
              onChangeFader={(db) => setMainBus((b) => ({ ...b, faderDb: db }))}
              onToggleMute={() => setMainBus((b) => ({ ...b, muted: !b.muted }))}
            />
          </div>
        </div>
      </section>

      <RoomBuilderModal
        isOpen={roomModalOpen}
        initialTab={roomModalTab}
        currentRoom={room}
        onSelectRoom={(nextRoom) => setRoom(nextRoom)}
        onClose={() => setRoomModalOpen(false)}
      />
    </div>
  );
};

export default App;
