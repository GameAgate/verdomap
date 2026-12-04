import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUp,
  CornerUpLeft,
  CornerUpRight,
  Crosshair,
  Flag,
  Layers,
  LocateFixed,
  Maximize2,
  Pause,
  Play,
  RotateCw,
  Sparkles,
  Anchor,
  Wind,
  MapPin,
  X,
} from 'lucide-react';
import { MapData, MapHeadingMode, Point2D, RouteResult, RouteStep } from '../types/map';
import { findRegionLabelForPoint, parseCoordinateInput } from '../utils/geometry';
import { ActiveRoadSign } from '../utils/roadSigns';
import { SimulationFrame, SimulationTrack } from '../utils/simulation';

interface MiniRadarHudProps {
  mapData: MapData;
  cameraCenter: Point2D;
  simFrame: SimulationFrame | null;
  simTrack: SimulationTrack | null;
  route: RouteResult | null;
  roadSign: ActiveRoadSign | null;
  trackedPosition: Point2D | null;
  isUndergroundView: boolean;
  isPlaying: boolean;
  headingMode: MapHeadingMode;
  rotationRad: number;
  showRemainingDistance?: boolean;
  showDriveTransitionAlert?: boolean;
  onToggleHeadingMode: () => void;
  onTogglePlay: () => void;
  onStartSimulation?: () => void;
  onSetTrackedPosition: (pt: Point2D | null) => void;
  onRecenterTracked: () => void;
  onExitMiniRadar: () => void;
}

function renderSmallTurnIcon(step?: RouteStep) {
  if (!step) return <ArrowUp className="w-5 h-5" />;
  if (step.kind === 'teleport') return <Sparkles className="w-5 h-5" />;
  if (step.kind === 'ferry') return <Anchor className="w-5 h-5" />;
  if (step.kind === 'fly') return <Wind className="w-5 h-5" />;
  if (step.kind === 'waypoint') return <MapPin className="w-5 h-5" />;
  const t = step.turnLabel;
  if (t === '抵達') return <Flag className="w-5 h-5" />;
  if (t === '迴轉') return <RotateCw className="w-5 h-5" />;
  if (t.includes('左轉')) return <CornerUpLeft className="w-5 h-5" />;
  if (t.includes('右轉')) return <CornerUpRight className="w-5 h-5" />;
  return <ArrowUp className="w-5 h-5" />;
}

export const MiniRadarHud: React.FC<MiniRadarHudProps> = ({
  mapData,
  cameraCenter,
  simFrame,
  simTrack,
  route,
  roadSign,
  trackedPosition,
  isUndergroundView,
  isPlaying,
  headingMode,
  rotationRad,
  showRemainingDistance = true,
  showDriveTransitionAlert = true,
  onToggleHeadingMode,
  onTogglePlay,
  onStartSimulation,
  onSetTrackedPosition,
  onRecenterTracked,
  onExitMiniRadar,
}) => {
  const [coordPopoverOpen, setCoordPopoverOpen] = useState(false);
  const [coordInput, setCoordInput] = useState(
    trackedPosition ? `${Math.round(trackedPosition.x)}, ${Math.round(trackedPosition.z)}` : ''
  );
  const [coordError, setCoordError] = useState<string | null>(null);

  const activePt: Point2D = simFrame?.position ?? trackedPosition ?? cameraCenter;

  const regionName = useMemo(
    () => findRegionLabelForPoint(activePt, mapData.districts, mapData.labels),
    [activePt, mapData.districts, mapData.labels]
  );

  const isFollowHeading = headingMode === 'follow_heading';
  const currentStep =
    simFrame && route ? (route.steps[simFrame.currentStepIndex] ?? route.steps[0]) : null;
  const nextStep =
    simFrame && route && simFrame.currentStepIndex + 1 < route.steps.length
      ? route.steps[simFrame.currentStepIndex + 1]
      : null;

  const isApproachingTurn =
    showRemainingDistance &&
    Boolean(simFrame) &&
    !simFrame!.finished &&
    !simFrame!.isTeleporting &&
    simFrame!.distanceToNextTurn > 0 &&
    simFrame!.distanceToNextTurn <= 30;

  const activeTransition = useMemo(() => {
    if (!showDriveTransitionAlert || !simFrame || !route?.driveTransitions?.length) return null;
    for (const tr of route.driveTransitions) {
      const delta = tr.distanceAlongRoute - simFrame.currentRouteBlocks;
      if (delta >= -12 && delta <= 95) {
        return { transition: tr, remaining: Math.max(0, Math.round(delta)) };
      }
    }
    return null;
  }, [route, showDriveTransitionAlert, simFrame]);

  const nextExitDist =
    showRemainingDistance &&
    simFrame &&
    simTrack &&
    roadSign?.mode === 'highway' &&
    roadSign.highway?.nextExit
      ? Math.max(
          0,
          Math.round(
            (simTrack.segmentEndBlocks[roadSign.highway.nextExit.segmentIndex] ??
              simFrame.currentRouteBlocks) - simFrame.currentRouteBlocks
          )
        )
      : null;

  const handleApplyCoord = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseCoordinateInput(coordInput);
    if (!parsed) {
      setCoordError('格式範例：-1996, 2750');
      return;
    }
    setCoordError(null);
    onSetTrackedPosition(parsed);
    setCoordPopoverOpen(false);
  };

  return (
    <>
      {/* Top-left: Compass + Region + Coords + Underground/Overpass Pill */}
      <div className="fixed top-3 left-3 z-30 flex items-center gap-2 max-w-[calc(100vw-11rem)]">
        <button
          type="button"
          onClick={onToggleHeadingMode}
          title={
            isFollowHeading
              ? '目前：顯示位置與朝向（點擊切換鎖定北方）'
              : '目前：鎖定北方（點擊切換顯示位置與朝向）'
          }
          className={`w-10 h-10 rounded-full bg-slate-900/90 backdrop-blur-md border shadow-lg flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
            isFollowHeading ? 'border-blue-500 ring-2 ring-blue-500/30' : 'border-slate-700/80'
          }`}
        >
          <div
            className="relative w-6 h-6 flex items-center justify-center transition-transform duration-150"
            style={{ transform: `rotate(${rotationRad}rad)` }}
          >
            <svg viewBox="0 0 32 32" className="w-6 h-6" aria-hidden="true">
              <circle cx="16" cy="16" r="13" fill="none" stroke="#334155" strokeWidth="1.2" />
              <polygon points="16,4 19.5,16 12.5,16" fill="#EF4444" />
              <polygon points="16,28 19.5,16 12.5,16" fill="#64748B" />
              <circle cx="16" cy="16" r="2" fill="#E2E8F0" />
            </svg>
            <span className="pointer-events-none absolute -top-0.5 text-[7px] font-extrabold leading-none text-rose-400">
              N
            </span>
          </div>
        </button>

        <div className="min-w-0 rounded-xl bg-slate-900/90 backdrop-blur-md border border-slate-700/80 shadow-lg px-3 py-1.5 text-white">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs sm:text-sm font-bold truncate max-w-[180px] sm:max-w-xs">
              {regionName}
            </span>
            {isUndergroundView && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-[10px] font-semibold">
                <Layers className="w-2.5 h-2.5" />
                地下道透視
              </span>
            )}
            {!isUndergroundView && simFrame && simFrame.currentElevation > 0 && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/50 text-violet-200 text-[10px] font-semibold">
                高架路段
              </span>
            )}
          </div>
          <div className="text-[11px] font-mono-num text-slate-300 leading-tight">
            ({Math.round(activePt.x)}, {Math.round(activePt.z)})
            {trackedPosition && !simFrame && (
              <span className="ml-1.5 text-amber-300 font-sans">自訂追蹤位置</span>
            )}
          </div>
        </div>
      </div>

      {/* Top-right: Position Input, Recenter, Play/Pause, Exit Mini Radar */}
      <div className="fixed top-3 right-3 z-30 flex flex-col items-end gap-2">
        <div className="flex items-center gap-1.5">
          {(trackedPosition || simFrame) && (
            <button
              type="button"
              onClick={onRecenterTracked}
              title="對中目前位置"
              className="w-9 h-9 rounded-xl bg-slate-900/90 backdrop-blur-md border border-slate-700/80 text-slate-200 hover:bg-slate-800 shadow-lg flex items-center justify-center cursor-pointer"
            >
              <LocateFixed className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setCoordInput(
                trackedPosition
                  ? `${Math.round(trackedPosition.x)}, ${Math.round(trackedPosition.z)}`
                  : `${Math.round(activePt.x)}, ${Math.round(activePt.z)}`
              );
              setCoordError(null);
              setCoordPopoverOpen((v) => !v);
            }}
            title="手動輸入目前玩家 MC 座標"
            className={`h-9 px-2.5 rounded-xl backdrop-blur-md border shadow-lg flex items-center gap-1.5 text-xs font-medium cursor-pointer transition-colors ${
              coordPopoverOpen || trackedPosition
                ? 'bg-amber-600/95 border-amber-400 text-white'
                : 'bg-slate-900/90 border-slate-700/80 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">座標</span>
          </button>

          {simFrame && route && (
            <button
              type="button"
              onClick={onTogglePlay}
              title={isPlaying ? '暫停模擬' : '繼續模擬'}
              className="w-9 h-9 rounded-xl bg-blue-600/95 hover:bg-blue-500 border border-blue-400/60 text-white shadow-lg flex items-center justify-center cursor-pointer"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
          )}

          <button
            type="button"
            onClick={onExitMiniRadar}
            title="退出迷你雷達模式"
            className="h-9 px-2.5 sm:px-3 rounded-xl bg-slate-900/90 backdrop-blur-md border border-slate-700/80 text-white hover:bg-slate-800 shadow-lg flex items-center gap-1.5 text-xs font-medium cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>返回完整介面</span>
          </button>
        </div>

        {coordPopoverOpen && (
          <form
            onSubmit={handleApplyCoord}
            className="w-64 rounded-xl bg-slate-900/95 backdrop-blur-md border border-slate-700 shadow-xl p-3 text-white"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-200">設定目前 MC 座標</span>
              <button
                type="button"
                onClick={() => setCoordPopoverOpen(false)}
                className="p-0.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <input
              type="text"
              value={coordInput}
              onChange={(e) => setCoordInput(e.target.value)}
              placeholder="X, Z（例：-2800, 3200）"
              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-mono-num text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {coordError && <div className="mt-1 text-[11px] text-rose-400">{coordError}</div>}
            <div className="mt-2 flex items-center gap-1.5">
              <button
                type="submit"
                className="flex-1 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium cursor-pointer"
              >
                更新位置
              </button>
              {trackedPosition && (
                <button
                  type="button"
                  onClick={() => {
                    onSetTrackedPosition(null);
                    setCoordPopoverOpen(false);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
                >
                  清除
                </button>
              )}
            </div>
          </form>
        )}
      </div>

      {/* Bottom Compact Road Sign & Countdown Bar */}
      {(simFrame && route) || route ? (
        <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-30 w-[calc(100vw-1.5rem)] max-w-md flex flex-col gap-1.5">
          {activeTransition && (
            <div className="rounded-xl bg-amber-500 text-slate-950 px-3 py-1.5 shadow-lg border border-amber-300 flex items-center justify-between gap-2 animate-pulse">
              <div className="flex items-center gap-1.5 text-xs font-bold min-w-0">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span className="truncate">{activeTransition.transition.alertText}</span>
              </div>
              <span className="text-[11px] font-mono-num font-bold shrink-0">
                {activeTransition.remaining > 0 ? `${activeTransition.remaining} 格` : '切換中'}
              </span>
            </div>
          )}

          {simFrame && route ? (
            <div
              className={`rounded-2xl backdrop-blur-md border shadow-xl px-3.5 py-2.5 text-white transition-colors ${
                isApproachingTurn
                  ? 'bg-amber-950/95 border-amber-500/80'
                  : 'bg-slate-900/92 border-slate-700/80'
              }`}
            >
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    isApproachingTurn ? 'bg-amber-500 text-slate-950' : 'bg-blue-600/90 text-white'
                  }`}
                >
                  {renderSmallTurnIcon(currentStep ?? undefined)}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(frameHighwayShield(simFrame.currentHighwayRoute, currentStep?.highwayRoute)) && (
                      <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-emerald-700 border border-white text-white font-mono-num text-[10px] font-extrabold leading-none shrink-0">
                        {frameHighwayShield(simFrame.currentHighwayRoute, currentStep?.highwayRoute)}
                      </span>
                    )}
                    <span className="text-sm font-bold truncate">
                      {currentStep?.roadName || currentStep?.turnLabel || '沿路線前進'}
                    </span>
                  </div>

                  <div className="mt-0.5 flex items-center justify-between gap-2 text-xs">
                    {simFrame.finished ? (
                      <span className="text-emerald-300 font-semibold">已抵達目的地</span>
                    ) : showRemainingDistance ? (
                      <span
                        className={`font-mono-num font-bold ${
                          isApproachingTurn ? 'text-amber-300' : 'text-blue-300'
                        }`}
                      >
                        距離下一轉彎／出口還有 {simFrame.distanceToNextTurn} 格
                      </span>
                    ) : (
                      <span className="text-slate-300 truncate">
                        {currentStep ? `${currentStep.turnLabel} · ${currentStep.directionLabel}` : '沿路線前進'}
                      </span>
                    )}
                    {nextStep && !simFrame.finished && (
                      <span className="text-slate-400 truncate max-w-[130px] text-[11px]">
                        接下來：{nextStep.turnLabel}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {roadSign?.mode === 'highway' && roadSign.highway?.nextExit && (
                <div className="mt-2 pt-1.5 border-t border-white/10 flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 text-emerald-300 font-medium truncate">
                    <ArrowLeftRight className="w-3 h-3 shrink-0" />
                    <span className="truncate">下個出口：{roadSign.highway.nextExit.name}</span>
                  </div>
                  {nextExitDist !== null && (
                    <span className="font-mono-num font-bold text-emerald-200 shrink-0">
                      {nextExitDist} 格
                    </span>
                  )}
                </div>
              )}

              {roadSign?.mode === 'intersection' && roadSign.intersection && (
                <div className="mt-2 pt-1.5 border-t border-white/10 flex items-center justify-between gap-2 text-[11px] text-slate-300">
                  <span className="truncate">
                    前方路口：{roadSign.intersection.crossRoadNames.join(' ／ ')}
                  </span>
                </div>
              )}
            </div>
          ) : (
            route && (
              <div className="rounded-2xl bg-slate-900/90 backdrop-blur-md border border-slate-700/80 shadow-xl px-3.5 py-2.5 text-white flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">
                    {route.origin.label} → {route.destination.label}
                  </div>
                  <div className="text-[11px] font-mono-num text-slate-300">
                    總距離 {Math.round(route.totalDistance)} 格
                  </div>
                </div>
                {onStartSimulation && route.segments.length > 0 && (
                  <button
                    type="button"
                    onClick={onStartSimulation}
                    className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    開始模擬
                  </button>
                )}
              </div>
            )
          )}
        </div>
      ) : null}
    </>
  );
};

function frameHighwayShield(a?: string, b?: string): string | undefined {
  return a || b;
}
