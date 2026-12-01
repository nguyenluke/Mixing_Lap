import React, { useMemo } from 'react';
import {
  Play,
  Pause,
  Square,
  SkipBack,
  Repeat,
  Eye,
  EyeOff,
  VolumeX,
  Disc3,
} from 'lucide-react';
import { SONG_SESSIONS } from '../presets/songSessions';
import { SongSession, TransportTelemetry } from '../types';

interface DAWTransportBarProps {
  session: SongSession;
  transport: TransportTelemetry;
  blindEarMode: boolean;
  bypassAB: boolean;
  panicMuted: boolean;
  onSelectSession: (session: SongSession) => void;
  onPlayPause: () => void;
  onStopZero: () => void;
  onSeek: (sec: number) => void;
  onToggleLoop: () => void;
  onToggleBlindEar: () => void;
  onToggleBypassAB: () => void;
  onTogglePanicMute: () => void;
}

function formatTimecode(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec % 1) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${ms}`;
}

function formatBarBeat(sec: number, bpm: number): string {
  const totalBeats = (sec * bpm) / 60;
  const bar = Math.floor(totalBeats / 4) + 1;
  const beat = Math.floor(totalBeats % 4) + 1;
  return `${String(bar).padStart(3, '0')}.${beat}`;
}

export const DAWTransportBar: React.FC<DAWTransportBarProps> = ({
  session,
  transport,
  blindEarMode,
  bypassAB,
  panicMuted,
  onSelectSession,
  onPlayPause,
  onStopZero,
  onSeek,
  onToggleLoop,
  onToggleBlindEar,
  onToggleBypassAB,
  onTogglePanicMute,
}) => {
  const progressPct =
    transport.durationSec > 0
      ? Math.min(100, (transport.currentTimeSec / transport.durationSec) * 100)
      : 0;

  const staticWaveformBars = useMemo(
    () =>
      transport.waveformPeaks.map((pk, idx) => (
        <div
          key={idx}
          style={{ height: `${Math.round(pk * 100)}%` }}
          className="flex-1 rounded-t-[1px] bg-zinc-600/65"
        />
      )),
    [transport.waveformPeaks]
  );

  return (
    <header className="bg-[#12151c] border-b border-zinc-800 px-3 py-1.5 flex flex-col gap-1.5 select-none">
      {/* Upper Row: Console Model + Song Picker + Hardware Transport + LCD Readout + Master Modes */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Brand + Multitrack Song Selector */}
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1.5 pr-2 border-r border-zinc-800">
            <Disc3
              className={`w-4 h-4 text-sky-400 ${transport.isPlaying ? 'animate-spin' : ''}`}
            />
            <div className="leading-none">
              <div className="text-xs font-black tracking-wider text-zinc-100">
                WING<span className="text-sky-400">LIVE</span>
              </div>
              <div className="text-[9px] font-mono text-zinc-500">FOH CONSOLE</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[10px] uppercase font-mono text-zinc-400 hidden sm:inline">
              SONG:
            </span>
            <select
              value={session.id}
              onChange={(e) => {
                const found = SONG_SESSIONS.find((s) => s.id === e.target.value);
                if (found) onSelectSession(found);
              }}
              className="bg-[#090c11] border border-zinc-700 hover:border-sky-400 rounded px-2 py-1 text-xs font-semibold text-sky-300 focus:outline-none"
            >
              {SONG_SESSIONS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Center DAW / Console Transport Cluster + Backlit LCD Counter */}
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-[#090c11] border border-zinc-800 rounded p-0.5 gap-0.5">
            <button
              onClick={() => onSeek(0)}
              className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 transition"
              title="Return to Start (00:00.0)"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onStopZero}
              className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 transition"
              title="Stop"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
            <button
              onClick={onPlayPause}
              className={`px-3 py-1 rounded font-bold text-xs flex items-center gap-1 transition ${
                transport.isPlaying
                  ? 'bg-emerald-500 text-zinc-950 shadow-[0_0_12px_rgba(16,185,129,0.5)]'
                  : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100'
              }`}
              title="Play / Pause Multitrack Song"
            >
              {transport.isPlaying ? (
                <>
                  <Pause className="w-3.5 h-3.5 fill-current" />
                  <span>PLAYING</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>PLAY</span>
                </>
              )}
            </button>
            <button
              onClick={onToggleLoop}
              className={`p-1.5 rounded transition ${
                transport.loopEnabled
                  ? 'bg-amber-500/25 text-amber-300 border border-amber-500/50'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
              title="Cycle Loop Song"
            >
              <Repeat className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* DAW LCD Counter */}
          <div className="bg-[#06080c] border border-zinc-800 rounded px-2.5 py-1 flex items-center gap-3 font-mono text-xs shadow-inner">
            <div>
              <span className="text-[9px] text-zinc-500 mr-1">TIME</span>
              <span className="text-sky-300 font-bold">
                {formatTimecode(transport.currentTimeSec)}
              </span>
            </div>
            <div className="h-3 w-px bg-zinc-800" />
            <div>
              <span className="text-[9px] text-zinc-500 mr-1">BAR</span>
              <span className="text-emerald-300 font-bold">
                {formatBarBeat(transport.currentTimeSec, session.bpm)}
              </span>
            </div>
            <div className="hidden md:block h-3 w-px bg-zinc-800" />
            <div className="hidden md:block text-[11px] text-zinc-400">
              {session.bpm} <span className="text-[9px] text-zinc-500">BPM</span>
            </div>
          </div>
        </div>

        {/* Right Console Master Mode Switches */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={onToggleBlindEar}
            className={`px-2.5 py-1 rounded text-[11px] font-bold border flex items-center gap-1 transition ${
              blindEarMode
                ? 'bg-amber-500 text-zinc-950 border-amber-300 shadow-[0_0_10px_rgba(245,158,11,0.4)]'
                : 'bg-[#181c24] border-zinc-700 text-zinc-300 hover:border-sky-400'
            }`}
            title="Hide RTA & Frequency Curves to train mixing purely by ear"
          >
            {blindEarMode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5 text-sky-400" />}
            <span>{blindEarMode ? 'BLIND EAR: ON' : 'EAR ASSIST'}</span>
          </button>

          {/* Prominent Dual-Segment Toggle: WITH CHANGES <-> NO CHANGE (RAW) [Key B] */}
          <button
            onClick={onToggleBypassAB}
            className="flex items-center rounded border border-zinc-700 overflow-hidden text-[10px] font-mono font-black shadow-sm"
            title="Toggle between your full processed mix and raw unprocessed sound (Shortcut: Press B)"
          >
            <span
              className={`px-2 py-1 transition ${
                !bypassAB
                  ? 'bg-emerald-500 text-zinc-950 shadow-[0_0_10px_rgba(16,185,129,0.5)]'
                  : 'bg-[#12161f] text-zinc-500 hover:text-zinc-300'
              }`}
            >
              WITH CHANGES
            </span>
            <span
              className={`px-2 py-1 transition ${
                bypassAB
                  ? 'bg-amber-400 text-zinc-950 animate-pulse'
                  : 'bg-[#12161f] text-zinc-500 hover:text-zinc-300'
              }`}
            >
              NO CHANGE [B]
            </span>
          </button>

          <button
            onClick={onTogglePanicMute}
            className={`px-2.5 py-1 rounded text-[11px] font-black border flex items-center gap-1 transition ${
              panicMuted
                ? 'bg-red-600 text-white border-red-300 animate-pulse'
                : 'bg-red-950/60 hover:bg-red-900/70 text-red-300 border-red-700/60'
            }`}
            title="Press SPACEBAR anytime to kill feedback immediately"
          >
            <VolumeX className="w-3.5 h-3.5" />
            <span>{panicMuted ? 'MUTED' : 'PANIC [SPACE]'}</span>
          </button>
        </div>
      </div>

      {/* Lower Strip: Studio One / Logic Pro Clickable Song Section & Waveform Overview Bar */}
      <div
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const norm = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          onSeek(norm * transport.durationSec);
        }}
        className="relative h-7 bg-[#080b10] border border-zinc-800/90 rounded overflow-hidden cursor-pointer group"
        title="Click anywhere on the song timeline to jump/audition that section live"
      >
        {/* Arrangement Section Markers */}
        <div className="absolute inset-0 flex pointer-events-none">
          {session.sections.map((sec, idx) => {
            const leftPct = (sec.startSec / session.durationHintSec) * 100;
            const widthPct = ((sec.endSec - sec.startSec) / session.durationHintSec) * 100;
            return (
              <div
                key={sec.label}
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                className={`absolute top-0 bottom-0 border-r border-zinc-800/80 px-1.5 flex items-start pt-[1px] ${
                  idx % 2 === 0 ? 'bg-sky-500/[0.03]' : 'bg-purple-500/[0.03]'
                }`}
              >
                <span className="text-[9px] font-mono font-semibold text-zinc-400 truncate">
                  {sec.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Memoized Static Waveform Peaks + Single Played-Region Tint */}
        <div className="absolute inset-x-0 bottom-0 top-2.5 flex items-end px-0.5 gap-[1px] pointer-events-none">
          {staticWaveformBars}
        </div>
        <div
          style={{ width: `${progressPct}%` }}
          className="absolute left-0 top-0 bottom-0 bg-sky-400/15 pointer-events-none"
        />

        {/* Glowing Playhead Cursor */}
        <div
          style={{ left: `${progressPct}%` }}
          className="absolute top-0 bottom-0 w-[2px] bg-emerald-400 shadow-[0_0_8px_#34d399] pointer-events-none"
        />

        {transport.isLoadingStems && (
          <div className="absolute inset-0 bg-black/75 flex items-center justify-center text-[11px] font-mono text-sky-300">
            Decoding 8-Track Studio Stems...
          </div>
        )}
      </div>
    </header>
  );
};
