import React from 'react';
import {
  AlertTriangle,
  Anchor,
  ArrowLeftRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  Layers,
  LocateFixed,
  MapPin,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Sparkles,
  Square,
  Wind,
} from 'lucide-react';
import { useI18n } from '../i18n/LanguageContext';
import { AppLanguage } from '../i18n/translations';
import { RouteResult, RouteStep } from '../types/map';
import { ActiveRoadSign } from '../utils/roadSigns';
import { SimulationFrame, SimulationTrack } from '../utils/simulation';

interface SimulationHudProps {
  route: RouteResult;
  frame: SimulationFrame;
  track: SimulationTrack;
  roadSign?: ActiveRoadSign | null;
  isPlaying: boolean;
  speedMultiplier: 0.5 | 1 | 2 | 4;
  followCamera: boolean;
  sidebarCollapsed?: boolean;
  showRemainingDistance?: boolean;
  showDriveTransitionAlert?: boolean;
  onTogglePlay: () => void;
  onRestart: () => void;
  onCycleSpeed: () => void;
  onToggleFollow: () => void;
  onSeekRatio: (ratio: number) => void;
  onPrevStep: () => void;
  onNextStep: () => void;
  onStop: () => void;
}

function formatRemainingDuration(seconds: number, language: AppLanguage): string {
  if (seconds <= 0) {
    return language === 'en'
      ? 'Arrived'
      : language === 'zh-CN'
      ? '已抵达目的地'
      : '已抵達目的地';
  }
  if (seconds < 60) {
    return language === 'en'
      ? `~${seconds}s left`
      : language === 'zh-CN'
      ? `剩余约 ${seconds} 秒`
      : `剩餘約 ${seconds} 秒`;
  }
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  if (language === 'en') return rem > 0 ? `~${mins}m ${rem}s left` : `~${mins}m left`;
  if (language === 'zh-CN') return rem > 0 ? `剩余约 ${mins} 分 ${rem} 秒` : `剩余约 ${mins} 分钟`;
  return rem > 0 ? `剩餘約 ${mins} 分 ${rem} 秒` : `剩餘約 ${mins} 分鐘`;
}

function renderTurnIcon(step?: RouteStep) {
  if (!step) return <ArrowUp className="w-6 h-6" />;
  if (step.kind === 'teleport') return <Sparkles className="w-6 h-6" />;
  if (step.kind === 'ferry') return <Anchor className="w-6 h-6" />;
  if (step.kind === 'fly') return <Wind className="w-6 h-6" />;
  if (step.kind === 'waypoint') return <MapPin className="w-6 h-6" />;
  const t = step.turnLabel;
  if (t === '抵達') return <Flag className="w-6 h-6" />;
  if (t === '迴轉') return <RotateCw className="w-6 h-6" />;
  if (t.includes('左轉')) return <CornerUpLeft className="w-6 h-6" />;
  if (t.includes('右轉')) return <CornerUpRight className="w-6 h-6" />;
  return <ArrowUp className="w-6 h-6" />;
}

const HighwayShieldBadge: React.FC<{ code: string }> = ({ code }) => (
  <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-emerald-700 border border-white text-white font-mono-num text-[11px] font-extrabold leading-none shadow-xs shrink-0">
    {code}
  </span>
);

export const SimulationHud: React.FC<SimulationHudProps> = ({
  route,
  frame,
  track,
  roadSign,
  isPlaying,
  speedMultiplier,
  followCamera,
  sidebarCollapsed = false,
  showRemainingDistance = true,
  showDriveTransitionAlert = true,
  onTogglePlay,
  onRestart,
  onCycleSpeed,
  onToggleFollow,
  onSeekRatio,
  onPrevStep,
  onNextStep,
  onStop,
}) => {
  const { language, localizeText, t } = useI18n();
  const currentStep = route.steps[frame.currentStepIndex] ?? route.steps[0];
  const nextStep =
    frame.currentStepIndex + 1 < route.steps.length
      ? route.steps[frame.currentStepIndex + 1]
      : null;
  const hasPrevStep = frame.currentStepIndex > 0;
  const hasNextStep = frame.currentStepIndex + 1 < route.steps.length;

  const isApproachingTurn =
    showRemainingDistance &&
    !frame.finished &&
    !frame.isTeleporting &&
    frame.distanceToNextTurn > 0 &&
    frame.distanceToNextTurn <= 30;

  // Live distance to next highway exit
  const nextExitDistBlocks =
    showRemainingDistance && roadSign?.mode === 'highway' && roadSign.highway?.nextExit
      ? Math.max(
          0,
          Math.round(
            (track.segmentEndBlocks[roadSign.highway.nextExit.segmentIndex] ??
              frame.currentRouteBlocks) - frame.currentRouteBlocks
          )
        )
      : null;
  const isApproachingExit = nextExitDistBlocks !== null && nextExitDistBlocks <= 30;

  // Live upcoming RHD/LHD drive transition alert (within 95 blocks ahead or 12 blocks past)
  const activeTransitionAlert = React.useMemo(() => {
    if (!showDriveTransitionAlert || frame.finished || !route.driveTransitions || route.driveTransitions.length === 0) {
      return null;
    }
    let best: { text: string; remaining: number } | null = null;
    for (const dt of route.driveTransitions) {
      const delta = dt.distanceAlongRoute - frame.currentRouteBlocks;
      if (delta >= -12 && delta <= 95) {
        if (!best || Math.abs(delta) < Math.abs(best.remaining)) {
          best = { text: dt.alertText, remaining: Math.round(delta) };
        }
      }
    }
    return best;
  }, [frame.currentRouteBlocks, frame.finished, route.driveTransitions, showDriveTransitionAlert]);

  const desktopHudSpanClass = sidebarCollapsed
    ? 'lg:left-[144px] lg:right-[184px]'
    : 'lg:left-[412px] lg:right-[184px]';

  const activeShield = frame.currentHighwayRoute || currentStep?.highwayRoute;

  return (
    <>
      {/* Top Maneuver Banner + Prev/Next Step Controls + Road Sign Auxiliary Display */}
      <div
        className={`pointer-events-none fixed inset-x-0 top-[64px] md:top-4 md:left-[368px] md:right-[184px] ${desktopHudSpanClass} z-20 flex flex-col items-center gap-2 px-3`}
      >
        <div
          className={`pointer-events-auto w-full max-w-md rounded-2xl md:rounded-xl text-white shadow-xl border overflow-hidden transition-colors duration-200 ${
            isApproachingTurn
              ? 'bg-amber-600 dark:bg-amber-700 border-amber-300/80'
              : 'bg-emerald-700 dark:bg-emerald-800 border-emerald-600/60'
          }`}
        >
          <div className="px-3 py-2.5 sm:px-4 sm:py-3 flex items-center gap-2.5 sm:gap-3">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                isApproachingTurn
                  ? 'bg-amber-700/90 dark:bg-amber-800/90 animate-pulse'
                  : 'bg-emerald-800/80 dark:bg-emerald-900/80'
              }`}
            >
              {frame.finished ? (
                <Flag className="w-6 h-6 text-emerald-200" />
              ) : (
                renderTurnIcon(currentStep)
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-white/90 font-medium">
                <span>
                  {frame.finished
                    ? t('simFinished')
                    : currentStep
                    ? `${localizeText(currentStep.turnLabel)} · ${localizeText(currentStep.directionLabel)}`
                    : t('simActive')}
                </span>
                {!frame.finished && frame.currentElevation < 0 && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-cyan-500/30 border border-cyan-300/60 text-[10px] font-semibold text-cyan-100">
                    <Layers className="w-2.5 h-2.5" />
                    {t('undergroundActive')}
                  </span>
                )}
                {!frame.finished && frame.currentElevation > 0 && (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-black/25 text-[10px] font-semibold text-amber-100">
                    {t('elevatedTag')}
                  </span>
                )}
              </div>

              <div className="mt-0.5 flex items-center gap-1.5 min-w-0">
                {!frame.finished && activeShield && <HighwayShieldBadge code={activeShield} />}
                <span className="text-sm sm:text-base font-bold leading-snug truncate">
                  {frame.finished
                    ? `${t('arrivedAt')}${route.destination.label}`
                    : localizeText(currentStep?.roadName || currentStep?.instruction || t('followRoute'))}
                </span>
              </div>

              {showRemainingDistance && !frame.finished && !frame.isTeleporting && (
                <div className="mt-0.5 flex items-center gap-1.5 text-xs font-mono-num">
                  <span
                    className={`font-bold ${
                      isApproachingTurn ? 'text-yellow-100' : 'text-emerald-100'
                    }`}
                  >
                    {language === 'en'
                      ? `${frame.distanceToNextTurn} blk to turn/exit`
                      : localizeText(`距離下一轉彎／出口還有 ${frame.distanceToNextTurn} 格`)}
                  </span>
                  {isApproachingTurn && (
                    <span className="px-1.5 py-0.2 rounded bg-white/25 text-[10px] font-bold">
                      {t('prepareLaneChange')}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Step Prev / Next Thumb Buttons (>= 44px on mobile) */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onPrevStep}
                disabled={!hasPrevStep}
                className={`min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] rounded-xl flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 disabled:pointer-events-none ${
                  isApproachingTurn
                    ? 'bg-amber-700/75 hover:bg-amber-800'
                    : 'bg-emerald-800/70 hover:bg-emerald-800'
                }`}
                title="上一步指引"
                aria-label="上一步指引"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={onNextStep}
                disabled={!hasNextStep}
                className={`min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] rounded-xl flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 disabled:pointer-events-none ${
                  isApproachingTurn
                    ? 'bg-amber-700/75 hover:bg-amber-800'
                    : 'bg-emerald-800/70 hover:bg-emerald-800'
                }`}
                title="下一步指引"
                aria-label="下一步指引"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          </div>

          {!frame.finished && nextStep && (
            <div
              className={`px-4 py-1.5 border-t flex items-center gap-2 text-xs ${
                isApproachingTurn
                  ? 'bg-amber-700/80 border-amber-500/40 text-amber-50'
                  : 'bg-emerald-800/75 dark:bg-emerald-950/60 border-emerald-600/40 text-emerald-100'
              }`}
            >
              <span className="font-semibold shrink-0">{t('nextStepLabel')}</span>
              {nextStep.highwayRoute && <HighwayShieldBadge code={nextStep.highwayRoute} />}
              <span className="truncate">
                {localizeText(nextStep.turnLabel)} · {localizeText(nextStep.roadName)}
              </span>
            </div>
          )}
        </div>

        {/* RHD / LHD Drive Transition Alert Banner */}
        {activeTransitionAlert && (
          <div className="pointer-events-auto w-full max-w-md rounded-xl bg-amber-400 text-slate-950 border-2 border-slate-900 shadow-lg px-3.5 py-2 flex items-center gap-2.5 animate-pulse">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-amber-300 flex items-center justify-center shrink-0">
              <ArrowLeftRight className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-extrabold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{localizeText(activeTransitionAlert.text)}</span>
              </div>
              <div className="text-[11px] font-semibold text-slate-800 font-mono-num">
                {activeTransitionAlert.remaining > 0
                  ? language === 'en'
                    ? `Traffic side changes in ~${activeTransitionAlert.remaining} blk`
                    : localizeText(`前方約 ${activeTransitionAlert.remaining} 格處切換行車方向`)
                  : language === 'en'
                  ? 'Crossing LHD/RHD transition junction'
                  : localizeText('正在通過左右駕切換路口，請注意車道靠向')}
              </div>
            </div>
          </div>
        )}

        {/* Highway Exit Overhead Sign (Green) */}
        {!frame.finished && roadSign?.mode === 'highway' && roadSign.highway && (
          <div
            className={`pointer-events-auto w-full max-w-md rounded-xl md:rounded-lg text-white border-2 shadow-lg overflow-hidden transition-colors ${
              isApproachingExit
                ? 'bg-amber-800 dark:bg-amber-900 border-amber-300'
                : 'bg-emerald-900 dark:bg-emerald-950 border-white/85'
            }`}
          >
            <div className="px-3.5 py-1.5 bg-black/25 border-b border-white/25 flex items-center justify-between gap-2 text-[11px] font-medium text-emerald-100">
              <div className="flex items-center gap-1.5 min-w-0">
                {roadSign.highway.highwayRoute && (
                  <HighwayShieldBadge code={roadSign.highway.highwayRoute} />
                )}
                <span className="truncate">{roadSign.highway.highwayName}</span>
              </div>
              <span className="shrink-0 font-mono-num">
                {nextExitDistBlocks !== null
                  ? `${nextExitDistBlocks} ${t('blocksUnit')}`
                  : t('exitForecastSign')}
              </span>
            </div>
            <div className="px-3.5 py-2.5 flex flex-col gap-1.5">
              {roadSign.highway.nextExit && (
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span className="text-[11px] text-emerald-200 shrink-0">{t('nextExitLabel')}</span>
                    <span className="text-sm sm:text-base font-bold text-white truncate">
                      {roadSign.highway.nextExit.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {nextExitDistBlocks !== null && (
                      <span
                        className={`font-mono-num text-xs font-bold ${
                          isApproachingExit ? 'text-yellow-200' : 'text-emerald-200'
                        }`}
                      >
                        {nextExitDistBlocks} {t('blocksUnit')}
                      </span>
                    )}
                    {(roadSign.highway.nextExit.isPlannedExit ||
                      roadSign.highway.nextExit.isSystemInterchange) && (
                      <span className="text-[11px] font-semibold text-amber-300">
                        {roadSign.highway.nextExit.isPlannedExit
                          ? t('plannedExit')
                          : t('systemInterchange')}
                      </span>
                    )}
                  </div>
                </div>
              )}
              {roadSign.highway.nextNextExit && (
                <div className="pt-1 border-t border-white/15 flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span className="text-[11px] text-emerald-200/85 shrink-0">
                      {t('nextNextExitLabel')}
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-emerald-50 truncate">
                      {roadSign.highway.nextNextExit.name}
                    </span>
                  </div>
                  {(roadSign.highway.nextNextExit.isPlannedExit ||
                    roadSign.highway.nextNextExit.isSystemInterchange) && (
                    <span className="text-[11px] font-medium text-amber-200 shrink-0">
                      {roadSign.highway.nextNextExit.isPlannedExit
                        ? t('plannedExit')
                        : t('systemInterchange')}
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
              <span className="truncate">
                {t('drivingLabel')}
                {roadSign.intersection.currentRoadName}
              </span>
              <span className="shrink-0 font-mono-num">
                {showRemainingDistance && frame.distanceToNextTurn > 0
                  ? `${frame.distanceToNextTurn} ${t('blocksUnit')}`
                  : t('intersectionSignLabel')}
              </span>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="flex items-baseline gap-2">
                <span className="text-[11px] text-blue-200 shrink-0">{t('crossRoadLabel')}</span>
                <span className="text-sm font-bold text-white truncate">
                  {roadSign.intersection.crossRoadNames.join(' · ')}
                </span>
              </div>
              {roadSign.intersection.upcomingTurnLabel && roadSign.intersection.nextRoadName && (
                <div className="mt-1 flex items-center gap-1.5 text-[11px] text-amber-200 truncate">
                  <span>
                    {t('upcomingLabel')} {localizeText(roadSign.intersection.upcomingTurnLabel)} →
                  </span>
                  {roadSign.intersection.nextRoadHighwayRoute && (
                    <HighwayShieldBadge code={roadSign.intersection.nextRoadHighwayRoute} />
                  )}
                  <span className="truncate">{roadSign.intersection.nextRoadName}</span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Compact Status & Playback Dock */}
      <div
        className={`pointer-events-none fixed inset-x-0 bottom-3 md:bottom-4 md:left-[368px] md:right-[184px] ${desktopHudSpanClass} z-20 flex flex-col items-center gap-2 px-3`}
      >
        {!followCamera && (
          <button
            type="button"
            onClick={onToggleFollow}
            className="pointer-events-auto min-h-[44px] flex items-center gap-1.5 px-4 py-2 rounded-full md:rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-blue-600 dark:text-blue-400 text-xs font-semibold shadow-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <LocateFixed className="w-4 h-4" />
            <span>{t('recenterView')}</span>
          </button>
        )}

        <div className="pointer-events-auto w-full max-w-md rounded-2xl md:rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-800 shadow-xl px-4 py-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {formatRemainingDuration(frame.remainingEstimatedSeconds, language)}
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="font-medium text-slate-600 dark:text-slate-300 shrink-0">
                {Math.round(route.totalDistance)} {t('blocksUnit')}
              </span>
            </div>
            <span className="font-mono-num text-slate-500 dark:text-slate-400 shrink-0">
              {Math.round(frame.progressRatio * 100)}%
            </span>
          </div>

          <div className="mt-2">
            <input
              type="range"
              min={0}
              max={1000}
              value={Math.round(frame.progressRatio * 1000)}
              onChange={(e) => onSeekRatio(Number(e.target.value) / 1000)}
              aria-label="Simulation progress"
              className="w-full h-2 accent-blue-600 cursor-pointer"
            />
          </div>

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
                    <span>{t('replayBtn')}</span>
                  </>
                ) : isPlaying ? (
                  <>
                    <Pause className="w-4 h-4" />
                    <span>{t('pauseBtn')}</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" />
                    <span>{t('resumeBtn')}</span>
                  </>
                )}
              </button>

              {!frame.finished && (
                <button
                  type="button"
                  onClick={onRestart}
                  className="min-w-[44px] min-h-[44px] lg:min-w-[36px] lg:min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
                  title={t('replayBtn')}
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onCycleSpeed}
                className="min-w-[44px] min-h-[44px] lg:min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold font-mono-num transition-colors cursor-pointer"
                title="Speed"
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
              <span>{t('endNavBtn')}</span>
            </button>
          </div>
        </div>
      </div>
    </>
  );
};
