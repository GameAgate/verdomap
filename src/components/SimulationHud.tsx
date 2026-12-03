import React from 'react';
import {
  Anchor,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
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
  Wind,
} from 'lucide-react';
import { RouteResult, RouteStep } from '../types/map';
import { ActiveRoadSign } from '../utils/roadSigns';
import { SimulationFrame } from '../utils/simulation';

interface SimulationHudProps {
  route: RouteResult;
  frame: SimulationFrame;
  roadSign?: ActiveRoadSign | null;
  isPlaying: boolean;
  speedMultiplier: 0.5 | 1 | 2 | 4;
  followCamera: boolean;
  sidebarCollapsed?: boolean;
  onTogglePlay: () => void;
  onRestart: () => void;
  onCycleSpeed: () => void;
  onToggleFollow: () => void;
  onSeekRatio: (ratio: number) => void;
  onPrevStep: () => void;
  onNextStep: () => void;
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
  if (step.kind === 'ferry') return <Anchor className="w-6 h-6" />;
  if (step.kind === 'fly') return <Wind className="w-6 h-6" />;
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
  roadSign,
  isPlaying,
  speedMultiplier,
  followCamera,
  sidebarCollapsed = false,
  onTogglePlay,
  onRestart,
  onCycleSpeed,
  onToggleFollow,
  onSeekRatio,
  onPrevStep,
  onNextStep,
  onStop,
}) => {
  const currentStep = route.steps[frame.currentStepIndex] ?? route.steps[0];
  const nextStep =
    frame.currentStepIndex + 1 < route.steps.length
      ? route.steps[frame.currentStepIndex + 1]
      : null;
  const hasPrevStep = frame.currentStepIndex > 0;
  const hasNextStep = frame.currentStepIndex + 1 < route.steps.length;

  const desktopLeftClass = sidebarCollapsed
    ? 'lg:left-44 lg:right-48'
    : 'lg:left-[472px] lg:right-48';

  const desktopBottomLeftClass = sidebarCollapsed
    ? 'lg:left-40 lg:right-20'
    : 'lg:left-[412px] lg:right-20';

  return (
    <>
      {/* Top Maneuver Banner + Prev/Next Step Controls + Road Sign Auxiliary Display */}
      <div
        className={`pointer-events-none fixed inset-x-0 top-16 md:top-4 md:left-[368px] md:right-48 ${desktopLeftClass} z-20 flex flex-col items-center gap-2 px-3`}
      >
        <div className="pointer-events-auto w-full max-w-md rounded-2xl md:rounded-xl bg-emerald-700 dark:bg-emerald-800 text-white shadow-xl border border-emerald-600/60 overflow-hidden">
          <div className="px-3 py-2.5 sm:px-4 sm:py-3 flex items-center gap-2.5 sm:gap-3">
            <div className="w-11 h-11 rounded-xl bg-emerald-800/80 dark:bg-emerald-900/80 flex items-center justify-center shrink-0">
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

            {/* Step Prev / Next Thumb Buttons (>= 44px on mobile) */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onPrevStep}
                disabled={!hasPrevStep}
                className="min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] rounded-xl bg-emerald-800/70 hover:bg-emerald-800 disabled:opacity-35 disabled:pointer-events-none flex items-center justify-center transition-colors cursor-pointer"
                title="上一步指引"
                aria-label="上一步指引"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={onNextStep}
                disabled={!hasNextStep}
                className="min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] rounded-xl bg-emerald-800/70 hover:bg-emerald-800 disabled:opacity-35 disabled:pointer-events-none flex items-center justify-center transition-colors cursor-pointer"
                title="下一步指引"
                aria-label="下一步指引"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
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

        {/* Highway Exit Overhead Sign (Green) */}
        {!frame.finished && roadSign?.mode === 'highway' && roadSign.highway && (
          <div className="pointer-events-auto w-full max-w-md rounded-xl md:rounded-lg bg-emerald-900 dark:bg-emerald-950 text-white border-2 border-white/85 shadow-lg overflow-hidden">
            <div className="px-3.5 py-1.5 bg-emerald-950/55 border-b border-white/25 flex items-center justify-between gap-2 text-[11px] font-medium text-emerald-100">
              <span className="truncate">{roadSign.highway.highwayName}</span>
              <span className="shrink-0">出口預告路牌</span>
            </div>
            <div className="px-3.5 py-2.5 flex flex-col gap-1.5">
              {roadSign.highway.nextExit && (
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span className="text-[11px] text-emerald-200 shrink-0">下一出口</span>
                    <span className="text-sm sm:text-base font-bold text-white truncate">
                      {roadSign.highway.nextExit.name}
                    </span>
                  </div>
                  {(roadSign.highway.nextExit.isPlannedExit ||
                    roadSign.highway.nextExit.isSystemInterchange) && (
                    <span className="text-[11px] font-semibold text-amber-300 shrink-0">
                      {roadSign.highway.nextExit.isPlannedExit ? '預定駛出' : '系統轉接'}
                    </span>
                  )}
                </div>
              )}
              {roadSign.highway.nextNextExit && (
                <div className="pt-1 border-t border-white/15 flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span className="text-[11px] text-emerald-200/85 shrink-0">下下出口</span>
                    <span className="text-xs sm:text-sm font-semibold text-emerald-50 truncate">
                      {roadSign.highway.nextNextExit.name}
                    </span>
                  </div>
                  {(roadSign.highway.nextNextExit.isPlannedExit ||
                    roadSign.highway.nextNextExit.isSystemInterchange) && (
                    <span className="text-[11px] font-medium text-amber-200 shrink-0">
                      {roadSign.highway.nextNextExit.isPlannedExit ? '預定駛出' : '系統轉接'}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Surface Road Intersection Sign (Blue) */}
        {!frame.finished && roadSign?.mode === 'intersection' && roadSign.intersection && (
          <div className="pointer-events-auto w-full max-w-md rounded-xl md:rounded-lg bg-blue-800 dark:bg-blue-950 text-white border-2 border-white/85 shadow-lg overflow-hidden">
            <div className="px-3.5 py-1.5 bg-blue-900/60 border-b border-white/25 flex items-center justify-between gap-2 text-[11px] text-blue-100">
              <span className="truncate">行駛：{roadSign.intersection.currentRoadName}</span>
              <span className="shrink-0">路口路牌</span>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="flex items-baseline gap-2">
                <span className="text-[11px] text-blue-200 shrink-0">交叉路口</span>
                <span className="text-sm font-bold text-white truncate">
                  {roadSign.intersection.crossRoadNames.join(' · ')}
                </span>
              </div>
              {roadSign.intersection.upcomingTurnLabel && roadSign.intersection.nextRoadName && (
                <div className="mt-1 text-[11px] text-amber-200 truncate">
                  即將 {roadSign.intersection.upcomingTurnLabel} → {roadSign.intersection.nextRoadName}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Compact Status & Playback Dock */}
      <div
        className={`pointer-events-none fixed inset-x-0 bottom-3 md:bottom-4 md:left-[368px] md:right-20 ${desktopBottomLeftClass} z-20 flex flex-col items-center gap-2 px-3`}
      >
        {!followCamera && (
          <button
            type="button"
            onClick={onToggleFollow}
            className="pointer-events-auto min-h-[44px] flex items-center gap-1.5 px-4 py-2 rounded-full md:rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-blue-600 dark:text-blue-400 text-xs font-semibold shadow-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <LocateFixed className="w-4 h-4" />
            <span>重新置中視角</span>
          </button>
        )}

        <div className="pointer-events-auto w-full max-w-md rounded-2xl md:rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-800 shadow-xl px-4 py-3">
          {/* Top row: Total Distance, Remaining Duration & Progress */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {formatRemainingDuration(frame.remainingEstimatedSeconds)}
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="font-medium text-slate-600 dark:text-slate-300 shrink-0">
                總距離 {Math.round(route.totalDistance)} 格
              </span>
            </div>
            <span className="font-mono-num text-slate-500 dark:text-slate-400 shrink-0">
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
              className="w-full h-2 accent-blue-600 cursor-pointer"
            />
          </div>

          {/* Controls row (>= 44px buttons for one-handed mobile use) */}
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={frame.finished ? onRestart : onTogglePlay}
                className="min-h-[44px] lg:min-h-[36px] flex items-center gap-1.5 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors cursor-pointer"
              >
                {frame.finished ? (
                  <>
                    <RotateCcw className="w-4 h-4" />
                    <span>重播</span>
                  </>
                ) : isPlaying ? (
                  <>
                    <Pause className="w-4 h-4" />
                    <span>暫停</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" />
                    <span>繼續</span>
                  </>
                )}
              </button>

              {!frame.finished && (
                <button
                  type="button"
                  onClick={onRestart}
                  className="min-w-[44px] min-h-[44px] lg:min-w-[36px] lg:min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
                  title="從頭開始模擬"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onCycleSpeed}
                className="min-w-[44px] min-h-[44px] lg:min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold font-mono-num transition-colors cursor-pointer"
                title="切換模擬速度"
              >
                {speedMultiplier}x
              </button>
            </div>

            <button
              type="button"
              onClick={onStop}
              className="min-h-[44px] lg:min-h-[36px] flex items-center gap-1.5 px-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/70 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950 text-xs font-semibold transition-colors cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>結束導航</span>
            </button>
          </div>
        </div>
      </div>
    </>
  );
};
