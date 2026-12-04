import { getRoadStyle } from '../constants/mapStyles';
import { MapData, MapEdge, Point2D, RoadClass } from '../types/map';
import { distance2D, projectPointOnSegment, segmentIntersection } from './geometry';

export interface GraphNode {
  id: string;
  x: number;
  z: number;
  isVirtual?: boolean;
  isInterchange?: boolean;
  interchangeName?: string;
  driveTransition?: string;
}

export interface TunnelPortal {
  nodeId: string;
  x: number;
  z: number;
}

export function isGradeSeparatedRoadClass(roadClass: RoadClass): boolean {
  return roadClass === 'highway' || roadClass === 'expressway';
}

export function extractHighwayRoute(
  roadClass?: string,
  name?: string,
  explicitRoute?: string
): string | undefined {
  if (explicitRoute && explicitRoute.trim()) return explicitRoute.trim().toUpperCase();
  if (roadClass !== 'highway' || !name) return undefined;
  const match = name.trim().match(/^(E\d+)\b/i);
  return match ? match[1].toUpperCase() : undefined;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  roadClass: RoadClass;
  name: string;
  length: number;
  speedWeight: number;
  oneWay: boolean;
  elevation: number;
  highwayRoute?: string;
  isConnector?: boolean;
  isInterchangeRamp?: boolean;
}

export interface RoadGraph {
  nodes: Map<string, GraphNode>;
  edges: GraphEdge[];
  adj: Map<string, GraphEdge[]>;
  tunnelPortals: TunnelPortal[];
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
}

interface RawSplit {
  t: number;
  nodeId: string;
}

function formatRampName(interchangeName?: string): string {
  if (!interchangeName) return '交流道匝道';
  if (/(交流道|系統|端|出口)$/.test(interchangeName)) return `${interchangeName}匝道`;
  return `${interchangeName}交流道匝道`;
}

export function buildRoadGraph(mapData: MapData): RoadGraph {
  const coordKey = (x: number, z: number) => `${Math.round(x * 10) / 10},${Math.round(z * 10) / 10}`;

  // 1. Canonicalize nodes with identical coordinates
  const idToCanonical = new Map<string, string>();
  const coordToCanonical = new Map<string, string>();
  const nodes = new Map<string, GraphNode>();
  const gradeSeparatedSpecs = new Map<string, Set<string>>();

  for (const n of mapData.nodes) {
    const key = coordKey(n.x, n.z);
    const existing = coordToCanonical.get(key);
    const canonId = existing ?? n.id;

    if (existing) {
      idToCanonical.set(n.id, existing);
      const canonNode = nodes.get(existing);
      if (canonNode) {
        if (n.isInterchange) {
          canonNode.isInterchange = true;
          if (n.interchangeName) canonNode.interchangeName = n.interchangeName;
        }
        if (n.driveTransition && !canonNode.driveTransition) {
          canonNode.driveTransition = n.driveTransition;
        }
      }
    } else {
      coordToCanonical.set(key, n.id);
      idToCanonical.set(n.id, n.id);
      nodes.set(n.id, {
        id: n.id,
        x: n.x,
        z: n.z,
        isInterchange: n.isInterchange,
        interchangeName: n.interchangeName,
        driveTransition: n.driveTransition,
      });
    }

    if (n.crossingType === 'grade_separated') {
      const set = gradeSeparatedSpecs.get(canonId) ?? new Set<string>();
      if (n.overpassEdgeIds) {
        for (const eid of n.overpassEdgeIds) set.add(eid);
      }
      gradeSeparatedSpecs.set(canonId, set);
    }
  }

  // Build clean edges
  interface CleanEdge extends MapEdge {
    fromCanon: string;
    toCanon: string;
  }

  const cleanEdges: CleanEdge[] = [];
  for (const e of mapData.edges) {
    const fromCanon = idToCanonical.get(e.fromNodeId);
    const toCanon = idToCanonical.get(e.toNodeId);
    if (!fromCanon || !toCanon || fromCanon === toCanon) continue;
    cleanEdges.push({
      ...e,
      fromCanon,
      toCanon,
    });
  }

  // 1b. Split grade_separated nodes into non-connecting upper vs lower nodes so overpasses/underpasses cannot turn onto crossed roads
  let sepSeq = 0;
  for (const [canonId, overpassIds] of gradeSeparatedSpecs.entries()) {
    const baseNode = nodes.get(canonId);
    if (!baseNode) continue;

    const incidentIndices: number[] = [];
    for (let i = 0; i < cleanEdges.length; i++) {
      const ce = cleanEdges[i];
      if (ce.fromCanon === canonId || ce.toCanon === canonId) {
        incidentIndices.push(i);
      }
    }
    if (incidentIndices.length < 2) continue;

    let upperIndices: number[] = [];
    let lowerIndices: number[] = [];

    if (overpassIds.size > 0) {
      for (const idx of incidentIndices) {
        if (overpassIds.has(cleanEdges[idx].id)) upperIndices.push(idx);
        else lowerIndices.push(idx);
      }
    } else {
      const gsEdges = incidentIndices.filter((idx) => isGradeSeparatedRoadClass(cleanEdges[idx].roadClass));
      const surfEdges = incidentIndices.filter((idx) => !isGradeSeparatedRoadClass(cleanEdges[idx].roadClass));
      if (gsEdges.length > 0 && surfEdges.length > 0) {
        upperIndices = gsEdges;
        lowerIndices = surfEdges;
      } else {
        const elevs = incidentIndices.map((idx) => cleanEdges[idx].elevation ?? 0);
        const maxElev = Math.max(...elevs);
        const minElev = Math.min(...elevs);
        if (maxElev !== minElev) {
          upperIndices = incidentIndices.filter((idx) => (cleanEdges[idx].elevation ?? 0) === maxElev);
          lowerIndices = incidentIndices.filter((idx) => (cleanEdges[idx].elevation ?? 0) !== maxElev);
        }
      }
    }

    if (upperIndices.length > 0 && lowerIndices.length > 0) {
      const splitId = `${canonId}__sep${++sepSeq}`;
      nodes.set(splitId, {
        id: splitId,
        x: baseNode.x,
        z: baseNode.z,
        isVirtual: true,
      });
      for (const idx of lowerIndices) {
        if (cleanEdges[idx].fromCanon === canonId) cleanEdges[idx].fromCanon = splitId;
        if (cleanEdges[idx].toCanon === canonId) cleanEdges[idx].toCanon = splitId;
      }
    }
  }

  const nodeTouchesGradeSeparated = new Set<string>();
  const nodeElevations = new Map<string, Set<number>>();
  for (const ce of cleanEdges) {
    if (isGradeSeparatedRoadClass(ce.roadClass)) {
      nodeTouchesGradeSeparated.add(ce.fromCanon);
      nodeTouchesGradeSeparated.add(ce.toCanon);
    }
    const el = ce.elevation ?? 0;
    if (!nodeElevations.has(ce.fromCanon)) nodeElevations.set(ce.fromCanon, new Set());
    if (!nodeElevations.has(ce.toCanon)) nodeElevations.set(ce.toCanon, new Set());
    nodeElevations.get(ce.fromCanon)!.add(el);
    nodeElevations.get(ce.toCanon)!.add(el);
  }

  // Track splits along each clean edge
  const edgeSplits = new Map<number, RawSplit[]>();
  const extraConnectors: GraphEdge[] = [];
  let virtualSeq = 0;

  const ensureSplitPointNode = (pt: Point2D, elev = 0): string => {
    const key = `${coordKey(pt.x, pt.z)}@${elev}`;
    const existing = coordToCanonical.get(key);
    if (existing) return existing;
    const vid = `vnode_${++virtualSeq}`;
    coordToCanonical.set(key, vid);
    nodes.set(vid, { id: vid, x: pt.x, z: pt.z, isVirtual: true });
    return vid;
  };

  const addSplit = (edgeIdx: number, t: number, nodeId: string) => {
    if (!edgeSplits.has(edgeIdx)) edgeSplits.set(edgeIdx, []);
    edgeSplits.get(edgeIdx)!.push({ t, nodeId });
  };

  // 2. T-junction snapping
  const SNAP_TOLERANCE = 5.0;
  const IC_SNAP_TOLERANCE = 12.0;
  const canonicalNodeList = Array.from(nodes.values());

  for (const node of canonicalNodeList) {
    if (node.id.includes('__sep')) continue;
    const nodeIsGS = nodeTouchesGradeSeparated.has(node.id);
    const isInterchange = Boolean(node.isInterchange);
    const isSystemInterchange = Boolean(node.interchangeName?.includes('系統'));
    const elevSet = nodeElevations.get(node.id);

    for (let ei = 0; ei < cleanEdges.length; ei++) {
      const edge = cleanEdges[ei];
      if (edge.fromCanon === node.id || edge.toCanon === node.id) continue;

      const edgeIsGS = isGradeSeparatedRoadClass(edge.roadClass);
      const edgeElev = edge.elevation ?? 0;

      if (edgeIsGS) {
        if (!nodeIsGS) continue;
      } else {
        if (nodeIsGS && (!isInterchange || isSystemInterchange)) continue;
        if (!isInterchange && elevSet && !elevSet.has(edgeElev)) continue;
      }

      const tolerance = !edgeIsGS && isInterchange ? IC_SNAP_TOLERANCE : SNAP_TOLERANCE;
      const a = nodes.get(edge.fromCanon)!;
      const b = nodes.get(edge.toCanon)!;
      const proj = projectPointOnSegment(node, a, b);

      if (proj.distance <= tolerance) {
        const distToA = distance2D(proj.point, a);
        const distToB = distance2D(proj.point, b);
        const isIcRamp = !edgeIsGS && isInterchange;
        const connName = isIcRamp ? formatRampName(node.interchangeName) : edge.name;
        const routeBadge = extractHighwayRoute(edge.roadClass, edge.name, edge.highwayRoute);

        if (distToA <= SNAP_TOLERANCE) {
          const d = distance2D(node, a);
          if (d > 0.01) {
            extraConnectors.push({
              id: `conn_${++virtualSeq}`,
              from: node.id,
              to: a.id,
              roadClass: edge.roadClass,
              name: connName,
              length: d,
              speedWeight: edge.speedWeight ?? getRoadStyle(edge.roadClass).defaultSpeedWeight,
              oneWay: false,
              elevation: edgeElev,
              highwayRoute: routeBadge,
              isConnector: true,
              isInterchangeRamp: isIcRamp,
            });
          }
        } else if (distToB <= SNAP_TOLERANCE) {
          const d = distance2D(node, b);
          if (d > 0.01) {
            extraConnectors.push({
              id: `conn_${++virtualSeq}`,
              from: node.id,
              to: b.id,
              roadClass: edge.roadClass,
              name: connName,
              length: d,
              speedWeight: edge.speedWeight ?? getRoadStyle(edge.roadClass).defaultSpeedWeight,
              oneWay: false,
              elevation: edgeElev,
              highwayRoute: routeBadge,
              isConnector: true,
              isInterchangeRamp: isIcRamp,
            });
          }
        } else {
          const splitNodeId =
            proj.distance < 0.5 ? node.id : ensureSplitPointNode(proj.point, edgeElev);
          addSplit(ei, proj.t, splitNodeId);
          if (splitNodeId !== node.id) {
            const d = distance2D(node, proj.point);
            extraConnectors.push({
              id: `conn_${++virtualSeq}`,
              from: node.id,
              to: splitNodeId,
              roadClass: edge.roadClass,
              name: connName,
              length: d,
              speedWeight: edge.speedWeight ?? getRoadStyle(edge.roadClass).defaultSpeedWeight,
              oneWay: false,
              elevation: edgeElev,
              highwayRoute: routeBadge,
              isConnector: true,
              isInterchangeRamp: isIcRamp,
            });
          }
        }
      }
    }
  }

  // 3. X-crossing splitting
  for (let i = 0; i < cleanEdges.length; i++) {
    for (let j = i + 1; j < cleanEdges.length; j++) {
      const e1 = cleanEdges[i];
      const e2 = cleanEdges[j];
      if (
        e1.fromCanon === e2.fromCanon ||
        e1.fromCanon === e2.toCanon ||
        e1.toCanon === e2.fromCanon ||
        e1.toCanon === e2.toCanon
      ) {
        continue;
      }
      const isGS1 = isGradeSeparatedRoadClass(e1.roadClass);
      const isGS2 = isGradeSeparatedRoadClass(e2.roadClass);
      if (isGS1 !== isGS2) continue;
      const el1 = e1.elevation ?? 0;
      const el2 = e2.elevation ?? 0;
      if (el1 !== el2) continue;

      const a = nodes.get(e1.fromCanon)!;
      const b = nodes.get(e1.toCanon)!;
      const c = nodes.get(e2.fromCanon)!;
      const d = nodes.get(e2.toCanon)!;

      const hit = segmentIntersection(a, b, c, d);
      if (hit) {
        const xNodeId = ensureSplitPointNode(hit.point, el1);
        addSplit(i, hit.t1, xNodeId);
        addSplit(j, hit.t2, xNodeId);
      }
    }
  }

  // 4. Materialize split edges into final GraphEdge list
  const edges: GraphEdge[] = [];
  const adj = new Map<string, GraphEdge[]>();

  const pushAdjacency = (edge: GraphEdge) => {
    if (!adj.has(edge.from)) adj.set(edge.from, []);
    adj.get(edge.from)!.push(edge);
    if (!edge.oneWay) {
      const rev: GraphEdge = {
        ...edge,
        from: edge.to,
        to: edge.from,
      };
      if (!adj.has(rev.from)) adj.set(rev.from, []);
      adj.get(rev.from)!.push(rev);
    }
  };

  for (let ei = 0; ei < cleanEdges.length; ei++) {
    const e = cleanEdges[ei];
    const splits = edgeSplits.get(ei) ?? [];
    const speedWeight = e.speedWeight ?? getRoadStyle(e.roadClass).defaultSpeedWeight;
    const rawEuclid = distance2D(nodes.get(e.fromCanon)!, nodes.get(e.toCanon)!);
    const scaleFactor =
      e.length && rawEuclid > 0.1 ? Math.max(0.5, Math.min(2.0, e.length / rawEuclid)) : 1;
    const elev = e.elevation ?? 0;
    const hwRoute = extractHighwayRoute(e.roadClass, e.name, e.highwayRoute);

    if (splits.length === 0) {
      const ge: GraphEdge = {
        id: e.id,
        from: e.fromCanon,
        to: e.toCanon,
        roadClass: e.roadClass,
        name: e.name || '未命名道路',
        length: e.length && e.length > 0 ? e.length : rawEuclid,
        speedWeight,
        oneWay: Boolean(e.oneWay),
        elevation: elev,
        highwayRoute: hwRoute,
      };
      edges.push(ge);
      pushAdjacency(ge);
    } else {
      const ordered = [{ t: 0, nodeId: e.fromCanon }, ...splits, { t: 1, nodeId: e.toCanon }]
        .sort((a, b) => a.t - b.t);

      const chain: RawSplit[] = [];
      for (const item of ordered) {
        if (chain.length === 0 || chain[chain.length - 1].nodeId !== item.nodeId) {
          chain.push(item);
        }
      }

      for (let k = 0; k < chain.length - 1; k++) {
        const u = chain[k].nodeId;
        const v = chain[k + 1].nodeId;
        if (u === v) continue;
        const segLen = distance2D(nodes.get(u)!, nodes.get(v)!) * scaleFactor;
        const ge: GraphEdge = {
          id: `${e.id}_seg${k}`,
          from: u,
          to: v,
          roadClass: e.roadClass,
          name: e.name || '未命名道路',
          length: Math.max(0.1, segLen),
          speedWeight,
          oneWay: Boolean(e.oneWay),
          elevation: elev,
          highwayRoute: hwRoute,
        };
        edges.push(ge);
        pushAdjacency(ge);
      }
    }
  }

  for (const conn of extraConnectors) {
    edges.push(conn);
    pushAdjacency(conn);
  }

  // 4b. Identify tunnel portals (where underground elevation < 0 connects directly to elevation >= 0)
  const portalMap = new Map<string, { hasUnderground: boolean; hasSurface: boolean }>();
  for (const e of edges) {
    if (e.isConnector) continue;
    for (const nid of [e.from, e.to]) {
      const st = portalMap.get(nid) ?? { hasUnderground: false, hasSurface: false };
      if (e.elevation < 0) st.hasUnderground = true;
      else st.hasSurface = true;
      portalMap.set(nid, st);
    }
  }
  const tunnelPortals: TunnelPortal[] = [];
  for (const [nid, st] of portalMap.entries()) {
    if (st.hasUnderground && st.hasSurface) {
      const n = nodes.get(nid);
      if (n) tunnelPortals.push({ nodeId: nid, x: n.x, z: n.z });
    }
  }

  // 5. Compute overall map bounds
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const n of nodes.values()) {
    minX = Math.min(minX, n.x);
    maxX = Math.max(maxX, n.x);
    minZ = Math.min(minZ, n.z);
    maxZ = Math.max(maxZ, n.z);
  }
  for (const b of mapData.buildings) {
    const hw = (b.width ?? 10) / 2;
    const hd = (b.depth ?? 10) / 2;
    minX = Math.min(minX, b.x - hw);
    maxX = Math.max(maxX, b.x + hw);
    minZ = Math.min(minZ, b.z - hd);
    maxZ = Math.max(maxZ, b.z + hd);
  }

  if (!Number.isFinite(minX)) {
    minX = -500;
    maxX = 500;
    minZ = -500;
    maxZ = 500;
  }

  return {
    nodes,
    edges,
    adj,
    tunnelPortals,
    bounds: { minX, maxX, minZ, maxZ },
  };
}
