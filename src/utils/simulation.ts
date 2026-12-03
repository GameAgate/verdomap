import { Point2D, RouteLegKind, RouteResult, VehicleId } from '../types/map';
import { distance2D } from './geometry';

// Constant simulation speed multiplier over base MC speeds so short and long routes
// always move at the exact same speed per road class (no distance-based scaling).
const SIM_SPEED_MULTIPLIER = 2.8;
const TELEPORT_SIM_SECONDS = 2.2;

export interface SimSpan {
  segmentIndex: number;
  subIndex: number;
  kind: RouteLegKind;
  p0: Point2D;
  p1: Point2D;
  ctrl?: Point2D; // quadratic control point for teleport arcs
  headingRad: number;
  stepIndex: number;
  startSimSec: number;
  endSimSec: number;
  segStartT: number;
  segEndT: number;
}

export interface SimulationTrack {
  spans: SimSpan[];
  totalSimSeconds: number;
  routeEstimatedSeconds: number;
  originPoint: Point2D;
  destPoint: Point2D;
}

export interface SimulationFrame {
  position: Point2D;
  headingRad: number;
  currentStepIndex: number;
  activeSegmentIndex: number;
  activeSegmentT: number;
  isTeleporting: boolean;
  progressRatio: number;
  remainingEstimatedSeconds: number;
  finished: boolean;
}

function getSurfaceMultiplier(vehicles: VehicleId[]): number {
  if (vehicles.includes('horse')) return 1.45;
  if (vehicles.includes('pig')) return 1.15;
  return 1.0;
}

function getSegmentSpeedBlocksPerSec(
  kind: RouteLegKind,
  roadClass: string | undefined,
  vehicles: VehicleId[]
): number {
  if (kind === 'fly') return 24 * SIM_SPEED_MULTIPLIER;
  if (kind === 'ferry') return 16 * SIM_SPEED_MULTIPLIER;
  if (kind === 'metro') return 16 * SIM_SPEED_MULTIPLIER;
  if (kind === 'teleport') return 1;
  if (kind === 'walk') {
    const offroadBase = vehicles.includes('horse') ? 9.0 : vehicles.includes('pig') ? 6.0 : 4.3;
    return offroadBase * SIM_SPEED_MULTIPLIER;
  }
  if (roadClass === 'highway') {
    return 32 * SIM_SPEED_MULTIPLIER;
  }
  const base =
    roadClass === 'expressway'
      ? 15
      : roadClass === 'county'
      ? 10
      : roadClass === 'avenue'
      ? 7.5
      : 5.6;
  return base * getSurfaceMultiplier(vehicles) * SIM_SPEED_MULTIPLIER;
}

export function buildSimulationTrack(
  route: RouteResult,
  vehicles: VehicleId[] = ['pedestrian']
): SimulationTrack {
  const spans: SimSpan[] = [];
  let cursor = 0;

  for (let segIdx = 0; segIdx < route.segments.length; segIdx++) {
    const seg = route.segments[segIdx];
    const pts = seg.points;
    if (pts.length < 2) continue;

    const stepIndex = seg.stepIndex ?? 0;

    if (seg.kind === 'teleport') {
      const p0 = pts[0];
      const p1 = pts[pts.length - 1];
      const dx = p1.x - p0.x;
      const dz = p1.z - p0.z;
      const ctrl: Point2D = {
        x: (p0.x + p1.x) / 2 - dz * 0.22,
        z: (p0.z + p1.z) / 2 + dx * 0.22,
      };
      const dur = TELEPORT_SIM_SECONDS;
      spans.push({
        segmentIndex: segIdx,
        subIndex: 0,
        kind: 'teleport',
        p0,
        p1,
        ctrl,
        headingRad: Math.atan2(dz, dx),
        stepIndex,
        segStartT: 0,
        segEndT: 1,
        startSimSec: cursor,
        endSimSec: cursor + dur,
      });
      cursor += dur;
      continue;
    }

    // Sub-segments inside polyline
    const subLengths: number[] = [];
    let polyTotal = 0;
    for (let k = 0; k < pts.length - 1; k++) {
      const d = distance2D(pts[k], pts[k + 1]);
      subLengths.push(d);
      polyTotal += d;
    }
    if (polyTotal < 0.01) continue;

    const speed = getSegmentSpeedBlocksPerSec(seg.kind, seg.roadClass, vehicles);
    let accum = 0;
    for (let k = 0; k < pts.length - 1; k++) {
      const subLen = subLengths[k];
      if (subLen < 0.01) continue;
      const p0 = pts[k];
      const p1 = pts[k + 1];
      const segStartT = accum / polyTotal;
      accum += subLen;
      const segEndT = accum / polyTotal;
      const dur = Math.max(0.01, subLen / speed);

      spans.push({
        segmentIndex: segIdx,
        subIndex: k,
        kind: seg.kind,
        p0,
        p1,
        headingRad: Math.atan2(p1.z - p0.z, p1.x - p0.x),
        stepIndex,
        segStartT,
        segEndT,
        startSimSec: cursor,
        endSimSec: cursor + dur,
      });
      cursor += dur;
    }
  }

  return {
    spans,
    totalSimSeconds: Math.max(0.5, cursor),
    routeEstimatedSeconds: route.estimatedSeconds,
    originPoint: { x: route.origin.x, z: route.origin.z },
    destPoint: { x: route.destination.x, z: route.destination.z },
  };
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export function evaluateSimulationAt(
  track: SimulationTrack,
  simTimeSec: number
): SimulationFrame {
  if (track.spans.length === 0) {
    return {
      position: track.destPoint,
      headingRad: -Math.PI / 2,
      currentStepIndex: 0,
      activeSegmentIndex: 0,
      activeSegmentT: 1,
      isTeleporting: false,
      progressRatio: 1,
      remainingEstimatedSeconds: 0,
      finished: true,
    };
  }

  const clamped = Math.max(0, Math.min(track.totalSimSeconds, simTimeSec));
  const progressRatio = clamped / track.totalSimSeconds;
  const finished = clamped >= track.totalSimSeconds - 1e-4;

  // Binary or linear search for active span
  let idx = track.spans.length - 1;
  for (let i = 0; i < track.spans.length; i++) {
    if (clamped <= track.spans[i].endSimSec) {
      idx = i;
      break;
    }
  }

  const span = track.spans[idx];
  const dur = Math.max(1e-5, span.endSimSec - span.startSimSec);
  const localT = Math.max(0, Math.min(1, (clamped - span.startSimSec) / dur));

  let position: Point2D;
  let headingRad = span.headingRad;

  if (span.kind === 'teleport' && span.ctrl) {
    // Ease in/out along quadratic Bezier arc
    const easedT = localT < 0.5 ? 2 * localT * localT : 1 - Math.pow(-2 * localT + 2, 2) / 2;
    const omt = 1 - easedT;
    position = {
      x: omt * omt * span.p0.x + 2 * omt * easedT * span.ctrl.x + easedT * easedT * span.p1.x,
      z: omt * omt * span.p0.z + 2 * omt * easedT * span.ctrl.z + easedT * easedT * span.p1.z,
    };
    const tx = 2 * omt * (span.ctrl.x - span.p0.x) + 2 * easedT * (span.p1.x - span.ctrl.x);
    const tz = 2 * omt * (span.ctrl.z - span.p0.z) + 2 * easedT * (span.p1.z - span.ctrl.z);
    if (Math.hypot(tx, tz) > 1e-4) {
      headingRad = Math.atan2(tz, tx);
    }
  } else {
    position = {
      x: span.p0.x + (span.p1.x - span.p0.x) * localT,
      z: span.p0.z + (span.p1.z - span.p0.z) * localT,
    };
    // Smooth corner turn into the next non-teleport span near end of current span
    if (localT > 0.78 && idx + 1 < track.spans.length) {
      const nextSpan = track.spans[idx + 1];
      if (nextSpan.kind !== 'teleport') {
        const blend = ((localT - 0.78) / 0.22) * 0.5;
        headingRad = lerpAngle(span.headingRad, nextSpan.headingRad, blend);
      }
    } else if (localT < 0.22 && idx > 0) {
      const prevSpan = track.spans[idx - 1];
      if (prevSpan.kind !== 'teleport') {
        const blend = (1 - localT / 0.22) * 0.5;
        headingRad = lerpAngle(span.headingRad, prevSpan.headingRad, blend);
      }
    }
  }

  const activeSegmentT = span.segStartT + (span.segEndT - span.segStartT) * localT;
  const remainingEstimatedSeconds = finished
    ? 0
    : Math.max(1, Math.round(track.routeEstimatedSeconds * (1 - progressRatio)));

  return {
    position,
    headingRad,
    currentStepIndex: span.stepIndex,
    activeSegmentIndex: span.segmentIndex,
    activeSegmentT,
    isTeleporting: span.kind === 'teleport',
    progressRatio,
    remainingEstimatedSeconds,
    finished,
  };
}
