import React from 'react';
import { SSLBusCompConfig, SubgroupId, SubgroupState } from '../types';
import { RotaryKnob } from './ConsoleHardware';
import { WavesPluginShell } from './WavesChannelPlugins';

interface WavesSSLBusPluginProps {
  targetBus: SubgroupId | 'main';
  onSelectTargetBus: (b: SubgroupId | 'main') => void;
  subgroups: SubgroupState[];
  mainSsl: SSLBusCompConfig;
  grDb: number;
  onUpdateSsl: (target: SubgroupId | 'main', patch: Partial<SSLBusCompConfig>) => void;
}

const ATTACK_STEPS: SSLBusCompConfig['attackMs'][] = [0.1, 0.3, 1, 3, 10, 30];
const RELEASE_STEPS: SSLBusCompConfig['releaseMs'][] = [100, 300, 600, 1200];
const RATIO_STEPS: SSLBusCompConfig['ratio'][] = [2, 4, 10];

export const WavesSSLBusPlugin: React.FC<WavesSSLBusPluginProps> = ({
  targetBus,
  onSelectTargetBus,
  subgroups,
  mainSsl,
  grDb,
  onUpdateSsl,
}) => {
  const activeCfg =
    targetBus === 'main'
      ? mainSsl
      : subgroups.find((s) => s.id === targetBus)?.sslComp ?? mainSsl;

  const targetLabel =
    targetBus === 'main'
      ? 'MAIN FOH L/R'
      : `${targetBus.toUpperCase()} SUBGROUP`;

  // SSL White Meter Needle: 0 dB on left (-38 deg) swinging right (+38 deg at 16 dB GR)
  const clampedGr = activeCfg.enabled ? Math.min(16, grDb) : 0;
  const needleDeg = -38 + (clampedGr / 16) * 76;

  return (
    <WavesPluginShell
      pluginCode="SSL G-COMP"
      pluginSubtitle="4000 G-Series Stereo Bus Glue Compressor"
      channelLabel={targetLabel}
      enabled={activeCfg.enabled}
      onToggleEnabled={() => onUpdateSsl(targetBus, { enabled: !activeCfg.enabled })}
      onReset={() =>
        onUpdateSsl(targetBus, {
          enabled: false,
          thresholdDb: -12,
          ratio: 4,
          attackMs: 10,
          releaseMs: 300,
          makeupDb: 0,
        })
      }
      presets={[
        {
          label: 'Classic FOH Master Glue (4:1, 30ms Att, 100ms Rel)',
          apply: () =>
            onUpdateSsl(targetBus, {
              enabled: true,
              thresholdDb: -14,
              ratio: 4,
              attackMs: 30,
              releaseMs: 100,
              makeupDb: 2.5,
            }),
        },
        {
          label: 'Punchy Drum Bus Crush (4:1, 10ms Att)',
          apply: () =>
            onUpdateSsl(targetBus, {
              enabled: true,
              thresholdDb: -18,
              ratio: 4,
              attackMs: 10,
              releaseMs: 100,
              makeupDb: 4.0,
            }),
        },
        {
          label: 'Vocal Subgroup Pocket (2:1 Gentle)',
          apply: () =>
            onUpdateSsl(targetBus, {
              enabled: true,
              thresholdDb: -16,
              ratio: 2,
              attackMs: 3,
              releaseMs: 300,
              makeupDb: 2.0,
            }),
        },
      ]}
      faceplateClass="bg-gradient-to-b from-[#343a44] via-[#2a2f38] to-[#20242c]"
    >
      <div className="flex flex-col justify-between h-full gap-2.5">
        {/* Bus Target Selector Bar */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 pb-1.5 border-b border-zinc-600/50">
          <div className="flex items-center gap-1">
            <span className="text-[9px] font-mono text-zinc-300 mr-1">BUS INSERT:</span>
            {(
              [
                { id: 'drums', lbl: 'DRUMS GRP' },
                { id: 'band', lbl: 'BAND GRP' },
                { id: 'vocals', lbl: 'VOCALS GRP' },
                { id: 'main', lbl: 'MAIN FOH L/R' },
              ] as const
            ).map((b) => (
              <button
                key={b.id}
                onClick={() => onSelectTargetBus(b.id)}
                className={`px-2 py-0.5 rounded-[2px] font-mono text-[10px] font-bold border transition ${
                  targetBus === b.id
                    ? 'bg-sky-400 text-zinc-950 border-white'
                    : 'bg-[#171a20] text-zinc-300 border-zinc-600 hover:text-white'
                }`}
              >
                {b.lbl}
              </button>
            ))}
          </div>
          <span className="text-[10px] font-mono text-zinc-300">
            Pro Tip: Slow 10–30ms Attack lets kick/snare punch through while gluing the mix!
          </span>
        </div>

        {/* SSL Controls + White Circular Gain Reduction Meter */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center flex-1">
          <div className="md:col-span-4 bg-[#222730] border border-zinc-600/60 rounded p-2.5 flex items-center justify-around">
            <RotaryKnob
              label="THRESHOLD"
              value={activeCfg.thresholdDb}
              min={-30}
              max={0}
              defaultValue={-12}
              step={0.5}
              size={52}
              color="#38bdf8"
              formatValue={(v) => `${v.toFixed(1)}dB`}
              onChange={(v) =>
                onUpdateSsl(targetBus, { enabled: true, thresholdDb: v })
              }
            />
            <RotaryKnob
              label="MAKE-UP"
              value={activeCfg.makeupDb}
              min={0}
              max={15}
              defaultValue={0}
              step={0.5}
              size={52}
              color="#10b981"
              formatValue={(v) => `+${v.toFixed(1)}dB`}
              onChange={(v) =>
                onUpdateSsl(targetBus, { enabled: true, makeupDb: v })
              }
            />
          </div>

          <div className="md:col-span-5 bg-[#222730] border border-zinc-600/60 rounded p-2.5 space-y-2 text-[10px] font-mono">
            <div>
              <span className="text-zinc-400 block mb-1">ATTACK (MS)</span>
              <div className="grid grid-cols-6 gap-1">
                {ATTACK_STEPS.map((a) => (
                  <button
                    key={a}
                    onClick={() =>
                      onUpdateSsl(targetBus, { enabled: true, attackMs: a })
                    }
                    className={`py-0.5 rounded-[2px] border font-bold ${
                      activeCfg.attackMs === a
                        ? 'bg-amber-400 text-zinc-950 border-white'
                        : 'bg-[#14171d] text-zinc-300 border-zinc-700'
                    }`}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-zinc-400 block mb-1">RELEASE (S)</span>
                <div className="grid grid-cols-4 gap-1">
                  {RELEASE_STEPS.map((rel) => (
                    <button
                      key={rel}
                      onClick={() =>
                        onUpdateSsl(targetBus, { enabled: true, releaseMs: rel })
                      }
                      className={`py-0.5 rounded-[2px] border font-bold ${
                        activeCfg.releaseMs === rel
                          ? 'bg-sky-400 text-zinc-950 border-white'
                          : 'bg-[#14171d] text-zinc-300 border-zinc-700'
                      }`}
                    >
                      {(rel / 1000).toFixed(1)}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="text-zinc-400 block mb-1">RATIO</span>
                <div className="grid grid-cols-3 gap-1">
                  {RATIO_STEPS.map((rat) => (
                    <button
                      key={rat}
                      onClick={() =>
                        onUpdateSsl(targetBus, { enabled: true, ratio: rat })
                      }
                      className={`py-0.5 rounded-[2px] border font-bold ${
                        activeCfg.ratio === rat
                          ? 'bg-emerald-400 text-zinc-950 border-white'
                          : 'bg-[#14171d] text-zinc-300 border-zinc-700'
                      }`}
                    >
                      {rat}:1
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Iconic SSL White Analog Gain Reduction Meter */}
          <div className="md:col-span-3 flex justify-center">
            <div className="w-[155px] h-[112px] rounded-lg bg-[#f8fafc] border-4 border-[#161920] shadow-inner p-1.5 relative overflow-hidden">
              <div className="text-[8px] font-mono font-black text-slate-700 text-center">
                COMPRESSION (dB)
              </div>
              <svg viewBox="0 0 160 90" className="w-full h-full">
                <path
                  d="M 22 68 A 65 65 0 0 1 138 68"
                  fill="none"
                  stroke="#334155"
                  strokeWidth={1.8}
                />
                {[
                  { lbl: '0', ang: -38 },
                  { lbl: '4', ang: -19 },
                  { lbl: '8', ang: 0 },
                  { lbl: '12', ang: 19 },
                  { lbl: '16', ang: 38 },
                ].map((m) => {
                  const rad = ((m.ang - 90) * Math.PI) / 180;
                  const x = 80 + 54 * Math.cos(rad);
                  const y = 84 + 54 * Math.sin(rad);
                  return (
                    <text
                      key={m.lbl}
                      x={x}
                      y={y}
                      textAnchor="middle"
                      fontSize="8"
                      fontWeight="bold"
                      fill="#0f172a"
                    >
                      {m.lbl}
                    </text>
                  );
                })}
                <g transform={`rotate(${needleDeg}, 80, 86)`}>
                  <line
                    x1={80}
                    y1={86}
                    x2={80}
                    y2={20}
                    stroke="#dc2626"
                    strokeWidth={2}
                    strokeLinecap="round"
                  />
                </g>
                <circle cx={80} cy={86} r={5} fill="#0f172a" />
              </svg>
            </div>
          </div>
        </div>
      </div>
    </WavesPluginShell>
  );
};
