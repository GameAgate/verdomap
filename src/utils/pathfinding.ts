import {
  DriveTransitionEvent,
  DriveTransitionMarker,
  LocationTarget,
  MapBuilding,
  MapData,
  Point2D,
  RoutePreference,
  RouteResult,
  RouteSegment,
  RouteStep,
  VehicleId,
} from '../types/map';
import {
  distance2D,
  distancePointToPolyline,
  getCompassDirection,
  getTurnLabel,
  projectPointOnSegment,
} from './geometry';
import {
  GraphEdge,
  GraphNode,
  RoadGraph,
  extractHighwayRoute,
  isGradeSeparatedRoadClass,
} from './graph';

// Strictly allowed port-to-port ferry pairs:
// 費雪 <-> 天童 (河口止港 <-> 天童碼頭) & 斯和 <-> 青野 (斯和港 <-> 青野港)
const FERRY_PORT_PAIRS: ReadonlyArray<[string, string]> = [
  ['河口止港', '天童碼頭'],
  ['斯和港', '青野港'],
];

interface OverlayEdge extends GraphEdge {
  isWalkOverlay?: boolean;
  isFerry?: boolean;
  walkLabel?: string;
}

interface SnapAnchor {
  virtualId: string;
  originalPoint: Point2D;
  snappedPoint: Point2D;
  walkDistance: number;
  attachedEdge?: GraphEdge;
}

export interface NearbyRouteService {
  building: MapBuilding;
  distanceToRoute: number;
  alongDistance: number;
}

function isClosedRoadEdge(edge: GraphEdge): boolean {
  return edge.name.startsWith('封閉中');
}

function formatDriveTransitionAlert(type: string): string {
  if (type === 'lhd_to_rhd') return '前方靠左行駛 → 靠右行駛切換（LHD → RHD）';
  if (type === 'rhd_to_lhd') return '前方靠左 / 靠右行駛切換（RHD ↔ LHD）';
  return '前方行車靠向切換提醒';
}

function findNearestRoadSnap(
  pt: Point2D,
  graph: RoadGraph,
  virtualId: string,
  avoidClosedRoads = false
): SnapAnchor {
  let bestDist = Infinity;
  let bestPoint: Point2D = { x: pt.x, z: pt.z };
  let bestEdge: GraphEdge | undefined;

  for (const edge of graph.edges) {
    if (edge.isConnector) continue;
    if (isGradeSeparatedRoadClass(edge.roadClass)) continue;
    if (avoidClosedRoads && isClosedRoadEdge(edge)) continue;

    const a = graph.nodes.get(edge.from);
    const b = graph.nodes.get(edge.to);
    if (!a || !b) continue;
    const proj = projectPointOnSegment(pt, a, b);
    if (proj.distance < bestDist) {
      bestDist = proj.distance;
      bestPoint = proj.point;
      bestEdge = edge;
    }
  }

  if (!bestEdge) {
    for (const node of graph.nodes.values()) {
      const d = distance2D(pt, node);
      if (d < bestDist) {
        bestDist = d;
        bestPoint = { x: node.x, z: node.z };
      }
    }
  }

  return {
    virtualId,
    originalPoint: pt,
    snappedPoint: bestPoint,
    walkDistance: bestDist,
    attachedEdge: bestEdge,
  };
}

function canTraverseEdge(
  edge: OverlayEdge,
  vehicles: VehicleId[],
  avoidClosedRoads: boolean
): boolean {
  if (edge.isWalkOverlay) return true;
  if (edge.isFerry) return vehicles.includes('boat');
  if (avoidClosedRoads && isClosedRoadEdge(edge)) return false;
  if (edge.roadClass === 'highway') {
    return vehicles.includes('ice_boat');
  }
  return true;
}

function getSurfaceSpeedMultiplier(vehicles: VehicleId[]): number {
  if (vehicles.includes('horse')) return 1.45;
  if (vehicles.includes('pig')) return 1.15;
  return 1.0;
}

function getOffroadSpeed(vehicles: VehicleId[]): number {
  if (vehicles.includes('horse')) return 9.0;
  if (vehicles.includes('pig')) return 6.0;
  return 4.3;
}

function getRoadSpeedBlocksPerSec(roadClass: string | undefined, vehicles: VehicleId[]): number {
  if (roadClass === 'highway') {
    return 32;
  }
  const base =
    roadClass === 'expressway'
      ? 15
      : roadClass === 'county'
      ? 10
      : roadClass === 'avenue'
      ? 7.5
      : 5.6;
  return base * getSurfaceSpeedMultiplier(vehicles);
}

function edgeCost(
  edge: OverlayEdge,
  preference: RoutePreference,
  vehicles: VehicleId[]
): number {
  const len = Math.max(0.05, edge.length);
  if (preference === 'shortest') {
    return len;
  }
  if (edge.isWalkOverlay) {
    return len * (50 / 25);
  }
  if (edge.isFerry) {
    return len * (50 / 120);
  }
  const baseWeight = Math.max(10, edge.speedWeight || 30);
  const effectiveWeight =
    edge.roadClass === 'highway'
      ? Math.max(baseWeight, 160)
      : baseWeight * getSurfaceSpeedMultiplier(vehicles);
  const closedPenalty = isClosedRoadEdge(edge) ? 2.8 : 1.0;
  return len * (50 / effectiveWeight) * closedPenalty;
}

interface AStarStep {
  nodeId: string;
  edge?: OverlayEdge;
}

function runAStar(
  startId: string,
  goalId: string,
  nodes: Map<string, GraphNode>,
  adj: Map<string, OverlayEdge[]>,
  preference: RoutePreference,
  vehicles: VehicleId[],
  avoidClosedRoads: boolean
): { path: AStarStep[]; cost: number } | null {
  const goalNode = nodes.get(goalId);
  if (!goalNode || !nodes.has(startId)) return null;

  const maxSpeedFactor = preference === 'shortest' ? 1.0 : 50 / 200;

  const gScore = new Map<string, number>();
  const fScore = new Map<string, number>();
  const cameFrom = new Map<string, { prev: string; edge: OverlayEdge }>();
  const openSet = new Set<string>([startId]);
  const closedSet = new Set<string>();

  gScore.set(startId, 0);
  const startNode = nodes.get(startId)!;
  fScore.set(startId, distance2D(startNode, goalNode) * maxSpeedFactor);

  while (openSet.size > 0) {
    let current = '';
    let bestF = Infinity;
    for (const id of openSet) {
      const f = fScore.get(id) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        current = id;
      }
    }

    if (current === goalId) {
      const path: AStarStep[] = [];
      let curr: string | undefined = goalId;
      while (curr) {
        const prevInfo = cameFrom.get(curr);
        path.push({ nodeId: curr, edge: prevInfo?.edge });
        curr = prevInfo?.prev;
      }
      path.reverse();
      return { path, cost: gScore.get(goalId) ?? 0 };
    }

    openSet.delete(current);
    closedSet.add(current);

    const neighbors = adj.get(current) ?? [];
    const currentG = gScore.get(current) ?? Infinity;
    const prevWasRamp = Boolean(cameFrom.get(current)?.edge?.isInterchangeRamp);

    for (const edge of neighbors) {
      if (!canTraverseEdge(edge, vehicles, avoidClosedRoads)) continue;
      if (prevWasRamp && edge.isInterchangeRamp) continue;
      const nxt = edge.to;
      if (closedSet.has(nxt)) continue;

      const tentativeG = currentG + edgeCost(edge, preference, vehicles);
      if (tentativeG < (gScore.get(nxt) ?? Infinity)) {
        cameFrom.set(nxt, { prev: current, edge });
        gScore.set(nxt, tentativeG);
        const nxtNode = nodes.get(nxt)!;
        const h = distance2D(nxtNode, goalNode) * maxSpeedFactor;
        fScore.set(nxt, tentativeG + h);
        openSet.add(nxt);
      }
    }
  }

  return null;
}

function getValidFerryPairs(buildings: MapBuilding[]): Array<[MapBuilding, MapBuilding]> {
  const portBuildings = buildings.filter((b) => b.type === 'port');
  const findPort = (name: string) =>
    portBuildings.find((b) => b.name.trim() === name) ??
    buildings.find((b) => b.name.trim() === name);

  const pairs: Array<[MapBuilding, MapBuilding]> = [];
  for (const [nameA, nameB] of FERRY_PORT_PAIRS) {
    const a = findPort(nameA);
    const b = findPort(nameB);
    if (a && b && a.id !== b.id) {
      pairs.push([a, b]);
    }
  }
  return pairs;
}

function buildOverlayGraphAndRun(
  originPt: Point2D,
  destPt: Point2D,
  baseGraph: RoadGraph,
  mapData: MapData,
  preference: RoutePreference,
  vehicles: VehicleId[],
  avoidClosedRoads: boolean
): {
  segments: RouteSegment[];
  totalCost: number;
} | null {
  const startSnap = findNearestRoadSnap(originPt, baseGraph, '__snap_start', avoidClosedRoads);
  const endSnap = findNearestRoadSnap(destPt, baseGraph, '__snap_end', avoidClosedRoads);

  const overlayNodes = new Map(baseGraph.nodes);
  const overlayAdj = new Map<string, OverlayEdge[]>();

  const getAdj = (id: string): OverlayEdge[] => {
    if (!overlayAdj.has(id)) {
      overlayAdj.set(id, [...((baseGraph.adj.get(id) ?? []) as OverlayEdge[])]);
    }
    return overlayAdj.get(id)!;
  };

  const addOverlayEdge = (e: OverlayEdge) => {
    getAdj(e.from).push(e);
    if (!e.oneWay) {
      getAdj(e.to).push({ ...e, from: e.to, to: e.from });
    }
  };

  const originNodeId = '__origin_pt';
  const destNodeId = '__dest_pt';

  overlayNodes.set(originNodeId, {
    id: originNodeId,
    x: originPt.x,
    z: originPt.z,
    isVirtual: true,
  });
  overlayNodes.set(destNodeId, {
    id: destNodeId,
    x: destPt.x,
    z: destPt.z,
    isVirtual: true,
  });
  overlayNodes.set(startSnap.virtualId, {
    id: startSnap.virtualId,
    x: startSnap.snappedPoint.x,
    z: startSnap.snappedPoint.z,
    isVirtual: true,
  });
  overlayNodes.set(endSnap.virtualId, {
    id: endSnap.virtualId,
    x: endSnap.snappedPoint.x,
    z: endSnap.snappedPoint.z,
    isVirtual: true,
  });

  const attachSnap = (snap: SnapAnchor) => {
    if (!snap.attachedEdge) return;
    const e = snap.attachedEdge;
    const nodeA = overlayNodes.get(e.from)!;
    const nodeB = overlayNodes.get(e.to)!;
    const dA = distance2D(snap.snappedPoint, nodeA);
    const dB = distance2D(snap.snappedPoint, nodeB);

    addOverlayEdge({
      id: `${snap.virtualId}_to`,
      from: snap.virtualId,
      to: e.to,
      roadClass: e.roadClass,
      name: e.name,
      length: Math.max(0.05, dB),
      speedWeight: e.speedWeight,
      oneWay: e.oneWay,
      elevation: e.elevation,
      highwayRoute: e.highwayRoute,
    });
    addOverlayEdge({
      id: `${snap.virtualId}_from`,
      from: e.from,
      to: snap.virtualId,
      roadClass: e.roadClass,
      name: e.name,
      length: Math.max(0.05, dA),
      speedWeight: e.speedWeight,
      oneWay: e.oneWay,
      elevation: e.elevation,
      highwayRoute: e.highwayRoute,
    });
  };

  const allSnaps: SnapAnchor[] = [startSnap, endSnap];
  attachSnap(startSnap);
  attachSnap(endSnap);

  addOverlayEdge({
    id: '__origin_to_snap',
    from: originNodeId,
    to: startSnap.virtualId,
    roadClass: 'local',
    name: '步行接駁道路',
    walkLabel: '步行接駁道路',
    length: Math.max(0.05, startSnap.walkDistance),
    speedWeight: 25,
    oneWay: true,
    elevation: 0,
    isWalkOverlay: true,
  });
  addOverlayEdge({
    id: '__snap_to_dest',
    from: endSnap.virtualId,
    to: destNodeId,
    roadClass: 'local',
    name: '步行抵達目的地',
    walkLabel: '步行抵達目的地',
    length: Math.max(0.05, endSnap.walkDistance),
    speedWeight: 25,
    oneWay: true,
    elevation: 0,
    isWalkOverlay: true,
  });

  if (vehicles.includes('boat')) {
    const pairs = getValidFerryPairs(mapData.buildings);
    const portNodeMap = new Map<string, { building: MapBuilding; nodeId: string }>();

    const ensurePortConnected = (b: MapBuilding): string => {
      const existing = portNodeMap.get(b.id);
      if (existing) return existing.nodeId;

      const portNodeId = `__port_${b.id}`;
      const portPt: Point2D = { x: b.x, z: b.z };
      overlayNodes.set(portNodeId, {
        id: portNodeId,
        x: b.x,
        z: b.z,
        isVirtual: true,
      });

      const pSnap = findNearestRoadSnap(portPt, baseGraph, `__portsnap_${b.id}`, avoidClosedRoads);
      overlayNodes.set(pSnap.virtualId, {
        id: pSnap.virtualId,
        x: pSnap.snappedPoint.x,
        z: pSnap.snappedPoint.z,
        isVirtual: true,
      });
      attachSnap(pSnap);
      allSnaps.push(pSnap);

      addOverlayEdge({
        id: `__road_to_port_${b.id}`,
        from: pSnap.virtualId,
        to: portNodeId,
        roadClass: 'local',
        name: `前往「${b.name}」乘船`,
        walkLabel: `前往「${b.name}」乘船`,
        length: Math.max(0.05, pSnap.walkDistance),
        speedWeight: 25,
        oneWay: true,
        elevation: 0,
        isWalkOverlay: true,
      });
      addOverlayEdge({
        id: `__port_to_road_${b.id}`,
        from: portNodeId,
        to: pSnap.virtualId,
        roadClass: 'local',
        name: `從「${b.name}」下船接駁道路`,
        walkLabel: `從「${b.name}」下船接駁道路`,
        length: Math.max(0.05, pSnap.walkDistance),
        speedWeight: 25,
        oneWay: true,
        elevation: 0,
        isWalkOverlay: true,
      });

      const distOrig = distance2D(originPt, portPt);
      if (distOrig <= 80) {
        addOverlayEdge({
          id: `__orig_direct_port_${b.id}`,
          from: originNodeId,
          to: portNodeId,
          roadClass: 'local',
          name: `前往「${b.name}」乘船`,
          walkLabel: `前往「${b.name}」乘船`,
          length: Math.max(0.05, distOrig),
          speedWeight: 25,
          oneWay: true,
          elevation: 0,
          isWalkOverlay: true,
        });
      }
      const distDest = distance2D(destPt, portPt);
      if (distDest <= 80) {
        addOverlayEdge({
          id: `__port_direct_dest_${b.id}`,
          from: portNodeId,
          to: destNodeId,
          roadClass: 'local',
          name: `下船前往目的地`,
          walkLabel: `下船前往目的地`,
          length: Math.max(0.05, distDest),
          speedWeight: 25,
          oneWay: true,
          elevation: 0,
          isWalkOverlay: true,
        });
      }

      portNodeMap.set(b.id, { building: b, nodeId: portNodeId });
      return portNodeId;
    };

    for (const [portA, portB] of pairs) {
      const idA = ensurePortConnected(portA);
      const idB = ensurePortConnected(portB);
      const ferryDist = Math.max(1, distance2D(portA, portB));

      addOverlayEdge({
        id: `__ferry_${portA.id}_to_${portB.id}`,
        from: idA,
        to: idB,
        roadClass: 'ferry',
        name: `從「${portA.name}」搭船對渡前往「${portB.name}」`,
        length: ferryDist,
        speedWeight: 120,
        oneWay: true,
        elevation: 0,
        isFerry: true,
      });
      addOverlayEdge({
        id: `__ferry_${portB.id}_to_${portA.id}`,
        from: idB,
        to: idA,
        roadClass: 'ferry',
        name: `從「${portB.name}」搭船對渡前往「${portA.name}」`,
        length: ferryDist,
        speedWeight: 120,
        oneWay: true,
        elevation: 0,
        isFerry: true,
      });
    }
  }

  for (let i = 0; i < allSnaps.length; i++) {
    for (let j = i + 1; j < allSnaps.length; j++) {
      const s1 = allSnaps[i];
      const s2 = allSnaps[j];
      if (!s1.attachedEdge || !s2.attachedEdge) continue;
      const e1 = s1.attachedEdge;
      const e2 = s2.attachedEdge;
      const sameOrRev =
        e1.id === e2.id || (e1.from === e2.to && e1.to === e2.from);
      if (sameOrRev) {
        const directDist = distance2D(s1.snappedPoint, s2.snappedPoint);
        addOverlayEdge({
          id: `__same_edge_${i}_${j}`,
          from: s1.virtualId,
          to: s2.virtualId,
          roadClass: e1.roadClass,
          name: e1.name,
          length: Math.max(0.05, directDist),
          speedWeight: e1.speedWeight,
          oneWay: false,
          elevation: e1.elevation,
          highwayRoute: e1.highwayRoute,
        });
      }
    }
  }

  const combinedAdj = {
    get: (id: string) => overlayAdj.get(id) ?? (baseGraph.adj.get(id) as OverlayEdge[] | undefined),
  } as Map<string, OverlayEdge[]>;

  const astar = runAStar(
    originNodeId,
    destNodeId,
    overlayNodes,
    combinedAdj,
    preference,
    vehicles,
    avoidClosedRoads
  );
  if (!astar) return null;

  const segments: RouteSegment[] = [];
  const recordedTransitionCoords = new Set<string>();

  for (let i = 1; i < astar.path.length; i++) {
    const prevNode = overlayNodes.get(astar.path[i - 1].nodeId)!;
    const currNode = overlayNodes.get(astar.path[i].nodeId)!;
    const edge = astar.path[i].edge!;
    const segDist = distance2D(prevNode, currNode);
    if (segDist < 1.5 && edge.isWalkOverlay) continue;
    if (segDist < 0.05) continue;

    const segTransitions: DriveTransitionMarker[] = [];
    if (prevNode.driveTransition) {
      const k = `${Math.round(prevNode.x)},${Math.round(prevNode.z)}`;
      if (!recordedTransitionCoords.has(k)) {
        recordedTransitionCoords.add(k);
        segTransitions.push({
          x: prevNode.x,
          z: prevNode.z,
          type: prevNode.driveTransition,
          distanceAlongSeg: 0,
        });
      }
    }
    if (currNode.driveTransition) {
      const k = `${Math.round(currNode.x)},${Math.round(currNode.z)}`;
      if (!recordedTransitionCoords.has(k)) {
        recordedTransitionCoords.add(k);
        segTransitions.push({
          x: currNode.x,
          z: currNode.z,
          type: currNode.driveTransition,
          distanceAlongSeg: segDist,
        });
      }
    }

    if (edge.isFerry) {
      segments.push({
        kind: 'ferry',
        points: [
          { x: prevNode.x, z: prevNode.z },
          { x: currNode.x, z: currNode.z },
        ],
        roadName: edge.name,
        elevation: 0,
        distance: segDist,
      });
    } else if (edge.isWalkOverlay) {
      segments.push({
        kind: 'walk',
        points: [
          { x: prevNode.x, z: prevNode.z },
          { x: currNode.x, z: currNode.z },
        ],
        roadName: edge.walkLabel || edge.name,
        elevation: 0,
        distance: segDist,
      });
    } else {
      const hwRoute = extractHighwayRoute(edge.roadClass, edge.name, edge.highwayRoute);
      segments.push({
        kind: 'road',
        points: [
          { x: prevNode.x, z: prevNode.z },
          { x: currNode.x, z: currNode.z },
        ],
        roadName: edge.name,
        roadClass: edge.roadClass,
        highwayRoute: hwRoute,
        elevation: edge.elevation ?? 0,
        distance: segDist,
        isClosedWarning: isClosedRoadEdge(edge),
        driveTransitions: segTransitions.length > 0 ? segTransitions : undefined,
      });
    }
  }

  const directAirDist = distance2D(originPt, destPt);
  const totalRouteDist = segments.reduce((acc, s) => acc + s.distance, 0);
  if (directAirDist < 28 && totalRouteDist > directAirDist * 2.2) {
    return {
      segments: [
        {
          kind: 'walk',
          points: [originPt, destPt],
          roadName: '短距離步行直達',
          elevation: 0,
          distance: directAirDist,
        },
      ],
      totalCost: directAirDist * (50 / 30),
    };
  }

  return {
    segments,
    totalCost: astar.cost,
  };
}

function buildTurnByTurnSteps(
  segments: RouteSegment[],
  originLabel: string,
  destLabel: string,
  vehicles: VehicleId[],
  waypoints: LocationTarget[] = []
): RouteStep[] {
  if (segments.length === 0) return [];

  interface GroupedLeg {
    kind: RouteSegment['kind'];
    roadName: string;
    roadClass?: string;
    highwayRoute?: string;
    elevation?: number;
    legIndex: number;
    points: Point2D[];
    distance: number;
    isClosedWarning?: boolean;
    driveTransitionAlert?: string;
    sourceSegments: RouteSegment[];
  }

  const grouped: GroupedLeg[] = [];
  for (const seg of segments) {
    const legIdx = seg.legIndex ?? 0;
    const last = grouped[grouped.length - 1];
    const dtAlert =
      seg.driveTransitions && seg.driveTransitions.length > 0
        ? formatDriveTransitionAlert(seg.driveTransitions[0].type)
        : undefined;

    if (
      last &&
      last.legIndex === legIdx &&
      last.kind === seg.kind &&
      last.roadName === seg.roadName &&
      seg.kind === 'road'
    ) {
      last.points.push(...seg.points.slice(1));
      last.distance += seg.distance;
      if (seg.isClosedWarning) last.isClosedWarning = true;
      if (!last.highwayRoute && seg.highwayRoute) last.highwayRoute = seg.highwayRoute;
      if (dtAlert && !last.driveTransitionAlert) last.driveTransitionAlert = dtAlert;
      last.sourceSegments.push(seg);
    } else {
      grouped.push({
        kind: seg.kind,
        roadName: seg.roadName,
        roadClass: seg.roadClass,
        highwayRoute: seg.highwayRoute,
        elevation: seg.elevation,
        legIndex: legIdx,
        points: [...seg.points],
        distance: seg.distance,
        isClosedWarning: seg.isClosedWarning,
        driveTransitionAlert: dtAlert,
        sourceSegments: [seg],
      });
    }
  }

  const steps: RouteStep[] = [];
  let prevVec: { dx: number; dz: number } | null = null;
  let currentLegOriginLabel = originLabel;

  for (let i = 0; i < grouped.length; i++) {
    const leg = grouped[i];
    const stepIndex = steps.length;
    for (const s of leg.sourceSegments) {
      s.stepIndex = stepIndex;
    }

    const legDestLabel =
      leg.legIndex < waypoints.length ? waypoints[leg.legIndex].label : destLabel;

    const pStart = leg.points[0];
    const pFirstNext = leg.points[Math.min(1, leg.points.length - 1)];
    const pLastPrev = leg.points[Math.max(0, leg.points.length - 2)];
    const pEnd = leg.points[leg.points.length - 1];

    const startDx = pFirstNext.x - pStart.x;
    const startDz = pFirstNext.z - pStart.z;
    const endDx = pEnd.x - pLastPrev.x;
    const endDz = pEnd.z - pLastPrev.z;

    const compass = getCompassDirection(pEnd.x - pStart.x, pEnd.z - pStart.z);
    const stepDistRounded = Math.round(leg.distance);

    if (leg.kind === 'waypoint') {
      const stopNum = leg.legIndex + 1;
      steps.push({
        id: `step_${i}`,
        kind: 'waypoint',
        instruction: `抵達第 ${stopNum} 停靠站「${leg.roadName}」`,
        roadName: leg.roadName,
        directionLabel: '停靠站',
        turnLabel: `停靠站 ${stopNum}`,
        distance: 0,
        focusPoint: pStart,
      });
      prevVec = null;
      currentLegOriginLabel = leg.roadName;
      continue;
    }

    if (leg.kind === 'teleport') {
      steps.push({
        id: `step_${i}`,
        kind: 'teleport',
        instruction: leg.roadName,
        roadName: leg.roadName,
        directionLabel: '傳送',
        turnLabel: '傳送',
        distance: 0,
        focusPoint: pEnd,
      });
      prevVec = null;
      continue;
    }

    if (leg.kind === 'ferry') {
      steps.push({
        id: `step_${i}`,
        kind: 'ferry',
        instruction: `${leg.roadName}（${compass}航行）`,
        roadName: leg.roadName,
        directionLabel: compass,
        turnLabel: '搭船對渡',
        distance: stepDistRounded,
        focusPoint: pStart,
      });
      prevVec = { dx: endDx, dz: endDz };
      continue;
    }

    if (leg.kind === 'metro') {
      steps.push({
        id: `step_${i}`,
        kind: 'metro',
        instruction: `搭乘地鐵「${leg.roadName}」${compass}前進`,
        roadName: leg.roadName,
        directionLabel: compass,
        turnLabel: '搭車',
        distance: stepDistRounded,
        focusPoint: pStart,
      });
      prevVec = { dx: endDx, dz: endDz };
      continue;
    }

    if (leg.kind === 'fly') {
      steps.push({
        id: `step_${i}`,
        kind: 'fly',
        instruction: `開啟「斯和人能飛」，忽略所有道路 ${compass}直飛前往「${legDestLabel}」`,
        roadName: '斯和人能飛（空中直飛）',
        directionLabel: compass,
        turnLabel: '直飛',
        distance: stepDistRounded,
        focusPoint: pStart,
      });
      prevVec = { dx: endDx, dz: endDz };
      continue;
    }

    if (leg.kind === 'walk') {
      const nextLeg = grouped[i + 1];
      const isLegStart = !prevVec;
      const isLegEnd = !nextLeg || nextLeg.legIndex !== leg.legIndex || nextLeg.kind === 'waypoint';
      const moveVerb = vehicles.includes('horse')
        ? '騎馬'
        : vehicles.includes('pig')
        ? '騎豬'
        : '步行';
      const customLabel =
        leg.roadName.includes('乘船') || leg.roadName.includes('下船')
          ? `${compass}${moveVerb}，${leg.roadName}`
          : isLegStart
          ? `從「${currentLegOriginLabel}」出發，${compass}${moveVerb}接上道路`
          : isLegEnd
          ? `${compass}${moveVerb}抵達「${legDestLabel}」`
          : `${compass}${moveVerb}前進`;
      steps.push({
        id: `step_${i}`,
        kind: 'walk',
        instruction: customLabel,
        roadName: leg.roadName,
        directionLabel: compass,
        turnLabel: isLegStart ? '出發' : isLegEnd ? '抵達' : moveVerb,
        distance: stepDistRounded,
        focusPoint: pStart,
      });
      prevVec = { dx: startDx, dz: startDz };
      continue;
    }

    const turn = prevVec
      ? getTurnLabel(prevVec.dx, prevVec.dz, startDx, startDz)
      : i === 0
      ? '出發'
      : '進入';

    const modeHint =
      leg.roadClass === 'highway'
        ? '（冰船）'
        : vehicles.includes('horse')
        ? '（馬匹）'
        : vehicles.includes('pig')
        ? '（豬隻）'
        : '';

    const nextLeg = grouped[i + 1];
    const isEndOfLeg = !nextLeg || nextLeg.legIndex !== leg.legIndex || nextLeg.kind === 'waypoint';

    const prefix = !prevVec
      ? `從「${currentLegOriginLabel}」出發，沿著 ${leg.roadName}${modeHint}`
      : turn === '直行'
      ? `繼續直行進入 ${leg.roadName}${modeHint}`
      : `${turn}進入 ${leg.roadName}${modeHint}`;

    const suffix = isEndOfLeg ? `，前往「${legDestLabel}」` : '';
    const warn = leg.isClosedWarning ? '（注意：路段標記封閉中）' : '';

    steps.push({
      id: `step_${i}`,
      kind: 'road',
      instruction: `${prefix} ${compass}前進${suffix}${warn}`,
      roadName: leg.roadName,
      roadClass: leg.roadClass,
      highwayRoute: leg.highwayRoute,
      elevation: leg.elevation,
      directionLabel: compass,
      turnLabel: turn,
      distance: stepDistRounded,
      focusPoint: pStart,
      isClosedWarning: leg.isClosedWarning,
      driveTransitionAlert: leg.driveTransitionAlert,
    });

    prevVec = { dx: endDx, dz: endDz };
  }

  return steps;
}

function attemptRoute(
  originPt: Point2D,
  destPt: Point2D,
  preference: RoutePreference,
  graph: RoadGraph,
  mapData: MapData,
  vehicles: VehicleId[],
  avoidClosedRoads: boolean
): {
  segments: RouteSegment[];
  usedTeleport: boolean;
  notice?: string;
} | null {
  const basePreference: RoutePreference = preference === 'transit' ? 'fastest' : preference;
  const directRoad = buildOverlayGraphAndRun(
    originPt,
    destPt,
    graph,
    mapData,
    basePreference,
    vehicles,
    avoidClosedRoads
  );

  let chosenSegments: RouteSegment[] | null = directRoad?.segments ?? null;
  let bestCost = directRoad?.totalCost ?? Infinity;
  let usedTeleport = false;
  let notice: string | undefined;

  if (preference === 'transit') {
    const hubs: MapBuilding[] = mapData.buildings.filter((b) => b.type === 'teleport_hub');
    if (hubs.length < 2) {
      notice =
        hubs.length === 1
          ? `地圖目前僅有 1 座傳送廳（${hubs[0].name}），已自動為您規劃最順暢的道路路線。`
          : '目前地圖尚未設定多個傳送廳，已自動為您規劃最順暢的道路路線。';
    } else {
      const originHubs = [...hubs]
        .sort((a, b) => distance2D(originPt, a) - distance2D(originPt, b))
        .slice(0, 2);
      const destHubs = [...hubs]
        .sort((a, b) => distance2D(destPt, a) - distance2D(destPt, b))
        .slice(0, 2);

      const TELEPORT_COST_PENALTY = 12;

      for (const hStart of originHubs) {
        for (const hEnd of destHubs) {
          if (hStart.id === hEnd.id) continue;
          const leg1 = buildOverlayGraphAndRun(
            originPt,
            { x: hStart.x, z: hStart.z },
            graph,
            mapData,
            'fastest',
            vehicles,
            avoidClosedRoads
          );
          const leg2 = buildOverlayGraphAndRun(
            { x: hEnd.x, z: hEnd.z },
            destPt,
            graph,
            mapData,
            'fastest',
            vehicles,
            avoidClosedRoads
          );
          if (!leg1 || !leg2) continue;

          const totalHubCost = leg1.totalCost + TELEPORT_COST_PENALTY + leg2.totalCost;
          if (totalHubCost < bestCost) {
            bestCost = totalHubCost;
            usedTeleport = true;
            chosenSegments = [
              ...leg1.segments,
              {
                kind: 'teleport',
                points: [
                  { x: hStart.x, z: hStart.z },
                  { x: hEnd.x, z: hEnd.z },
                ],
                roadName: `從「${hStart.name}」傳送至「${hEnd.name}」`,
                elevation: 0,
                distance: 0,
              },
              ...leg2.segments,
            ];
          }
        }
      }

      if (!usedTeleport && chosenSegments) {
        notice = '起終點距離較近，直接沿道路前往比繞道傳送廳更省時。';
      }
    }
  }

  if (!chosenSegments) return null;
  return { segments: chosenSegments, usedTeleport, notice };
}

export function calculateRoute(
  origin: LocationTarget,
  destination: LocationTarget,
  preference: RoutePreference,
  graph: RoadGraph,
  mapData: MapData,
  vehicles: VehicleId[] = ['pedestrian'],
  avoidClosedRoads = false,
  waypoints: LocationTarget[] = []
): RouteResult | null {
  const validWaypoints = waypoints.slice(0, 3);
  const stopChain: LocationTarget[] = [origin, ...validWaypoints, destination];

  // Overall bounds fallback
  let fallbackMinX = origin.x;
  let fallbackMaxX = origin.x;
  let fallbackMinZ = origin.z;
  let fallbackMaxZ = origin.z;
  for (const pt of stopChain) {
    fallbackMinX = Math.min(fallbackMinX, pt.x);
    fallbackMaxX = Math.max(fallbackMaxX, pt.x);
    fallbackMinZ = Math.min(fallbackMinZ, pt.z);
    fallbackMaxZ = Math.max(fallbackMaxZ, pt.z);
  }

  // Same point without waypoints
  if (validWaypoints.length === 0 && distance2D(origin, destination) < 1) {
    return {
      origin,
      destination,
      waypoints: validWaypoints,
      preference,
      segments: [],
      steps: [
        {
          id: 'step_arrived',
          kind: 'walk',
          instruction: `您已在「${destination.label}」附近`,
          roadName: '原地',
          directionLabel: '原地',
          turnLabel: '抵達',
          distance: 0,
          focusPoint: { x: destination.x, z: destination.z },
        },
      ],
      driveTransitions: [],
      totalDistance: 0,
      roadDistance: 0,
      walkDistance: 0,
      teleportCount: 0,
      ferryCount: 0,
      estimatedSeconds: 0,
      usedTeleport: false,
      usedFerry: false,
      bounds: {
        minX: origin.x - 30,
        maxX: origin.x + 30,
        minZ: origin.z - 30,
        maxZ: origin.z + 30,
      },
    };
  }

  // "斯和人能飛": straight flight leg-by-leg
  if (vehicles.includes('shiwa_fly')) {
    const flySegments: RouteSegment[] = [];
    let flyTotalDist = 0;

    for (let i = 0; i < stopChain.length - 1; i++) {
      const pA = { x: stopChain[i].x, z: stopChain[i].z };
      const pB = { x: stopChain[i + 1].x, z: stopChain[i + 1].z };
      const legDist = distance2D(pA, pB);
      flyTotalDist += legDist;
      if (legDist >= 1) {
        flySegments.push({
          kind: 'fly',
          points: [pA, pB],
          roadName: '斯和人能飛（空中直飛）',
          elevation: 1,
          legIndex: i,
          distance: legDist,
        });
      }
      if (i < validWaypoints.length) {
        flySegments.push({
          kind: 'waypoint',
          points: [pB, pB],
          roadName: validWaypoints[i].label,
          elevation: 0,
          legIndex: i,
          distance: 0,
        });
      }
    }

    const steps = buildTurnByTurnSteps(
      flySegments,
      origin.label,
      destination.label,
      vehicles,
      validWaypoints
    );

    return {
      origin,
      destination,
      waypoints: validWaypoints,
      preference,
      segments: flySegments,
      steps,
      driveTransitions: [],
      totalDistance: Math.round(flyTotalDist),
      roadDistance: 0,
      walkDistance: 0,
      teleportCount: 0,
      ferryCount: 0,
      estimatedSeconds: Math.max(1, Math.round(flyTotalDist / 24)),
      usedTeleport: false,
      usedFerry: false,
      notice: '已啟用「斯和人能飛」，忽略所有道路直線飛往目的地。',
      bounds: {
        minX: fallbackMinX,
        maxX: fallbackMaxX,
        minZ: fallbackMinZ,
        maxZ: fallbackMaxZ,
      },
    };
  }

  const attemptChain = (vehList: VehicleId[], avoidClosed: boolean) => {
    const allSegs: RouteSegment[] = [];
    let anyTeleport = false;
    let firstNotice: string | undefined;

    for (let i = 0; i < stopChain.length - 1; i++) {
      const legA = { x: stopChain[i].x, z: stopChain[i].z };
      const legB = { x: stopChain[i + 1].x, z: stopChain[i + 1].z };
      const distAB = distance2D(legA, legB);

      if (distAB >= 1) {
        const res = attemptRoute(legA, legB, preference, graph, mapData, vehList, avoidClosed);
        if (!res) return null;
        for (const s of res.segments) {
          allSegs.push({ ...s, legIndex: i });
        }
        if (res.usedTeleport) anyTeleport = true;
        if (!firstNotice && res.notice) firstNotice = res.notice;
      }

      if (i < validWaypoints.length) {
        allSegs.push({
          kind: 'waypoint',
          points: [legB, legB],
          roadName: validWaypoints[i].label,
          elevation: 0,
          legIndex: i,
          distance: 0,
        });
      }
    }
    return { segments: allSegs, usedTeleport: anyTeleport, notice: firstNotice };
  };

  const attempt = attemptChain(vehicles, avoidClosedRoads);

  if (!attempt) {
    const canReachWithBoat =
      !vehicles.includes('boat') &&
      attemptChain([...vehicles, 'boat'], avoidClosedRoads) !== null;

    if (canReachWithBoat) {
      return {
        origin,
        destination,
        waypoints: validWaypoints,
        preference,
        segments: [],
        steps: [],
        driveTransitions: [],
        totalDistance: 0,
        roadDistance: 0,
        walkDistance: 0,
        teleportCount: 0,
        ferryCount: 0,
        estimatedSeconds: 0,
        usedTeleport: false,
        usedFerry: false,
        unreachable: true,
        needsBoat: true,
        notice: '目前路線無法僅經由陸路到達，請啟用「船隻」以透過港口對渡抵達。',
        bounds: {
          minX: fallbackMinX,
          maxX: fallbackMaxX,
          minZ: fallbackMinZ,
          maxZ: fallbackMaxZ,
        },
      };
    }

    const blockedByClosed =
      avoidClosedRoads && attemptChain(vehicles, false) !== null;

    return {
      origin,
      destination,
      waypoints: validWaypoints,
      preference,
      segments: [],
      steps: [],
      driveTransitions: [],
      totalDistance: 0,
      roadDistance: 0,
      walkDistance: 0,
      teleportCount: 0,
      ferryCount: 0,
      estimatedSeconds: 0,
      usedTeleport: false,
      usedFerry: false,
      unreachable: true,
      needsBoat: false,
      notice: blockedByClosed
        ? '因已勾選「不走封閉路段」，目前無可通行道路抵達目的地，不予導航。'
        : '起點與終點（含停靠點）之間無法抵達，不予導航。',
      bounds: {
        minX: fallbackMinX,
        maxX: fallbackMaxX,
        minZ: fallbackMinZ,
        maxZ: fallbackMaxZ,
      },
    };
  }

  const chosenSegments = attempt.segments;
  const usedTeleport = attempt.usedTeleport;
  const notice = attempt.notice;

  let totalDistance = 0;
  let roadDistance = 0;
  let walkDistance = 0;
  let teleportCount = 0;
  let ferryCount = 0;
  let estimatedSeconds = 0;

  let minX = fallbackMinX;
  let maxX = fallbackMaxX;
  let minZ = fallbackMinZ;
  let maxZ = fallbackMaxZ;

  const offroadSpeed = getOffroadSpeed(vehicles);
  const driveTransitions: DriveTransitionEvent[] = [];
  const seenTransitionKeys = new Set<string>();

  for (let segIdx = 0; segIdx < chosenSegments.length; segIdx++) {
    const seg = chosenSegments[segIdx];
    for (const pt of seg.points) {
      minX = Math.min(minX, pt.x);
      maxX = Math.max(maxX, pt.x);
      minZ = Math.min(minZ, pt.z);
      maxZ = Math.max(maxZ, pt.z);
    }

    if (seg.driveTransitions) {
      for (const dt of seg.driveTransitions) {
        const key = `${Math.round(dt.x)},${Math.round(dt.z)}@${segIdx}`;
        const coordOnly = `${Math.round(dt.x)},${Math.round(dt.z)}`;
        if (!seenTransitionKeys.has(coordOnly)) {
          seenTransitionKeys.add(coordOnly);
          driveTransitions.push({
            id: `dt_${key}`,
            x: dt.x,
            z: dt.z,
            type: dt.type,
            roadName: seg.roadName,
            segmentIndex: segIdx,
            distanceAlongRoute: totalDistance + dt.distanceAlongSeg,
            alertText: formatDriveTransitionAlert(dt.type),
          });
        }
      }
    }

    if (seg.kind === 'waypoint') {
      continue;
    }
    if (seg.kind === 'teleport') {
      teleportCount += 1;
      estimatedSeconds += 2;
      continue;
    }

    totalDistance += seg.distance;
    if (seg.kind === 'ferry') {
      ferryCount += 1;
      estimatedSeconds += seg.distance / 16;
    } else if (seg.kind === 'walk') {
      walkDistance += seg.distance;
      estimatedSeconds += seg.distance / offroadSpeed;
    } else if (seg.kind === 'fly') {
      estimatedSeconds += seg.distance / 24;
    } else {
      roadDistance += seg.distance;
      const speedBlocksPerSec = getRoadSpeedBlocksPerSec(seg.roadClass, vehicles);
      estimatedSeconds += seg.distance / speedBlocksPerSec;
    }
  }

  const steps = buildTurnByTurnSteps(
    chosenSegments,
    origin.label,
    destination.label,
    vehicles,
    validWaypoints
  );

  return {
    origin,
    destination,
    waypoints: validWaypoints,
    preference,
    segments: chosenSegments,
    steps,
    driveTransitions,
    totalDistance: Math.round(totalDistance),
    roadDistance: Math.round(roadDistance),
    walkDistance: Math.round(walkDistance),
    teleportCount,
    ferryCount,
    estimatedSeconds: Math.max(1, Math.round(estimatedSeconds)),
    usedTeleport,
    usedFerry: ferryCount > 0,
    notice,
    bounds: { minX, maxX, minZ, maxZ },
  };
}

export function findServicesNearRoute(
  route: RouteResult,
  buildings: MapBuilding[],
  maxDistance = 100
): NearbyRouteService[] {
  if (!route || route.unreachable || route.segments.length === 0) return [];

  const excludedIds = new Set<string>();
  if (route.origin.buildingId) excludedIds.add(route.origin.buildingId);
  if (route.destination.buildingId) excludedIds.add(route.destination.buildingId);
  for (const wp of route.waypoints ?? []) {
    if (wp.buildingId) excludedIds.add(wp.buildingId);
  }

  // Precompute cumulative distance at start of each segment (skipping teleport/waypoint)
  const segStarts: number[] = [];
  let accum = 0;
  for (const seg of route.segments) {
    segStarts.push(accum);
    if (seg.kind !== 'teleport' && seg.kind !== 'waypoint') {
      accum += seg.distance;
    }
  }

  const results: NearbyRouteService[] = [];

  for (const b of buildings) {
    if (b.type !== 'gas_station' && b.type !== 'system_shop') continue;
    if (excludedIds.has(b.id)) continue;

    let bestDist = Infinity;
    let bestAlong = 0;

    for (let i = 0; i < route.segments.length; i++) {
      const seg = route.segments[i];
      if (seg.kind === 'teleport' || seg.kind === 'waypoint' || seg.points.length < 2) continue;

      const d = distancePointToPolyline(b, seg.points);
      if (d < bestDist) {
        bestDist = d;
        const pStart = seg.points[0];
        const pEnd = seg.points[seg.points.length - 1];
        const proj = projectPointOnSegment(b, pStart, pEnd);
        bestAlong = segStarts[i] + proj.t * seg.distance;
      }
    }

    if (bestDist <= maxDistance) {
      results.push({
        building: b,
        distanceToRoute: Math.round(bestDist),
        alongDistance: Math.round(bestAlong),
      });
    }
  }

  results.sort((a, b) => a.alongDistance - b.alongDistance || a.distanceToRoute - b.distanceToRoute);
  return results;
}

export function formatRouteAsRoadbook(route: RouteResult): string {
  const mins = Math.floor(route.estimatedSeconds / 60);
  const secs = route.estimatedSeconds % 60;
  const durStr =
    mins > 0 ? (secs > 0 ? `${mins}分${secs}秒` : `${mins}分鐘`) : `${secs}秒`;

  const lines: string[] = [];
  const stopsPart =
    route.waypoints && route.waypoints.length > 0
      ? ` → ${route.waypoints.map((w) => w.label).join(' → ')}`
      : '';
  lines.push(`【維爾多地圖 行程路書】`);
  lines.push(`路線：${route.origin.label}${stopsPart} → ${route.destination.label}`);
  lines.push(`總距離：約 ${Math.round(route.totalDistance)} 格 ｜ 預估耗時：${durStr}`);

  if (route.driveTransitions && route.driveTransitions.length > 0) {
    lines.push(`⚠️ 注意：沿途將經過 ${route.driveTransitions.length} 處靠左/靠右行駛切換點`);
  }

  lines.push('');
  lines.push('【逐步導航指引】');
  route.steps.forEach((step, idx) => {
    const shield = step.highwayRoute ? `[${step.highwayRoute}] ` : '';
    const distPart = step.distance > 0 ? `（約 ${step.distance} 格）` : '';
    const elevPart =
      step.elevation && step.elevation < 0
        ? '[地下道] '
        : step.elevation && step.elevation > 0
        ? '[高架] '
        : '';
    lines.push(`${idx + 1}. ${shield}${elevPart}${step.instruction}${distPart}`);
    if (step.driveTransitionAlert) {
      lines.push(`   ↳ ⚠️ ${step.driveTransitionAlert}`);
    }
  });

  lines.push('');
  lines.push('【關鍵座標 / 傳送指令】');
  lines.push(`起點 ${route.origin.label}：/tp @s ${Math.round(route.origin.x)} ~ ${Math.round(route.origin.z)}`);
  if (route.waypoints) {
    route.waypoints.forEach((wp, i) => {
      lines.push(`停靠站 ${i + 1} ${wp.label}：/tp @s ${Math.round(wp.x)} ~ ${Math.round(wp.z)}`);
    });
  }
  lines.push(`終點 ${route.destination.label}：/tp @s ${Math.round(route.destination.x)} ~ ${Math.round(route.destination.z)}`);

  return lines.join('\n');
}
