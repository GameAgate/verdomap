import {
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
  getCompassDirection,
  getTurnLabel,
  projectPointOnSegment,
} from './geometry';
import { GraphEdge, GraphNode, RoadGraph, isGradeSeparatedRoadClass } from './graph';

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

function isClosedRoadEdge(edge: GraphEdge): boolean {
  return edge.name.startsWith('封閉中');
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
    // Never snap off-road walking directly onto mid-span highways or expressways;
    // must enter via surface roads and interchanges/ramps.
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

  // Fallback to nearest node if no matching surface edges exist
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
    return 32; // ice boat on highway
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
    // Boat sea crossing speed weight (120 keeps A* heuristic 50/200 admissible)
    return len * (50 / 120);
  }
  const baseWeight = Math.max(10, edge.speedWeight || 30);
  const effectiveWeight =
    edge.roadClass === 'highway'
      ? Math.max(baseWeight, 160) // ice boat on highway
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

  const maxSpeedFactor = preference === 'shortest' ? 1.0 : 50 / 200; // admissible lower bound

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
      // Do not cut across surface roads through an interchange without actually using the highway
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
    });
  };

  const allSnaps: SnapAnchor[] = [startSnap, endSnap];
  attachSnap(startSnap);
  attachSnap(endSnap);

  // Connect origin -> startSnap and endSnap -> destination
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
    isWalkOverlay: true,
  });

  // Inject strictly paired Ferry Ports when 'boat' is enabled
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

      // Bidirectional walk access between surface road and port dock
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
        isWalkOverlay: true,
      });

      // Allow direct dock boarding/disembarking when origin or destination is right at/near the port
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
        isFerry: true,
      });
    }
  }

  // Connect any pair of snaps sitting on the exact same road segment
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
        });
      }
    }
  }

  // Merge full adj map wrapper for A*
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

  for (let i = 1; i < astar.path.length; i++) {
    const prevNode = overlayNodes.get(astar.path[i - 1].nodeId)!;
    const currNode = overlayNodes.get(astar.path[i].nodeId)!;
    const edge = astar.path[i].edge!;
    const segDist = distance2D(prevNode, currNode);
    if (segDist < 1.5 && edge.isWalkOverlay) continue;
    if (segDist < 0.05) continue;

    if (edge.isFerry) {
      segments.push({
        kind: 'ferry',
        points: [
          { x: prevNode.x, z: prevNode.z },
          { x: currNode.x, z: currNode.z },
        ],
        roadName: edge.name,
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
        distance: segDist,
      });
    } else {
      segments.push({
        kind: 'road',
        points: [
          { x: prevNode.x, z: prevNode.z },
          { x: currNode.x, z: currNode.z },
        ],
        roadName: edge.name,
        roadClass: edge.roadClass,
        distance: segDist,
        isClosedWarning: isClosedRoadEdge(edge),
      });
    }
  }

  // Direct walk fallback check if walking straight is much shorter than detouring via roads (< 28 blocks)
  const directAirDist = distance2D(originPt, destPt);
  const totalRouteDist = segments.reduce((acc, s) => acc + s.distance, 0);
  if (directAirDist < 28 && totalRouteDist > directAirDist * 2.2) {
    return {
      segments: [
        {
          kind: 'walk',
          points: [originPt, destPt],
          roadName: '短距離步行直達',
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
  vehicles: VehicleId[]
): RouteStep[] {
  if (segments.length === 0) return [];

  // Group consecutive road segments sharing the same roadName
  interface GroupedLeg {
    kind: RouteSegment['kind'];
    roadName: string;
    roadClass?: string;
    points: Point2D[];
    distance: number;
    isClosedWarning?: boolean;
    sourceSegments: RouteSegment[];
  }

  const grouped: GroupedLeg[] = [];
  for (const seg of segments) {
    const last = grouped[grouped.length - 1];
    if (
      last &&
      last.kind === seg.kind &&
      last.roadName === seg.roadName &&
      seg.kind === 'road'
    ) {
      last.points.push(...seg.points.slice(1));
      last.distance += seg.distance;
      if (seg.isClosedWarning) last.isClosedWarning = true;
      last.sourceSegments.push(seg);
    } else {
      grouped.push({
        kind: seg.kind,
        roadName: seg.roadName,
        roadClass: seg.roadClass,
        points: [...seg.points],
        distance: seg.distance,
        isClosedWarning: seg.isClosedWarning,
        sourceSegments: [seg],
      });
    }
  }

  const steps: RouteStep[] = [];
  let prevVec: { dx: number; dz: number } | null = null;

  for (let i = 0; i < grouped.length; i++) {
    const leg = grouped[i];
    const stepIndex = steps.length;
    for (const s of leg.sourceSegments) {
      s.stepIndex = stepIndex;
    }
    const pStart = leg.points[0];
    const pFirstNext = leg.points[Math.min(1, leg.points.length - 1)];
    const pLastPrev = leg.points[Math.max(0, leg.points.length - 2)];
    const pEnd = leg.points[leg.points.length - 1];

    const startDx = pFirstNext.x - pStart.x;
    const startDz = pFirstNext.z - pStart.z;
    const endDx = pEnd.x - pLastPrev.x;
    const endDz = pEnd.z - pLastPrev.z;

    const compass = getCompassDirection(pEnd.x - pStart.x, pEnd.z - pStart.z);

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
        distance: 0,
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
        distance: 0,
        focusPoint: pStart,
      });
      prevVec = { dx: endDx, dz: endDz };
      continue;
    }

    if (leg.kind === 'fly') {
      steps.push({
        id: `step_${i}`,
        kind: 'fly',
        instruction: `開啟「斯和人能飛」，忽略所有道路 ${compass}直飛前往「${destLabel}」`,
        roadName: '斯和人能飛（空中直飛）',
        directionLabel: compass,
        turnLabel: '直飛',
        distance: 0,
        focusPoint: pStart,
      });
      prevVec = { dx: endDx, dz: endDz };
      continue;
    }

    if (leg.kind === 'walk') {
      const isLast = i === grouped.length - 1;
      const isFirst = i === 0;
      const moveVerb = vehicles.includes('horse')
        ? '騎馬'
        : vehicles.includes('pig')
        ? '騎豬'
        : '步行';
      const customLabel =
        leg.roadName.includes('乘船') || leg.roadName.includes('下船')
          ? `${compass}${moveVerb}，${leg.roadName}`
          : isFirst
          ? `從「${originLabel}」出發，${compass}${moveVerb}接上道路`
          : isLast
          ? `${compass}${moveVerb}抵達「${destLabel}」`
          : `${compass}${moveVerb}前進`;
      steps.push({
        id: `step_${i}`,
        kind: 'walk',
        instruction: customLabel,
        roadName: leg.roadName,
        directionLabel: compass,
        turnLabel: isFirst ? '出發' : isLast ? '抵達' : moveVerb,
        distance: 0,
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

    const prefix =
      i === 0
        ? `從「${originLabel}」出發，沿著 ${leg.roadName}${modeHint}`
        : turn === '直行'
        ? `繼續直行進入 ${leg.roadName}${modeHint}`
        : `${turn}進入 ${leg.roadName}${modeHint}`;

    const suffix = i === grouped.length - 1 ? `，前往「${destLabel}」` : '';
    const warn = leg.isClosedWarning ? '（注意：路段標記封閉中）' : '';

    steps.push({
      id: `step_${i}`,
      kind: 'road',
      instruction: `${prefix} ${compass}前進${suffix}${warn}`,
      roadName: leg.roadName,
      roadClass: leg.roadClass,
      directionLabel: compass,
      turnLabel: turn,
      distance: 0,
      focusPoint: pStart,
      isClosedWarning: leg.isClosedWarning,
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
  avoidClosedRoads = false
): RouteResult | null {
  const originPt = { x: origin.x, z: origin.z };
  const destPt = { x: destination.x, z: destination.z };

  const directDist = distance2D(originPt, destPt);
  if (directDist < 1) {
    return {
      origin,
      destination,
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
          focusPoint: destPt,
        },
      ],
      totalDistance: 0,
      roadDistance: 0,
      walkDistance: 0,
      teleportCount: 0,
      ferryCount: 0,
      estimatedSeconds: 0,
      usedTeleport: false,
      usedFerry: false,
      bounds: {
        minX: originPt.x - 30,
        maxX: originPt.x + 30,
        minZ: originPt.z - 30,
        maxZ: originPt.z + 30,
      },
    };
  }

  // "斯和人能飛": ignore all roads and draw a straight line from origin to destination
  if (vehicles.includes('shiwa_fly')) {
    const flySegments: RouteSegment[] = [
      {
        kind: 'fly',
        points: [originPt, destPt],
        roadName: '斯和人能飛（空中直飛）',
        distance: directDist,
      },
    ];
    const steps = buildTurnByTurnSteps(flySegments, origin.label, destination.label, vehicles);
    return {
      origin,
      destination,
      preference,
      segments: flySegments,
      steps,
      totalDistance: Math.round(directDist),
      roadDistance: 0,
      walkDistance: 0,
      teleportCount: 0,
      ferryCount: 0,
      estimatedSeconds: Math.max(1, Math.round(directDist / 24)),
      usedTeleport: false,
      usedFerry: false,
      notice: '已啟用「斯和人能飛」，忽略所有道路直線飛往目的地。',
      bounds: {
        minX: Math.min(originPt.x, destPt.x),
        maxX: Math.max(originPt.x, destPt.x),
        minZ: Math.min(originPt.z, destPt.z),
        maxZ: Math.max(originPt.z, destPt.z),
      },
    };
  }

  const attempt = attemptRoute(
    originPt,
    destPt,
    preference,
    graph,
    mapData,
    vehicles,
    avoidClosedRoads
  );

  // If unreachable with current vehicles, check if enabling Boat makes it reachable; otherwise refuse navigation
  if (!attempt) {
    const canReachWithBoat =
      !vehicles.includes('boat') &&
      attemptRoute(
        originPt,
        destPt,
        preference,
        graph,
        mapData,
        [...vehicles, 'boat'],
        avoidClosedRoads
      ) !== null;

    if (canReachWithBoat) {
      return {
        origin,
        destination,
        preference,
        segments: [],
        steps: [],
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
          minX: Math.min(originPt.x, destPt.x),
          maxX: Math.max(originPt.x, destPt.x),
          minZ: Math.min(originPt.z, destPt.z),
          maxZ: Math.max(originPt.z, destPt.z),
        },
      };
    }

    const blockedByClosed =
      avoidClosedRoads &&
      attemptRoute(originPt, destPt, preference, graph, mapData, vehicles, false) !== null;

    return {
      origin,
      destination,
      preference,
      segments: [],
      steps: [],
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
        : '起點與終點之間完全無法抵達，不予導航。',
      bounds: {
        minX: Math.min(originPt.x, destPt.x),
        maxX: Math.max(originPt.x, destPt.x),
        minZ: Math.min(originPt.z, destPt.z),
        maxZ: Math.max(originPt.z, destPt.z),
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

  let minX = Math.min(originPt.x, destPt.x);
  let maxX = Math.max(originPt.x, destPt.x);
  let minZ = Math.min(originPt.z, destPt.z);
  let maxZ = Math.max(originPt.z, destPt.z);

  const offroadSpeed = getOffroadSpeed(vehicles);

  for (const seg of chosenSegments) {
    for (const pt of seg.points) {
      minX = Math.min(minX, pt.x);
      maxX = Math.max(maxX, pt.x);
      minZ = Math.min(minZ, pt.z);
      maxZ = Math.max(maxZ, pt.z);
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

  const steps = buildTurnByTurnSteps(chosenSegments, origin.label, destination.label, vehicles);

  return {
    origin,
    destination,
    preference,
    segments: chosenSegments,
    steps,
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
