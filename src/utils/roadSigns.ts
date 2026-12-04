import { Point2D, RouteResult } from '../types/map';
import { GraphNode, RoadGraph, extractHighwayRoute } from './graph';

export interface UpcomingExitInfo {
  name: string;
  isPlannedExit: boolean;
  isSystemInterchange: boolean;
  segmentIndex: number;
}

export interface HighwaySignData {
  highwayName: string;
  highwayRoute?: string;
  nextExit: UpcomingExitInfo | null;
  nextNextExit: UpcomingExitInfo | null;
}

export interface IntersectionSignData {
  currentRoadName: string;
  crossRoadNames: string[];
  upcomingTurnLabel?: string;
  nextRoadName?: string;
  nextRoadHighwayRoute?: string;
  nextTurnSegmentIndex?: number;
}

export interface ActiveRoadSign {
  mode: 'highway' | 'intersection';
  highway?: HighwaySignData;
  intersection?: IntersectionSignData;
}

function formatInterchangeSignName(name: string): string {
  if (/(交流道|系統|端|出口)$/.test(name)) return name;
  return `${name}交流道`;
}

function coordKey(pt: Point2D): string {
  return `${Math.round(pt.x * 10) / 10},${Math.round(pt.z * 10) / 10}`;
}

export interface RouteSignLookup {
  coordToNodes: Map<string, GraphNode[]>;
}

export function createRouteSignLookup(graph: RoadGraph): RouteSignLookup {
  const coordToNodes = new Map<string, GraphNode[]>();
  for (const node of graph.nodes.values()) {
    const key = coordKey(node);
    const list = coordToNodes.get(key) ?? [];
    list.push(node);
    coordToNodes.set(key, list);
  }
  return { coordToNodes };
}

function getInterchangeAtPoint(
  pt: Point2D,
  lookup: RouteSignLookup
): { name: string; isSystem: boolean } | null {
  const nodes = lookup.coordToNodes.get(coordKey(pt));
  if (!nodes) return null;
  for (const n of nodes) {
    if (n.isInterchange && n.interchangeName) {
      const formatted = formatInterchangeSignName(n.interchangeName);
      return {
        name: formatted,
        isSystem: formatted.includes('系統'),
      };
    }
  }
  return null;
}

function isUnnamedGenericRoad(name: string): boolean {
  const t = name.trim();
  return !t || t === '一般道路' || t === '未命名道路';
}

function getCrossRoadsAtPoint(
  pt: Point2D,
  currentRoadName: string,
  graph: RoadGraph,
  lookup: RouteSignLookup
): { namedCrossRoads: string[]; totalConnectedRoads: number } {
  const nodes = lookup.coordToNodes.get(coordKey(pt));
  if (!nodes) return { namedCrossRoads: [], totalConnectedRoads: 0 };

  let matchingNodes = nodes.filter((n) =>
    (graph.adj.get(n.id) ?? []).some((e) => e.name === currentRoadName)
  );
  if (matchingNodes.length === 0) {
    matchingNodes = nodes.filter((n) => !n.id.includes('__sep'));
  }

  const allDistinctNames = new Set<string>();
  const namedCrossSet = new Set<string>();

  for (const n of matchingNodes) {
    const edges = graph.adj.get(n.id) ?? [];
    for (const e of edges) {
      if (e.isInterchangeRamp || e.isConnector) continue;
      if (e.roadClass === 'highway') continue;
      allDistinctNames.add(e.name);
      if (e.name !== currentRoadName && !isUnnamedGenericRoad(e.name)) {
        namedCrossSet.add(e.name);
      }
    }
  }

  return {
    namedCrossRoads: Array.from(namedCrossSet),
    totalConnectedRoads: allDistinctNames.size,
  };
}

export function getActiveRoadSign(
  route: RouteResult,
  activeSegmentIndex: number,
  graph: RoadGraph,
  lookup: RouteSignLookup,
  options: {
    showHighwayExitSign: boolean;
    showIntersectionSign: boolean;
  }
): ActiveRoadSign | null {
  const seg = route.segments[activeSegmentIndex];
  if (!seg || seg.kind !== 'road') return null;

  // 1. Highway Exit Signage (Next Exit & Next-Next Exit)
  if (seg.roadClass === 'highway') {
    if (!options.showHighwayExitSign) return null;

    const upcomingExits: UpcomingExitInfo[] = [];
    const seenNames = new Set<string>();
    const hwRoute = extractHighwayRoute(seg.roadClass, seg.roadName, seg.highwayRoute);

    for (let i = activeSegmentIndex; i < route.segments.length; i++) {
      const s = route.segments[i];
      if (s.kind !== 'road' || s.roadClass !== 'highway') break;

      const endPt = s.points[s.points.length - 1];
      const ic = getInterchangeAtPoint(endPt, lookup);
      const nextSeg = route.segments[i + 1];
      const isLeavingHighway = !nextSeg || nextSeg.kind !== 'road' || nextSeg.roadClass !== 'highway';

      if (ic && !seenNames.has(ic.name)) {
        seenNames.add(ic.name);
        upcomingExits.push({
          name: ic.name,
          isPlannedExit: isLeavingHighway,
          isSystemInterchange: ic.isSystem,
          segmentIndex: i,
        });
      } else if (isLeavingHighway && upcomingExits.length === 0) {
        const fallbackName = nextSeg?.roadName ? `${nextSeg.roadName}方向` : '前方出口';
        upcomingExits.push({
          name: fallbackName,
          isPlannedExit: true,
          isSystemInterchange: false,
          segmentIndex: i,
        });
      }

      if (upcomingExits.length >= 2) break;
    }

    if (upcomingExits.length === 0) return null;

    return {
      mode: 'highway',
      highway: {
        highwayName: seg.roadName,
        highwayRoute: hwRoute,
        nextExit: upcomingExits[0] ?? null,
        nextNextExit: upcomingExits[1] ?? null,
      },
    };
  }

  // 2. Surface Road Intersection Signage (Upcoming cross street name)
  if (!options.showIntersectionSign) return null;

  const currentRoadName = seg.roadName;
  const activeStep = seg.stepIndex !== undefined ? route.steps[seg.stepIndex] : undefined;
  const nextStep =
    seg.stepIndex !== undefined && seg.stepIndex + 1 < route.steps.length
      ? route.steps[seg.stepIndex + 1]
      : undefined;

  for (let i = activeSegmentIndex; i < route.segments.length; i++) {
    const s = route.segments[i];
    if (s.kind !== 'road' || s.roadClass === 'highway') break;
    if (s.roadName !== currentRoadName && i > activeSegmentIndex) break;

    const endPt = s.points[s.points.length - 1];
    const { namedCrossRoads, totalConnectedRoads } = getCrossRoadsAtPoint(
      endPt,
      currentRoadName,
      graph,
      lookup
    );

    const nextSeg = route.segments[i + 1];
    const roadChangesHere = Boolean(
      nextSeg &&
        nextSeg.kind === 'road' &&
        nextSeg.roadName !== currentRoadName
    );

    if (namedCrossRoads.length > 0 || roadChangesHere || totalConnectedRoads >= 3) {
      const displayCross =
        namedCrossRoads.length > 0
          ? namedCrossRoads.slice(0, 3)
          : roadChangesHere && nextSeg
          ? [nextSeg.roadName]
          : ['一般交叉路口'];

      const isFinalLegOnThisRoad = !nextSeg || nextSeg.kind !== 'road' || nextSeg.roadName !== currentRoadName;
      const upcomingTurnLabel =
        isFinalLegOnThisRoad && nextStep && nextStep.kind === 'road'
          ? nextStep.turnLabel
          : activeStep?.turnLabel;

      return {
        mode: 'intersection',
        intersection: {
          currentRoadName,
          crossRoadNames: displayCross,
          upcomingTurnLabel:
            isFinalLegOnThisRoad && nextStep?.kind === 'road' ? upcomingTurnLabel : undefined,
          nextRoadName:
            isFinalLegOnThisRoad && nextStep?.kind === 'road' ? nextStep.roadName : undefined,
          nextRoadHighwayRoute:
            isFinalLegOnThisRoad && nextStep?.kind === 'road' ? nextStep.highwayRoute : undefined,
          nextTurnSegmentIndex: i,
        },
      };
    }
  }

  return null;
}
