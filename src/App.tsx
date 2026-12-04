import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HomePage } from './components/HomePage';
import { MapCanvas } from './components/MapCanvas';
import { MapControls } from './components/MapControls';
import { MiniRadarHud } from './components/MiniRadarHud';
import { MobileSheetState, SearchSidebar } from './components/SearchSidebar';
import { AppSettings } from './components/SettingsModal';
import { SimulationHud } from './components/SimulationHud';
import { createDefaultLayerVisibility } from './constants/mapStyles';
import {
  BookmarkPlace,
  CameraState,
  LayerVisibility,
  LocationTarget,
  MapBuilding,
  MapData,
  PickTarget,
  Point2D,
  RoutePreference,
  VehicleId,
} from './types/map';
import { findDistrictForPoint, parseCoordinateInput, projectPointOnSegment } from './utils/geometry';
import { buildRoadGraph } from './utils/graph';
import { calculateRoute } from './utils/pathfinding';
import { createRouteSignLookup, getActiveRoadSign } from './utils/roadSigns';
import { buildSimulationTrack, evaluateSimulationAt } from './utils/simulation';

const DEFAULT_MAP_URL = './assets/aistudio/______test_______19__7567babe.json';
const BOOKMARKS_STORAGE_KEY = 'verdomap_bookmarks_v1';
const VALID_VEHICLES: ReadonlySet<VehicleId> = new Set([
  'pedestrian',
  'ice_boat',
  'horse',
  'pig',
  'boat',
  'shiwa_fly',
]);

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function loadBookmarksFromStorage(): BookmarkPlace[] {
  try {
    const raw = window.localStorage.getItem(BOOKMARKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is BookmarkPlace =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.label === 'string' &&
        typeof item.x === 'number' &&
        typeof item.z === 'number'
    );
  } catch {
    return [];
  }
}

function serializeLocationParam(loc: LocationTarget): string {
  if (loc.kind === 'building') {
    return loc.building?.name || loc.label;
  }
  const coords = `@${Math.round(loc.x)},${Math.round(loc.z)}`;
  if (loc.label && loc.label !== '自訂座標' && loc.label !== '地圖起點' && loc.label !== '地圖終點' && loc.label !== '地圖停靠站') {
    return `${coords}~${loc.label}`;
  }
  return coords;
}

function resolveLocationParam(
  raw: string,
  data: MapData,
  savedBookmarks: BookmarkPlace[]
): LocationTarget | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('@')) {
    const withoutAt = trimmed.slice(1);
    const tildeIdx = withoutAt.indexOf('~');
    const coordStr = tildeIdx >= 0 ? withoutAt.slice(0, tildeIdx) : withoutAt;
    const customLabel = tildeIdx >= 0 ? withoutAt.slice(tildeIdx + 1).trim() : '';
    const pt = parseCoordinateInput(coordStr);
    if (pt) {
      return {
        kind: 'coord',
        label: customLabel || '分享座標',
        x: pt.x,
        z: pt.z,
        districtName: findDistrictForPoint(pt, data.districts) ?? undefined,
      };
    }
  }

  const lower = trimmed.toLowerCase();
  const bExact =
    data.buildings.find((b) => b.name.toLowerCase() === lower || b.id.toLowerCase() === lower) ??
    data.buildings.find((b) => b.name.toLowerCase().includes(lower));
  if (bExact) {
    return {
      kind: 'building',
      label: bExact.name,
      x: bExact.x,
      z: bExact.z,
      buildingId: bExact.id,
      building: bExact,
      districtName: findDistrictForPoint(bExact, data.districts) ?? undefined,
    };
  }

  const bm = savedBookmarks.find((item) => item.label.toLowerCase() === lower);
  if (bm) {
    return {
      kind: 'coord',
      label: bm.label,
      x: bm.x,
      z: bm.z,
      districtName: findDistrictForPoint(bm, data.districts) ?? undefined,
    };
  }

  const ptFallback = parseCoordinateInput(trimmed);
  if (ptFallback) {
    return {
      kind: 'coord',
      label: '分享座標',
      x: ptFallback.x,
      z: ptFallback.z,
      districtName: findDistrictForPoint(ptFallback, data.districts) ?? undefined,
    };
  }

  return null;
}

export default function App() {
  const [mapData, setMapData] = useState<MapData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [importMessage, setImportMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [view, setView] = useState<'home' | 'map'>('home');
  const [settings, setSettings] = useState<AppSettings>({
    isDark: false,
    showHighwayExitSign: true,
    showIntersectionSign: false,
    headingMode: 'north_up',
    autoHideUnderground: false,
    showRemainingDistance: true,
    showDriveTransitionAlert: true,
    miniRadarMode: false,
    enableWaypoints: true,
  });
  const isDark = settings.isDark;
  const [layers, setLayers] = useState<LayerVisibility>(createDefaultLayerVisibility);

  const [camera, setCamera] = useState<CameraState>({ x: -2060, z: 2880, zoom: 0.75 });
  const cameraRef = useRef<CameraState>(camera);
  cameraRef.current = camera;
  const animFrameRef = useRef<number | null>(null);

  const [mode, setMode] = useState<'search' | 'directions'>('search');
  const [selectedBuilding, setSelectedBuilding] = useState<MapBuilding | null>(null);
  const [selectedCoord, setSelectedCoord] = useState<Point2D | null>(null);
  const [selectedBookmark, setSelectedBookmark] = useState<BookmarkPlace | null>(null);
  const [highlightedRoadName, setHighlightedRoadName] = useState<string | null>(null);

  const [bookmarks, setBookmarks] = useState<BookmarkPlace[]>(loadBookmarksFromStorage);
  const bookmarksRef = useRef<BookmarkPlace[]>(bookmarks);
  bookmarksRef.current = bookmarks;

  const [origin, setOrigin] = useState<LocationTarget | null>(null);
  const [waypoints, setWaypoints] = useState<LocationTarget[]>([]);
  const [destination, setDestination] = useState<LocationTarget | null>(null);
  const [preference, setPreference] = useState<RoutePreference>('fastest');
  const [vehicles, setVehicles] = useState<VehicleId[]>(['pedestrian']);
  const [avoidClosedRoads, setAvoidClosedRoads] = useState(false);
  const [pickMode, setPickMode] = useState<PickTarget | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSheetState, setMobileSheetState] = useState<MobileSheetState>('half');
  const [cursorCoord, setCursorCoord] = useState<Point2D | null>(null);

  // Underground manual tracking & Mini Radar HUD mode (synced with settings.miniRadarMode)
  const [trackedPosition, setTrackedPosition] = useState<Point2D | null>(null);
  const isMiniRadar = settings.miniRadarMode;
  const setIsMiniRadar = useCallback((nextVal: boolean) => {
    setSettings((prev) =>
      prev.miniRadarMode === nextVal ? prev : { ...prev, miniRadarMode: nextVal }
    );
  }, []);

  // Simulated navigation state
  const [isSimulating, setIsSimulating] = useState(false);
  const [simPlaying, setSimPlaying] = useState(false);
  const [simTimeSec, setSimTimeSec] = useState(0);
  const simTimeRef = useRef(0);
  const [simSpeed, setSimSpeed] = useState<0.5 | 1 | 2 | 4>(1);
  const [simFollowCamera, setSimFollowCamera] = useState(true);
  const simFollowRef = useRef(true);
  simFollowRef.current = simFollowCamera;
  const simSpeedRef = useRef<0.5 | 1 | 2 | 4>(1);
  simSpeedRef.current = simSpeed;
  const simAutoZoomRef = useRef<number | null>(null);
  const [mapRotationRad, setMapRotationRad] = useState(0);
  const mapRotationRef = useRef(0);
  mapRotationRef.current = mapRotationRad;
  const headingModeRef = useRef(settings.headingMode);
  headingModeRef.current = settings.headingMode;
  const rotAnimFrameRef = useRef<number | null>(null);
  const urlInitDoneRef = useRef(false);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [isDark]);

  // Persist private bookmarks to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(bookmarks));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [bookmarks]);

  const stopAnimation = useCallback(() => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
  }, []);

  const animateCameraTo = useCallback(
    (target: CameraState, durationMs = 420) => {
      stopAnimation();
      const start = { ...cameraRef.current };
      const startTime = performance.now();

      const step = (now: number) => {
        const t = Math.min(1, (now - startTime) / durationMs);
        const ease = 1 - Math.pow(1 - t, 3);
        setCamera({
          x: start.x + (target.x - start.x) * ease,
          z: start.z + (target.z - start.z) * ease,
          zoom: start.zoom + (target.zoom - start.zoom) * ease,
        });
        if (t < 1) {
          animFrameRef.current = requestAnimationFrame(step);
        } else {
          animFrameRef.current = null;
        }
      };
      animFrameRef.current = requestAnimationFrame(step);
    },
    [stopAnimation]
  );

  const computeBoundsCamera = useCallback(
    (bounds: { minX: number; maxX: number; minZ: number; maxZ: number }): CameraState => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const hasDesktopPanel = !isMiniRadar && vw >= 1024 && !sidebarCollapsed;
      const hasTabletPanel = !isMiniRadar && vw >= 768 && vw < 1024;
      const leftPad = hasDesktopPanel ? 416 : hasTabletPanel ? 364 : 28;
      const rightPad = !isMiniRadar && vw >= 768 ? 72 : 28;
      const topPad = 76;
      const bottomPad = !isMiniRadar && vw < 768 ? Math.round(vh * 0.25) : 72;

      const availW = Math.max(180, vw - leftPad - rightPad);
      const availH = Math.max(180, vh - topPad - bottomPad);

      const spanX = Math.max(40, bounds.maxX - bounds.minX);
      const spanZ = Math.max(40, bounds.maxZ - bounds.minZ);
      const zoom = Math.max(0.1, Math.min(3.0, Math.min(availW / spanX, availH / spanZ) * 0.88));

      const centerX = (bounds.minX + bounds.maxX) / 2;
      const centerZ = (bounds.minZ + bounds.maxZ) / 2;
      const sidebarShiftWorld =
        hasDesktopPanel || hasTabletPanel ? (leftPad - rightPad) / (2 * zoom) : 0;
      const bottomShiftWorld = !isMiniRadar && vw < 768 ? (bottomPad - topPad) / (2 * zoom) : 0;

      return {
        x: centerX - sidebarShiftWorld,
        z: centerZ + bottomShiftWorld,
        zoom,
      };
    },
    [isMiniRadar, sidebarCollapsed]
  );

  const loadDefaultMap = useCallback(
    async (showToast = false) => {
      try {
        setLoadError(null);
        const res = await fetch(DEFAULT_MAP_URL);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json: MapData = await res.json();
        setMapData(json);
        const graph = buildRoadGraph(json);
        setCamera(computeBoundsCamera(graph.bounds));

        if (!urlInitDoneRef.current) {
          urlInitDoneRef.current = true;
          const params = new URLSearchParams(window.location.search);
          const fromRaw = params.get('from');
          const toRaw = params.get('to');
          const viaRaw = params.get('via');
          const prefRaw = params.get('pref');
          const vRaw = params.get('v');
          const avoidRaw = params.get('avoid');
          const radarRaw = params.get('radar');

          let hasRouteParams = false;
          if (fromRaw) {
            const resolved = resolveLocationParam(fromRaw, json, bookmarksRef.current);
            if (resolved) {
              setOrigin(resolved);
              hasRouteParams = true;
            }
          }
          if (toRaw) {
            const resolved = resolveLocationParam(toRaw, json, bookmarksRef.current);
            if (resolved) {
              setDestination(resolved);
              hasRouteParams = true;
            }
          }
          if (viaRaw) {
            const viaList = viaRaw
              .split('|')
              .slice(0, 3)
              .map((part) => resolveLocationParam(part, json, bookmarksRef.current))
              .filter((x): x is LocationTarget => x !== null);
            if (viaList.length > 0) {
              setWaypoints(viaList);
              hasRouteParams = true;
            }
          }
          if (prefRaw === 'fastest' || prefRaw === 'shortest' || prefRaw === 'transit') {
            setPreference(prefRaw);
          }
          if (vRaw) {
            const parsedVehicles = vRaw
              .split(',')
              .map((item) => item.trim() as VehicleId)
              .filter((item) => VALID_VEHICLES.has(item));
            if (parsedVehicles.includes('shiwa_fly')) {
              setVehicles(['shiwa_fly']);
            } else if (parsedVehicles.length > 0) {
              const setV = new Set<VehicleId>(parsedVehicles);
              setV.add('pedestrian');
              setVehicles(Array.from(setV));
            }
          }
          if (avoidRaw === '1' || avoidRaw === 'true') {
            setAvoidClosedRoads(true);
          }
          if (radarRaw === '1' || radarRaw === 'true') {
            setSettings((prev) => ({ ...prev, miniRadarMode: true }));
          }
          if (hasRouteParams) {
            setMode('directions');
            setView('map');
            setMobileSheetState('half');
          }
        }

        if (showToast) {
          setImportMessage({ type: 'success', text: '已恢復預設地圖資料' });
          setTimeout(() => setImportMessage(null), 2500);
        }
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : '無法載入地圖資料');
      }
    },
    [computeBoundsCamera]
  );

  useEffect(() => {
    loadDefaultMap(false);
  }, [loadDefaultMap]);

  // Keep URL query synchronized with current route planning state
  const syncUrlWithState = useCallback(() => {
    if (!urlInitDoneRef.current) return;
    const params = new URLSearchParams();
    if (origin) params.set('from', serializeLocationParam(origin));
    if (destination) params.set('to', serializeLocationParam(destination));
    if (waypoints.length > 0) {
      params.set('via', waypoints.map(serializeLocationParam).join('|'));
    }
    if (origin || destination || waypoints.length > 0) {
      params.set('pref', preference);
      params.set('v', vehicles.join(','));
      if (avoidClosedRoads) params.set('avoid', '1');
    }
    if (isMiniRadar) params.set('radar', '1');

    const queryString = params.toString();
    const nextUrl = `${window.location.pathname}${queryString ? `?${queryString}` : ''}${window.location.hash}`;
    if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== nextUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [avoidClosedRoads, destination, isMiniRadar, origin, preference, vehicles, waypoints]);

  useEffect(() => {
    if (view === 'map') {
      syncUrlWithState();
    }
  }, [syncUrlWithState, view]);

  const roadGraph = useMemo(() => {
    if (!mapData) return null;
    return buildRoadGraph(mapData);
  }, [mapData]);

  const signLookup = useMemo(() => {
    if (!roadGraph) return null;
    return createRouteSignLookup(roadGraph);
  }, [roadGraph]);

  const activeWaypoints = useMemo(
    () => (settings.enableWaypoints ? waypoints : []),
    [settings.enableWaypoints, waypoints]
  );

  // Recalculate route whenever inputs change
  const route = useMemo(() => {
    if (!mapData || !roadGraph || !origin || !destination) return null;
    return calculateRoute(
      origin,
      destination,
      preference,
      roadGraph,
      mapData,
      vehicles,
      avoidClosedRoads,
      activeWaypoints
    );
  }, [activeWaypoints, avoidClosedRoads, destination, mapData, origin, preference, roadGraph, vehicles]);

  const simTrack = useMemo(() => {
    if (!route || route.segments.length === 0) return null;
    return buildSimulationTrack(route, vehicles);
  }, [route, vehicles]);

  const simFrame = useMemo(() => {
    if (!isSimulating || !simTrack) return null;
    return evaluateSimulationAt(simTrack, simTimeSec);
  }, [isSimulating, simTimeSec, simTrack]);

  // Dynamic Underground X-Ray view: active when simulation OR manually tracked MC coordinate enters elevation: -1
  const isUndergroundView = useMemo(() => {
    if (isSimulating && simFrame) {
      return simFrame.currentElevation < 0;
    }
    if (!trackedPosition || !roadGraph) return false;
    for (const e of roadGraph.edges) {
      if (e.isConnector || e.elevation >= 0) continue;
      const nA = roadGraph.nodes.get(e.from);
      const nB = roadGraph.nodes.get(e.to);
      if (!nA || !nB) continue;
      if (projectPointOnSegment(trackedPosition, nA, nB).distance <= 14) {
        return true;
      }
    }
    return false;
  }, [isSimulating, roadGraph, simFrame, trackedPosition]);

  const activeRoadSign = useMemo(() => {
    if (!isSimulating || !route || !simFrame || !roadGraph || !signLookup) return null;
    return getActiveRoadSign(route, simFrame.activeSegmentIndex, roadGraph, signLookup, {
      showHighwayExitSign: settings.showHighwayExitSign,
      showIntersectionSign: settings.showIntersectionSign,
    });
  }, [
    isSimulating,
    roadGraph,
    route,
    settings.showHighwayExitSign,
    settings.showIntersectionSign,
    signLookup,
    simFrame,
  ]);

  // Fit route & reset simulation ONLY when the calculated route itself changes
  const prevRouteKeyRef = useRef<string>('');
  useEffect(() => {
    simTimeRef.current = 0;
    setIsSimulating(false);
    setSimPlaying(false);
    setSimTimeSec(0);
    if (!route) {
      prevRouteKeyRef.current = '';
      return;
    }
    const vehicleKey = [...vehicles].sort().join(',');
    const wpKey = activeWaypoints.map((w) => `${w.x},${w.z}`).join('|');
    const key = `${route.origin.x},${route.origin.z}|${wpKey}|${route.destination.x},${route.destination.z}:${route.preference}:${vehicleKey}:${avoidClosedRoads}`;
    if (key !== prevRouteKeyRef.current) {
      prevRouteKeyRef.current = key;
      animateCameraTo(computeBoundsCamera(route.bounds), 480);
    }
  }, [activeWaypoints, animateCameraTo, avoidClosedRoads, computeBoundsCamera, route, vehicles]);

  const getFollowCameraForPoint = useCallback(
    (pt: Point2D, targetZoom: number, rotRad = mapRotationRef.current): CameraState => {
      const vw = window.innerWidth;
      const shiftPx = isMiniRadar
        ? 0
        : vw >= 1024
        ? sidebarCollapsed
          ? 0
          : 198
        : vw >= 768
        ? 170
        : 0;
      const worldShiftX = (shiftPx * Math.cos(rotRad)) / targetZoom;
      const worldShiftZ = (-shiftPx * Math.sin(rotRad)) / targetZoom;
      return {
        x: pt.x - worldShiftX,
        z: pt.z - worldShiftZ,
        zoom: targetZoom,
      };
    },
    [isMiniRadar, sidebarCollapsed]
  );

  // Smoothly animate mapRotationRad when toggling headingMode or stopping simulation while paused
  useEffect(() => {
    if (rotAnimFrameRef.current !== null) {
      cancelAnimationFrame(rotAnimFrameRef.current);
      rotAnimFrameRef.current = null;
    }
    const targetRot =
      settings.headingMode === 'follow_heading' && isSimulating && simFrame
        ? -Math.PI / 2 - simFrame.headingRad
        : 0;

    if (isSimulating && simPlaying) return;

    if (Math.abs(lerpAngle(mapRotationRef.current, targetRot, 1) - mapRotationRef.current) < 1e-4) {
      setMapRotationRad(targetRot);
      return;
    }

    const startRot = mapRotationRef.current;
    const startTs = performance.now();
    const duration = 260;

    const animateRot = (now: number) => {
      const t = Math.min(1, (now - startTs) / duration);
      const ease = 1 - Math.pow(1 - t, 3);
      const nextR = lerpAngle(startRot, targetRot, ease);
      mapRotationRef.current = nextR;
      setMapRotationRad(nextR);
      if (t < 1) {
        rotAnimFrameRef.current = requestAnimationFrame(animateRot);
      } else {
        rotAnimFrameRef.current = null;
      }
    };
    rotAnimFrameRef.current = requestAnimationFrame(animateRot);

    return () => {
      if (rotAnimFrameRef.current !== null) {
        cancelAnimationFrame(rotAnimFrameRef.current);
        rotAnimFrameRef.current = null;
      }
    };
  }, [isSimulating, settings.headingMode, simFrame, simPlaying]);

  // Simulation playback loop
  useEffect(() => {
    if (!isSimulating || !simPlaying || !simTrack) return;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      const next = Math.min(
        simTrack.totalSimSeconds,
        simTimeRef.current + dtSec * simSpeedRef.current
      );
      simTimeRef.current = next;
      setSimTimeSec(next);

      const nextFrame = evaluateSimulationAt(simTrack, next);
      const targetRot =
        headingModeRef.current === 'follow_heading'
          ? -Math.PI / 2 - nextFrame.headingRad
          : 0;
      const nextRot = lerpAngle(mapRotationRef.current, targetRot, 0.16);
      mapRotationRef.current = nextRot;
      setMapRotationRad(nextRot);

      if (simFollowRef.current) {
        setCamera((prevCam) => {
          let z = prevCam.zoom;
          if (simAutoZoomRef.current !== null) {
            z = prevCam.zoom + (simAutoZoomRef.current - prevCam.zoom) * 0.18;
            if (Math.abs(simAutoZoomRef.current - z) < 0.005) {
              z = simAutoZoomRef.current;
              simAutoZoomRef.current = null;
            }
          }
          const target = getFollowCameraForPoint(nextFrame.position, z, nextRot);
          return {
            x: prevCam.x + (target.x - prevCam.x) * 0.22,
            z: prevCam.z + (target.z - prevCam.z) * 0.22,
            zoom: z,
          };
        });
      }

      if (next >= simTrack.totalSimSeconds) {
        setSimPlaying(false);
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [getFollowCameraForPoint, isSimulating, simPlaying, simTrack]);

  const handleStartSimulation = useCallback(() => {
    if (!simTrack) return;
    stopAnimation();
    simTimeRef.current = 0;
    setSimTimeSec(0);
    setSimFollowCamera(true);
    simAutoZoomRef.current = Math.max(cameraRef.current.zoom, 0.95);
    const firstFrame = evaluateSimulationAt(simTrack, 0);
    if (headingModeRef.current === 'follow_heading') {
      const initRot = -Math.PI / 2 - firstFrame.headingRad;
      mapRotationRef.current = initRot;
      setMapRotationRad(initRot);
    } else {
      mapRotationRef.current = 0;
      setMapRotationRad(0);
    }
    setIsSimulating(true);
    setSimPlaying(true);
  }, [simTrack, stopAnimation]);

  const handleStopSimulation = useCallback(() => {
    simTimeRef.current = 0;
    setIsSimulating(false);
    setSimPlaying(false);
    setSimTimeSec(0);
    if (route) {
      animateCameraTo(computeBoundsCamera(route.bounds), 420);
    }
  }, [animateCameraTo, computeBoundsCamera, route]);

  const focusPoint = useCallback(
    (pt: Point2D, targetZoom?: number) => {
      if (isSimulating) {
        setSimFollowCamera(false);
      }
      const vw = window.innerWidth;
      const z = targetZoom ?? Math.max(cameraRef.current.zoom, 1.35);
      const shiftPx = isMiniRadar
        ? 0
        : vw >= 1024
        ? sidebarCollapsed
          ? 0
          : 198
        : vw >= 768
        ? 170
        : 0;
      const sidebarShiftWorld = shiftPx / z;
      const mobileBottomShiftWorld = !isMiniRadar && vw < 768 ? 90 / z : 0;
      animateCameraTo({
        x: pt.x - sidebarShiftWorld,
        z: pt.z + mobileBottomShiftWorld,
        zoom: z,
      });
    },
    [animateCameraTo, isMiniRadar, isSimulating, sidebarCollapsed]
  );

  const handleSelectBuilding = useCallback(
    (b: MapBuilding, shouldFly = true) => {
      setSelectedBuilding(b);
      setSelectedCoord(null);
      setSelectedBookmark(null);
      setHighlightedRoadName(null);
      setMobileSheetState('half');
      if (shouldFly) {
        const targetZoom = b.shape === 'rect' && b.width && b.width > 120 ? 0.9 : 1.55;
        focusPoint({ x: b.x, z: b.z }, Math.max(camera.zoom, targetZoom));
      }
    },
    [camera.zoom, focusPoint]
  );

  const handleSelectBookmark = useCallback(
    (bm: BookmarkPlace, shouldFly = true) => {
      setSelectedBuilding(null);
      setSelectedCoord(null);
      setSelectedBookmark(bm);
      setHighlightedRoadName(null);
      setMobileSheetState('half');
      if (shouldFly) {
        focusPoint({ x: bm.x, z: bm.z }, Math.max(camera.zoom, 1.45));
      }
    },
    [camera.zoom, focusPoint]
  );

  const handleSelectRoad = useCallback(
    (roadName: string, center: Point2D) => {
      setSelectedBuilding(null);
      setSelectedCoord(null);
      setSelectedBookmark(null);
      setHighlightedRoadName(roadName);
      focusPoint(center, 1.05);
    },
    [focusPoint]
  );

  const handleSelectCoordFromSearch = useCallback(
    (pt: Point2D) => {
      setSelectedBuilding(null);
      setSelectedBookmark(null);
      setHighlightedRoadName(null);
      setSelectedCoord(pt);
      setMobileSheetState('half');
      focusPoint(pt, Math.max(camera.zoom, 1.45));
    },
    [camera.zoom, focusPoint]
  );

  const handleAddBookmark = useCallback((label: string, x: number, z: number, note?: string) => {
    const cleanLabel = label.trim() || `私人地標 (${Math.round(x)}, ${Math.round(z)})`;
    const newItem: BookmarkPlace = {
      id: `bm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: cleanLabel,
      x: Math.round(x),
      z: Math.round(z),
      note: note?.trim() || undefined,
      createdAt: Date.now(),
    };
    setBookmarks((prev) => [newItem, ...prev]);
    setImportMessage({ type: 'success', text: `已儲存私人書籤「${cleanLabel}」` });
    setTimeout(() => setImportMessage(null), 2400);
  }, []);

  const handleDeleteBookmark = useCallback((id: string) => {
    setBookmarks((prev) => prev.filter((item) => item.id !== id));
    setSelectedBookmark((prev) => (prev?.id === id ? null : prev));
  }, []);

  const applyPickedLocation = useCallback(
    (target: PickTarget, loc: LocationTarget) => {
      if (target === 'origin') {
        setOrigin(loc);
      } else if (target === 'destination') {
        setDestination(loc);
      } else if (typeof target === 'object' && 'waypoint' in target) {
        const idx = target.waypoint;
        setWaypoints((prev) => {
          const next = [...prev];
          if (idx >= 0 && idx < next.length) {
            next[idx] = loc;
          } else if (next.length < 3) {
            next.push(loc);
          }
          return next;
        });
      }
      setPickMode(null);
    },
    []
  );

  const handleMapClickEmpty = useCallback(
    (pt: Point2D) => {
      if (!mapData) return;
      const dName = findDistrictForPoint(pt, mapData.districts) ?? undefined;
      if (pickMode) {
        const label =
          pickMode === 'origin'
            ? '地圖起點'
            : pickMode === 'destination'
            ? '地圖終點'
            : '地圖停靠站';
        applyPickedLocation(pickMode, {
          kind: 'coord',
          label,
          x: pt.x,
          z: pt.z,
          districtName: dName,
        });
        return;
      }

      if (!isMiniRadar && mode === 'directions') {
        if (!origin) {
          setOrigin({
            kind: 'coord',
            label: '地圖起點',
            x: pt.x,
            z: pt.z,
            districtName: dName,
          });
        } else if (!destination) {
          setDestination({
            kind: 'coord',
            label: '地圖終點',
            x: pt.x,
            z: pt.z,
            districtName: dName,
          });
        }
        return;
      }

      setSelectedBuilding(null);
      setSelectedBookmark(null);
      setHighlightedRoadName(null);
      setSelectedCoord(pt);
      setMobileSheetState('half');
    },
    [applyPickedLocation, destination, isMiniRadar, mapData, mode, origin, pickMode]
  );

  const handleImportJson = useCallback(
    (newData: MapData) => {
      setMapData(newData);
      setSelectedBuilding(null);
      setSelectedCoord(null);
      setSelectedBookmark(null);
      setHighlightedRoadName(null);
      setOrigin(null);
      setWaypoints([]);
      setDestination(null);
      const graph = buildRoadGraph(newData);
      animateCameraTo(computeBoundsCamera(graph.bounds), 450);
      setImportMessage({
        type: 'success',
        text: `已匯入「${newData.metadata.mapName || '自訂地圖'}」`,
      });
      setTimeout(() => setImportMessage(null), 2800);
    },
    [animateCameraTo, computeBoundsCamera]
  );

  const jumpSimulationToStep = useCallback(
    (targetStepIndex: number) => {
      if (!simTrack || !route) return;
      const clampedStep = Math.max(0, Math.min(route.steps.length - 1, targetStepIndex));
      const matchingSpan =
        simTrack.spans.find((s) => s.stepIndex >= clampedStep) ??
        simTrack.spans[simTrack.spans.length - 1];
      const nextT = matchingSpan ? matchingSpan.startSimSec : simTrack.totalSimSeconds;
      simTimeRef.current = nextT;
      setSimTimeSec(nextT);
      const nextFrame = evaluateSimulationAt(simTrack, nextT);
      if (simFollowCamera) {
        setCamera(getFollowCameraForPoint(nextFrame.position, Math.max(cameraRef.current.zoom, 0.95)));
      }
    },
    [getFollowCameraForPoint, route, simFollowCamera, simTrack]
  );

  const handleClearRoute = useCallback(() => {
    setIsSimulating(false);
    setSimPlaying(false);
    setSimTimeSec(0);
    setOrigin(null);
    setWaypoints([]);
    setDestination(null);
    setPickMode(null);
  }, []);

  const handleSetTrackedPosition = useCallback(
    (pt: Point2D | null) => {
      setTrackedPosition(pt);
      if (pt) {
        focusPoint(pt, Math.max(cameraRef.current.zoom, 1.35));
      }
    },
    [focusPoint]
  );

  const handleShareRouteUrl = useCallback(async (): Promise<boolean> => {
    syncUrlWithState();
    const shareUrl = window.location.href;
    let copied = false;
    try {
      await navigator.clipboard.writeText(shareUrl);
      copied = true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = shareUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        copied = document.execCommand('copy');
      } finally {
        document.body.removeChild(ta);
      }
    }
    if (copied) {
      setImportMessage({ type: 'success', text: '已複製路線分享網址' });
      setTimeout(() => setImportMessage(null), 2400);
    }
    return copied;
  }, [syncUrlWithState]);

  if (view === 'home') {
    return (
      <HomePage
        settings={settings}
        onChangeSettings={setSettings}
        mapData={mapData}
        onStart={() => setView('map')}
        onImportJson={handleImportJson}
        onImportError={(msg) => {
          setImportMessage({ type: 'error', text: msg });
          setTimeout(() => setImportMessage(null), 3200);
        }}
        onResetDefaultMap={() => loadDefaultMap(true)}
      />
    );
  }

  if (loadError) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-slate-100 dark:bg-slate-950 p-6">
        <div className="max-w-md w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 text-center shadow-lg">
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            地圖資料載入失敗
          </h1>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{loadError}</p>
          <button
            type="button"
            onClick={() => loadDefaultMap(false)}
            className="mt-4 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium cursor-pointer"
          >
            重試載入
          </button>
        </div>
      </div>
    );
  }

  if (!mapData || !roadGraph) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-slate-100 dark:bg-slate-950">
        <div className="text-sm text-slate-600 dark:text-slate-300 font-medium">
          正在建構道路圖與地圖圖層...
        </div>
      </div>
    );
  }

  const mobileBottomOccupied =
    isSimulating ||
    Boolean(selectedBuilding) ||
    Boolean(selectedCoord) ||
    Boolean(selectedBookmark) ||
    mode === 'directions';

  return (
    <main className="relative h-dvh w-screen overflow-hidden touch-none select-none bg-slate-100 dark:bg-slate-950">
      <MapCanvas
        mapData={mapData}
        camera={camera}
        onCameraChange={(cam) => {
          stopAnimation();
          if (Math.abs(cam.zoom - camera.zoom) >= 1e-6) {
            simAutoZoomRef.current = null;
          } else if (isSimulating) {
            setSimFollowCamera(false);
          }
          setCamera(cam);
        }}
        rotationRad={mapRotationRad}
        headingMode={settings.headingMode}
        layers={layers}
        isDark={isDark}
        selectedBuildingId={selectedBuilding?.id ?? null}
        highlightedRoadName={highlightedRoadName}
        customPin={selectedCoord ? { x: selectedCoord.x, z: selectedCoord.z } : null}
        route={route}
        simFrame={simFrame}
        trackedPosition={trackedPosition}
        tunnelPortals={roadGraph.tunnelPortals}
        isUndergroundView={isUndergroundView}
        autoHideUnderground={settings.autoHideUnderground}
        showDriveTransitionAlert={settings.showDriveTransitionAlert}
        bookmarks={bookmarks}
        isMiniRadar={isMiniRadar}
        pickMode={pickMode}
        onSelectBuilding={(b) => {
          if (pickMode) {
            applyPickedLocation(pickMode, {
              kind: 'building',
              label: b.name,
              x: b.x,
              z: b.z,
              buildingId: b.id,
              building: b,
              districtName: findDistrictForPoint(b, mapData.districts) ?? undefined,
            });
          } else {
            setMode('search');
            handleSelectBuilding(b, false);
          }
        }}
        onSelectBookmark={(bm) => {
          if (pickMode) {
            applyPickedLocation(pickMode, {
              kind: 'coord',
              label: bm.label,
              x: bm.x,
              z: bm.z,
              districtName: findDistrictForPoint(bm, mapData.districts) ?? undefined,
            });
          } else {
            setMode('search');
            handleSelectBookmark(bm, false);
          }
        }}
        onMapClickEmpty={handleMapClickEmpty}
        onCursorMove={setCursorCoord}
      />

      {isMiniRadar ? (
        <MiniRadarHud
          mapData={mapData}
          cameraCenter={{ x: camera.x, z: camera.z }}
          simFrame={simFrame}
          simTrack={simTrack}
          route={route}
          roadSign={activeRoadSign}
          trackedPosition={trackedPosition}
          isUndergroundView={isUndergroundView}
          isPlaying={simPlaying}
          headingMode={settings.headingMode}
          rotationRad={mapRotationRad}
          showRemainingDistance={settings.showRemainingDistance}
          showDriveTransitionAlert={settings.showDriveTransitionAlert}
          onToggleHeadingMode={() =>
            setSettings((prev) => ({
              ...prev,
              headingMode: prev.headingMode === 'follow_heading' ? 'north_up' : 'follow_heading',
            }))
          }
          onTogglePlay={() => setSimPlaying((p) => !p)}
          onStartSimulation={handleStartSimulation}
          onSetTrackedPosition={handleSetTrackedPosition}
          onRecenterTracked={() => {
            const pt = simFrame?.position ?? trackedPosition;
            if (pt) {
              if (isSimulating) {
                setSimFollowCamera(true);
              }
              focusPoint(pt, Math.max(cameraRef.current.zoom, 1.35));
            }
          }}
          onExitMiniRadar={() => setIsMiniRadar(false)}
        />
      ) : (
        <>
          <SearchSidebar
            mapData={mapData}
            mode={mode}
            onModeChange={(nextMode) => {
              setMode(nextMode);
              if (nextMode === 'directions') {
                setMobileSheetState('half');
              }
              if (
                nextMode === 'directions' &&
                !destination &&
                (selectedBuilding || selectedCoord || selectedBookmark)
              ) {
                if (selectedBuilding) {
                  setDestination({
                    kind: 'building',
                    label: selectedBuilding.name,
                    x: selectedBuilding.x,
                    z: selectedBuilding.z,
                    buildingId: selectedBuilding.id,
                    building: selectedBuilding,
                    districtName:
                      findDistrictForPoint(selectedBuilding, mapData.districts) ?? undefined,
                  });
                } else if (selectedBookmark) {
                  setDestination({
                    kind: 'coord',
                    label: selectedBookmark.label,
                    x: selectedBookmark.x,
                    z: selectedBookmark.z,
                    districtName:
                      findDistrictForPoint(selectedBookmark, mapData.districts) ?? undefined,
                  });
                } else if (selectedCoord) {
                  setDestination({
                    kind: 'coord',
                    label: '地圖選取位置',
                    x: selectedCoord.x,
                    z: selectedCoord.z,
                    districtName:
                      findDistrictForPoint(selectedCoord, mapData.districts) ?? undefined,
                  });
                }
              }
            }}
            selectedBuilding={selectedBuilding}
            selectedCoord={selectedCoord}
            selectedBookmark={selectedBookmark}
            onSelectBuilding={(b, fly = true) => handleSelectBuilding(b, fly)}
            onSelectRoad={handleSelectRoad}
            onSelectCoord={handleSelectCoordFromSearch}
            onSelectBookmark={(bm, fly = true) => handleSelectBookmark(bm, fly)}
            onClearSelection={() => {
              setSelectedBuilding(null);
              setSelectedCoord(null);
              setSelectedBookmark(null);
              setHighlightedRoadName(null);
              setMobileSheetState('collapsed');
            }}
            bookmarks={bookmarks}
            onAddBookmark={handleAddBookmark}
            onDeleteBookmark={handleDeleteBookmark}
            onSetTrackedPosition={handleSetTrackedPosition}
            origin={origin}
            waypoints={waypoints}
            destination={destination}
            onOriginChange={setOrigin}
            onWaypointsChange={setWaypoints}
            onDestinationChange={setDestination}
            onSwapLocations={() => {
              const prevO = origin;
              const prevD = destination;
              setOrigin(prevD);
              setDestination(prevO);
              if (waypoints.length > 1) {
                setWaypoints((prev) => [...prev].reverse());
              }
            }}
            preference={preference}
            onPreferenceChange={setPreference}
            vehicles={vehicles}
            onVehiclesChange={setVehicles}
            avoidClosedRoads={avoidClosedRoads}
            onAvoidClosedRoadsChange={setAvoidClosedRoads}
            route={route}
            pickMode={pickMode}
            onStartPickMode={setPickMode}
            onFocusPoint={focusPoint}
            onFitRoute={() => {
              if (isSimulating) setSimFollowCamera(false);
              if (route) animateCameraTo(computeBoundsCamera(route.bounds), 420);
            }}
            onClearRoute={handleClearRoute}
            onShareRouteUrl={handleShareRouteUrl}
            isSimulating={isSimulating}
            activeStepIndex={simFrame ? simFrame.currentStepIndex : null}
            onStartSimulation={handleStartSimulation}
            onStopSimulation={handleStopSimulation}
            isCollapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
            mobileSheetState={mobileSheetState}
            onMobileSheetStateChange={setMobileSheetState}
            cameraCenter={{ x: camera.x, z: camera.z }}
            enableWaypoints={settings.enableWaypoints}
            showDriveTransitionAlert={settings.showDriveTransitionAlert}
          />

          {isSimulating && route && simFrame && simTrack && (
            <SimulationHud
              route={route}
              frame={simFrame}
              track={simTrack}
              roadSign={activeRoadSign}
              isPlaying={simPlaying}
              speedMultiplier={simSpeed}
              followCamera={simFollowCamera}
              sidebarCollapsed={sidebarCollapsed}
              showRemainingDistance={settings.showRemainingDistance}
              showDriveTransitionAlert={settings.showDriveTransitionAlert}
              onTogglePlay={() => setSimPlaying((p) => !p)}
              onRestart={() => {
                stopAnimation();
                simTimeRef.current = 0;
                setSimTimeSec(0);
                setSimPlaying(true);
                setSimFollowCamera(true);
                simAutoZoomRef.current = Math.max(cameraRef.current.zoom, 0.95);
              }}
              onCycleSpeed={() =>
                setSimSpeed((s) => (s === 0.5 ? 1 : s === 1 ? 2 : s === 2 ? 4 : 0.5))
              }
              onToggleFollow={() => {
                setSimFollowCamera(true);
                if (!simPlaying) {
                  animateCameraTo(
                    getFollowCameraForPoint(
                      simFrame.position,
                      Math.max(cameraRef.current.zoom, 0.95)
                    ),
                    300
                  );
                } else {
                  simAutoZoomRef.current = Math.max(cameraRef.current.zoom, 0.95);
                }
              }}
              onSeekRatio={(ratio) => {
                const nextT = Math.max(0, Math.min(1, ratio)) * simTrack.totalSimSeconds;
                simTimeRef.current = nextT;
                setSimTimeSec(nextT);
                const f = evaluateSimulationAt(simTrack, nextT);
                if (simFollowCamera) {
                  setCamera(getFollowCameraForPoint(f.position, cameraRef.current.zoom));
                }
              }}
              onPrevStep={() => jumpSimulationToStep(simFrame.currentStepIndex - 1)}
              onNextStep={() => jumpSimulationToStep(simFrame.currentStepIndex + 1)}
              onStop={handleStopSimulation}
            />
          )}

          {/* Desktop Bottom-Left Live Cursor MC Coordinate & Underground Indicator */}
          {cursorCoord && (
            <div
              className={`pointer-events-none hidden lg:flex fixed bottom-4 z-20 items-center gap-2 px-3 py-1.5 rounded-xl bg-white/92 dark:bg-slate-900/92 backdrop-blur-md border border-slate-200 dark:border-slate-800 shadow-md text-xs transition-all duration-300 ${
                sidebarCollapsed ? 'left-4' : 'left-[412px]'
              }`}
            >
              <span className="text-slate-500 dark:text-slate-400 font-medium">MC 座標</span>
              <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                ({Math.round(cursorCoord.x)}, {Math.round(cursorCoord.z)})
              </span>
              {isUndergroundView && (
                <span className="px-1.5 py-0.5 rounded bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-200 text-[10px] font-semibold">
                  地下道透視中
                </span>
              )}
            </div>
          )}

          <MapControls
            mapData={mapData}
            layers={layers}
            onLayersChange={setLayers}
            settings={settings}
            onChangeSettings={setSettings}
            rotationRad={mapRotationRad}
            isSimulating={isSimulating}
            mobileBottomOccupied={mobileBottomOccupied}
            hasActiveRoute={!isSimulating && !pickMode && Boolean(origin || destination || route)}
            onResetNavigation={handleClearRoute}
            onEnterMiniRadar={() => setIsMiniRadar(true)}
            onZoomIn={() => {
              if (isSimulating && simPlaying) {
                simAutoZoomRef.current = Math.min(
                  8,
                  (simAutoZoomRef.current ?? cameraRef.current.zoom) * 1.4
                );
              } else {
                animateCameraTo(
                  { ...cameraRef.current, zoom: Math.min(8, cameraRef.current.zoom * 1.4) },
                  220
                );
              }
            }}
            onZoomOut={() => {
              if (isSimulating && simPlaying) {
                simAutoZoomRef.current = Math.max(
                  0.08,
                  (simAutoZoomRef.current ?? cameraRef.current.zoom) / 1.4
                );
              } else {
                animateCameraTo(
                  { ...cameraRef.current, zoom: Math.max(0.08, cameraRef.current.zoom / 1.4) },
                  220
                );
              }
            }}
            onFitMap={() => {
              if (isSimulating) setSimFollowCamera(false);
              animateCameraTo(computeBoundsCamera(roadGraph.bounds), 420);
            }}
            onImportJson={handleImportJson}
            onImportError={(msg) => {
              setImportMessage({ type: 'error', text: msg });
              setTimeout(() => setImportMessage(null), 3200);
            }}
            onResetDefaultMap={() => loadDefaultMap(true)}
            onBackToHome={() => {
              setIsSimulating(false);
              setSimPlaying(false);
              setView('home');
            }}
            importMessage={importMessage}
          />
        </>
      )}
    </main>
  );
}
