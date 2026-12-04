import { MapBuilding, MapDistrict, MapLabel, Point2D } from '../types/map';

export function distance2D(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

export function distancePointToPolyline(p: Point2D, points: Point2D[]): number {
  if (points.length === 0) return Infinity;
  if (points.length === 1) return distance2D(p, points[0]);
  let minD = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const proj = projectPointOnSegment(p, points[i], points[i + 1]);
    if (proj.distance < minD) minD = proj.distance;
  }
  return minD;
}

export function projectPointOnSegment(
  p: Point2D,
  a: Point2D,
  b: Point2D
): { point: Point2D; t: number; distance: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-9) {
    return { point: { x: a.x, z: a.z }, t: 0, distance: Math.hypot(p.x - a.x, p.z - a.z) };
  }
  const rawT = ((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq;
  const t = Math.max(0, Math.min(1, rawT));
  const px = a.x + t * dx;
  const pz = a.z + t * dz;
  return {
    point: { x: px, z: pz },
    t,
    distance: Math.hypot(p.x - px, p.z - pz),
  };
}

export function segmentIntersection(
  a: Point2D,
  b: Point2D,
  c: Point2D,
  d: Point2D
): { point: Point2D; t1: number; t2: number } | null {
  const rX = b.x - a.x;
  const rZ = b.z - a.z;
  const sX = d.x - c.x;
  const sZ = d.z - c.z;
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) < 1e-6) return null; // parallel or collinear

  const qpX = c.x - a.x;
  const qpZ = c.z - a.z;
  const t1 = (qpX * sZ - qpZ * sX) / denom;
  const t2 = (qpX * rZ - qpZ * rX) / denom;

  if (t1 > 0.005 && t1 < 0.995 && t2 > 0.005 && t2 < 0.995) {
    return {
      point: {
        x: a.x + t1 * rX,
        z: a.z + t1 * rZ,
      },
      t1,
      t2,
    };
  }
  return null;
}

export function getDistrictPolygon(district: MapDistrict): Point2D[] {
  const raw = district.polygon ?? district.points ?? district.vertices ?? [];
  if (!Array.isArray(raw)) return [];
  const pts: Point2D[] = [];
  for (const item of raw) {
    if (Array.isArray(item) && item.length >= 2) {
      pts.push({ x: Number(item[0]), z: Number(item[1]) });
    } else if (item && typeof item === 'object') {
      const obj = item as unknown as Record<string, unknown>;
      const x = Number(obj.x ?? 0);
      const z = Number(obj.z ?? obj.y ?? 0);
      pts.push({ x, z });
    }
  }
  return pts;
}

export function pointInPolygon(p: Point2D, polygon: Point2D[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const zi = polygon[i].z;
    const xj = polygon[j].x;
    const zj = polygon[j].z;

    const intersect =
      zi > p.z !== zj > p.z && p.x < ((xj - xi) * (p.z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function getPolygonCentroid(polygon: Point2D[]): Point2D {
  if (polygon.length === 0) return { x: 0, z: 0 };
  let sumX = 0;
  let sumZ = 0;
  for (const pt of polygon) {
    sumX += pt.x;
    sumZ += pt.z;
  }
  return { x: sumX / polygon.length, z: sumZ / polygon.length };
}

export function findDistrictForPoint(p: Point2D, districts?: MapDistrict[]): string | null {
  if (!districts || districts.length === 0) return null;
  for (const d of districts) {
    const poly = getDistrictPolygon(d);
    if (pointInPolygon(p, poly)) {
      return d.name;
    }
  }
  return null;
}

export function findRegionLabelForPoint(
  p: Point2D,
  districts?: MapDistrict[],
  labels?: MapLabel[],
  fallbackName = '維爾多境內'
): string {
  const fromPoly = findDistrictForPoint(p, districts);
  if (fromPoly) return fromPoly;
  if (!labels || labels.length === 0) return fallbackName;

  let nearestLarge: { name: string; dist: number } | null = null;
  let nearestMedium: { name: string; dist: number } | null = null;

  for (const lbl of labels) {
    const dist = Math.hypot(lbl.x - p.x, lbl.z - p.z);
    if (lbl.tier === 'large') {
      if (!nearestLarge || dist < nearestLarge.dist) {
        nearestLarge = { name: lbl.name, dist };
      }
    } else if (lbl.tier === 'medium') {
      if (!nearestMedium || dist < nearestMedium.dist) {
        nearestMedium = { name: lbl.name, dist };
      }
    }
  }

  if (nearestLarge && nearestMedium && nearestMedium.dist <= 650) {
    if (nearestLarge.name === nearestMedium.name) return nearestLarge.name;
    return `${nearestLarge.name} · ${nearestMedium.name}`;
  }
  if (nearestMedium && nearestMedium.dist <= 450) return nearestMedium.name;
  if (nearestLarge) return nearestLarge.name;
  return fallbackName;
}

export function isPointInBuilding(p: Point2D, b: MapBuilding, pointHitRadiusBlocks: number): boolean {
  if (b.shape === 'rect' && b.width && b.depth) {
    const angleRad = -((b.rotation ?? 0) * Math.PI) / 180;
    const dx = p.x - b.x;
    const dz = p.z - b.z;
    const lx = dx * Math.cos(angleRad) - dz * Math.sin(angleRad);
    const lz = dx * Math.sin(angleRad) + dz * Math.cos(angleRad);
    const pad = Math.max(2, pointHitRadiusBlocks * 0.35);
    return Math.abs(lx) <= b.width / 2 + pad && Math.abs(lz) <= b.depth / 2 + pad;
  }
  return Math.hypot(p.x - b.x, p.z - b.z) <= pointHitRadiusBlocks;
}

export function parseCoordinateInput(raw: string): Point2D | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Support formats like: "-1996, 2750", "-1996 2750", "x:-1996 z:2750", "(-1996, 2750)"
  const cleaned = trimmed
    .replace(/[()[\]{}]/g, ' ')
    .replace(/[xzXZ]\s*[:=]\s*/g, ' ')
    .replace(/[,，;]+/g, ' ')
    .trim();
  const parts = cleaned.split(/\s+/);
  if (parts.length !== 2) return null;
  const x = Number(parts[0]);
  const z = Number(parts[1]);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  return { x: Math.round(x), z: Math.round(z) };
}

export function getCompassDirection(dx: number, dz: number): string {
  if (Math.hypot(dx, dz) < 1e-6) return '原地';
  // MC: +X East, +Z South, -X West, -Z North
  const angle = Math.atan2(dz, dx); // radians, 0 = East, PI/2 = South
  const deg = ((angle * 180) / Math.PI + 360) % 360;
  if (deg >= 337.5 || deg < 22.5) return '向東';
  if (deg >= 22.5 && deg < 67.5) return '向東南';
  if (deg >= 67.5 && deg < 112.5) return '向南';
  if (deg >= 112.5 && deg < 157.5) return '向西南';
  if (deg >= 157.5 && deg < 202.5) return '向西';
  if (deg >= 202.5 && deg < 247.5) return '向西北';
  if (deg >= 247.5 && deg < 292.5) return '向北';
  return '向東北';
}

export function getTurnLabel(
  prevDx: number,
  prevDz: number,
  nextDx: number,
  nextDz: number
): string {
  const len1 = Math.hypot(prevDx, prevDz);
  const len2 = Math.hypot(nextDx, nextDz);
  if (len1 < 1e-6 || len2 < 1e-6) return '前進';

  const dot = (prevDx * nextDx + prevDz * nextDz) / (len1 * len2);
  const clampedDot = Math.max(-1, Math.min(1, dot));
  const angleDeg = (Math.acos(clampedDot) * 180) / Math.PI;
  const cross = prevDx * nextDz - prevDz * nextDx; // >0 right turn in MC XZ, <0 left turn

  if (angleDeg < 22) return '直行';
  if (angleDeg > 160) return '迴轉';
  if (cross > 0) {
    if (angleDeg < 62) return '微右轉';
    if (angleDeg < 122) return '右轉';
    return '急右轉';
  } else {
    if (angleDeg < 62) return '微左轉';
    if (angleDeg < 122) return '左轉';
    return '急左轉';
  }
}
