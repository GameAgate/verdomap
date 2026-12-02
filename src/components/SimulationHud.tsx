import React from 'react';
import {
  ArrowUp,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  LocateFixed,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Sparkles,
  Square,
} from 'lucide-react';
import { RouteResult, RouteStep } from '../types/map';
import { SimulationFrame } from '../utils/simulation';

interface SimulationHudProps {
  route: RouteResult;
  frame: SimulationFrame;
  isPlaying: boolean;
  speedMultiplier: 1 | 2 | 4;
  followCamera: boolean;
  onTogglePlay: () => void;
  onRestart: () => void;
  onCycleSpeed: () => void;
  onToggleFollow: () => void;
  onSeekRatio: (ratio: number) => void;
  onStop: () => void;
}

function formatRemainingDuration(seconds: number): string {
  if (seconds <= 0) return '已抵達目的地';
  if (seconds < 60) return `剩餘約 ${seconds} 秒`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem > 0 ? `剩餘約 ${mins} 分 ${rem} 秒` : `剩餘約 ${mins} 分鐘`;
}

function renderTurnIcon(step?: RouteStep) {
  if (!step) return <ArrowUp className="w-6 h-6" />;
  if (step.kind === 'teleport') return <Sparkles className="w-6 h-6" />;
  const t = step.turnLabel;
  if (t === '抵達') return <Flag className="w-6 h-6" />;
  if (t === '迴轉') return <RotateCw className="w-6 h-6" />;
  if (t.includes('左轉')) return <CornerUpLeft className="w-6 h-6" />;
  if (t.includes('右轉')) return <CornerUpRight className="w-6 h-6" />;
  return <ArrowUp className="w-6 h-6" />;
}

export const SimulationHud: React.FC<SimulationHudProps> = ({
  route,
  frame,
  isPlaying,
  speedMultiplier,
  followCamera,
  onTogglePlay,
  onRestart,
  onCycleSpeed,
  onToggleFollow,
  onSeekRatio,
  onStop,
}) => {
  const currentStep = route.steps[frame.currentStepIndex] ?? route.steps[0];
  const nextStep =
    frame.currentStepIndex + 1 < route.steps.length
      ? route.steps[frame.currentStepIndex + 1]
      : null;

  return (
    <>
      {/* Top Maneuver Banner (Google Maps Navigation green header) */}
      <div className="pointer-events-none fixed inset-x-0 top-16 sm:top-4 sm:left-[420px] sm:right-40 z-20 flex justify-center px-3">
        <div className="pointer-events-auto w-full max-w-md rounded-xl bg-emerald-700 dark:bg-emerald-800 text-white shadow-xl border border-emerald-600/60 overflow-hidden">
          <div className="px-4 py-3 flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-lg bg-emerald-800/80 dark:bg-emerald-900/80 flex items-center justify-center shrink-0">
              {frame.finished ? (
                <Flag className="w-6 h-6 text-emerald-200" />
              ) : (
                renderTurnIcon(currentStep)
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs text-emerald-100 font-medium">
                {frame.finished
                  ? '模擬導航完成'
                  : currentStep
                  ? `${currentStep.turnLabel} · ${currentStep.directionLabel}`
                  : '模擬導航中'}
              </div>
              <div className="mt-0.5 text-sm sm:text-base font-bold leading-snug truncate">
                {frame.finished
                  ? `已抵達「${route.destination.label}」`
                  : currentStep?.roadName || currentStep?.instruction || '沿路線前進'}
              </div>
            </div>
          </div>

          {!frame.finished && nextStep && (
            <div className="px-4 py-1.5 bg-emerald-800/75 dark:bg-emerald-950/60 border-t border-emerald-600/40 flex items-center gap-2 text-xs text-emerald-100">
              <span className="font-semibold shrink-0">下一步</span>
              <span className="truncate">
                {nextStep.turnLabel} · {nextStep.roadName}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Playback Dock */}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 sm:left-[420px] sm:right-20 z-20 flex flex-col items-center gap-2 px-3">
        {!followCamera && (
          <button
            type="button"
            onClick={onToggleFollow}
            className="pointer-events-auto flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-blue-600 dark:text-blue-400 text-xs font-semibold shadow-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            <span>重新置中視角</span>
          </button>
        )}

        <div className="pointer-events-auto w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl px-4 py-3">
          {/* Top row: ETA & progress percentage */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {formatRemainingDuration(frame.remainingEstimatedSeconds)}
            </span>
            <span className="font-mono-num text-slate-500 dark:text-slate-400">
              {Math.round(frame.progressRatio * 100)}%
            </span>
          </div>

          {/* Interactive Scrubber */}
          <div className="mt-2">
            <input
              type="range"
              min={0}
              max={1000}
              value={Math.round(frame.progressRatio * 1000)}
              onChange={(e) => onSeekRatio(Number(e.target.value) / 1000)}
              aria-label="模擬導航進度"
              className="w-full h-1.5 accent-blue-600 cursor-pointer"
            />
          </div>

          {/* Controls row */}
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={frame.finished ? onRestart : onTogglePlay}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors cursor-pointer"
              >
                {frame.finished ? (
                  <>
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>重播</span>
                  </>
                ) : isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    <span>暫停</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    <span>繼續</span>
                  </>
                )}
              </button>

              {!frame.finished && (
                <button
                  type="button"
                  onClick={onRestart}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  title="從頭開始模擬"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={onCycleSpeed}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold font-mono-num transition-colors cursor-pointer"
                title="切換模擬速度"
              >
                {speedMultiplier}x
              </button>
            </div>

            <button
              type="button"
              onClick={onStop}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/70 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-medium transition-colors cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>結束模擬</span>
            </button>
          </div>
        </div>
      </div>
    </>
  );
};
