import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapCanvas } from './components/MapCanvas';
import { MapControls } from './components/MapControls';
import { SearchSidebar } from './components/SearchSidebar';
import { createDefaultLayerVisibility } from './constants/mapStyles';
import {
  CameraState,
  LayerVisibility,
  LocationTarget,
  MapBuilding,
  MapData,
  Point2D,
  RoutePreference,
} from './types/map';
import { findDistrictForPoint } from './utils/geometry';
import { buildRoadGraph } from './utils/graph';
import { calculateRoute } from './utils/pathfinding';

const DEFAULT_MAP_URL = './assets/aistudio/______test______d157a823.json';

export default function App() {
  const [mapData, setMapData] = useState<MapData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [importMessage, setImportMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [isDark, setIsDark] = useState(false);
  const [layers, setLayers] = useState<LayerVisibility>(createDefaultLayerVisibility);

  const [camera, setCamera] = useState<CameraState>({ x: -2060, z: 2880, zoom: 0.75 });
  const animFrameRef = useRef<number | null>(null);

  const [mode, setMode] = useState<'search' | 'directions'>('search');
  const [selectedBuilding, setSelectedBuilding] = useState<MapBuilding | null>(null);
  const [selectedCoord, setSelectedCoord] = useState<Point2D | null>(null);
  const [highlightedRoadName, setHighlightedRoadName] = useState<string | null>(null);

  const [origin, setOrigin] = useState<LocationTarget | null>(null);
  const [destination, setDestination] = useState<LocationTarget | null>(null);
  const [preference, setPreference] = useState<RoutePreference>('fastest');
  const [pickMode, setPickMode] = useState<'origin' | 'destination' | null>(null);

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
      const start = { ...camera };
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
    [camera, stopAnimation]
  );

  const computeBoundsCamera = useCallback(
    (bounds: { minX: number; maxX: number; minZ: number; maxZ: number }): CameraState => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const leftPad = vw >= 640 ? 430 : 28;
      const rightPad = 72;
      const topPad = 72;
      const bottomPad = 72;

      const availW = Math.max(180, vw - leftPad - rightPad);
      const availH = Math.max(180, vh - topPad - bottomPad);

      const spanX = Math.max(40, bounds.maxX - bounds.minX);
      const spanZ = Math.max(40, bounds.maxZ - bounds.minZ);
      const zoom = Math.max(0.1, Math.min(3.0, Math.min(availW / spanX, availH / spanZ) * 0.88));

      const centerX = (bounds.minX + bounds.maxX) / 2;
      const centerZ = (bounds.minZ + bounds.maxZ) / 2;
      // Offset camera slightly left in world coords so visual center sits clear of left sidebar
      const sidebarShiftWorld = vw >= 640 ? (leftPad - rightPad) / (2 * zoom) : 0;

      return {
        x: centerX - sidebarShiftWorld,
        z: centerZ,
        zoom,
      };
    },
    []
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

  // Recalculate route whenever inputs change
  const route = useMemo(() => {
    if (!mapData || !roadGraph || !origin || !destination) return null;
    return calculateRoute(origin, destination, preference, roadGraph, mapData);
  }, [destination, mapData, origin, preference, roadGraph]);

  // Fit route automatically when a new route is produced
  const prevRouteKeyRef = useRef<string>('');
  useEffect(() => {
    if (!route) {
      prevRouteKeyRef.current = '';
      return;
    }
    const key = `${route.origin.x},${route.origin.z}->${route.destination.x},${route.destination.z}:${route.preference}`;
    if (key !== prevRouteKeyRef.current) {
      prevRouteKeyRef.current = key;
      animateCameraTo(computeBoundsCamera(route.bounds), 480);
    }
  }, [animateCameraTo, computeBoundsCamera, route]);

  const focusPoint = useCallback(
    (pt: Point2D, targetZoom?: number) => {
      const vw = window.innerWidth;
      const z = targetZoom ?? Math.max(camera.zoom, 1.35);
      const sidebarShiftWorld = vw >= 640 ? 190 / z : 0;
      animateCameraTo({
        x: pt.x - sidebarShiftWorld,
        z: pt.z,
        zoom: z,
      });
    },
    [animateCameraTo, camera.zoom]
  );

  const handleSelectBuilding = useCallback(
    (b: MapBuilding, shouldFly = true) => {
      setSelectedBuilding(b);
      setSelectedCoord(null);
      setHighlightedRoadName(null);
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

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-slate-100 dark:bg-slate-950">
      <MapCanvas
        mapData={mapData}
        camera={camera}
        onCameraChange={(cam) => {
          stopAnimation();
          setCamera(cam);
        }}
        layers={layers}
        isDark={isDark}
        selectedBuildingId={selectedBuilding?.id ?? null}
        highlightedRoadName={highlightedRoadName}
        customPin={selectedCoord ? { x: selectedCoord.x, z: selectedCoord.z } : null}
        route={route}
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
        onCursorMove={() => {}}
      />

      <SearchSidebar
        mapData={mapData}
        mode={mode}
        onModeChange={(nextMode) => {
          setMode(nextMode);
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
        onClearSelection={() => {
          setSelectedBuilding(null);
          setSelectedCoord(null);
          setHighlightedRoadName(null);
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
        route={route}
        pickMode={pickMode}
        onStartPickMode={setPickMode}
        onFocusPoint={focusPoint}
        onFitRoute={() => {
          if (route) animateCameraTo(computeBoundsCamera(route.bounds), 420);
        }}
        onClearRoute={() => {
          setOrigin(null);
          setDestination(null);
          setPickMode(null);
        }}
      />

      <MapControls
        mapData={mapData}
        layers={layers}
        onLayersChange={setLayers}
        isDark={isDark}
        onToggleDark={() => setIsDark((d) => !d)}
        onZoomIn={() =>
          animateCameraTo(
            { ...camera, zoom: Math.min(8, camera.zoom * 1.4) },
            220
          )
        }
        onZoomOut={() =>
          animateCameraTo(
            { ...camera, zoom: Math.max(0.08, camera.zoom / 1.4) },
            220
          )
        }
        onFitMap={() => animateCameraTo(computeBoundsCamera(roadGraph.bounds), 420)}
        onImportJson={handleImportJson}
        onImportError={(msg) => {
          setImportMessage({ type: 'error', text: msg });
          setTimeout(() => setImportMessage(null), 3200);
        }}
        onResetDefaultMap={() => loadDefaultMap(true)}
        importMessage={importMessage}
      />
    </main>
  );
}
