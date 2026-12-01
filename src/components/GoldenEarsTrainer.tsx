import React, { useEffect, useState } from 'react';
import { Ear, Play, RotateCcw, Flame } from 'lucide-react';
import { audioEngine } from '../audio/AudioContextManager';
import { formatIsoFreq } from '../audio/MixCoachEvaluator';
import { GoldenEarsStats } from '../types';

const QUIZ_ISO_BANDS = [
  63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800,
  1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500,
];

const OCTAVE_BANDS = [63, 125, 250, 500, 1000, 2000, 4000, 8000];

const STORAGE_KEY = 'winglive_golden_ears_v1';

function loadStats(): GoldenEarsStats {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as GoldenEarsStats;
  } catch {}
  return {
    totalRounds: 0,
    streak: 0,
    bestStreak: 0,
    avgReactionSec: 0,
    byFreq: {},
  };
}

export const GoldenEarsTrainer: React.FC<{ isPlaying: boolean; onEnsurePlay: () => void }> = ({
  isPlaying,
  onEnsurePlay,
}) => {
  const [difficulty, setDifficulty] = useState<'octave' | 'iso-boost' | 'pro-boost-cut'>('octave');
  const [stats, setStats] = useState<GoldenEarsStats>(loadStats);
  const [activeFreq, setActiveFreq] = useState<number | null>(null);
  const [activeGainDb, setActiveGainDb] = useState<number>(8);
  const [filterAudible, setFilterAudible] = useState<boolean>(true);
  const [roundStartMs, setRoundStartMs] = useState<number>(0);
  const [lastFeedback, setLastFeedback] = useState<{
    guessedHz: number;
    actualHz: number;
    gainDb: number;
    result: 'exact' | 'near' | 'miss';
    reactionSec: number;
  } | null>(null);

  // Clean up quiz filter when unmounting
  useEffect(() => {
    return () => {
      audioEngine.setGoldenEarsFilter(1000, 0);
    };
  }, []);

  useEffect(() => {
    if (activeFreq !== null && filterAudible) {
      audioEngine.setGoldenEarsFilter(activeFreq, activeGainDb);
    } else {
      audioEngine.setGoldenEarsFilter(1000, 0);
    }
  }, [activeFreq, activeGainDb, filterAudible]);

  const activePool = difficulty === 'octave' ? OCTAVE_BANDS : QUIZ_ISO_BANDS;

  const startNewRound = () => {
    if (!isPlaying) onEnsurePlay();
    const picked = activePool[Math.floor(Math.random() * activePool.length)];
    const gain =
      difficulty === 'octave'
        ? 9.0
        : difficulty === 'iso-boost'
          ? 6.5
          : Math.random() > 0.4
            ? 5.5
            : -6.5;

    setActiveFreq(picked);
    setActiveGainDb(gain);
    setFilterAudible(true);
    setLastFeedback(null);
    setRoundStartMs(performance.now());
  };

  const submitGuess = (guessedHz: number) => {
    if (activeFreq === null) return;
    const reactionSec = +((performance.now() - roundStartMs) / 1000).toFixed(1);
    const octErr = Math.abs(Math.log2(guessedHz / activeFreq));
    const result: 'exact' | 'near' | 'miss' =
      guessedHz === activeFreq ? 'exact' : octErr <= 0.36 ? 'near' : 'miss';

    setLastFeedback({
      guessedHz,
      actualHz: activeFreq,
      gainDb: activeGainDb,
      result,
      reactionSec,
    });

    const prevBand = stats.byFreq[activeFreq] ?? { attempts: 0, hits: 0, nearHits: 0 };
    const nextStreak = result === 'exact' ? stats.streak + 1 : result === 'near' ? stats.streak : 0;
    const total = stats.totalRounds + 1;
    const nextStats: GoldenEarsStats = {
      totalRounds: total,
      streak: nextStreak,
      bestStreak: Math.max(stats.bestStreak, nextStreak),
      avgReactionSec: +(
        (stats.avgReactionSec * stats.totalRounds + reactionSec) /
        total
      ).toFixed(1),
      byFreq: {
        ...stats.byFreq,
        [activeFreq]: {
          attempts: prevBand.attempts + 1,
          hits: prevBand.hits + (result === 'exact' ? 1 : 0),
          nearHits: prevBand.nearHits + (result === 'near' ? 1 : 0),
        },
      },
    };

    setStats(nextStats);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextStats));
    } catch {}
    setActiveFreq(null);
    audioEngine.setGoldenEarsFilter(1000, 0);
  };

  return (
    <div className="bg-[#11151e] border border-zinc-700 rounded p-2.5 flex flex-col justify-between h-full gap-2 text-xs select-none">
      {/* Top Bar: Difficulty + Stats */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-zinc-800">
        <div className="flex items-center gap-1.5">
          <Ear className="w-4 h-4 text-amber-400" />
          <span className="font-mono font-black text-white">GOLDEN EARS 31-BAND GYM</span>
          <div className="flex gap-1 ml-2">
            {(
              [
                { id: 'octave', lbl: 'Octave (+9dB)' },
                { id: 'iso-boost', lbl: '1/3-Oct (+6.5dB)' },
                { id: 'pro-boost-cut', lbl: 'Pro (±5.5dB Cut/Boost)' },
              ] as const
            ).map((d) => (
              <button
                key={d.id}
                onClick={() => {
                  setDifficulty(d.id);
                  setActiveFreq(null);
                }}
                className={`px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold border ${
                  difficulty === d.id
                    ? 'bg-amber-400 text-zinc-950 border-white'
                    : 'bg-[#090c12] text-zinc-400 border-zinc-800'
                }`}
              >
                {d.lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3 font-mono text-[10px]">
          <span className="text-amber-300 flex items-center gap-1">
            <Flame className="w-3 h-3" /> Streak: <strong>{stats.streak}</strong> (Best {stats.bestStreak})
          </span>
          <span className="text-sky-300">Rounds: {stats.totalRounds}</span>
          <span className="text-zinc-400">Avg: {stats.avgReactionSec}s</span>
          <button
            onClick={() => {
              const blank: GoldenEarsStats = {
                totalRounds: 0,
                streak: 0,
                bestStreak: 0,
                avgReactionSec: 0,
                byFreq: {},
              };
              setStats(blank);
              localStorage.removeItem(STORAGE_KEY);
            }}
            className="text-zinc-500 hover:text-white"
            title="Reset Ear-Training History"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Center Action Row: Start Mystery Frequency + A/B Audition */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#090c12] border border-zinc-800 rounded p-2">
        {activeFreq === null ? (
          <button
            onClick={startNewRound}
            className="px-4 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-mono font-black text-xs flex items-center gap-1.5 transition"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>NEW MYSTERY FREQUENCY ROUND</span>
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded bg-amber-500/20 border border-amber-400 text-amber-200 font-mono font-bold text-[11px] animate-pulse">
              MYSTERY {activeGainDb > 0 ? 'BOOST' : 'CUT'} ACTIVE — CLICK THE HZ BELOW!
            </span>
            <button
              onClick={() => setFilterAudible((a) => !a)}
              className={`px-3 py-1 rounded font-mono font-bold text-[10px] border ${
                filterAudible
                  ? 'bg-sky-400 text-zinc-950 border-sky-200'
                  : 'bg-zinc-800 text-zinc-300 border-zinc-600'
              }`}
            >
              {filterAudible ? 'PEAK: ON (CLICK FOR FLAT)' : 'FLAT (CLICK FOR PEAK)'}
            </button>
          </div>
        )}

        {lastFeedback && (
          <div
            className={`px-2.5 py-1 rounded font-mono text-[11px] font-bold border ${
              lastFeedback.result === 'exact'
                ? 'bg-emerald-950/80 border-emerald-500 text-emerald-300'
                : lastFeedback.result === 'near'
                  ? 'bg-amber-950/80 border-amber-500 text-amber-300'
                  : 'bg-red-950/80 border-red-500 text-red-300'
            }`}
          >
            {lastFeedback.result === 'exact'
              ? `BULLSEYE! ${lastFeedback.actualHz} Hz (${lastFeedback.gainDb > 0 ? '+' : ''}${lastFeedback.gainDb}dB) in ${lastFeedback.reactionSec}s!`
              : lastFeedback.result === 'near'
                ? `CLOSE (1/3-Oct)! Actual: ${lastFeedback.actualHz} Hz (You picked ${lastFeedback.guessedHz} Hz)`
                : `MISS — Actual was ${lastFeedback.actualHz} Hz (${lastFeedback.gainDb > 0 ? '+' : ''}${lastFeedback.gainDb}dB), you picked ${lastFeedback.guessedHz} Hz`}
          </div>
        )}
      </div>

      {/* Frequency Guess Matrix + Accuracy Heatmap */}
      <div className="grid grid-cols-6 sm:grid-cols-8 md:grid-cols-12 gap-1">
        {activePool.map((hz) => {
          const st = stats.byFreq[hz];
          const acc =
            st && st.attempts > 0
              ? Math.round(((st.hits + st.nearHits * 0.5) / st.attempts) * 100)
              : null;
          const heatBorder =
            acc === null
              ? 'border-zinc-700'
              : acc >= 75
                ? 'border-emerald-500/70'
                : acc >= 45
                  ? 'border-amber-500/70'
                  : 'border-red-500/70';

          return (
            <button
              key={hz}
              disabled={activeFreq === null}
              onClick={() => submitGuess(hz)}
              className={`py-2 px-1 rounded bg-[#161b26] hover:bg-sky-500 hover:text-zinc-950 disabled:opacity-75 border ${heatBorder} font-mono flex flex-col items-center transition`}
            >
              <span className="text-[11px] font-bold">{formatIsoFreq(hz)}</span>
              <span className="text-[8px] opacity-75">
                {acc === null ? '—' : `${acc}%`}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
