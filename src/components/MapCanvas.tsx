import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getBuildingStyle, getRoadStyle } from '../constants/mapStyles';
import {
  BookmarkPlace,
  CameraState,
  LayerVisibility,
  MapBuilding,
  MapData,
  MapEdge,
  MapHeadingMode,
  PickTarget,
  Point2D,
  RouteResult,
} from '../types/map';
import {
  getDistrictPolygon,
  getPolygonCentroid,
  isPointInBuilding,
  projectPointOnSegment,
} from '../utils/geometry';
import { TunnelPortal, extractHighwayRoute } from '../utils/graph';
import { SimulationFrame } from '../utils/simulation';

interface MapCanvasProps {
  mapData: MapData;
  camera: CameraState;
  onCameraChange: (cam: CameraState) => void;
  rotationRad?: number;
  onRotationChange?: (rotationRad: number) => void;
  headingMode?: MapHeadingMode;
  layers: LayerVisibility;
  isDark: boolean;
  selectedBuildingId: string | null;
  highlightedRoadName: string | null;
  customPin: { x: number; z: number; label?: string } | null;
  route: RouteResult | null;
  simFrame?: SimulationFrame | null;
  trackedPosition?: Point2D | null;
  tunnelPortals?: TunnelPortal[];
  isUndergroundView?: boolean;
  autoHideUnderground?: boolean;
  showDriveTransitionAlert?: boolean;
  bookmarks?: BookmarkPlace[];
  hideLabelsOnZoomOut?: boolean;
  pickMode: PickTarget | null;
  onSelectBuilding: (building: MapBuilding) => void;
  onSelectBookmark?: (bookmark: BookmarkPlace) => void;
  onMapClickEmpty: (worldPoint: Point2D) => void;
  onCursorMove: (worldPoint: Point2D | null) => void;
}

interface LabelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return !(a.x2 < b.x1 || a.x1 > b.x2 || a.y2 < b.y1 || a.y1 > b.y2);
}

function normalizeAngleDelta(rad: number): number {
  let d = rad;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

const ATTRACTION_BUILDING_TYPES = new Set([
  'teleport_hub',
  'city_hall',
  'airport',
  'port',
  'arena',
  'landmark',
]);

type DistrictTier = 'large' | 'medium' | 'small';

function drawDistrictIcon(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  tier: DistrictTier,
  isDark: boolean,
  compact: boolean
): number {
  ctx.save();
  ctx.translate(sx, sy);

  const r =
    tier === 'large'
      ? compact
        ? 8.5
        : 10
      : tier === 'medium'
      ? compact
        ? 6.8
        : 8
      : compact
      ? 5.2
      : 6.2;

  ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.45)' : 'rgba(15, 23, 42, 0.22)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1;

  if (tier === 'large') {
    // Shield emblem for prefectures / counties
    ctx.fillStyle = isDark ? '#334155' : '#1E293B';
    ctx.strokeStyle = isDark ? '#CBD5E1' : '#FFFFFF';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.88, -r * 0.62);
    ctx.lineTo(r * 0.78, r * 0.25);
    ctx.quadraticCurveTo(0, r * 1.05, 0, r * 1.05);
    ctx.quadraticCurveTo(0, r * 1.05, -r * 0.78, r * 0.25);
    ctx.lineTo(-r * 0.88, -r * 0.62);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();

    // Inner flag/pillar accent
    ctx.fillStyle = isDark ? '#F1F5F9' : '#F8FAFC';
    ctx.beginPath();
    ctx.arc(0, -r * 0.08, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
  } else if (tier === 'medium') {
    // Rounded municipal district badge
    ctx.fillStyle = isDark ? '#475569' : '#334155';
    ctx.strokeStyle = isDark ? '#E2E8F0' : '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-r, -r, r * 2, r * 2, r * 0.52);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();

    // Miniature 2-bar skyline / zone glyph
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(-r * 0.42, -r * 0.35, r * 0.34, r * 0.72);
    ctx.fillRect(r * 0.06, -r * 0.14, r * 0.36, r * 0.51);
  } else {
    // Compact sub-district zone marker
    ctx.fillStyle = isDark ? '#64748B' : '#475569';
    ctx.strokeStyle = isDark ? '#E2E8F0' : '#FFFFFF';
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
  return r;
}

function drawHighwayShield(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  code: string
) {
  ctx.save();
  ctx.font = '800 10.5px "Plus Jakarta Sans", "Noto Sans TC", sans-serif';
  const tw = ctx.measureText(code).width;
  const w = Math.max(24, tw + 11);
  const h = 17;
  ctx.shadowColor = 'rgba(0,0,0,0.22)';
  ctx.shadowBlur = 3;
  ctx.shadowOffsetY = 1;
  ctx.fillStyle = '#15803D';
  ctx.beginPath();
  ctx.roundRect(sx - w / 2, sy - h / 2, w, h, 4);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code, sx, sy + 0.5);
  ctx.restore();
}

export const MapCanvas: React.FC<MapCanvasProps> = ({
  mapData,
  camera,
  onCameraChange,
  rotationRad = 0,
  onRotationChange,
  headingMode = 'north_up',
  layers,
  isDark,
  selectedBuildingId,
  highlightedRoadName,
  customPin,
  route,
  simFrame,
  trackedPosition = null,
  tunnelPortals = [],
  isUndergroundView = false,
  autoHideUnderground = false,
  showDriveTransitionAlert = true,
  bookmarks = [],
  hideLabelsOnZoomOut = true,
  pickMode,
  onSelectBuilding,
  onSelectBookmark,
  onMapClickEmpty,
  onCursorMove,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredBuildingId, setHoveredBuildingId] = useState<string | null>(null);
  const [hoverTooltip, setHoverTooltip] = useState<{
    title: string;
    subtitle: string;
    sx: number;
    sy: number;
    containerW: number;
    containerH: number;
  } | null>(null);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    camStartX: number;
    camStartZ: number;
    moved: boolean;
  }>({ active: false, startX: 0, startY: 0, camStartX: 0, camStartZ: 0, moved: false });

  const rotateDragRef = useRef<{
    active: boolean;
    startAngle: number;
    startRot: number;
    startX: number;
    useHorizontalFallback: boolean;
  }>({ active: false, startAngle: 0, startRot: 0, startX: 0, useHorizontalFallback: false });

  const pinchRef = useRef<{
    active: boolean;
    startDist: number;
    startZoom: number;
    startAngle: number;
    startRot: number;
    rotationUnlocked: boolean;
    midWorldX: number;
    midWorldZ: number;
  }>({
    active: false,
    startDist: 0,
    startZoom: 1,
    startAngle: 0,
    startRot: 0,
    rotationUnlocked: false,
    midWorldX: 0,
    midWorldZ: 0,
  });

  const nodeById = useMemo(() => {
    const m = new Map<string, { x: number; z: number }>();
    for (const n of mapData.nodes) {
      m.set(n.id, { x: n.x, z: n.z });
    }
    return m;
  }, [mapData.nodes]);

  const sortedRectBuildings = useMemo(() => {
    return mapData.buildings
      .filter((b) => b.shape === 'rect' && b.width && b.depth)
      .sort((a, b) => b.width! * b.depth! - a.width! * a.depth!);
  }, [mapData.buildings]);

  const pointBuildings = useMemo(() => {
    return mapData.buildings.filter((b) => b.shape !== 'rect' || !b.width || !b.depth);
  }, [mapData.buildings]);

  // Split edges by vertical elevation layer (-1 underground, 0 surface, 1 elevated) and roadClass tier
  const edgesByElevationAndTier = useMemo(() => {
    const splitTier = (list: MapEdge[]) => {
      const tiers = new Map<string, MapEdge[]>();
      for (const edge of list) {
        const cls = edge.roadClass || 'local';
        if (!tiers.has(cls)) tiers.set(cls, []);
        tiers.get(cls)!.push(edge);
      }
      return Array.from(tiers.entries()).sort(
        ([clsA], [clsB]) => getRoadStyle(clsA).order - getRoadStyle(clsB).order
      );
    };

    const underground: MapEdge[] = [];
    const surface: MapEdge[] = [];
    const elevated: MapEdge[] = [];

    for (const edge of mapData.edges) {
      const elev = edge.elevation ?? 0;
      if (elev < 0) underground.push(edge);
      else if (elev > 0) elevated.push(edge);
      else surface.push(edge);
    }

    return {
      underground: splitTier(underground),
      surface: splitTier(surface),
      elevated: splitTier(elevated),
    };
  }, [mapData.edges]);

  const driveTransitionNodes = useMemo(() => {
    return mapData.nodes.filter((n) => Boolean(n.driveTransition));
  }, [mapData.nodes]);

  // Lightweight grey vector urban polygons for macro zoom-out (replaces heavy blur & red dot scatter)
  const urbanZonePolygons = useMemo(() => {
    const CELL = 165;
    const cells = new Map<string, Point2D[]>();
    const pushPoint = (x: number, z: number) => {
      const cx = Math.floor(x / CELL);
      const cz = Math.floor(z / CELL);
      const key = `${cx},${cz}`;
      let list = cells.get(key);
      if (!list) {
        list = [];
        cells.set(key, list);
      }
      list.push({ x, z });
    };

    for (const b of mapData.buildings) {
      pushPoint(b.x, b.z);
      if (b.shape === 'rect' && b.width && b.depth && (b.width > 40 || b.depth > 40)) {
        const hw = b.width / 2;
        const hd = b.depth / 2;
        pushPoint(b.x - hw, b.z - hd);
        pushPoint(b.x + hw, b.z - hd);
        pushPoint(b.x + hw, b.z + hd);
        pushPoint(b.x - hw, b.z + hd);
      }
    }

    for (const edge of mapData.edges) {
      if ((edge.elevation ?? 0) < 0) continue;
      if (edge.roadClass === 'highway') continue;
      const a = nodeById.get(edge.fromNodeId);
      const b = nodeById.get(edge.toNodeId);
      if (!a || !b) continue;
      pushPoint((a.x + b.x) * 0.5, (a.z + b.z) * 0.5);
    }

    const visited = new Set<string>();
    const polygons: Point2D[][] = [];

    const convexHull = (pts: Point2D[]): Point2D[] => {
      const sorted = pts
        .slice()
        .sort((p, q) => (p.x !== q.x ? p.x - q.x : p.z - q.z));
      if (sorted.length <= 2) return sorted;
      const cross = (o: Point2D, a: Point2D, b: Point2D) =>
        (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
      const lower: Point2D[] = [];
      for (const p of sorted) {
        while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
          lower.pop();
        }
        lower.push(p);
      }
      const upper: Point2D[] = [];
      for (let i = sorted.length - 1; i >= 0; i--) {
        const p = sorted[i];
        while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
          upper.pop();
        }
        upper.push(p);
      }
      lower.pop();
      upper.pop();
      return lower.concat(upper);
    };

    for (const startKey of cells.keys()) {
      if (visited.has(startKey)) continue;
      const queue = [startKey];
      visited.add(startKey);
      const clusterPts: Point2D[] = [];

      while (queue.length > 0) {
        const cur = queue.pop()!;
        const pts = cells.get(cur);
        if (pts) {
          for (const pt of pts) clusterPts.push(pt);
        }
        const [cxStr, czStr] = cur.split(',');
        const cx = Number(cxStr);
        const cz = Number(czStr);
        for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            if (dx === 0 && dz === 0) continue;
            const nKey = `${cx + dx},${cz + dz}`;
            if (!visited.has(nKey) && cells.has(nKey)) {
              visited.add(nKey);
              queue.push(nKey);
            }
          }
        }
      }

      if (clusterPts.length < 3) continue;
      const pad = 54;
      const hull = convexHull(clusterPts);
      if (hull.length < 3) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (const p of clusterPts) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.z < minZ) minZ = p.z;
          if (p.z > maxZ) maxZ = p.z;
        }
        polygons.push([
          { x: minX - pad, z: minZ - pad },
          { x: maxX + pad, z: minZ - pad },
          { x: maxX + pad, z: maxZ + pad },
          { x: minX - pad, z: maxZ + pad },
        ]);
      } else {
        let avgX = 0;
        let avgZ = 0;
        for (const p of hull) {
          avgX += p.x;
          avgZ += p.z;
        }
        avgX /= hull.length;
        avgZ /= hull.length;
        polygons.push(
          hull.map((p) => {
            const dx = p.x - avgX;
            const dz = p.z - avgZ;
            const len = Math.hypot(dx, dz) || 1;
            return {
              x: p.x + (dx / len) * pad,
              z: p.z + (dz / len) * pad,
            };
          })
        );
      }
    }

    return polygons;
  }, [mapData.buildings, mapData.edges, nodeById]);

  const screenToWorld = useCallback(
    (
      sx: number,
      sy: number,
      width: number,
      height: number,
      cam: CameraState,
      rotRad = rotationRad
    ): Point2D => {
      const dx = sx - width / 2;
      const dy = sy - height / 2;
      if (Math.abs(rotRad) < 1e-6) {
        return {
          x: cam.x + dx / cam.zoom,
          z: cam.z + dy / cam.zoom,
        };
      }
      const cosR = Math.cos(rotRad);
      const sinR = Math.sin(rotRad);
      const ux = dx * cosR + dy * sinR;
      const uz = -dx * sinR + dy * cosR;
      return {
        x: cam.x + ux / cam.zoom,
        z: cam.z + uz / cam.zoom,
      };
    },
    [rotationRad]
  );

  const hitTestBookmark = useCallback(
    (worldPt: Point2D): BookmarkPlace | null => {
      const hitRadius = Math.max(9, 17 / camera.zoom);
      for (let i = bookmarks.length - 1; i >= 0; i--) {
        const bm = bookmarks[i];
        if (Math.hypot(worldPt.x - bm.x, worldPt.z - bm.z) <= hitRadius) {
          return bm;
        }
      }
      return null;
    },
    [bookmarks, camera.zoom]
  );

  const hitTestBuilding = useCallback(
    (worldPt: Point2D): MapBuilding | null => {
      const pointHitRadius = Math.max(8, 16 / camera.zoom);

      for (let i = pointBuildings.length - 1; i >= 0; i--) {
        const b = pointBuildings[i];
        if (layers.buildingTypes[b.type] === false) continue;
        if (isPointInBuilding(worldPt, b, pointHitRadius)) {
          return b;
        }
      }

      for (let i = sortedRectBuildings.length - 1; i >= 0; i--) {
        const b = sortedRectBuildings[i];
        if (layers.buildingTypes[b.type] === false) continue;
        if (isPointInBuilding(worldPt, b, pointHitRadius)) {
          return b;
        }
      }

      return null;
    },
    [camera.zoom, layers.buildingTypes, pointBuildings, sortedRectBuildings]
  );

  const hitTestRoad = useCallback(
    (worldPt: Point2D): MapEdge | null => {
      const hitRadiusWorld = Math.max(4, 11 / camera.zoom);
      let bestEdge: MapEdge | null = null;
      let bestScore = Infinity;

      for (const edge of mapData.edges) {
        const elev = edge.elevation ?? 0;
        if (!isUndergroundView && elev < 0) continue;
        const cls = edge.roadClass || 'local';
        if (layers.roadClasses[cls] === false) continue;
        const a = nodeById.get(edge.fromNodeId);
        const b = nodeById.get(edge.toNodeId);
        if (!a || !b) continue;

        const minX = Math.min(a.x, b.x) - hitRadiusWorld;
        const maxX = Math.max(a.x, b.x) + hitRadiusWorld;
        const minZ = Math.min(a.z, b.z) - hitRadiusWorld;
        const maxZ = Math.max(a.z, b.z) + hitRadiusWorld;
        if (worldPt.x < minX || worldPt.x > maxX || worldPt.z < minZ || worldPt.z > maxZ) {
          continue;
        }

        const proj = projectPointOnSegment(worldPt, a, b);
        if (proj.distance <= hitRadiusWorld) {
          const tierBias = getRoadStyle(cls).order * 0.4 + (elev < 0 && isUndergroundView ? 2 : 0);
          const score = proj.distance - tierBias;
          if (score < bestScore) {
            bestScore = score;
            bestEdge = edge;
          }
        }
      }

      return bestEdge;
    },
    [camera.zoom, isUndergroundView, layers.roadClasses, mapData.edges, nodeById]
  );

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const dpr = window.devicePixelRatio || 1;

    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Land background
    ctx.fillStyle = isUndergroundView
      ? isDark
        ? '#050914'
        : '#E2E8F0'
      : isDark
      ? '#0B1220'
      : '#EEF2F6';
    ctx.fillRect(0, 0, width, height);

    const cosR = Math.cos(rotationRad);
    const sinR = Math.sin(rotationRad);
    const isRotated = Math.abs(rotationRad) >= 1e-5;

    const halfDiagWorld = Math.hypot(width / 2, height / 2) / camera.zoom;
    const worldMinX = isRotated ? camera.x - halfDiagWorld : camera.x - width / 2 / camera.zoom;
    const worldMaxX = isRotated ? camera.x + halfDiagWorld : camera.x + width / 2 / camera.zoom;
    const worldMinZ = isRotated ? camera.z - halfDiagWorld : camera.z - height / 2 / camera.zoom;
    const worldMaxZ = isRotated ? camera.z + halfDiagWorld : camera.z + height / 2 / camera.zoom;

    const toScreenX = (wx: number, wz?: number) => {
      const ux = (wx - camera.x) * camera.zoom;
      if (!isRotated || wz === undefined) return width / 2 + ux;
      const uz = (wz - camera.z) * camera.zoom;
      return width / 2 + ux * cosR - uz * sinR;
    };
    const toScreenY = (wz: number, wx?: number) => {
      const uz = (wz - camera.z) * camera.zoom;
      if (!isRotated || wx === undefined) return height / 2 + uz;
      const ux = (wx - camera.x) * camera.zoom;
      return height / 2 + ux * sinR + uz * cosR;
    };

    // 2. Subtle MC Coordinate Grid
    if (layers.showGrid) {
      let gridStep = 128;
      if (camera.zoom > 1.8) gridStep = 16;
      else if (camera.zoom > 0.7) gridStep = 64;
      else if (camera.zoom < 0.22) gridStep = 256;

      ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();

      const startGX = Math.floor(worldMinX / gridStep) * gridStep;
      const startGZ = Math.floor(worldMinZ / gridStep) * gridStep;

      if (!isRotated) {
        for (let gx = startGX; gx <= worldMaxX; gx += gridStep) {
          const sx = Math.round(toScreenX(gx)) + 0.5;
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, height);
        }
        for (let gz = startGZ; gz <= worldMaxZ; gz += gridStep) {
          const sy = Math.round(toScreenY(gz)) + 0.5;
          ctx.moveTo(0, sy);
          ctx.lineTo(width, sy);
        }
      } else {
        for (let gx = startGX; gx <= worldMaxX; gx += gridStep) {
          ctx.moveTo(toScreenX(gx, worldMinZ), toScreenY(worldMinZ, gx));
          ctx.lineTo(toScreenX(gx, worldMaxZ), toScreenY(worldMaxZ, gx));
        }
        for (let gz = startGZ; gz <= worldMaxZ; gz += gridStep) {
          ctx.moveTo(toScreenX(worldMinX, gz), toScreenY(gz, worldMinX));
          ctx.lineTo(toScreenX(worldMaxX, gz), toScreenY(gz, worldMaxX));
        }
      }
      ctx.stroke();
    }

    // 2.5 Water & Green Areas from JSON
    if (mapData.waterAreas && mapData.waterAreas.length > 0) {
      ctx.save();
      if (isUndergroundView) ctx.globalAlpha = 0.28;
      ctx.fillStyle = isDark ? 'rgba(14, 58, 92, 0.62)' : 'rgba(186, 230, 253, 0.72)';
      ctx.strokeStyle = isDark ? 'rgba(56, 189, 248, 0.28)' : 'rgba(14, 165, 233, 0.35)';
      ctx.lineWidth = 1.5;
      for (const area of mapData.waterAreas) {
        if (!area.points || area.points.length < 3) continue;
        ctx.beginPath();
        area.points.forEach((pt, idx) => {
          const sx = toScreenX(pt.x, pt.z);
          const sy = toScreenY(pt.z, pt.x);
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    if (mapData.greenAreas && mapData.greenAreas.length > 0) {
      ctx.save();
      if (isUndergroundView) ctx.globalAlpha = 0.25;
      ctx.fillStyle = isDark ? 'rgba(20, 83, 45, 0.35)' : 'rgba(187, 247, 208, 0.48)';
      for (const area of mapData.greenAreas) {
        if (!area.points || area.points.length < 3) continue;
        ctx.beginPath();
        area.points.forEach((pt, idx) => {
          const sx = toScreenX(pt.x, pt.z);
          const sy = toScreenY(pt.z, pt.x);
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // 3. Districts Polygons (Neutral Grey Zone Ranges)
    const districtCentroidItems: Array<{ name: string; x: number; z: number; tier: DistrictTier }> = [];
    if (layers.showDistricts && mapData.districts && mapData.districts.length > 0) {
      mapData.districts.forEach((district) => {
        const poly = getDistrictPolygon(district);
        if (poly.length < 3) return;

        ctx.save();
        if (isUndergroundView) ctx.globalAlpha = 0.35;
        ctx.beginPath();
        poly.forEach((pt, i) => {
          const sx = toScreenX(pt.x, pt.z);
          const sy = toScreenY(pt.z, pt.x);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.closePath();

        // Always keep district boundary fill & border neutral grey
        ctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(100, 116, 139, 0.11)';
        ctx.fill();

        ctx.setLineDash([8, 6]);
        ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.42)' : 'rgba(71, 85, 105, 0.42)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        const center = getPolygonCentroid(poly);
        districtCentroidItems.push({
          name: district.name,
          x: center.x,
          z: center.z,
          tier: 'large',
        });
      });
    }

    // Progressive Zoom-Out LOD Tiers:
    // 1) isSmallestAllDistrictsZoom (<= 0.15): Trunk roads + grey district ranges + ALL districts as icons
    // 2) isWideAreaZoom (0.15 < zoom <= 0.42): Roads + partial districts (large & medium) + key attractions
    // 3) Detailed view (> 0.42): Full roads, buildings, and all districts
    const isSmallestAllDistrictsZoom = camera.zoom <= 0.15;
    const isWideAreaZoom = camera.zoom > 0.15 && camera.zoom <= 0.42;
    const isDeclutteredZoom = hideLabelsOnZoomOut && camera.zoom < 0.65;
    const isTrunkRoadClass = (cls: string) =>
      cls === 'highway' || cls === 'expressway' || cls === 'county';
    const isWideAreaRoadClass = (cls: string) =>
      cls === 'highway' || cls === 'expressway' || cls === 'county' || cls === 'avenue';

    const drawRectBuildingsPass = (blurredMacro: boolean, attractionsOnly = false) => {
      for (const b of sortedRectBuildings) {
        if (layers.buildingTypes[b.type] === false) continue;
        if (
          attractionsOnly &&
          !ATTRACTION_BUILDING_TYPES.has(b.type) &&
          b.id !== selectedBuildingId &&
          b.id !== hoveredBuildingId
        ) {
          continue;
        }
        const w = b.width ?? 10;
        const d = b.depth ?? 10;
        const maxDim = Math.max(w, d);
        if (
          b.x + maxDim < worldMinX ||
          b.x - maxDim > worldMaxX ||
          b.z + maxDim < worldMinZ ||
          b.z - maxDim > worldMaxZ
        ) {
          continue;
        }

        const style = getBuildingStyle(b.type);
        const isSelected = b.id === selectedBuildingId;
        const isHovered = b.id === hoveredBuildingId;

        const sx = toScreenX(b.x, b.z);
        const sy = toScreenY(b.z, b.x);
        const sw = Math.max(blurredMacro ? 3 : 0, w * camera.zoom);
        const sd = Math.max(blurredMacro ? 3 : 0, d * camera.zoom);

        ctx.save();
        if (!blurredMacro && isUndergroundView && !isSelected) ctx.globalAlpha = 0.25;
        ctx.translate(sx, sy);
        const totalRectRot = rotationRad + ((b.rotation || 0) * Math.PI) / 180;
        if (Math.abs(totalRectRot) > 1e-5) {
          ctx.rotate(totalRectRot);
        }

        ctx.fillStyle = isDark ? style.fillDark : style.fillLight;
        ctx.strokeStyle =
          !blurredMacro && isSelected
            ? '#1A73E8'
            : !blurredMacro && isHovered
            ? style.color
            : isDark
            ? style.borderDark
            : style.borderLight;
        ctx.lineWidth = !blurredMacro && isSelected ? 2.5 : !blurredMacro && isHovered ? 2 : 1;

        const radius = Math.min(4, sw * 0.12, sd * 0.12);
        ctx.beginPath();
        ctx.roundRect(-sw / 2, -sd / 2, sw, sd, radius);
        ctx.fill();
        if (!blurredMacro) {
          ctx.stroke();
        }

        if (!blurredMacro && isSelected) {
          ctx.strokeStyle = 'rgba(26, 115, 232, 0.32)';
          ctx.lineWidth = 6;
          ctx.stroke();
        }

        ctx.restore();
      }
    };

    // 4. Subtle Grey Vector Settlement Polygons (Medium Wide-Area Zoom only; hidden at max overview <= 0.15)
    if (isWideAreaZoom && layers.showDistricts) {
      ctx.save();
      if (isUndergroundView) ctx.globalAlpha = 0.3;
      ctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.09)' : 'rgba(100, 116, 139, 0.12)';
      ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(71, 85, 105, 0.16)';
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const poly of urbanZonePolygons) {
        if (poly.length < 3) continue;
        ctx.beginPath();
        poly.forEach((pt, idx) => {
          const sx = toScreenX(pt.x, pt.z);
          const sy = toScreenY(pt.z, pt.x);
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    if (camera.zoom > 0.42) {
      drawRectBuildingsPass(false, false);
    } else if (camera.zoom > 0.24) {
      drawRectBuildingsPass(false, true);
    }

    // 5. Roads (Vertical Layering: surface 0, elevated 1 with drop shadow, underground -1 revealed dynamically)
    const zoomScale = Math.max(0.55, Math.min(2.1, Math.pow(camera.zoom, 0.45)));

    const renderRoadBucket = (
      tieredEdges: [string, MapEdge[]][],
      opts: {
        alpha?: number;
        elevatedShadow?: boolean;
        tunnelStyle?: boolean;
        classFilter?: (roadClass: string) => boolean;
        blurredPass?: boolean;
      } = {}
    ) => {
      for (const [roadClass, edges] of tieredEdges) {
        if (layers.roadClasses[roadClass] === false) continue;
        if (opts.classFilter && !opts.classFilter(roadClass)) continue;
        const rStyle = getRoadStyle(roadClass);
        const casingW = rStyle.casingWidth * zoomScale * (opts.elevatedShadow ? 1.08 : 1);
        const fillW = rStyle.baseWidth * zoomScale;

        ctx.save();
        if (opts.alpha !== undefined) ctx.globalAlpha = opts.alpha;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Elevated bridge / overpass floating drop shadow
        if (opts.elevatedShadow && !opts.blurredPass) {
          ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.62)' : 'rgba(15, 23, 42, 0.32)';
          ctx.shadowBlur = Math.max(4, 7 * zoomScale);
          ctx.shadowOffsetY = Math.max(2, 3.5 * zoomScale);
        }

        // Casing pass
        ctx.strokeStyle = opts.tunnelStyle
          ? isDark
            ? '#22D3EE'
            : '#0E7490'
          : isDark
          ? rStyle.casingDark
          : rStyle.casingLight;
        ctx.lineWidth = opts.tunnelStyle ? casingW + 2 : casingW;
        ctx.beginPath();
        for (const e of edges) {
          const a = nodeById.get(e.fromNodeId);
          const b = nodeById.get(e.toNodeId);
          if (!a || !b) continue;
          ctx.moveTo(toScreenX(a.x, a.z), toScreenY(a.z, a.x));
          ctx.lineTo(toScreenX(b.x, b.z), toScreenY(b.z, b.x));
        }
        ctx.stroke();

        // Clear shadow before fill pass
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;

        // Fill pass
        ctx.strokeStyle = opts.tunnelStyle
          ? roadClass === 'highway'
            ? '#3B5FBF'
            : isDark
            ? '#1E293B'
            : '#334155'
          : isDark
          ? rStyle.fillDark
          : rStyle.fillLight;
        ctx.lineWidth = fillW;
        ctx.beginPath();
        for (const e of edges) {
          const a = nodeById.get(e.fromNodeId);
          const b = nodeById.get(e.toNodeId);
          if (!a || !b) continue;
          ctx.moveTo(toScreenX(a.x, a.z), toScreenY(a.z, a.x));
          ctx.lineTo(toScreenX(b.x, b.z), toScreenY(b.z, b.x));
        }
        ctx.stroke();

        // Tunnel dashed lane highlight when revealed
        if (!opts.blurredPass && opts.tunnelStyle && fillW >= 2.2) {
          ctx.strokeStyle = 'rgba(103, 232, 249, 0.72)';
          ctx.lineWidth = Math.max(1.2, fillW * 0.25);
          ctx.setLineDash([7 * zoomScale, 5 * zoomScale]);
          ctx.beginPath();
          for (const e of edges) {
            const a = nodeById.get(e.fromNodeId);
            const b = nodeById.get(e.toNodeId);
            if (!a || !b) continue;
            ctx.moveTo(toScreenX(a.x, a.z), toScreenY(a.z, a.x));
            ctx.lineTo(toScreenX(b.x, b.z), toScreenY(b.z, b.x));
          }
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (!opts.blurredPass && rStyle.doubleLine && fillW >= 3.5) {
          ctx.strokeStyle = rStyle.centerLineColor || '#DBEAFE';
          ctx.lineWidth = Math.max(1, fillW * 0.22);
          ctx.setLineDash([8 * zoomScale, 5 * zoomScale]);
          ctx.beginPath();
          for (const e of edges) {
            const a = nodeById.get(e.fromNodeId);
            const b = nodeById.get(e.toNodeId);
            if (!a || !b) continue;
            ctx.moveTo(toScreenX(a.x, a.z), toScreenY(a.z, a.x));
            ctx.lineTo(toScreenX(b.x, b.z), toScreenY(b.z, b.x));
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Highlight searched road or closed road warning dashes
        if (!opts.blurredPass) {
          for (const e of edges) {
            const a = nodeById.get(e.fromNodeId);
            const b = nodeById.get(e.toNodeId);
            if (!a || !b) continue;
            if (highlightedRoadName && e.name === highlightedRoadName) {
              ctx.strokeStyle = '#F59E0B';
              ctx.lineWidth = fillW + 3;
              ctx.beginPath();
              ctx.moveTo(toScreenX(a.x, a.z), toScreenY(a.z, a.x));
              ctx.lineTo(toScreenX(b.x, b.z), toScreenY(b.z, b.x));
              ctx.stroke();
            }
            if (e.name.startsWith('封閉中')) {
              ctx.strokeStyle = '#EF4444';
              ctx.lineWidth = Math.max(1.5, fillW * 0.55);
              ctx.setLineDash([5, 5]);
              ctx.beginPath();
              ctx.moveTo(toScreenX(a.x, a.z), toScreenY(a.z, a.x));
              ctx.lineTo(toScreenX(b.x, b.z), toScreenY(b.z, b.x));
              ctx.stroke();
              ctx.setLineDash([]);
            }
          }
        }

        ctx.restore();
      }
    };

    if (isSmallestAllDistrictsZoom) {
      // Smallest overview: trunk roads (highway / expressway / county) crisply over grey zones
      renderRoadBucket(edgesByElevationAndTier.surface, {
        alpha: 1,
        classFilter: isTrunkRoadClass,
      });
      renderRoadBucket(edgesByElevationAndTier.elevated, {
        alpha: 1,
        elevatedShadow: true,
        classFilter: isTrunkRoadClass,
      });
    } else if (isWideAreaZoom) {
      // Wide-area zoom out: load primary & secondary road network cleanly first
      if (!autoHideUnderground) {
        renderRoadBucket(edgesByElevationAndTier.underground, {
          alpha: 0.55,
          tunnelStyle: true,
          classFilter: isWideAreaRoadClass,
        });
      }
      renderRoadBucket(edgesByElevationAndTier.surface, {
        alpha: 1,
        classFilter: isWideAreaRoadClass,
      });
      renderRoadBucket(edgesByElevationAndTier.elevated, {
        alpha: 1,
        elevatedShadow: true,
        classFilter: isWideAreaRoadClass,
      });
    } else if (isUndergroundView) {
      // Dim surface & elevated roads, then render bright underground tunnels on top
      renderRoadBucket(edgesByElevationAndTier.surface, { alpha: 0.22 });
      renderRoadBucket(edgesByElevationAndTier.elevated, { alpha: 0.16 });
      renderRoadBucket(edgesByElevationAndTier.underground, { alpha: 1, tunnelStyle: true });
    } else {
      // Surface mode: draw underground -1 subtly below surface unless autoHideUnderground is enabled
      if (!autoHideUnderground) {
        renderRoadBucket(edgesByElevationAndTier.underground, { alpha: 0.68, tunnelStyle: true });
      }
      renderRoadBucket(edgesByElevationAndTier.surface, { alpha: 1 });
      renderRoadBucket(edgesByElevationAndTier.elevated, { alpha: 1, elevatedShadow: true });

      // Draw crisp Tunnel Portal entrance markers where tunnels enter/exit ground level
      if (tunnelPortals.length > 0 && camera.zoom >= 0.24) {
        for (const portal of tunnelPortals) {
          const px = toScreenX(portal.x, portal.z);
          const py = toScreenY(portal.z, portal.x);
          if (px < -40 || px > width + 40 || py < -40 || py > height + 40) continue;
          ctx.save();
          ctx.translate(px, py);
          ctx.fillStyle = isDark ? '#0F172A' : '#1E293B';
          ctx.strokeStyle = '#22D3EE';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, 7.5, Math.PI, 0);
          ctx.lineTo(7.5, 5);
          ctx.lineTo(-7.5, 5);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // 6. Metro Lines & Stations (highlighted strongly when underground X-ray is active)
    if (layers.showMetro && !isSmallestAllDistrictsZoom && mapData.metroStations && mapData.metroStations.length > 0) {
      const stationMap = new Map(mapData.metroStations.map((s) => [s.id, s]));
      if (mapData.metroEdges && mapData.metroEdges.length > 0) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.setLineDash([6, 4]);
        for (const me of mapData.metroEdges) {
          const s1 = stationMap.get(me.fromStationId);
          const s2 = stationMap.get(me.toStationId);
          if (!s1 || !s2) continue;
          ctx.strokeStyle = me.color || '#10B981';
          ctx.lineWidth = isUndergroundView ? 4 : 3;
          ctx.beginPath();
          ctx.moveTo(toScreenX(s1.x, s1.z), toScreenY(s1.z, s1.x));
          ctx.lineTo(toScreenX(s2.x, s2.z), toScreenY(s2.z, s2.x));
          ctx.stroke();
        }
        ctx.restore();
      }
      for (const st of mapData.metroStations) {
        const sx = toScreenX(st.x, st.z);
        const sy = toScreenY(st.z, st.x);
        ctx.save();
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = st.color || '#10B981';
        ctx.lineWidth = isUndergroundView ? 3 : 2.5;
        ctx.beginPath();
        ctx.arc(sx, sy, isUndergroundView ? 6.5 : 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // 6.5 Event / Race Routes (v21 raceRoutes)
    if (layers.showRaceRoutes !== false && !isSmallestAllDistrictsZoom && mapData.raceRoutes && mapData.raceRoutes.length > 0) {
      for (const race of mapData.raceRoutes) {
        if (!race.points || race.points.length < 2) continue;
        const raceColor = race.color || '#7C3AED';
        ctx.save();
        if (isUndergroundView) ctx.globalAlpha = 0.25;
        ctx.strokeStyle = isDark ? 'rgba(15, 23, 42, 0.7)' : 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 6 * zoomScale;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.setLineDash([10, 6]);
        ctx.beginPath();
        race.points.forEach((pt, idx) => {
          const sx = toScreenX(pt.x, pt.z);
          const sy = toScreenY(pt.z, pt.x);
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        if (race.isLoop) ctx.closePath();
        ctx.stroke();

        ctx.strokeStyle = raceColor;
        ctx.lineWidth = 3.2 * zoomScale;
        ctx.stroke();
        ctx.setLineDash([]);

        if (camera.zoom >= 0.28) {
          const midPt = race.points[Math.floor(race.points.length / 2)];
          const lx = toScreenX(midPt.x, midPt.z);
          const ly = toScreenY(midPt.z, midPt.x);
          if (lx >= -100 && lx <= width + 100 && ly >= -40 && ly <= height + 40) {
            ctx.font = '600 11px "Noto Sans TC", sans-serif';
            const tw = ctx.measureText(race.name).width;
            ctx.fillStyle = raceColor;
            ctx.beginPath();
            ctx.roundRect(lx - tw / 2 - 7, ly - 10, tw + 14, 20, 6);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(race.name, lx, ly);
          }
        }
        ctx.restore();
      }
    }

    // 7. Calculated Route Rendering
    const routeHighwayShieldSpots: Array<{ x: number; y: number; code: string }> = [];
    if (route && route.segments.length > 0) {
      for (let segIdx = 0; segIdx < route.segments.length; segIdx++) {
        const seg = route.segments[segIdx];
        if (seg.kind === 'waypoint' || seg.points.length < 2) continue;
        const p1 = seg.points[0];
        const p2 = seg.points[seg.points.length - 1];
        const sx1 = toScreenX(p1.x, p1.z);
        const sy1 = toScreenY(p1.z, p1.x);
        const sx2 = toScreenX(p2.x, p2.z);
        const sy2 = toScreenY(p2.z, p2.x);

        const isPastSegment = simFrame ? segIdx < simFrame.activeSegmentIndex || simFrame.finished : false;
        const isActiveSegment = simFrame ? segIdx === simFrame.activeSegmentIndex && !simFrame.finished : false;
        const isHiddenTunnelSeg = autoHideUnderground && (seg.elevation ?? 0) < 0 && !isUndergroundView;

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (isHiddenTunnelSeg) {
          ctx.globalAlpha = 0.65;
        }

        if (seg.kind === 'walk') {
          ctx.strokeStyle = isDark ? 'rgba(15, 23, 42, 0.85)' : '#FFFFFF';
          ctx.lineWidth = 6;
          ctx.setLineDash([2, 8]);
          ctx.beginPath();
          ctx.moveTo(sx1, sy1);
          ctx.lineTo(sx2, sy2);
          ctx.stroke();

          ctx.strokeStyle = isPastSegment ? '#CBD5E1' : '#64748B';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(sx1, sy1);
          ctx.lineTo(sx2, sy2);
          ctx.stroke();
        } else if (seg.kind === 'teleport') {
          const midX = (sx1 + sx2) / 2;
          const midY = (sy1 + sy2) / 2;
          const dx = sx2 - sx1;
          const dy = sy2 - sy1;
          const ctrlX = midX - dy * 0.22;
          const ctrlY = midY + dx * 0.22;

          ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.lineWidth = 6.5;
          ctx.setLineDash([8, 6]);
          ctx.beginPath();
          ctx.moveTo(sx1, sy1);
          ctx.quadraticCurveTo(ctrlX, ctrlY, sx2, sy2);
          ctx.stroke();

          ctx.strokeStyle = isPastSegment ? '#C4B5FD' : '#9333EA';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(sx1, sy1);
          ctx.quadraticCurveTo(ctrlX, ctrlY, sx2, sy2);
          ctx.stroke();

          const labelX = 0.25 * sx1 + 0.5 * ctrlX + 0.25 * sx2;
          const labelY = 0.25 * sy1 + 0.5 * ctrlY + 0.25 * sy2;
          ctx.setLineDash([]);
          ctx.fillStyle = isPastSegment ? '#A78BFA' : '#7C3AED';
          ctx.beginPath();
          ctx.roundRect(labelX - 24, labelY - 10, 48, 20, 6);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.font = '600 11px "Noto Sans TC", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('✦ 傳送', labelX, labelY);
        } else if (seg.kind === 'ferry') {
          const mutedColor = isDark ? '#475569' : '#94A3B8';
          const mainColor = isPastSegment ? mutedColor : '#0891B2';
          const borderColor = isDark ? '#0F172A' : '#FFFFFF';

          ctx.strokeStyle = borderColor;
          ctx.lineWidth = 8.5;
          ctx.setLineDash([12, 7]);
          ctx.beginPath();
          ctx.moveTo(sx1, sy1);
          ctx.lineTo(sx2, sy2);
          ctx.stroke();

          ctx.strokeStyle = mainColor;
          ctx.lineWidth = 4.8;
          ctx.beginPath();
          ctx.moveTo(sx1, sy1);
          ctx.lineTo(sx2, sy2);
          ctx.stroke();

          if (isActiveSegment && simFrame) {
            ctx.strokeStyle = mutedColor;
            ctx.lineWidth = 4.8;
            ctx.beginPath();
            ctx.moveTo(sx1, sy1);
            ctx.lineTo(
              toScreenX(simFrame.position.x, simFrame.position.z),
              toScreenY(simFrame.position.z, simFrame.position.x)
            );
            ctx.stroke();
          }
          ctx.setLineDash([]);

          if (!isPastSegment) {
            const segScreenLen = Math.hypot(sx2 - sx1, sy2 - sy1);
            if (segScreenLen >= 28) {
              const angle = Math.atan2(sy2 - sy1, sx2 - sx1);
              const count = Math.min(4, Math.max(1, Math.floor(segScreenLen / 80)));
              for (let c = 1; c <= count; c++) {
                const t = c / (count + 1);
                if (isActiveSegment && simFrame && t < simFrame.activeSegmentT) continue;
                const ax = sx1 + (sx2 - sx1) * t;
                const ay = sy1 + (sy2 - sy1) * t;
                ctx.save();
                ctx.translate(ax, ay);
                ctx.rotate(angle);
                ctx.strokeStyle = '#FFFFFF';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(-4, -3.5);
                ctx.lineTo(2.5, 0);
                ctx.lineTo(-4, 3.5);
                ctx.stroke();
                ctx.restore();
              }
            }
            const midX = (sx1 + sx2) / 2;
            const midY = (sy1 + sy2) / 2;
            ctx.fillStyle = '#0E7490';
            ctx.beginPath();
            ctx.roundRect(midX - 24, midY - 10, 48, 20, 6);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.font = '600 11px "Noto Sans TC", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('⚓ 對渡', midX, midY);
          }
        } else {
          const baseMainColor =
            seg.kind === 'metro'
              ? '#10B981'
              : seg.kind === 'fly'
              ? '#0EA5E9'
              : (seg.elevation ?? 0) < 0
              ? '#06B6D4'
              : '#1A73E8';
          const mutedColor = isDark ? '#475569' : '#94A3B8';
          const mainColor = isPastSegment ? mutedColor : baseMainColor;
          const borderColor = isDark ? '#0F172A' : '#FFFFFF';

          if (seg.kind === 'fly') {
            ctx.setLineDash([12, 7]);
          } else if (isHiddenTunnelSeg) {
            ctx.setLineDash([7, 6]);
          }

          ctx.strokeStyle = borderColor;
          ctx.lineWidth = seg.kind === 'fly' ? 9 : 10;
          ctx.beginPath();
          seg.points.forEach((pt, idx) => {
            const px = toScreenX(pt.x, pt.z);
            const py = toScreenY(pt.z, pt.x);
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.stroke();

          ctx.strokeStyle = mainColor;
          ctx.lineWidth = seg.kind === 'fly' ? 5.5 : 6;
          ctx.beginPath();
          seg.points.forEach((pt, idx) => {
            const px = toScreenX(pt.x, pt.z);
            const py = toScreenY(pt.z, pt.x);
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.stroke();

          if (isActiveSegment && simFrame) {
            ctx.strokeStyle = mutedColor;
            ctx.lineWidth = seg.kind === 'fly' ? 5.5 : 6;
            ctx.beginPath();
            ctx.moveTo(sx1, sy1);
            ctx.lineTo(
              toScreenX(simFrame.position.x, simFrame.position.z),
              toScreenY(simFrame.position.z, simFrame.position.x)
            );
            ctx.stroke();
          }
          ctx.setLineDash([]);

          if (!isPastSegment) {
            const segScreenLen = Math.hypot(sx2 - sx1, sy2 - sy1);
            if (segScreenLen >= 28) {
              const angle = Math.atan2(sy2 - sy1, sx2 - sx1);
              const count = Math.min(4, Math.max(1, Math.floor(segScreenLen / 75)));
              for (let c = 1; c <= count; c++) {
                const t = c / (count + 1);
                if (isActiveSegment && simFrame && t < simFrame.activeSegmentT) continue;
                const ax = sx1 + (sx2 - sx1) * t;
                const ay = sy1 + (sy2 - sy1) * t;
                ctx.save();
                ctx.translate(ax, ay);
                ctx.rotate(angle);
                ctx.strokeStyle = '#FFFFFF';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(-4, -3.5);
                ctx.lineTo(2.5, 0);
                ctx.lineTo(-4, 3.5);
                ctx.stroke();
                ctx.restore();
              }
            }
            if (seg.highwayRoute && segScreenLen >= 48) {
              routeHighwayShieldSpots.push({
                x: (sx1 + sx2) / 2,
                y: (sy1 + sy2) / 2,
                code: seg.highwayRoute,
              });
            }
          }
        }
        ctx.restore();
      }
    }

    // 8. Label Collision Registry + Road Names + Highway Shield Badges
    const placedBoxes: LabelBox[] = [];

    const tryReserveBox = (box: LabelBox, force = false): boolean => {
      if (!force) {
        for (const existing of placedBoxes) {
          if (boxesOverlap(box, existing)) return false;
        }
      }
      placedBoxes.push(box);
      return true;
    };

    // Draw spaced green highway shields along active route
    const drawnRouteShields: Array<{ x: number; y: number }> = [];
    for (const spot of routeHighwayShieldSpots) {
      if (spot.x < -30 || spot.x > width + 30 || spot.y < -30 || spot.y > height + 30) continue;
      if (drawnRouteShields.some((p) => Math.hypot(p.x - spot.x, p.y - spot.y) < 180)) continue;
      const box: LabelBox = { x1: spot.x - 16, y1: spot.y - 10, x2: spot.x + 16, y2: spot.y + 10 };
      if (tryReserveBox(box)) {
        drawHighwayShield(ctx, spot.x, spot.y, spot.code);
        drawnRouteShields.push({ x: spot.x, y: spot.y });
      }
    }

    // Road name labels + map-wide highway shields
    const allDrawableBuckets = isUndergroundView
      ? [...edgesByElevationAndTier.underground, ...edgesByElevationAndTier.surface]
      : autoHideUnderground
      ? [...edgesByElevationAndTier.elevated, ...edgesByElevationAndTier.surface]
      : [
          ...edgesByElevationAndTier.elevated,
          ...edgesByElevationAndTier.surface,
          ...edgesByElevationAndTier.underground,
        ];

    const roadLabelCandidates: {
      edge: MapEdge;
      screenLen: number;
      ax: number;
      ay: number;
      bx: number;
      by: number;
      hwCode?: string;
    }[] = [];

    for (const [roadClass, edges] of allDrawableBuckets) {
      if (layers.roadClasses[roadClass] === false) continue;
      if (isSmallestAllDistrictsZoom && !isTrunkRoadClass(roadClass)) continue;
      if (isWideAreaZoom && !isWideAreaRoadClass(roadClass)) continue;
      if (isDeclutteredZoom && (roadClass === 'local' || roadClass === 'avenue') && roadClass !== highlightedRoadName) {
        continue;
      }
      const rStyle = getRoadStyle(roadClass);
      const effectiveMinZoom = isDeclutteredZoom
        ? Math.max(rStyle.minZoomForLabel, roadClass === 'county' ? 0.34 : rStyle.minZoomForLabel)
        : rStyle.minZoomForLabel;
      if (!isSmallestAllDistrictsZoom && camera.zoom < effectiveMinZoom && roadClass !== highlightedRoadName) continue;

      for (const e of edges) {
        if (!e.name || e.name === '一般道路') continue;
        if (autoHideUnderground && !isUndergroundView && (e.elevation ?? 0) < 0) continue;
        const a = nodeById.get(e.fromNodeId);
        const b = nodeById.get(e.toNodeId);
        if (!a || !b) continue;
        const ax = toScreenX(a.x, a.z);
        const ay = toScreenY(a.z, a.x);
        const bx = toScreenX(b.x, b.z);
        const by = toScreenY(b.z, b.x);

        if (
          Math.max(ax, bx) < -60 ||
          Math.min(ax, bx) > width + 60 ||
          Math.max(ay, by) < -60 ||
          Math.min(ay, by) > height + 60
        ) {
          continue;
        }
        const screenLen = Math.hypot(bx - ax, by - ay);
        if (screenLen < 42) continue;
        const hwCode = extractHighwayRoute(e.roadClass, e.name, e.highwayRoute);
        if (isSmallestAllDistrictsZoom && !hwCode && roadClass !== 'county') continue;
        roadLabelCandidates.push({ edge: e, screenLen, ax, ay, bx, by, hwCode });
      }
    }

    roadLabelCandidates.sort((u, v) => {
      const ordDiff = getRoadStyle(v.edge.roadClass).order - getRoadStyle(u.edge.roadClass).order;
      if (ordDiff !== 0) return ordDiff;
      return v.screenLen - u.screenLen;
    });

    const drawnRoadNameCenters = new Map<string, { x: number; y: number }[]>();
    const minRoadLabelSpacing = isSmallestAllDistrictsZoom || isDeclutteredZoom ? 250 : 200;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const item of roadLabelCandidates) {
      const { edge, ax, ay, bx, by, hwCode } = item;
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;

      const dedupeKey = hwCode ? `shield_${hwCode}` : edge.name;
      const prevCenters = drawnRoadNameCenters.get(dedupeKey) ?? [];
      if (prevCenters.some((pt) => Math.hypot(pt.x - mx, pt.y - my) < minRoadLabelSpacing)) {
        continue;
      }

      if (hwCode) {
        const shieldBox: LabelBox = { x1: mx - 16, y1: my - 10, x2: mx + 16, y2: my + 10 };
        if (!tryReserveBox(shieldBox)) continue;
        drawHighwayShield(ctx, mx, my, hwCode);
        prevCenters.push({ x: mx, y: my });
        drawnRoadNameCenters.set(dedupeKey, prevCenters);
        continue;
      }

      if (isSmallestAllDistrictsZoom && edge.roadClass !== 'county') continue;

      const rStyle = getRoadStyle(edge.roadClass);
      const fontSize = rStyle.order >= 4 ? 12 : 11;
      ctx.font = `600 ${fontSize}px "Noto Sans TC", sans-serif`;
      const textW = ctx.measureText(edge.name).width;
      if (textW > item.screenLen * 1.15 && item.screenLen < 75) continue;

      const approxBox: LabelBox = {
        x1: mx - Math.min(textW, 60) / 2 - 6,
        y1: my - 10,
        x2: mx + Math.min(textW, 60) / 2 + 6,
        y2: my + 10,
      };
      if (!tryReserveBox(approxBox)) continue;

      let angle = Math.atan2(by - ay, bx - ax);
      if (angle > Math.PI / 2 || angle < -Math.PI / 2) {
        angle += Math.PI;
      }

      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(angle);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.94)';
      ctx.strokeText(edge.name, 0, 0);
      ctx.fillStyle = edge.name.startsWith('封閉中')
        ? '#DC2626'
        : (edge.elevation ?? 0) < 0 && isUndergroundView
        ? '#67E8F9'
        : isDark
        ? '#E2E8F0'
        : '#334155';
      ctx.fillText(edge.name, 0, 0);
      ctx.restore();

      prevCenters.push({ x: mx, y: my });
      drawnRoadNameCenters.set(dedupeKey, prevCenters);
    }
    ctx.restore();

    // 8.5. All Districts & Regions Converted to Cartographic Icons
    if (layers.showDistricts) {
      const tierPriority: Record<DistrictTier, number> = { large: 3, medium: 2, small: 1 };
      const rawDistrictItems: Array<{ name: string; x: number; z: number; tier: DistrictTier }> = [
        ...districtCentroidItems,
        ...(mapData.labels ?? []).map((lbl) => ({
          name: lbl.name,
          x: lbl.x,
          z: lbl.z,
          tier: (lbl.tier === 'large' || lbl.tier === 'small' ? lbl.tier : 'medium') as DistrictTier,
        })),
      ];

      const seenDistrictNames = new Set<string>();
      const allDistrictItems = rawDistrictItems
        .slice()
        .sort((a, b) => tierPriority[b.tier] - tierPriority[a.tier])
        .filter((item) => {
          const key = item.name.trim();
          if (seenDistrictNames.has(key)) return false;
          seenDistrictNames.add(key);
          return true;
        });

      for (const dist of allDistrictItems) {
        // Wide-area zoom shows partial districts (large + medium) alongside roads & attractions;
        // Smallest zoom-out (<= 0.15) reveals ALL districts; Detail view (> 0.42) shows all.
        if (isWideAreaZoom && dist.tier === 'small') continue;

        const cx = toScreenX(dist.x, dist.z);
        const cy = toScreenY(dist.z, dist.x);
        if (cx < -100 || cx > width + 100 || cy < -60 || cy > height + 60) continue;

        ctx.save();
        if (isUndergroundView) ctx.globalAlpha = 0.4;
        const iconR = drawDistrictIcon(ctx, cx, cy, dist.tier, isDark, isSmallestAllDistrictsZoom);

        const fontSize =
          dist.tier === 'large'
            ? isSmallestAllDistrictsZoom
              ? 12
              : 13
            : dist.tier === 'medium'
            ? isSmallestAllDistrictsZoom
              ? 10.5
              : 11.5
            : 10;
        ctx.font = `${dist.tier === 'large' ? '700' : '600'} ${fontSize}px "Plus Jakarta Sans", "Noto Sans TC", sans-serif`;
        const tw = ctx.measureText(dist.name).width;
        const labelY = cy + iconR + fontSize * 0.65 + 2;
        const labelBox: LabelBox = {
          x1: cx - tw / 2 - 4,
          y1: labelY - fontSize / 2 - 2,
          x2: cx + tw / 2 + 4,
          y2: labelY + fontSize / 2 + 2,
        };

        if (tryReserveBox(labelBox, dist.tier === 'large')) {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineWidth = dist.tier === 'large' ? 3.5 : 3;
          ctx.strokeStyle = isDark ? 'rgba(11, 18, 32, 0.92)' : 'rgba(255, 255, 255, 0.94)';
          ctx.strokeText(dist.name, cx, labelY);
          ctx.fillStyle =
            dist.tier === 'large'
              ? isDark
                ? '#F1F5F9'
                : '#0F172A'
              : dist.tier === 'medium'
              ? isDark
                ? '#CBD5E1'
                : '#1E293B'
              : isDark
              ? '#94A3B8'
              : '#475569';
          ctx.fillText(dist.name, cx, labelY);
        }
        ctx.restore();
      }
    }

    // 9. Point Buildings & All Building Labels
    const labelableBuildings = mapData.buildings
      .filter((b) => layers.buildingTypes[b.type] !== false)
      .slice()
      .sort((a, b) => {
        if (a.id === selectedBuildingId) return -1;
        if (b.id === selectedBuildingId) return 1;
        if (a.id === hoveredBuildingId) return -1;
        if (b.id === hoveredBuildingId) return 1;
        return getBuildingStyle(b.type).priority - getBuildingStyle(a.type).priority;
      });

    for (const b of labelableBuildings) {
      const sx = toScreenX(b.x, b.z);
      const sy = toScreenY(b.z, b.x);
      if (sx < -120 || sx > width + 120 || sy < -80 || sy > height + 80) continue;

      const style = getBuildingStyle(b.type);
      const isSelected = b.id === selectedBuildingId;
      const isHovered = b.id === hoveredBuildingId;
      const isRouteEndpoint =
        route &&
        ((route.origin.buildingId && route.origin.buildingId === b.id) ||
          (route.destination.buildingId && route.destination.buildingId === b.id) ||
          (route.waypoints ?? []).some((w) => w.buildingId === b.id));
      const isAttraction = ATTRACTION_BUILDING_TYPES.has(b.type);

      // Smallest overview: hide buildings (spotlight all districts & trunk roads), keep selected/route endpoints
      if (isSmallestAllDistrictsZoom && !isSelected && !isRouteEndpoint) {
        continue;
      }
      // Wide-area zoom out: load key attractions/landmarks first along with roads & partial districts
      if (isWideAreaZoom && !isAttraction && !isSelected && !isHovered && !isRouteEndpoint) {
        continue;
      }

      const isPointShape = b.shape !== 'rect' || !b.width || !b.depth;
      const isSecondaryType = style.priority < 78;
      const declutteredMinZoom =
        isDeclutteredZoom && isSecondaryType
          ? Math.max(style.minZoomForLabel, 0.72)
          : isDeclutteredZoom && style.priority < 88
          ? Math.max(style.minZoomForLabel, 0.42)
          : style.minZoomForLabel;

      const showPointIcon =
        isPointShape ||
        isAttraction ||
        style.priority >= 75 ||
        isSelected ||
        isHovered ||
        camera.zoom >= (isDeclutteredZoom ? 0.85 : 0.7);

      const showLabel =
        isSelected ||
        isHovered ||
        isRouteEndpoint ||
        (isWideAreaZoom && isAttraction && camera.zoom >= (style.minZoomForLabel <= 0.18 ? 0.16 : 0.24)) ||
        (!isWideAreaZoom && camera.zoom >= declutteredMinZoom);

      if (!showPointIcon && !showLabel) continue;

      if (isPointShape || isAttraction || style.priority >= 75 || isSelected || isHovered) {
        if (
          isSelected ||
          isHovered ||
          isRouteEndpoint ||
          (isWideAreaZoom && isAttraction) ||
          camera.zoom >= declutteredMinZoom * 0.75
        ) {
          const iconR = isSelected ? 11 : isPointShape ? 9 : 7.5;
          ctx.save();
          if (isUndergroundView && !isSelected && !isRouteEndpoint) ctx.globalAlpha = 0.42;
          ctx.shadowColor = 'rgba(0,0,0,0.22)';
          ctx.shadowBlur = 4;
          ctx.shadowOffsetY = 1;
          ctx.fillStyle = style.color;
          ctx.beginPath();
          ctx.arc(sx, sy, iconR, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.lineWidth = isSelected ? 2.5 : 1.5;
          ctx.strokeStyle = '#FFFFFF';
          ctx.stroke();

          ctx.fillStyle = '#FFFFFF';
          if (b.type === 'gas_station') {
            const r = iconR;
            ctx.fillRect(-r * 0.34 + sx, -r * 0.4 + sy, r * 0.52, r * 0.8);
            ctx.fillStyle = style.color;
            ctx.fillRect(-r * 0.24 + sx, -r * 0.28 + sy, r * 0.32, r * 0.24);
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = Math.max(1.2, r * 0.13);
            ctx.beginPath();
            ctx.moveTo(sx + r * 0.18, sy - r * 0.15);
            ctx.lineTo(sx + r * 0.38, sy - r * 0.05);
            ctx.lineTo(sx + r * 0.38, sy + r * 0.32);
            ctx.stroke();
          } else {
            ctx.font = `700 ${Math.round(iconR * 1.1)}px sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(style.glyph, sx, sy + 0.5);
          }
          ctx.restore();
        }
      }

      if (showLabel) {
        const fontSize = isSelected || style.priority >= 90 ? 12.5 : 11.5;
        ctx.font = `${isSelected || style.priority >= 80 ? '600' : '500'} ${fontSize}px "Noto Sans TC", sans-serif`;
        const textW = ctx.measureText(b.name).width;
        const offsetY = isPointShape || isAttraction || style.priority >= 75 ? 16 : 0;

        const padX = isDeclutteredZoom ? 10 : 4;
        const padY = isDeclutteredZoom ? 6 : 3;
        const labelBox: LabelBox = {
          x1: sx - textW / 2 - padX,
          y1: sy + offsetY - fontSize / 2 - padY,
          x2: sx + textW / 2 + padX,
          y2: sy + offsetY + fontSize / 2 + padY,
        };

        if (tryReserveBox(labelBox, isSelected || isHovered)) {
          ctx.save();
          if (isUndergroundView && !isSelected && !isRouteEndpoint) ctx.globalAlpha = 0.45;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = isDark ? 'rgba(11, 18, 32, 0.94)' : 'rgba(255, 255, 255, 0.95)';
          ctx.strokeText(b.name, sx, sy + offsetY);
          ctx.fillStyle = isSelected ? '#1A73E8' : isDark ? '#F8FAFC' : '#0F172A';
          ctx.fillText(b.name, sx, sy + offsetY);
          ctx.restore();
        }
      }
    }

    // 9.5. Highway Interchange Markers & Labels
    if (
      layers.roadClasses.highway !== false &&
      !isSmallestAllDistrictsZoom &&
      camera.zoom >= (isDeclutteredZoom ? 0.36 : 0.22)
    ) {
      for (const n of mapData.nodes) {
        if (!n.isInterchange || !n.interchangeName) continue;
        const sx = toScreenX(n.x, n.z);
        const sy = toScreenY(n.z, n.x);
        if (sx < -100 || sx > width + 100 || sy < -60 || sy > height + 60) continue;

        ctx.save();
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = isDark ? '#3B82F6' : '#1D4ED8';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        const icText = /(交流道|系統|端|出口)$/.test(n.interchangeName)
          ? n.interchangeName
          : `${n.interchangeName}交流道`;
        ctx.font = '600 11px "Noto Sans TC", sans-serif';
        const textW = ctx.measureText(icText).width;
        const icBox: LabelBox = {
          x1: sx - textW / 2 - 4,
          y1: sy - 20,
          x2: sx + textW / 2 + 4,
          y2: sy - 6,
        };
        if (tryReserveBox(icBox)) {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = isDark ? 'rgba(11, 18, 32, 0.94)' : 'rgba(255, 255, 255, 0.96)';
          ctx.strokeText(icText, sx, sy - 13);
          ctx.fillStyle = isDark ? '#93C5FD' : '#2E4DA7';
          ctx.fillText(icText, sx, sy - 13);
        }
        ctx.restore();
      }
    }

    // 9.7 Drive Transition (RHD/LHD) Map Markers & Active Route Transition Badges
    const activeTransitionKeys = new Set(
      (route?.driveTransitions ?? []).map((dt) => `${Math.round(dt.x)},${Math.round(dt.z)}`)
    );
    if (showDriveTransitionAlert) for (const n of driveTransitionNodes) {
      const key = `${Math.round(n.x)},${Math.round(n.z)}`;
      const onActiveRoute = activeTransitionKeys.has(key);
      if (!onActiveRoute && camera.zoom < 0.4) continue;
      const sx = toScreenX(n.x, n.z);
      const sy = toScreenY(n.z, n.x);
      if (sx < -60 || sx > width + 60 || sy < -60 || sy > height + 60) continue;

      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(Math.PI / 4);
      const size = onActiveRoute ? 9 : 6.5;
      ctx.fillStyle = '#F59E0B';
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 2;
      ctx.fillRect(-size, -size, size * 2, size * 2);
      ctx.strokeRect(-size, -size, size * 2, size * 2);
      ctx.restore();

      if (onActiveRoute || camera.zoom >= 0.65) {
        const badgeText = onActiveRoute ? '⇆ 靠左/右切換點' : '⇆ RHD/LHD';
        ctx.save();
        ctx.font = '700 10.5px "Noto Sans TC", sans-serif';
        const tw = ctx.measureText(badgeText).width;
        const bw = tw + 10;
        ctx.fillStyle = '#FEF3C7';
        ctx.strokeStyle = '#D97706';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(sx - bw / 2, sy - 28, bw, 18, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#92400E';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, sx, sy - 19);
        ctx.restore();
      }
    }

    // 9.8 Private Bookmarks (Saved LocalStorage Star Pins)
    for (const bm of bookmarks) {
      const bx = toScreenX(bm.x, bm.z);
      const by = toScreenY(bm.z, bm.x);
      if (bx < -80 || bx > width + 80 || by < -60 || by > height + 60) continue;

      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.22)';
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 1;
      ctx.fillStyle = '#F59E0B';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bx, by, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('★', bx, by + 0.5);

      ctx.font = '600 11.5px "Noto Sans TC", sans-serif';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = isDark ? 'rgba(11, 18, 32, 0.94)' : 'rgba(255, 255, 255, 0.95)';
      ctx.strokeText(bm.label, bx, by + 16);
      ctx.fillStyle = isDark ? '#FDE68A' : '#B45309';
      ctx.fillText(bm.label, bx, by + 16);
      ctx.restore();
    }

    // 10. Custom Coordinate Pin
    if (customPin) {
      const px = toScreenX(customPin.x, customPin.z);
      const py = toScreenY(customPin.z, customPin.x);
      ctx.save();
      ctx.fillStyle = 'rgba(239, 68, 68, 0.20)';
      ctx.beginPath();
      ctx.arc(px, py, 16, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#EF4444';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(px, py, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const label = customPin.label || '已選位置';
      ctx.font = '600 12px "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = isDark ? '#0F172A' : '#FFFFFF';
      ctx.strokeText(label, px, py - 15);
      ctx.fillStyle = isDark ? '#F8FAFC' : '#0F172A';
      ctx.fillText(label, px, py - 15);
      ctx.restore();
    }

    // 11. Route Origin, Waypoints & Destination Markers
    if (route) {
      const ox = toScreenX(route.origin.x, route.origin.z);
      const oy = toScreenY(route.origin.z, route.origin.x);
      const dx = toScreenX(route.destination.x, route.destination.z);
      const dy = toScreenY(route.destination.z, route.destination.x);

      // Origin Circle (Green)
      ctx.save();
      ctx.fillStyle = '#16A34A';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ox, oy, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Waypoint numbered pins (1, 2, 3)
      if (route.waypoints && route.waypoints.length > 0) {
        route.waypoints.forEach((wp, idx) => {
          const wx = toScreenX(wp.x, wp.z);
          const wy = toScreenY(wp.z, wp.x);
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.25)';
          ctx.shadowBlur = 4;
          ctx.shadowOffsetY = 1;
          ctx.fillStyle = '#4F46E5';
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(wx, wy, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.stroke();

          ctx.fillStyle = '#FFFFFF';
          ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(idx + 1), wx, wy + 0.5);
          ctx.restore();
        });
      }

      // Destination Teardrop Pin (Crimson)
      ctx.save();
      ctx.translate(dx, dy);
      ctx.shadowColor = 'rgba(0,0,0,0.28)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = '#EA4335';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-10, -14, -13, -24, 0, -32);
      ctx.bezierCurveTo(13, -24, 10, -14, 0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, -21, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 11.5 Manual Tracked Current Position Marker (when not simulating)
    if (trackedPosition && !simFrame) {
      const tx = toScreenX(trackedPosition.x, trackedPosition.z);
      const ty = toScreenY(trackedPosition.z, trackedPosition.x);
      ctx.save();
      ctx.fillStyle = isUndergroundView ? 'rgba(6, 182, 212, 0.25)' : 'rgba(37, 99, 235, 0.22)';
      ctx.beginPath();
      ctx.arc(tx, ty, 18, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isUndergroundView ? '#06B6D4' : '#2563EB';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(tx, ty, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = '600 11.5px "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = isDark ? '#0F172A' : '#FFFFFF';
      const label = isUndergroundView ? '目前位置 (地下道)' : '目前位置';
      ctx.strokeText(label, tx, ty - 16);
      ctx.fillStyle = isUndergroundView ? '#22D3EE' : isDark ? '#93C5FD' : '#1D4ED8';
      ctx.fillText(label, tx, ty - 16);
      ctx.restore();
    }

    // 12. Simulated Navigation Puck
    if (simFrame) {
      const px = toScreenX(simFrame.position.x, simFrame.position.z);
      const py = toScreenY(simFrame.position.z, simFrame.position.x);
      const screenHeading = simFrame.headingRad + rotationRad;

      ctx.save();
      ctx.translate(px, py);

      if (headingMode === 'follow_heading') {
        ctx.save();
        ctx.rotate(screenHeading);
        const coneGrad = ctx.createRadialGradient(0, 0, 8, 0, 0, 62);
        coneGrad.addColorStop(
          0,
          simFrame.isTeleporting ? 'rgba(147, 51, 234, 0.36)' : 'rgba(26, 115, 232, 0.38)'
        );
        coneGrad.addColorStop(1, 'rgba(26, 115, 232, 0)');
        ctx.fillStyle = coneGrad;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, 62, -0.45, 0.45);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      ctx.fillStyle = simFrame.isTeleporting
        ? 'rgba(147, 51, 234, 0.24)'
        : simFrame.currentElevation < 0
        ? 'rgba(6, 182, 212, 0.28)'
        : 'rgba(26, 115, 232, 0.22)';
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.fill();

      ctx.shadowColor = 'rgba(0, 0, 0, 0.30)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 2;
      ctx.strokeStyle = simFrame.isTeleporting
        ? '#9333EA'
        : simFrame.currentElevation < 0
        ? '#0891B2'
        : '#1A73E8';
      ctx.stroke();

      ctx.rotate(screenHeading);
      ctx.fillStyle = simFrame.isTeleporting
        ? '#9333EA'
        : simFrame.currentElevation < 0
        ? '#0891B2'
        : '#1A73E8';
      ctx.beginPath();
      ctx.moveTo(8.5, 0);
      ctx.lineTo(-6, -6);
      ctx.lineTo(-3, 0);
      ctx.lineTo(-6, 6);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    }

    ctx.restore();
  }, [
    autoHideUnderground,
    bookmarks,
    camera,
    customPin,
    driveTransitionNodes,
    edgesByElevationAndTier,
    headingMode,
    hideLabelsOnZoomOut,
    highlightedRoadName,
    hoveredBuildingId,
    isDark,
    isUndergroundView,
    layers,
    mapData.buildings,
    mapData.districts,
    mapData.greenAreas,
    mapData.labels,
    mapData.metroEdges,
    mapData.metroStations,
    mapData.nodes,
    mapData.raceRoutes,
    mapData.waterAreas,
    nodeById,
    pointBuildings,
    rotationRad,
    route,
    selectedBuildingId,
    showDriveTransitionAlert,
    simFrame,
    sortedRectBuildings,
    trackedPosition,
    tunnelPortals,
    urbanZonePolygons,
  ]);

  useEffect(() => {
    const id = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(id);
  }, [draw]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      requestAnimationFrame(draw);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [draw]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button === 2) {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const dx = sx - rect.width / 2;
      const dy = sy - rect.height / 2;
      rotateDragRef.current = {
        active: true,
        startAngle: Math.atan2(dy, dx),
        startRot: rotationRad,
        startX: e.clientX,
        useHorizontalFallback: Math.hypot(dx, dy) < 24,
      };
      setHoverTooltip(null);
      return;
    }
    if (e.button !== 0) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      camStartX: camera.x,
      camStartZ: camera.z,
      moved: false,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (rotateDragRef.current.active) {
      setHoverTooltip(null);
      let nextRot: number;
      if (rotateDragRef.current.useHorizontalFallback) {
        nextRot = rotateDragRef.current.startRot + (e.clientX - rotateDragRef.current.startX) * 0.0075;
      } else {
        const curAngle = Math.atan2(sy - rect.height / 2, sx - rect.width / 2);
        const delta = normalizeAngleDelta(curAngle - rotateDragRef.current.startAngle);
        nextRot = rotateDragRef.current.startRot + delta;
      }
      onRotationChange?.(nextRot);
      return;
    }

    const worldPt = screenToWorld(sx, sy, rect.width, rect.height, camera);
    onCursorMove({ x: Math.round(worldPt.x), z: Math.round(worldPt.z) });

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > 4) {
        dragRef.current.moved = true;
      }
      if (dragRef.current.moved) {
        setHoverTooltip(null);
        const cosR = Math.cos(rotationRad);
        const sinR = Math.sin(rotationRad);
        const dux = dx * cosR + dy * sinR;
        const duz = -dx * sinR + dy * cosR;
        onCameraChange({
          x: dragRef.current.camStartX - dux / camera.zoom,
          z: dragRef.current.camStartZ - duz / camera.zoom,
          zoom: camera.zoom,
        });
      }
      return;
    }

    if (!pickMode) {
      const hitBm = hitTestBookmark(worldPt);
      if (hitBm) {
        setHoveredBuildingId(null);
        setHoverTooltip({
          title: `★ ${hitBm.label}`,
          subtitle: `私人書籤 · (${Math.round(hitBm.x)}, ${Math.round(hitBm.z)})`,
          sx,
          sy,
          containerW: rect.width,
          containerH: rect.height,
        });
        return;
      }

      const hitB = hitTestBuilding(worldPt);
      if (hitB) {
        setHoveredBuildingId(hitB.id);
        setHoverTooltip({
          title: hitB.name,
          subtitle: `${getBuildingStyle(hitB.type).label} · (${Math.round(hitB.x)}, ${Math.round(hitB.z)})`,
          sx,
          sy,
          containerW: rect.width,
          containerH: rect.height,
        });
      } else {
        setHoveredBuildingId(null);
        const hitR = hitTestRoad(worldPt);
        if (hitR) {
          const elevTag =
            (hitR.elevation ?? 0) < 0 ? ' · 地下道' : (hitR.elevation ?? 0) > 0 ? ' · 高架' : '';
          setHoverTooltip({
            title: hitR.name || '未命名道路',
            subtitle: `${getRoadStyle(hitR.roadClass).label}${elevTag}`,
            sx,
            sy,
            containerW: rect.width,
            containerH: rect.height,
          });
        } else if (layers.showDistricts && mapData.labels && mapData.labels.length > 0) {
          const hitRadius = Math.max(12, 16 / camera.zoom);
          const isSmallestZoom = camera.zoom <= 0.15;
          const isWideZoom = camera.zoom > 0.15 && camera.zoom <= 0.42;
          const hitLbl = mapData.labels.find((lbl) => {
            if (isWideZoom && lbl.tier === 'small') return false;
            return Math.hypot(worldPt.x - lbl.x, worldPt.z - lbl.z) <= hitRadius;
          });
          if (hitLbl) {
            setHoverTooltip({
              title: hitLbl.name,
              subtitle: `${isSmallestZoom || hitLbl.tier === 'large' ? '行政分區' : '聚落分區'} · (${Math.round(hitLbl.x)}, ${Math.round(hitLbl.z)})`,
              sx,
              sy,
              containerW: rect.width,
              containerH: rect.height,
            });
          } else {
            setHoverTooltip(null);
          }
        } else {
          setHoverTooltip(null);
        }
      }
    } else {
      setHoveredBuildingId(null);
      setHoverTooltip(null);
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (rotateDragRef.current.active && (e.button === 2 || !dragRef.current.active)) {
      rotateDragRef.current.active = false;
      return;
    }
    if (!dragRef.current.active) return;
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;

    if (!wasMoved) {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const worldPt = screenToWorld(sx, sy, rect.width, rect.height, camera);

      if (pickMode) {
        onMapClickEmpty({ x: Math.round(worldPt.x), z: Math.round(worldPt.z) });
        return;
      }

      const hitBm = hitTestBookmark(worldPt);
      if (hitBm && onSelectBookmark) {
        onSelectBookmark(hitBm);
        return;
      }

      const hit = hitTestBuilding(worldPt);
      if (hit) {
        onSelectBuilding(hit);
      } else {
        onMapClickEmpty({ x: Math.round(worldPt.x), z: Math.round(worldPt.z) });
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const worldBefore = screenToWorld(sx, sy, rect.width, rect.height, camera);

    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const newZoom = Math.max(0.06, Math.min(8, camera.zoom * factor));

    const dx = sx - rect.width / 2;
    const dy = sy - rect.height / 2;
    const cosR = Math.cos(rotationRad);
    const sinR = Math.sin(rotationRad);
    const ux = dx * cosR + dy * sinR;
    const uz = -dx * sinR + dy * cosR;

    const newCamX = worldBefore.x - ux / newZoom;
    const newCamZ = worldBefore.z - uz / newZoom;

    onCameraChange({ x: newCamX, z: newCamZ, zoom: newZoom });
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 1) {
      const t = e.touches[0];
      dragRef.current = {
        active: true,
        startX: t.clientX,
        startY: t.clientY,
        camStartX: camera.x,
        camStartZ: camera.z,
        moved: false,
      };
      pinchRef.current.active = false;
    } else if (e.touches.length === 2) {
      dragRef.current.active = false;
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const angle = Math.atan2(t2.clientY - t1.clientY, t2.clientX - t1.clientX);
      const rect = e.currentTarget.getBoundingClientRect();
      const midX = (t1.clientX + t2.clientX) / 2 - rect.left;
      const midY = (t1.clientY + t2.clientY) / 2 - rect.top;
      const worldMid = screenToWorld(midX, midY, rect.width, rect.height, camera);

      pinchRef.current = {
        active: true,
        startDist: Math.max(10, dist),
        startZoom: camera.zoom,
        startAngle: angle,
        startRot: rotationRad,
        rotationUnlocked: false,
        midWorldX: worldMid.x,
        midWorldZ: worldMid.z,
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 1 && dragRef.current.active) {
      const t = e.touches[0];
      const dx = t.clientX - dragRef.current.startX;
      const dy = t.clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > 6) dragRef.current.moved = true;
      if (dragRef.current.moved) {
        const cosR = Math.cos(rotationRad);
        const sinR = Math.sin(rotationRad);
        const dux = dx * cosR + dy * sinR;
        const duz = -dx * sinR + dy * cosR;
        onCameraChange({
          x: dragRef.current.camStartX - dux / camera.zoom,
          z: dragRef.current.camStartZ - duz / camera.zoom,
          zoom: camera.zoom,
        });
      }
    } else if (e.touches.length === 2 && pinchRef.current.active) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const angle = Math.atan2(t2.clientY - t1.clientY, t2.clientX - t1.clientX);
      const rect = e.currentTarget.getBoundingClientRect();
      const midX = (t1.clientX + t2.clientX) / 2 - rect.left;
      const midY = (t1.clientY + t2.clientY) / 2 - rect.top;

      if (!pinchRef.current.rotationUnlocked) {
        const rawDelta = normalizeAngleDelta(angle - pinchRef.current.startAngle);
        if (Math.abs(rawDelta) > 0.055) {
          pinchRef.current.rotationUnlocked = true;
          pinchRef.current.startAngle = angle;
        }
      }

      const nextRot = pinchRef.current.rotationUnlocked
        ? pinchRef.current.startRot + normalizeAngleDelta(angle - pinchRef.current.startAngle)
        : pinchRef.current.startRot;

      if (pinchRef.current.rotationUnlocked) {
        onRotationChange?.(nextRot);
      }

      const scale = dist / pinchRef.current.startDist;
      const newZoom = Math.max(0.06, Math.min(8, pinchRef.current.startZoom * scale));
      const dx = midX - rect.width / 2;
      const dy = midY - rect.height / 2;
      const cosR = Math.cos(nextRot);
      const sinR = Math.sin(nextRot);
      const ux = dx * cosR + dy * sinR;
      const uz = -dx * sinR + dy * cosR;
      const newCamX = pinchRef.current.midWorldX - ux / newZoom;
      const newCamZ = pinchRef.current.midWorldZ - uz / newZoom;
      onCameraChange({ x: newCamX, z: newCamZ, zoom: newZoom });
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (pinchRef.current.active && e.touches.length < 2) {
      pinchRef.current.active = false;
      if (e.touches.length === 1) {
        const t = e.touches[0];
        dragRef.current = {
          active: true,
          startX: t.clientX,
          startY: t.clientY,
          camStartX: camera.x,
          camStartZ: camera.z,
          moved: true,
        };
        return;
      }
    }
    if (dragRef.current.active && e.touches.length === 0) {
      const wasMoved = dragRef.current.moved;
      dragRef.current.active = false;
      if (!wasMoved) {
        const rect = e.currentTarget.getBoundingClientRect();
        const sx = dragRef.current.startX - rect.left;
        const sy = dragRef.current.startY - rect.top;
        const worldPt = screenToWorld(sx, sy, rect.width, rect.height, camera);

        if (pickMode) {
          onMapClickEmpty({ x: Math.round(worldPt.x), z: Math.round(worldPt.z) });
          return;
        }
        const hitBm = hitTestBookmark(worldPt);
        if (hitBm && onSelectBookmark) {
          onSelectBookmark(hitBm);
          return;
        }
        const hit = hitTestBuilding(worldPt);
        if (hit) onSelectBuilding(hit);
        else onMapClickEmpty({ x: Math.round(worldPt.x), z: Math.round(worldPt.z) });
      }
    }
  };

  const cursorClass = pickMode
    ? 'cursor-crosshair'
    : hoveredBuildingId
    ? 'cursor-pointer'
    : 'cursor-grab active:cursor-grabbing';

  const pickLabel =
    pickMode === 'origin'
      ? '請點擊地圖選擇「起點」位置'
      : pickMode === 'destination'
      ? '請點擊地圖選擇「終點」位置'
      : pickMode && typeof pickMode === 'object'
      ? `請點擊地圖選擇「第 ${pickMode.waypoint + 1} 停靠站」位置`
      : null;

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden touch-none">
      <canvas
        ref={canvasRef}
        className={`block w-full h-full touch-none ${cursorClass}`}
        onContextMenu={(e) => e.preventDefault()}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          dragRef.current.active = false;
          rotateDragRef.current.active = false;
          setHoveredBuildingId(null);
          setHoverTooltip(null);
          onCursorMove(null);
        }}
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      />

      {/* Desktop Hover Tooltip */}
      {hoverTooltip && (
        <div
          className="hidden lg:block pointer-events-none fixed z-30 px-2.5 py-1.5 rounded-lg bg-slate-900/92 dark:bg-slate-800/95 text-white shadow-lg border border-white/10 max-w-[240px]"
          style={{
            left: Math.min(hoverTooltip.containerW - 190, hoverTooltip.sx + 14),
            top: Math.max(12, hoverTooltip.sy - 46),
          }}
        >
          <div className="text-xs font-semibold truncate">{hoverTooltip.title}</div>
          <div className="text-[10px] text-slate-300 font-mono-num truncate">
            {hoverTooltip.subtitle}
          </div>
        </div>
      )}

      {pickLabel && (
        <div className="pointer-events-none absolute top-16 md:top-4 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-lg bg-slate-900/90 text-white text-xs sm:text-sm font-medium shadow-lg border border-white/15 whitespace-nowrap">
          {pickLabel}
        </div>
      )}
    </div>
  );
};
