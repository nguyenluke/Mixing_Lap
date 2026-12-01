import React from 'react';
import { Award, CheckCircle2, AlertTriangle, XCircle, PlayCircle, Sparkles } from 'lucide-react';
import { DRILL_SCENARIOS } from '../presets/voicePresets';
import { DrillScenario, MixScoreReport } from '../types';

interface MixCoachDrawerProps {
  activeDrill: DrillScenario | null;
  scoreReport: MixScoreReport;
  bypassAB: boolean;
  onToggleBypassAB: () => void;
  onStartDrill: (drill: DrillScenario | null) => void;
}

export const MixCoachDrawer: React.FC<MixCoachDrawerProps> = ({
  activeDrill,
  scoreReport,
  bypassAB,
  onToggleBypassAB,
  onStartDrill,
}) => {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 h-full text-xs">
      {/* Left Column: Ear-Training Drills Selector */}
      <div className="lg:col-span-5 bg-console-panel border border-console-border rounded-xl p-2.5 flex flex-col justify-between space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-white flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Guided FOH Ear Drills</span>
          </span>
          {activeDrill && (
            <button
              onClick={() => onStartDrill(null)}
              className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 hover:text-white text-[11px]"
            >
              Exit Drill
            </button>
          )}
        </div>

        <div className="space-y-1.5 overflow-y-auto max-h-[195px] pr-1">
          {DRILL_SCENARIOS.map((drill) => {
            const isSelected = activeDrill?.id === drill.id;
            return (
              <button
                key={drill.id}
                onClick={() => onStartDrill(drill)}
                className={`w-full p-2 rounded-lg border text-left transition ${
                  isSelected
                    ? 'bg-sky-500/15 border-sky-400'
                    : 'bg-slate-950/70 border-console-border hover:border-slate-500'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-100">{drill.title}</span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-900 text-[10px] font-mono text-sky-300">
                    {drill.difficulty}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">{drill.objective}</p>
              </button>
            );
          })}
        </div>

        <button
          onClick={onToggleBypassAB}
          className={`w-full py-1.5 rounded-lg font-semibold border flex items-center justify-center gap-1.5 transition ${
            bypassAB
              ? 'bg-amber-500 text-slate-950 border-amber-400'
              : 'bg-slate-950 text-sky-300 border-sky-500/40 hover:bg-sky-500/10'
          }`}
        >
          <PlayCircle className="w-3.5 h-3.5" />
          <span>{bypassAB ? 'LISTENING: RAW UNMIXED ROOM (Click for Your Mix)' : 'A/B Compare: Hear Raw Unmixed Room'}</span>
        </button>
      </div>

      {/* Right Column: Live Mix Coach Evaluation */}
      <div className="lg:col-span-7 bg-console-panel border border-console-border rounded-xl p-2.5 flex flex-col justify-between space-y-2">
        <div className="flex items-center justify-between border-b border-console-border pb-1.5">
          <div className="flex items-center gap-1.5">
            <Award className="w-4 h-4 text-emerald-400" />
            <span className="font-semibold text-white">Live Console Coach Assessment</span>
          </div>
          <span
            className={`px-2 py-0.5 rounded font-mono font-bold text-sm ${
              scoreReport.overallScore >= 85
                ? 'bg-emerald-500/20 text-emerald-300'
                : scoreReport.overallScore >= 65
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'bg-red-500/20 text-red-300'
            }`}
          >
            {scoreReport.overallScore} / 100
          </span>
        </div>

        {/* 4 Metric Bars */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { label: 'Feedback Margin', val: scoreReport.feedbackScore },
            { label: 'Vocal Clarity', val: scoreReport.clarityScore },
            { label: 'Dynamics', val: scoreReport.dynamicsScore },
            { label: 'Surgical EQ', val: scoreReport.surgicalRestraintScore },
          ].map((m) => (
            <div key={m.label} className="p-1.5 rounded bg-slate-950/75 border border-console-border">
              <div className="flex justify-between text-[10px] text-slate-400 mb-1">
                <span>{m.label}</span>
                <span className="font-mono text-white">{m.val}</span>
              </div>
              <div className="w-full h-1.5 rounded bg-slate-800 overflow-hidden">
                <div
                  className={`h-full ${
                    m.val >= 82 ? 'bg-emerald-400' : m.val >= 60 ? 'bg-amber-400' : 'bg-red-400'
                  }`}
                  style={{ width: `${m.val}%` }}
                />
              </div>
            </div>
          ))}
        </div>

        {/* Actionable Coach Notes */}
        <div className="space-y-1 overflow-y-auto max-h-[125px] pr-1">
          {activeDrill && (
            <div className="p-1.5 rounded bg-sky-500/10 border border-sky-500/30 text-[11px] text-sky-200">
              <strong>Drill Tip:</strong> {activeDrill.coachTips[0]}
            </div>
          )}
          {scoreReport.findings.map((f, idx) => (
            <div key={idx} className="flex items-start gap-1.5 text-[11px] text-slate-300 leading-snug">
              {f.type === 'good' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />}
              {f.type === 'warn' && <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />}
              {f.type === 'fix' && <XCircle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />}
              <span>{f.message}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
