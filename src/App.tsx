import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HomePage } from './components/HomePage';
import { MapCanvas } from './components/MapCanvas';
import { MapControls } from './components/MapControls';
import { MobileSheetState, SearchSidebar } from './components/SearchSidebar';
import { AppSettings } from './components/SettingsModal';
import { SimulationHud } from './components/SimulationHud';
import { createDefaultLayerVisibility } from './constants/mapStyles';
import {
  CameraState,
  LayerVisibility,
  LocationTarget,
  MapBuilding,
  MapData,
  Point2D,
  RoutePreference,
  VehicleId,
} from './types/map';
import { findDistrictForPoint } from './utils/geometry';
import { buildRoadGraph } from './utils/graph';
import { calculateRoute } from './utils/pathfinding';
import { createRouteSignLookup, getActiveRoadSign } from './utils/roadSigns';
import { buildSimulationTrack, evaluateSimulationAt } from './utils/simulation';

const DEFAULT_MAP_URL = './assets/aistudio/______test_______15__2544da1e.json';

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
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
  const [highlightedRoadName, setHighlightedRoadName] = useState<string | null>(null);

  const [origin, setOrigin] = useState<LocationTarget | null>(null);
  const [destination, setDestination] = useState<LocationTarget | null>(null);
  const [preference, setPreference] = useState<RoutePreference>('fastest');
  const [vehicles, setVehicles] = useState<VehicleId[]>(['pedestrian']);
  const [avoidClosedRoads, setAvoidClosedRoads] = useState(false);
  const [pickMode, setPickMode] = useState<'origin' | 'destination' | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSheetState, setMobileSheetState] = useState<MobileSheetState>('half');
  const [cursorCoord, setCursorCoord] = useState<Point2D | null>(null);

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

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [isDark]);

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
      const hasDesktopPanel = vw >= 1024 && !sidebarCollapsed;
      const hasTabletPanel = vw >= 768 && vw < 1024;
      const leftPad = hasDesktopPanel ? 416 : hasTabletPanel ? 364 : 28;
      const rightPad = vw >= 768 ? 72 : 28;
      const topPad = 76;
      const bottomPad = vw < 768 ? Math.round(vh * 0.25) : 72;

      const availW = Math.max(180, vw - leftPad - rightPad);
      const availH = Math.max(180, vh - topPad - bottomPad);

      const spanX = Math.max(40, bounds.maxX - bounds.minX);
      const spanZ = Math.max(40, bounds.maxZ - bounds.minZ);
      const zoom = Math.max(0.1, Math.min(3.0, Math.min(availW / spanX, availH / spanZ) * 0.88));

      const centerX = (bounds.minX + bounds.maxX) / 2;
      const centerZ = (bounds.minZ + bounds.maxZ) / 2;
      const sidebarShiftWorld =
        hasDesktopPanel || hasTabletPanel ? (leftPad - rightPad) / (2 * zoom) : 0;
      const bottomShiftWorld = vw < 768 ? (bottomPad - topPad) / (2 * zoom) : 0;

      return {
        x: centerX - sidebarShiftWorld,
        z: centerZ + bottomShiftWorld,
        zoom,
      };
    },
    [sidebarCollapsed]
  );

  const loadDefaultMap = useCallback(async (showToast = false) => {
    try {
      setLoadError(null);
      const res = await fetch(DEFAULT_MAP_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: MapData = await res.json();
      setMapData(json);
      const graph = buildRoadGraph(json);
      setCamera(computeBoundsCamera(graph.bounds));
      if (showToast) {
        setImportMessage({ type: 'success', text: '已恢復預設地圖資料' });
        setTimeout(() => setImportMessage(null), 2500);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : '無法載入地圖資料');
    }
  }, [computeBoundsCamera]);

  useEffect(() => {
    loadDefaultMap(false);
  }, [loadDefaultMap]);

  const roadGraph = useMemo(() => {
    if (!mapData) return null;
    return buildRoadGraph(mapData);
  }, [mapData]);

  const signLookup = useMemo(() => {
    if (!roadGraph) return null;
    return createRouteSignLookup(roadGraph);
  }, [roadGraph]);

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
      avoidClosedRoads
    );
  }, [avoidClosedRoads, destination, mapData, origin, preference, roadGraph, vehicles]);

  const simTrack = useMemo(() => {
    if (!route || route.segments.length === 0) return null;
    return buildSimulationTrack(route, vehicles);
  }, [route, vehicles]);

  const simFrame = useMemo(() => {
    if (!isSimulating || !simTrack) return null;
    return evaluateSimulationAt(simTrack, simTimeSec);
  }, [isSimulating, simTimeSec, simTrack]);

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
    const key = `${route.origin.x},${route.origin.z}->${route.destination.x},${route.destination.z}:${route.preference}:${vehicleKey}:${avoidClosedRoads}`;
    if (key !== prevRouteKeyRef.current) {
      prevRouteKeyRef.current = key;
      animateCameraTo(computeBoundsCamera(route.bounds), 480);
    }
  }, [animateCameraTo, avoidClosedRoads, computeBoundsCamera, route, vehicles]);

  const getFollowCameraForPoint = useCallback(
    (pt: Point2D, targetZoom: number, rotRad = mapRotationRef.current): CameraState => {
      const vw = window.innerWidth;
      const shiftPx = vw >= 1024 ? (sidebarCollapsed ? 0 : 198) : vw >= 768 ? 170 : 0;
      const worldShiftX = (shiftPx * Math.cos(rotRad)) / targetZoom;
      const worldShiftZ = (-shiftPx * Math.sin(rotRad)) / targetZoom;
      return {
        x: pt.x - worldShiftX,
        z: pt.z - worldShiftZ,
        zoom: targetZoom,
      };
    },
    [sidebarCollapsed]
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

    // If playing, the simulation loop handles smooth rotation updates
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
      const shiftPx = vw >= 1024 ? (sidebarCollapsed ? 0 : 198) : vw >= 768 ? 170 : 0;
      const sidebarShiftWorld = shiftPx / z;
      const mobileBottomShiftWorld = vw < 768 ? 90 / z : 0;
      animateCameraTo({
        x: pt.x - sidebarShiftWorld,
        z: pt.z + mobileBottomShiftWorld,
        zoom: z,
      });
    },
    [animateCameraTo, isSimulating, sidebarCollapsed]
  );

  const handleSelectBuilding = useCallback(
    (b: MapBuilding, shouldFly = true) => {
      setSelectedBuilding(b);
      setSelectedCoord(null);
      setHighlightedRoadName(null);
      setMobileSheetState('half');
      if (shouldFly) {
        const targetZoom = b.shape === 'rect' && b.width && b.width > 120 ? 0.9 : 1.55;
        focusPoint({ x: b.x, z: b.z }, Math.max(camera.zoom, targetZoom));
      }
    },
    [camera.zoom, focusPoint]
  );

  const handleSelectRoad = useCallback(
    (roadName: string, center: Point2D) => {
      setSelectedBuilding(null);
      setSelectedCoord(null);
      setHighlightedRoadName(roadName);
      focusPoint(center, 1.05);
    },
    [focusPoint]
  );

  const handleSelectCoordFromSearch = useCallback(
    (pt: Point2D) => {
      setSelectedBuilding(null);
      setHighlightedRoadName(null);
      setSelectedCoord(pt);
      setMobileSheetState('half');
      focusPoint(pt, Math.max(camera.zoom, 1.45));
    },
    [camera.zoom, focusPoint]
  );

  const handleMapClickEmpty = useCallback(
    (pt: Point2D) => {
      if (!mapData) return;
      const dName = findDistrictForPoint(pt, mapData.districts) ?? undefined;
      if (pickMode === 'origin') {
        setOrigin({
          kind: 'coord',
          label: '地圖起點',
          x: pt.x,
          z: pt.z,
          districtName: dName,
        });
        setPickMode(null);
        return;
      }
      if (pickMode === 'destination') {
        setDestination({
          kind: 'coord',
          label: '地圖終點',
          x: pt.x,
          z: pt.z,
          districtName: dName,
        });
        setPickMode(null);
        return;
      }

      if (mode === 'directions') {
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
      setHighlightedRoadName(null);
      setSelectedCoord(pt);
      setMobileSheetState('half');
    },
    [destination, mapData, mode, origin, pickMode]
  );

  const handleImportJson = useCallback(
    (newData: MapData) => {
      setMapData(newData);
      setSelectedBuilding(null);
      setSelectedCoord(null);
      setHighlightedRoadName(null);
      setOrigin(null);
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
    setDestination(null);
    setPickMode(null);
  }, []);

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
    isSimulating || Boolean(selectedBuilding) || Boolean(selectedCoord) || mode === 'directions';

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
        pickMode={pickMode}
        onSelectBuilding={(b) => {
          if (pickMode === 'origin') {
            setOrigin({
              kind: 'building',
              label: b.name,
              x: b.x,
              z: b.z,
              buildingId: b.id,
              building: b,
              districtName: findDistrictForPoint(b, mapData.districts) ?? undefined,
            });
            setPickMode(null);
          } else if (pickMode === 'destination') {
            setDestination({
              kind: 'building',
              label: b.name,
              x: b.x,
              z: b.z,
              buildingId: b.id,
              building: b,
              districtName: findDistrictForPoint(b, mapData.districts) ?? undefined,
            });
            setPickMode(null);
          } else {
            setMode('search');
            handleSelectBuilding(b, false);
          }
        }}
        onMapClickEmpty={handleMapClickEmpty}
        onCursorMove={setCursorCoord}
      />

      <SearchSidebar
        mapData={mapData}
        mode={mode}
        onModeChange={(nextMode) => {
          setMode(nextMode);
          if (nextMode === 'directions') {
            setMobileSheetState('half');
          }
          if (nextMode === 'directions' && !destination && (selectedBuilding || selectedCoord)) {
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
        onSelectBuilding={(b, fly = true) => handleSelectBuilding(b, fly)}
        onSelectRoad={handleSelectRoad}
        onSelectCoord={handleSelectCoordFromSearch}
        onClearSelection={() => {
          setSelectedBuilding(null);
          setSelectedCoord(null);
          setHighlightedRoadName(null);
          setMobileSheetState('collapsed');
        }}
        origin={origin}
        destination={destination}
        onOriginChange={setOrigin}
        onDestinationChange={setDestination}
        onSwapLocations={() => {
          const prevO = origin;
          const prevD = destination;
          setOrigin(prevD);
          setDestination(prevO);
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
        isSimulating={isSimulating}
        activeStepIndex={simFrame ? simFrame.currentStepIndex : null}
        onStartSimulation={handleStartSimulation}
        onStopSimulation={handleStopSimulation}
        isCollapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileSheetState={mobileSheetState}
        onMobileSheetStateChange={setMobileSheetState}
        cameraCenter={{ x: camera.x, z: camera.z }}
      />

      {isSimulating && route && simFrame && simTrack && (
        <SimulationHud
          route={route}
          frame={simFrame}
          roadSign={activeRoadSign}
          isPlaying={simPlaying}
          speedMultiplier={simSpeed}
          followCamera={simFollowCamera}
          sidebarCollapsed={sidebarCollapsed}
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
                getFollowCameraForPoint(simFrame.position, Math.max(cameraRef.current.zoom, 0.95)),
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

      {/* Desktop Bottom-Left Live Cursor MC Coordinate Display */}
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
    </main>
  );
}
