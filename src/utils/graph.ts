import { getRoadStyle } from '../constants/mapStyles';
import { MapData, MapEdge, Point2D, RoadClass } from '../types/map';
import { distance2D, projectPointOnSegment, segmentIntersection } from './geometry';

export interface GraphNode {
  id: string;
  x: number;
  z: number;
  isVirtual?: boolean;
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
  isConnector?: boolean;
}

export interface RoadGraph {
  nodes: Map<string, GraphNode>;
  edges: GraphEdge[];
  adj: Map<string, GraphEdge[]>;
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

export function buildRoadGraph(mapData: MapData): RoadGraph {
  const coordKey = (x: number, z: number) => `${Math.round(x * 10) / 10},${Math.round(z * 10) / 10}`;

  // 1. Canonicalize nodes with identical coordinates
  const idToCanonical = new Map<string, string>();
  const coordToCanonical = new Map<string, string>();
  const nodes = new Map<string, GraphNode>();

  for (const n of mapData.nodes) {
    const key = coordKey(n.x, n.z);
    const existing = coordToCanonical.get(key);
    if (existing) {
      idToCanonical.set(n.id, existing);
    } else {
      coordToCanonical.set(key, n.id);
      idToCanonical.set(n.id, n.id);
      nodes.set(n.id, { id: n.id, x: n.x, z: n.z });
    }
  }

  // Deduplicate exact edge segments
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

  // Track splits along each clean edge
  const edgeSplits = new Map<number, RawSplit[]>();
  const extraConnectors: GraphEdge[] = [];
  let virtualSeq = 0;

  const ensureSplitPointNode = (pt: Point2D): string => {
    const key = coordKey(pt.x, pt.z);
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

  // 2. T-junction snapping: snap any existing node that sits within <= 5 blocks of an edge
  const SNAP_TOLERANCE = 5.0;
  const canonicalNodeList = Array.from(nodes.values());

  for (const node of canonicalNodeList) {
    for (let ei = 0; ei < cleanEdges.length; ei++) {
      const edge = cleanEdges[ei];
      if (edge.fromCanon === node.id || edge.toCanon === node.id) continue;

      const a = nodes.get(edge.fromCanon)!;
      const b = nodes.get(edge.toCanon)!;
      const proj = projectPointOnSegment(node, a, b);

      if (proj.distance <= SNAP_TOLERANCE) {
        const distToA = distance2D(proj.point, a);
        const distToB = distance2D(proj.point, b);

        if (distToA <= SNAP_TOLERANCE) {
          const d = distance2D(node, a);
          if (d > 0.01) {
            extraConnectors.push({
              id: `conn_${++virtualSeq}`,
              from: node.id,
              to: a.id,
              roadClass: edge.roadClass,
              name: edge.name,
              length: d,
              speedWeight: edge.speedWeight ?? getRoadStyle(edge.roadClass).defaultSpeedWeight,
              oneWay: false,
              isConnector: true,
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
              name: edge.name,
              length: d,
              speedWeight: edge.speedWeight ?? getRoadStyle(edge.roadClass).defaultSpeedWeight,
              oneWay: false,
              isConnector: true,
            });
          }
        } else {
          // Interior T-junction
          const splitNodeId = proj.distance < 0.5 ? node.id : ensureSplitPointNode(proj.point);
          addSplit(ei, proj.t, splitNodeId);
          if (splitNodeId !== node.id) {
            const d = distance2D(node, proj.point);
            extraConnectors.push({
              id: `conn_${++virtualSeq}`,
              from: node.id,
              to: splitNodeId,
              roadClass: edge.roadClass,
              name: edge.name,
              length: d,
              speedWeight: edge.speedWeight ?? getRoadStyle(edge.roadClass).defaultSpeedWeight,
              oneWay: false,
              isConnector: true,
            });
          }
        }
      }
    }
  }

  // 3. Grade-level X-crossing splitting (skip expressway-to-non-expressway overpasses)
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
      const isElevated1 = e1.roadClass === 'expressway';
      const isElevated2 = e2.roadClass === 'expressway';
      if (isElevated1 !== isElevated2) continue;

      const a = nodes.get(e1.fromCanon)!;
      const b = nodes.get(e1.toCanon)!;
      const c = nodes.get(e2.fromCanon)!;
      const d = nodes.get(e2.toCanon)!;

      const hit = segmentIntersection(a, b, c, d);
      if (hit) {
        const xNodeId = ensureSplitPointNode(hit.point);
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
      };
      edges.push(ge);
      pushAdjacency(ge);
    } else {
      const ordered = [{ t: 0, nodeId: e.fromCanon }, ...splits, { t: 1, nodeId: e.toCanon }]
        .sort((a, b) => a.t - b.t);

      // Deduplicate consecutive identical nodeIds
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
    bounds: { minX, maxX, minZ, maxZ },
  };
}
