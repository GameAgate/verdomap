import {
  LocationTarget,
  MapBuilding,
  MapData,
  Point2D,
  RoutePreference,
  RouteResult,
  RouteSegment,
  RouteStep,
} from '../types/map';
import {
  distance2D,
  getCompassDirection,
  getTurnLabel,
  projectPointOnSegment,
} from './geometry';
import { GraphEdge, GraphNode, RoadGraph } from './graph';

interface SnapAnchor {
  virtualId: string;
  originalPoint: Point2D;
  snappedPoint: Point2D;
  walkDistance: number;
  attachedEdge?: GraphEdge;
  splitNodeId?: string;
}

function findNearestRoadSnap(
  pt: Point2D,
  graph: RoadGraph,
  virtualId: string
): SnapAnchor {
  let bestDist = Infinity;
  let bestPoint: Point2D = { x: pt.x, z: pt.z };
  let bestEdge: GraphEdge | undefined;

  for (const edge of graph.edges) {
    if (edge.isConnector) continue;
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

  // Fallback to nearest node if no edges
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

function edgeCost(edge: GraphEdge, preference: RoutePreference): number {
  const len = Math.max(0.05, edge.length);
  if (preference === 'shortest') {
    return len;
  }
  // Fastest & transit road leg: reward higher speedWeight roads
  const weight = Math.max(10, edge.speedWeight || 30);
  // Normalize relative to speed 50 so expressway (95) has ~0.52x cost per block, local (30) has ~1.67x
  const closedPenalty = edge.name.startsWith('封閉中') ? 2.8 : 1.0;
  return (len * (50 / weight)) * closedPenalty;
}

interface AStarStep {
  nodeId: string;
  edge?: GraphEdge;
}

function runAStar(
  startId: string,
  goalId: string,
  nodes: Map<string, GraphNode>,
  adj: Map<string, GraphEdge[]>,
  preference: RoutePreference
): { path: AStarStep[]; cost: number } | null {
  const goalNode = nodes.get(goalId);
  if (!goalNode || !nodes.has(startId)) return null;

  const maxSpeedFactor = preference === 'shortest' ? 1.0 : 50 / 130; // admissible lower bound for speedWeight up to 120+

  const gScore = new Map<string, number>();
  const fScore = new Map<string, number>();
  const cameFrom = new Map<string, { prev: string; edge: GraphEdge }>();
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

    for (const edge of neighbors) {
      const nxt = edge.to;
      if (closedSet.has(nxt)) continue;

      const tentativeG = currentG + edgeCost(edge, preference);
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

function buildOverlayGraphAndRun(
  originPt: Point2D,
  destPt: Point2D,
  baseGraph: RoadGraph,
  preference: RoutePreference
): {
  segments: RouteSegment[];
  totalCost: number;
} | null {
  const startSnap = findNearestRoadSnap(originPt, baseGraph, '__snap_start');
  const endSnap = findNearestRoadSnap(destPt, baseGraph, '__snap_end');

  // Clone adjacency shallowly only for touched nodes
  const overlayNodes = new Map(baseGraph.nodes);
  const overlayAdj = new Map<string, GraphEdge[]>();

  const getAdj = (id: string): GraphEdge[] => {
    if (!overlayAdj.has(id)) {
      overlayAdj.set(id, [...(baseGraph.adj.get(id) ?? [])]);
    }
    return overlayAdj.get(id)!;
  };

  const addOverlayEdge = (e: GraphEdge) => {
    getAdj(e.from).push(e);
    if (!e.oneWay) {
      getAdj(e.to).push({ ...e, from: e.to, to: e.from });
    }
  };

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

    // Connect snap point to 'to' and from 'from' (addOverlayEdge handles bidirectional when !oneWay)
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

  attachSnap(startSnap);
  attachSnap(endSnap);

  // If both snapped onto the exact same edge (or reverse), add direct segment between them
  if (
    startSnap.attachedEdge &&
    endSnap.attachedEdge &&
    (startSnap.attachedEdge.id === endSnap.attachedEdge.id ||
      (startSnap.attachedEdge.from === endSnap.attachedEdge.to &&
        startSnap.attachedEdge.to === endSnap.attachedEdge.from))
  ) {
    const e = startSnap.attachedEdge;
    const directDist = distance2D(startSnap.snappedPoint, endSnap.snappedPoint);
    addOverlayEdge({
      id: '__same_edge_direct',
      from: startSnap.virtualId,
      to: endSnap.virtualId,
      roadClass: e.roadClass,
      name: e.name,
      length: Math.max(0.05, directDist),
      speedWeight: e.speedWeight,
      oneWay: false,
    });
  }

  // Merge full adj map wrapper for A*
  const combinedAdj = {
    get: (id: string) => overlayAdj.get(id) ?? baseGraph.adj.get(id),
  } as Map<string, GraphEdge[]>;

  const astar = runAStar(startSnap.virtualId, endSnap.virtualId, overlayNodes, combinedAdj, preference);
  if (!astar) return null;

  const segments: RouteSegment[] = [];

  if (startSnap.walkDistance > 1.5) {
    segments.push({
      kind: 'walk',
      points: [originPt, startSnap.snappedPoint],
      roadName: '步行接駁道路',
      distance: startSnap.walkDistance,
    });
  }

  for (let i = 1; i < astar.path.length; i++) {
    const prevNode = overlayNodes.get(astar.path[i - 1].nodeId)!;
    const currNode = overlayNodes.get(astar.path[i].nodeId)!;
    const edge = astar.path[i].edge!;
    const segDist = distance2D(prevNode, currNode);
    if (segDist < 0.05) continue;

    segments.push({
      kind: 'road',
      points: [
        { x: prevNode.x, z: prevNode.z },
        { x: currNode.x, z: currNode.z },
      ],
      roadName: edge.name,
      roadClass: edge.roadClass,
      distance: segDist,
      isClosedWarning: edge.name.startsWith('封閉中'),
    });
  }

  if (endSnap.walkDistance > 1.5) {
    segments.push({
      kind: 'walk',
      points: [endSnap.snappedPoint, destPt],
      roadName: '步行抵達目的地',
      distance: endSnap.walkDistance,
    });
  }

  // Direct walk fallback check if walking straight is much shorter than detouring via roads (< 30 blocks)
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

  const walkCost = (startSnap.walkDistance + endSnap.walkDistance) * (50 / 25);
  return {
    segments,
    totalCost: astar.cost + walkCost,
  };
}

function buildTurnByTurnSteps(
  segments: RouteSegment[],
  originLabel: string,
  destLabel: string
): RouteStep[] {
  if (segments.length === 0) return [];

  // Group consecutive segments sharing the same kind + roadName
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

    if (leg.kind === 'walk') {
      const isLast = i === grouped.length - 1;
      const isFirst = i === 0;
      const text = isFirst
        ? `從「${originLabel}」出發，${compass}步行接上道路`
        : isLast
        ? `${compass}步行抵達「${destLabel}」`
        : `${compass}步行前進`;
      steps.push({
        id: `step_${i}`,
        kind: 'walk',
        instruction: text,
        roadName: leg.roadName,
        directionLabel: compass,
        turnLabel: isFirst ? '出發' : isLast ? '抵達' : '步行',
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

    const prefix =
      i === 0
        ? `從「${originLabel}」出發，沿著 ${leg.roadName}`
        : turn === '直行'
        ? `繼續直行進入 ${leg.roadName}`
        : `${turn}進入 ${leg.roadName}`;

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

export function calculateRoute(
  origin: LocationTarget,
  destination: LocationTarget,
  preference: RoutePreference,
  graph: RoadGraph,
  mapData: MapData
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
      estimatedSeconds: 0,
      usedTeleport: false,
      bounds: {
        minX: originPt.x - 30,
        maxX: originPt.x + 30,
        minZ: originPt.z - 30,
        maxZ: originPt.z + 30,
      },
    };
  }

  // Baseline road route
  const basePreference: RoutePreference = preference === 'transit' ? 'fastest' : preference;
  const directRoad = buildOverlayGraphAndRun(originPt, destPt, graph, basePreference);

  let chosenSegments: RouteSegment[] | null = directRoad?.segments ?? null;
  let bestCost = directRoad?.totalCost ?? Infinity;
  let usedTeleport = false;
  let notice: string | undefined;

  // Transit / Teleport Hub mode
  if (preference === 'transit') {
    const hubs: MapBuilding[] = mapData.buildings.filter((b) => b.type === 'teleport_hub');
    if (hubs.length < 2) {
      notice =
        hubs.length === 1
          ? `地圖目前僅有 1 座傳送廳（${hubs[0].name}），已自動為您規劃最順暢的道路路線。`
          : '目前地圖尚未設定多個傳送廳，已自動為您規劃最順暢的道路路線。';
    } else {
      // Find nearest 2 hubs to origin and nearest 2 hubs to destination
      const originHubs = [...hubs]
        .sort((a, b) => distance2D(originPt, a) - distance2D(originPt, b))
        .slice(0, 2);
      const destHubs = [...hubs]
        .sort((a, b) => distance2D(destPt, a) - distance2D(destPt, b))
        .slice(0, 2);

      const TELEPORT_COST_PENALTY = 12; // Equivalent cost of ~12 blocks

      for (const hStart of originHubs) {
        for (const hEnd of destHubs) {
          if (hStart.id === hEnd.id) continue;
          const leg1 = buildOverlayGraphAndRun(originPt, { x: hStart.x, z: hStart.z }, graph, 'fastest');
          const leg2 = buildOverlayGraphAndRun({ x: hEnd.x, z: hEnd.z }, destPt, graph, 'fastest');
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

      if (!usedTeleport) {
        notice = '起終點距離較近，直接沿道路前往比繞道傳送廳更省時。';
      }
    }
  }

  // Fallback if graph is disconnected between origin & dest
  if (!chosenSegments) {
    chosenSegments = [
      {
        kind: 'walk',
        points: [originPt, destPt],
        roadName: '無連通道路（直線步行）',
        distance: directDist,
      },
    ];
    notice = '部分路段未連通，已顯示直線步行方向供參考。';
  }

  let totalDistance = 0;
  let roadDistance = 0;
  let walkDistance = 0;
  let teleportCount = 0;
  let estimatedSeconds = 0;

  let minX = Math.min(originPt.x, destPt.x);
  let maxX = Math.max(originPt.x, destPt.x);
  let minZ = Math.min(originPt.z, destPt.z);
  let maxZ = Math.max(originPt.z, destPt.z);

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
    if (seg.kind === 'walk') {
      walkDistance += seg.distance;
      // Walking speed ~ 4.3 blocks/s
      estimatedSeconds += seg.distance / 4.3;
    } else {
      roadDistance += seg.distance;
      // Sprinting / boat / horse on fast roads scales with roadClass
      const speedBlocksPerSec =
        seg.roadClass === 'highway'
          ? 18
          : seg.roadClass === 'expressway'
          ? 15
          : seg.roadClass === 'county'
          ? 10
          : seg.roadClass === 'avenue'
          ? 7.5
          : 5.6;
      estimatedSeconds += seg.distance / speedBlocksPerSec;
    }
  }

  const steps = buildTurnByTurnSteps(chosenSegments, origin.label, destination.label);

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
    estimatedSeconds: Math.max(1, Math.round(estimatedSeconds)),
    usedTeleport,
    notice,
    bounds: { minX, maxX, minZ, maxZ },
  };
}
