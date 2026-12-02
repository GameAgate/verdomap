import { Point2D, RouteLegKind, RouteResult } from '../types/map';
import { distance2D } from './geometry';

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

function getSegmentSpeedBlocksPerSec(kind: RouteLegKind, roadClass?: string): number {
  if (kind === 'walk') return 4.8;
  if (kind === 'metro') return 16;
  if (kind === 'teleport') return 1;
  switch (roadClass) {
    case 'highway':
      return 18;
    case 'expressway':
      return 15;
    case 'county':
      return 10;
    case 'avenue':
      return 7.5;
    default:
      return 5.6;
  }
}

export function buildSimulationTrack(route: RouteResult): SimulationTrack {
  const rawSpans: Array<Omit<SimSpan, 'startSimSec' | 'endSimSec'> & { rawWeight: number }> = [];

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
      rawSpans.push({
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
        rawWeight: 3.2, // crisp fixed-feel arc duration relative to route travel
      });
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

    const speed = getSegmentSpeedBlocksPerSec(seg.kind, seg.roadClass);
    let accum = 0;
    for (let k = 0; k < pts.length - 1; k++) {
      const subLen = subLengths[k];
      if (subLen < 0.01) continue;
      const p0 = pts[k];
      const p1 = pts[k + 1];
      const segStartT = accum / polyTotal;
      accum += subLen;
      const segEndT = accum / polyTotal;

      rawSpans.push({
        segmentIndex: segIdx,
        subIndex: k,
        kind: seg.kind,
        p0,
        p1,
        headingRad: Math.atan2(p1.z - p0.z, p1.x - p0.x),
        stepIndex,
        segStartT,
        segEndT,
        rawWeight: Math.max(0.15, subLen / speed),
      });
    }
  }

  const totalRawWeight = rawSpans.reduce((acc, s) => acc + s.rawWeight, 0);
  // Target snappy simulation duration at 1x speed: ~8s for short routes up to ~22s for long ones
  const targetSimSec =
    rawSpans.length === 0
      ? 1.5
      : Math.max(7.5, Math.min(22, 6.5 + totalRawWeight * 0.095));

  const scale = totalRawWeight > 0 ? targetSimSec / totalRawWeight : 1;
  let cursor = 0;
  const spans: SimSpan[] = rawSpans.map((s) => {
    const dur = s.rawWeight * scale;
    const span: SimSpan = {
      segmentIndex: s.segmentIndex,
      subIndex: s.subIndex,
      kind: s.kind,
      p0: s.p0,
      p1: s.p1,
      ctrl: s.ctrl,
      headingRad: s.headingRad,
      stepIndex: s.stepIndex,
      segStartT: s.segStartT,
      segEndT: s.segEndT,
      startSimSec: cursor,
      endSimSec: cursor + dur,
    };
    cursor += dur;
    return span;
  });

  return {
    spans,
    totalSimSeconds: Math.max(1, cursor),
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
