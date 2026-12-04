import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getBuildingStyle, getRoadStyle } from '../constants/mapStyles';
import {
  CameraState,
  LayerVisibility,
  MapBuilding,
  MapData,
  MapEdge,
  MapHeadingMode,
  Point2D,
  RouteResult,
} from '../types/map';
import {
  getDistrictPolygon,
  getPolygonCentroid,
  isPointInBuilding,
  projectPointOnSegment,
} from '../utils/geometry';
import { SimulationFrame } from '../utils/simulation';

interface MapCanvasProps {
  mapData: MapData;
  camera: CameraState;
  onCameraChange: (cam: CameraState) => void;
  rotationRad?: number;
  headingMode?: MapHeadingMode;
  layers: LayerVisibility;
  isDark: boolean;
  selectedBuildingId: string | null;
  highlightedRoadName: string | null;
  customPin: { x: number; z: number; label?: string } | null;
  route: RouteResult | null;
  simFrame?: SimulationFrame | null;
  pickMode: 'origin' | 'destination' | null;
  onSelectBuilding: (building: MapBuilding) => void;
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

const DISTRICT_COLORS_LIGHT = [
  'rgba(59, 130, 246, 0.10)',
  'rgba(16, 185, 129, 0.10)',
  'rgba(245, 158, 11, 0.10)',
  'rgba(139, 92, 246, 0.10)',
  'rgba(236, 72, 153, 0.10)',
];

const DISTRICT_COLORS_DARK = [
  'rgba(59, 130, 246, 0.14)',
  'rgba(16, 185, 129, 0.14)',
  'rgba(245, 158, 11, 0.14)',
  'rgba(139, 92, 246, 0.14)',
  'rgba(236, 72, 153, 0.14)',
];

export const MapCanvas: React.FC<MapCanvasProps> = ({
  mapData,
  camera,
  onCameraChange,
  rotationRad = 0,
  headingMode = 'north_up',
  layers,
  isDark,
  selectedBuildingId,
  highlightedRoadName,
  customPin,
  route,
  simFrame,
  pickMode,
  onSelectBuilding,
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

  // Drag / pinch state refs
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    camStartX: number;
    camStartZ: number;
    moved: boolean;
  }>({ active: false, startX: 0, startY: 0, camStartX: 0, camStartZ: 0, moved: false });

  const pinchRef = useRef<{
    active: boolean;
    startDist: number;
    startZoom: number;
    midWorldX: number;
    midWorldZ: number;
  }>({ active: false, startDist: 0, startZoom: 1, midWorldX: 0, midWorldZ: 0 });

  const nodeById = useMemo(() => {
    const m = new Map<string, { x: number; z: number }>();
    for (const n of mapData.nodes) {
      m.set(n.id, { x: n.x, z: n.z });
    }
    return m;
  }, [mapData.nodes]);

  // Sort buildings: rect areas largest-first for rendering (so smaller nested zones render on top),
  // and reverse for hit-testing (smallest / top-most wins click!)
  const sortedRectBuildings = useMemo(() => {
    return mapData.buildings
      .filter((b) => b.shape === 'rect' && b.width && b.depth)
      .sort((a, b) => (b.width! * b.depth!) - (a.width! * a.depth!));
  }, [mapData.buildings]);

  const pointBuildings = useMemo(() => {
    return mapData.buildings.filter((b) => b.shape !== 'rect' || !b.width || !b.depth);
  }, [mapData.buildings]);

  const edgesByTier = useMemo(() => {
    const tiers = new Map<string, MapEdge[]>();
    for (const edge of mapData.edges) {
      const cls = edge.roadClass || 'local';
      if (!tiers.has(cls)) tiers.set(cls, []);
      tiers.get(cls)!.push(edge);
    }
    return Array.from(tiers.entries()).sort(
      ([clsA], [clsB]) => getRoadStyle(clsA).order - getRoadStyle(clsB).order
    );
  }, [mapData.edges]);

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

  const hitTestBuilding = useCallback(
    (worldPt: Point2D): MapBuilding | null => {
      const pointHitRadius = Math.max(8, 16 / camera.zoom);

      // 1. Check point icons first (they sit on top visually)
      for (let i = pointBuildings.length - 1; i >= 0; i--) {
        const b = pointBuildings[i];
        if (layers.buildingTypes[b.type] === false) continue;
        if (isPointInBuilding(worldPt, b, pointHitRadius)) {
          return b;
        }
      }

      // 2. Check rect buildings smallest-first (reverse of draw order)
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
          // Slightly prefer higher-tier roads when overlapping
          const tierBias = getRoadStyle(cls).order * 0.4;
          const score = proj.distance - tierBias;
          if (score < bestScore) {
            bestScore = score;
            bestEdge = edge;
          }
        }
      }

      return bestEdge;
    },
    [camera.zoom, layers.roadClasses, mapData.edges, nodeById]
  );

  // Canvas draw loop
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
    ctx.fillStyle = isDark ? '#0B1220' : '#EEF2F6';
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

    // 3. Districts (polygons, dashed borders, and watermarks)
    if (layers.showDistricts && mapData.districts && mapData.districts.length > 0) {
      mapData.districts.forEach((district, idx) => {
        const poly = getDistrictPolygon(district);
        if (poly.length < 3) return;

        ctx.save();
        ctx.beginPath();
        poly.forEach((pt, i) => {
          const sx = toScreenX(pt.x, pt.z);
          const sy = toScreenY(pt.z, pt.x);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.closePath();

        const defaultColors = isDark ? DISTRICT_COLORS_DARK : DISTRICT_COLORS_LIGHT;
        ctx.fillStyle = district.color || defaultColors[idx % defaultColors.length];
        ctx.fill();

        ctx.setLineDash([8, 6]);
        ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(71, 85, 105, 0.45)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.setLineDash([]);

        // District name watermark
        const center = getPolygonCentroid(poly);
        const cx = toScreenX(center.x, center.z);
        const cy = toScreenY(center.z, center.x);
        const fontSize = Math.max(13, Math.min(24, 18 * Math.sqrt(camera.zoom)));
        ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", "Noto Sans TC", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isDark ? 'rgba(226, 232, 240, 0.35)' : 'rgba(30, 41, 59, 0.32)';
        ctx.fillText(district.name, cx, cy);
        ctx.restore();
      });
    }

    // 3.5. Region & City Labels from JSON (`labels`)
    if (layers.showDistricts && mapData.labels && mapData.labels.length > 0) {
      for (const lbl of mapData.labels) {
        const isLarge = lbl.tier === 'large';
        if (!isLarge && camera.zoom < 0.16) continue;
        const cx = toScreenX(lbl.x, lbl.z);
        const cy = toScreenY(lbl.z, lbl.x);
        if (cx < -160 || cx > width + 160 || cy < -80 || cy > height + 80) continue;

        ctx.save();
        const fontSize = isLarge
          ? Math.max(15, Math.min(26, 20 * Math.pow(camera.zoom, 0.3)))
          : Math.max(12, Math.min(18, 14 * Math.pow(camera.zoom, 0.25)));
        ctx.font = `${isLarge ? '800' : '700'} ${fontSize}px "Plus Jakarta Sans", "Noto Sans TC", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = isLarge ? 4 : 3.5;
        ctx.strokeStyle = isDark ? 'rgba(11, 18, 32, 0.72)' : 'rgba(238, 242, 246, 0.85)';
        ctx.strokeText(lbl.name, cx, cy);
        ctx.fillStyle = isLarge
          ? isDark
            ? 'rgba(226, 232, 240, 0.48)'
            : 'rgba(30, 41, 59, 0.45)'
          : isDark
          ? 'rgba(203, 213, 225, 0.56)'
          : 'rgba(51, 65, 85, 0.56)';
        ctx.fillText(lbl.name, cx, cy);
        ctx.restore();
      }
    }

    // 4. Rectangular Building Zones
    for (const b of sortedRectBuildings) {
      if (layers.buildingTypes[b.type] === false) continue;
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
      const sw = w * camera.zoom;
      const sd = d * camera.zoom;

      ctx.save();
      ctx.translate(sx, sy);
      const totalRectRot = rotationRad + ((b.rotation || 0) * Math.PI) / 180;
      if (Math.abs(totalRectRot) > 1e-5) {
        ctx.rotate(totalRectRot);
      }

      ctx.fillStyle = isDark ? style.fillDark : style.fillLight;
      ctx.strokeStyle = isSelected
        ? '#1A73E8'
        : isHovered
        ? style.color
        : isDark
        ? style.borderDark
        : style.borderLight;
      ctx.lineWidth = isSelected ? 2.5 : isHovered ? 2 : 1;

      const radius = Math.min(4, sw * 0.12, sd * 0.12);
      ctx.beginPath();
      ctx.roundRect(-sw / 2, -sd / 2, sw, sd, radius);
      ctx.fill();
      ctx.stroke();

      if (isSelected) {
        ctx.strokeStyle = 'rgba(26, 115, 232, 0.32)';
        ctx.lineWidth = 6;
        ctx.stroke();
      }

      ctx.restore();
    }

    // 5. Roads (drawn per roadClass tier: casing first, then fill, then expressway center line)
    const zoomScale = Math.max(0.55, Math.min(2.1, Math.pow(camera.zoom, 0.45)));

    for (const [roadClass, edges] of edgesByTier) {
      if (layers.roadClasses[roadClass] === false) continue;
      const rStyle = getRoadStyle(roadClass);
      const casingW = rStyle.casingWidth * zoomScale;
      const fillW = rStyle.baseWidth * zoomScale;

      // Casing pass
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = isDark ? rStyle.casingDark : rStyle.casingLight;
      ctx.lineWidth = casingW;
      ctx.beginPath();
      for (const e of edges) {
        const a = nodeById.get(e.fromNodeId);
        const b = nodeById.get(e.toNodeId);
        if (!a || !b) continue;
        ctx.moveTo(toScreenX(a.x, a.z), toScreenY(a.z, a.x));
        ctx.lineTo(toScreenX(b.x, b.z), toScreenY(b.z, b.x));
      }
      ctx.stroke();

      // Fill pass
      ctx.strokeStyle = isDark ? rStyle.fillDark : rStyle.fillLight;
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

      // Double-line center divider for expressway
      if (rStyle.doubleLine && fillW >= 3.5) {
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

      ctx.restore();
    }

    // 6. Metro Lines & Stations (if present in imported JSON)
    if (layers.showMetro && mapData.metroStations && mapData.metroStations.length > 0) {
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
          ctx.lineWidth = 3;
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
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(sx, sy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // 7. Calculated Route Rendering
    if (route && route.segments.length > 0) {
      for (let segIdx = 0; segIdx < route.segments.length; segIdx++) {
        const seg = route.segments[segIdx];
        if (seg.points.length < 2) continue;
        const p1 = seg.points[0];
        const p2 = seg.points[seg.points.length - 1];
        const sx1 = toScreenX(p1.x, p1.z);
        const sy1 = toScreenY(p1.z, p1.x);
        const sx2 = toScreenX(p2.x, p2.z);
        const sy2 = toScreenY(p2.z, p2.x);

        const isPastSegment = simFrame ? segIdx < simFrame.activeSegmentIndex || simFrame.finished : false;
        const isActiveSegment = simFrame ? segIdx === simFrame.activeSegmentIndex && !simFrame.finished : false;

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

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

          // Teleport arc label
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
            // Midpoint ferry badge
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
          // Road, Metro, or Direct Flight ('fly')
          const baseMainColor =
            seg.kind === 'metro'
              ? '#10B981'
              : seg.kind === 'fly'
              ? '#0EA5E9'
              : '#1A73E8';
          const mutedColor = isDark ? '#475569' : '#94A3B8';
          const mainColor = isPastSegment ? mutedColor : baseMainColor;
          const borderColor = isDark ? '#0F172A' : '#FFFFFF';

          if (seg.kind === 'fly') {
            ctx.setLineDash([12, 7]);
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

          // Overlay muted traveled prefix on active segment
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

          // Direction chevron arrow along long segments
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
          }
        }
        ctx.restore();
      }
    }

    // 8. Label Collision Registry + Road Names
    const placedBoxes: LabelBox[] = [];

    // Helper to try placing a label
    const tryReserveBox = (box: LabelBox, force = false): boolean => {
      if (!force) {
        for (const existing of placedBoxes) {
          if (boxesOverlap(box, existing)) return false;
        }
      }
      placedBoxes.push(box);
      return true;
    };

    // Draw road name labels along edges (prioritizing higher road classes & longer segments)
    const roadLabelCandidates: { edge: MapEdge; screenLen: number; ax: number; ay: number; bx: number; by: number }[] = [];
    for (const [roadClass, edges] of edgesByTier) {
      if (layers.roadClasses[roadClass] === false) continue;
      const rStyle = getRoadStyle(roadClass);
      if (camera.zoom < rStyle.minZoomForLabel && roadClass !== highlightedRoadName) continue;

      for (const e of edges) {
        if (!e.name || e.name === '一般道路') continue;
        const a = nodeById.get(e.fromNodeId);
        const b = nodeById.get(e.toNodeId);
        if (!a || !b) continue;
        const ax = toScreenX(a.x, a.z);
        const ay = toScreenY(a.z, a.x);
        const bx = toScreenX(b.x, b.z);
        const by = toScreenY(b.z, b.x);

        // Quick viewport cull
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
        roadLabelCandidates.push({ edge: e, screenLen, ax, ay, bx, by });
      }
    }

    // Sort highest road tier & longest segment first
    roadLabelCandidates.sort((u, v) => {
      const ordDiff = getRoadStyle(v.edge.roadClass).order - getRoadStyle(u.edge.roadClass).order;
      if (ordDiff !== 0) return ordDiff;
      return v.screenLen - u.screenLen;
    });

    const drawnRoadNameCenters = new Map<string, { x: number; y: number }[]>();

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const item of roadLabelCandidates) {
      const { edge, ax, ay, bx, by } = item;
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;

      // Prevent repeating identical road name too densely nearby (< 200px)
      const prevCenters = drawnRoadNameCenters.get(edge.name) ?? [];
      if (prevCenters.some((pt) => Math.hypot(pt.x - mx, pt.y - my) < 200)) {
        continue;
      }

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
        : isDark
        ? '#E2E8F0'
        : '#334155';
      ctx.fillText(edge.name, 0, 0);
      ctx.restore();

      prevCenters.push({ x: mx, y: my });
      drawnRoadNameCenters.set(edge.name, prevCenters);
    }
    ctx.restore();

    // 9. Point Buildings & All Building Labels (Priority-sorted with LOD & collision avoidance)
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
          (route.destination.buildingId && route.destination.buildingId === b.id));

      const isPointShape = b.shape !== 'rect' || !b.width || !b.depth;
      const showPointIcon =
        isPointShape ||
        style.priority >= 75 ||
        isSelected ||
        isHovered ||
        camera.zoom >= 0.7;

      const showLabel =
        isSelected ||
        isHovered ||
        isRouteEndpoint ||
        camera.zoom >= style.minZoomForLabel;

      if (!showPointIcon && !showLabel) continue;

      // Draw crisp category icon badge
      if (isPointShape || style.priority >= 75 || isSelected || isHovered) {
        if (isSelected || isHovered || camera.zoom >= style.minZoomForLabel * 0.75) {
          const iconR = isSelected ? 11 : isPointShape ? 9 : 7.5;
          ctx.save();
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
            // Crisp vector fuel pump icon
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
        const offsetY = isPointShape || style.priority >= 75 ? 16 : 0;

        const labelBox: LabelBox = {
          x1: sx - textW / 2 - 4,
          y1: sy + offsetY - fontSize / 2 - 3,
          x2: sx + textW / 2 + 4,
          y2: sy + offsetY + fontSize / 2 + 3,
        };

        if (tryReserveBox(labelBox, isSelected || isHovered)) {
          ctx.save();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = isDark ? 'rgba(11, 18, 32, 0.94)' : 'rgba(255, 255, 255, 0.95)';
          ctx.strokeText(b.name, sx, sy + offsetY);
          ctx.fillStyle = isSelected
            ? '#1A73E8'
            : isDark
            ? '#F8FAFC'
            : '#0F172A';
          ctx.fillText(b.name, sx, sy + offsetY);
          ctx.restore();
        }
      }
    }

    // 9.5. Highway Interchange Markers & Labels
    if (layers.roadClasses.highway !== false && camera.zoom >= 0.22) {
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
          ctx.fillStyle = isDark ? '#93C5FD' : '#1E40AF';
          ctx.fillText(icText, sx, sy - 13);
        }
        ctx.restore();
      }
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

    // 11. Route Origin & Destination Markers (Always on top)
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

      // Destination Teardrop Pin (Crimson)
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

    // 12. Simulated Navigation Puck (Google Maps style directional chevron + heading beam)
    if (simFrame) {
      const px = toScreenX(simFrame.position.x, simFrame.position.z);
      const py = toScreenY(simFrame.position.z, simFrame.position.x);
      const screenHeading = simFrame.headingRad + rotationRad;

      ctx.save();
      ctx.translate(px, py);

      // Directional heading cone when in follow_heading mode (or subtle indicator)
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

      // Soft pulsing accuracy halo
      ctx.fillStyle = simFrame.isTeleporting
        ? 'rgba(147, 51, 234, 0.24)'
        : 'rgba(26, 115, 232, 0.22)';
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.fill();

      // White puck base with subtle shadow
      ctx.shadowColor = 'rgba(0, 0, 0, 0.30)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 2;
      ctx.strokeStyle = simFrame.isTeleporting ? '#9333EA' : '#1A73E8';
      ctx.stroke();

      // Rotated directional navigation arrow
      ctx.rotate(screenHeading);
      ctx.fillStyle = simFrame.isTeleporting ? '#9333EA' : '#1A73E8';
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
    camera,
    customPin,
    edgesByTier,
    headingMode,
    highlightedRoadName,
    hoveredBuildingId,
    isDark,
    layers,
    mapData.buildings,
    mapData.districts,
    mapData.labels,
    mapData.metroEdges,
    mapData.metroStations,
    mapData.nodes,
    nodeById,
    rotationRad,
    route,
    selectedBuildingId,
    simFrame,
    sortedRectBuildings,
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

  // Mouse handlers
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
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
          setHoverTooltip({
            title: hitR.name || '未命名道路',
            subtitle: getRoadStyle(hitR.roadClass).label,
            sx,
            sy,
            containerW: rect.width,
            containerH: rect.height,
          });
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
    const newZoom = Math.max(0.08, Math.min(8, camera.zoom * factor));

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

  // Touch handlers for mobile pan + pinch-to-zoom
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
      const rect = e.currentTarget.getBoundingClientRect();
      const midX = (t1.clientX + t2.clientX) / 2 - rect.left;
      const midY = (t1.clientY + t2.clientY) / 2 - rect.top;
      const worldMid = screenToWorld(midX, midY, rect.width, rect.height, camera);

      pinchRef.current = {
        active: true,
        startDist: Math.max(10, dist),
        startZoom: camera.zoom,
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
      const rect = e.currentTarget.getBoundingClientRect();
      const midX = (t1.clientX + t2.clientX) / 2 - rect.left;
      const midY = (t1.clientY + t2.clientY) / 2 - rect.top;

      const scale = dist / pinchRef.current.startDist;
      const newZoom = Math.max(0.08, Math.min(8, pinchRef.current.startZoom * scale));
      const dx = midX - rect.width / 2;
      const dy = midY - rect.height / 2;
      const cosR = Math.cos(rotationRad);
      const sinR = Math.sin(rotationRad);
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
      // Seamlessly hand over to single-finger pan if 1 finger remains on screen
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

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden touch-none">
      <canvas
        ref={canvasRef}
        className={`block w-full h-full touch-none ${cursorClass}`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          dragRef.current.active = false;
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

      {pickMode && (
        <div className="pointer-events-none absolute top-16 md:top-4 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-lg bg-slate-900/90 text-white text-xs sm:text-sm font-medium shadow-lg border border-white/15 whitespace-nowrap">
          {pickMode === 'origin' ? '請點擊地圖選擇「起點」位置' : '請點擊地圖選擇「終點」位置'}
        </div>
      )}
    </div>
  );
};
