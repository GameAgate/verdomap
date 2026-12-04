import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  ArrowLeftRight,
  ArrowUpDown,
  Ban,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crosshair,
  Fuel,
  MapPin,
  Navigation,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  RotateCcw,
  Route as RouteIcon,
  Search,
  Sparkles,
  Square,
  Store,
  Terminal,
  Wind,
  X,
} from 'lucide-react';
import { getBuildingStyle, getRoadStyle } from '../constants/mapStyles';
import {
  LocationTarget,
  MapBuilding,
  MapData,
  Point2D,
  RoutePreference,
  RouteResult,
  VehicleId,
} from '../types/map';
import { findDistrictForPoint, parseCoordinateInput } from '../utils/geometry';

export type MobileSheetState = 'collapsed' | 'half' | 'expanded';

interface SearchSidebarProps {
  mapData: MapData;
  mode: 'search' | 'directions';
  onModeChange: (mode: 'search' | 'directions') => void;
  selectedBuilding: MapBuilding | null;
  selectedCoord: Point2D | null;
  onSelectBuilding: (b: MapBuilding, shouldFly?: boolean) => void;
  onSelectRoad: (roadName: string, center: Point2D) => void;
  onSelectCoord: (pt: Point2D) => void;
  onClearSelection: () => void;
  origin: LocationTarget | null;
  destination: LocationTarget | null;
  onOriginChange: (loc: LocationTarget | null) => void;
  onDestinationChange: (loc: LocationTarget | null) => void;
  onSwapLocations: () => void;
  preference: RoutePreference;
  onPreferenceChange: (pref: RoutePreference) => void;
  vehicles: VehicleId[];
  onVehiclesChange: (vehicles: VehicleId[]) => void;
  avoidClosedRoads: boolean;
  onAvoidClosedRoadsChange: (avoid: boolean) => void;
  route: RouteResult | null;
  pickMode: 'origin' | 'destination' | null;
  onStartPickMode: (target: 'origin' | 'destination' | null) => void;
  onFocusPoint: (pt: Point2D, zoom?: number) => void;
  onFitRoute: () => void;
  onClearRoute: () => void;
  isSimulating: boolean;
  activeStepIndex: number | null;
  onStartSimulation: () => void;
  onStopSimulation: () => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  mobileSheetState: MobileSheetState;
  onMobileSheetStateChange: (state: MobileSheetState) => void;
  cameraCenter?: Point2D;
}

type QuickCategoryId = 'gas_station' | 'system_shop' | 'exchange';

const QUICK_CATEGORIES: {
  id: QuickCategoryId;
  label: string;
  color: string;
  activeClass: string;
}[] = [
  {
    id: 'gas_station',
    label: '加油站',
    color: '#EA580C',
    activeClass: 'bg-orange-600 border-orange-600 text-white shadow-sm',
  },
  {
    id: 'system_shop',
    label: '系統商店',
    color: '#059669',
    activeClass: 'bg-emerald-600 border-emerald-600 text-white shadow-sm',
  },
  {
    id: 'exchange',
    label: '交易所',
    color: '#4F46E5',
    activeClass: 'bg-indigo-600 border-indigo-600 text-white shadow-sm',
  },
];

interface SearchOption {
  id: string;
  kind: 'building' | 'road' | 'coord';
  title: string;
  subtitle: string;
  x: number;
  z: number;
  building?: MapBuilding;
  roadName?: string;
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `預估約 ${seconds} 秒`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem > 0 ? `預估約 ${mins} 分 ${rem} 秒` : `預估約 ${mins} 分鐘`;
}

export const SearchSidebar: React.FC<SearchSidebarProps> = ({
  mapData,
  mode,
  onModeChange,
  selectedBuilding,
  selectedCoord,
  onSelectBuilding,
  onSelectRoad,
  onSelectCoord,
  onClearSelection,
  origin,
  destination,
  onOriginChange,
  onDestinationChange,
  onSwapLocations,
  preference,
  onPreferenceChange,
  vehicles,
  onVehiclesChange,
  avoidClosedRoads,
  onAvoidClosedRoadsChange,
  route,
  pickMode,
  onStartPickMode,
  onFocusPoint,
  onFitRoute,
  onClearRoute,
  isSimulating,
  activeStepIndex,
  onStartSimulation,
  onStopSimulation,
  isCollapsed,
  onToggleCollapse,
  mobileSheetState,
  onMobileSheetStateChange,
  cameraCenter,
}) => {
  const isFlyMode = vehicles.includes('shiwa_fly');

  const handleToggleVehicle = (id: VehicleId) => {
    if (id === 'shiwa_fly') {
      onVehiclesChange(isFlyMode ? ['pedestrian'] : ['shiwa_fly']);
      return;
    }
    if (isFlyMode) {
      onVehiclesChange(id === 'pedestrian' ? ['pedestrian'] : ['pedestrian', id]);
      return;
    }
    if (id === 'pedestrian') return;
    if (vehicles.includes(id)) {
      onVehiclesChange(vehicles.filter((v) => v !== id));
    } else {
      onVehiclesChange([...vehicles, id]);
    }
  };

  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [activeQuickCategory, setActiveQuickCategory] = useState<QuickCategoryId | null>(null);
  const [copiedType, setCopiedType] = useState<'coord' | 'tp' | null>(null);

  // Direction field text inputs
  const [originInput, setOriginInput] = useState(origin?.label ?? '');
  const [destInput, setDestInput] = useState(destination?.label ?? '');
  const [activeDirField, setActiveDirField] = useState<'origin' | 'destination' | null>(null);
  const activeStepRef = useRef<HTMLButtonElement | null>(null);

  // Mobile Bottom Sheet touch drag state
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    dragging: boolean;
    startY: number;
    startHeight: number;
    lastY: number;
    lastTime: number;
    moved: boolean;
  }>({
    dragging: false,
    startY: 0,
    startHeight: 0,
    lastY: 0,
    lastTime: 0,
    moved: false,
  });
  const [dragHeightPx, setDragHeightPx] = useState<number | null>(null);

  useEffect(() => {
    setOriginInput(origin?.label ?? '');
  }, [origin]);

  useEffect(() => {
    setDestInput(destination?.label ?? '');
  }, [destination]);

  useEffect(() => {
    if (isSimulating && activeStepRef.current) {
      activeStepRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [activeStepIndex, isSimulating]);

  const handleCopy = async (kind: 'coord' | 'tp', pt: Point2D) => {
    const x = Math.round(pt.x);
    const z = Math.round(pt.z);
    const text = kind === 'tp' ? `/tp @s ${x} ~ ${z}` : `${x}, ${z}`;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedType(kind);
      setTimeout(() => setCopiedType((cur) => (cur === kind ? null : cur)), 1800);
    } catch {
      // Ignore clipboard permission denial quietly
    }
  };

  // Precompute road midpoints grouped by road name
  const roadIndex = useMemo(() => {
    const nodeMap = new Map(mapData.nodes.map((n) => [n.id, n]));
    const byName = new Map<
      string,
      { name: string; roadClass: string; sumX: number; sumZ: number; count: number }
    >();

    for (const e of mapData.edges) {
      if (!e.name || e.name === '一般道路') continue;
      const a = nodeMap.get(e.fromNodeId);
      const b = nodeMap.get(e.toNodeId);
      if (!a || !b) continue;
      const mx = (a.x + b.x) / 2;
      const mz = (a.z + b.z) / 2;
      const cur = byName.get(e.name);
      if (cur) {
        cur.sumX += mx;
        cur.sumZ += mz;
        cur.count += 1;
      } else {
        byName.set(e.name, { name: e.name, roadClass: e.roadClass, sumX: mx, sumZ: mz, count: 1 });
      }
    }

    return Array.from(byName.values()).map((r) => ({
      name: r.name,
      roadClass: r.roadClass,
      x: Math.round(r.sumX / r.count),
      z: Math.round(r.sumZ / r.count),
    }));
  }, [mapData.edges, mapData.nodes]);

  const searchResults = useMemo<SearchOption[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const results: SearchOption[] = [];

    const parsedCoord = parseCoordinateInput(query);
    if (parsedCoord) {
      const district = findDistrictForPoint(parsedCoord, mapData.districts) ?? '地圖座標';
      results.push({
        id: `coord_${parsedCoord.x}_${parsedCoord.z}`,
        kind: 'coord',
        title: `MC 座標 (${parsedCoord.x}, ${parsedCoord.z})`,
        subtitle: `${district} · 移動至此座標`,
        x: parsedCoord.x,
        z: parsedCoord.z,
      });
    }

    const bMatches = mapData.buildings.filter((b) => {
      const style = getBuildingStyle(b.type);
      return (
        b.name.toLowerCase().includes(q) ||
        style.label.toLowerCase().includes(q) ||
        (b.notes && b.notes.toLowerCase().includes(q))
      );
    });
    for (const b of bMatches.slice(0, 12)) {
      const style = getBuildingStyle(b.type);
      results.push({
        id: b.id,
        kind: 'building',
        title: b.name,
        subtitle: style.label,
        x: b.x,
        z: b.z,
        building: b,
      });
    }

    const rMatches = roadIndex.filter((r) => r.name.toLowerCase().includes(q));
    for (const r of rMatches.slice(0, 8)) {
      const rs = getRoadStyle(r.roadClass);
      results.push({
        id: `road_${r.name}`,
        kind: 'road',
        title: r.name,
        subtitle: `${rs.label} · 道路`,
        x: r.x,
        z: r.z,
        roadName: r.name,
      });
    }

    return results;
  }, [mapData.buildings, mapData.districts, query, roadIndex]);

  const quickCategoryResults = useMemo(() => {
    if (!activeQuickCategory) return [];
    const matched = mapData.buildings.filter((b) => {
      if (activeQuickCategory === 'gas_station') return b.type === 'gas_station';
      if (activeQuickCategory === 'system_shop') return b.type === 'system_shop';
      return b.type === 'exchange' || b.name.includes('交易所');
    });
    if (!cameraCenter) return matched;
    return matched
      .slice()
      .sort(
        (a, b) =>
          Math.hypot(a.x - cameraCenter.x, a.z - cameraCenter.z) -
          Math.hypot(b.x - cameraCenter.x, b.z - cameraCenter.z)
      );
  }, [activeQuickCategory, cameraCenter, mapData.buildings]);

  const getLocationSuggestions = (inputText: string): LocationTarget[] => {
    const q = inputText.trim().toLowerCase();
    const list: LocationTarget[] = [];

    const parsedCoord = parseCoordinateInput(inputText);
    if (parsedCoord) {
      list.push({
        kind: 'coord',
        label: `座標 (${parsedCoord.x}, ${parsedCoord.z})`,
        x: parsedCoord.x,
        z: parsedCoord.z,
        districtName: findDistrictForPoint(parsedCoord, mapData.districts) ?? undefined,
      });
    }

    const sorted = [...mapData.buildings].sort((a, b) => {
      const pa = getBuildingStyle(a.type).priority;
      const pb = getBuildingStyle(b.type).priority;
      return pb - pa;
    });

    for (const b of sorted) {
      const style = getBuildingStyle(b.type);
      if (
        !q ||
        b.name.toLowerCase().includes(q) ||
        style.label.toLowerCase().includes(q)
      ) {
        list.push({
          kind: 'building',
          label: b.name,
          x: b.x,
          z: b.z,
          buildingId: b.id,
          building: b,
          districtName: findDistrictForPoint({ x: b.x, z: b.z }, mapData.districts) ?? undefined,
        });
      }
      if (list.length >= 16) break;
    }

    return list;
  };

  const activePoint: Point2D | null = selectedBuilding
    ? { x: selectedBuilding.x, z: selectedBuilding.z }
    : selectedCoord;

  const resolvedDistrict = useMemo(() => {
    if (!activePoint) return null;
    const found = findDistrictForPoint(activePoint, mapData.districts);
    if (found) return found;
    if (mapData.districts && mapData.districts.length > 0) return '未劃分行政區';
    return mapData.metadata.mapName || '預設區域';
  }, [activePoint, mapData.districts, mapData.metadata.mapName]);

  const toLocationTargetFromSelection = (): LocationTarget | null => {
    if (selectedBuilding) {
      return {
        kind: 'building',
        label: selectedBuilding.name,
        x: selectedBuilding.x,
        z: selectedBuilding.z,
        buildingId: selectedBuilding.id,
        building: selectedBuilding,
        districtName: resolvedDistrict ?? undefined,
      };
    }
    if (selectedCoord) {
      return {
        kind: 'coord',
        label: '地圖選取位置',
        x: selectedCoord.x,
        z: selectedCoord.z,
        districtName: resolvedDistrict ?? undefined,
      };
    }
    return null;
  };

  const handleSelectSearchOption = (item: SearchOption) => {
    if (item.kind === 'building' && item.building) {
      onSelectBuilding(item.building, true);
    } else if (item.kind === 'road' && item.roadName) {
      onSelectRoad(item.roadName, { x: item.x, z: item.z });
    } else if (item.kind === 'coord') {
      onSelectCoord({ x: item.x, z: item.z });
    }
    setSearchFocused(false);
  };

  const handleSheetTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const currentHeight = sheetRef.current?.getBoundingClientRect().height ?? 320;
    dragStateRef.current = {
      dragging: true,
      startY: e.touches[0].clientY,
      startHeight: currentHeight,
      lastY: e.touches[0].clientY,
      lastTime: performance.now(),
      moved: false,
    };
  };

  const handleSheetTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.dragging || e.touches.length !== 1) return;
    const y = e.touches[0].clientY;
    const deltaY = y - st.startY;
    if (Math.abs(deltaY) > 6) {
      st.moved = true;
    }
    st.lastY = y;
    st.lastTime = performance.now();
    const minH = 128;
    const maxH = Math.round(window.innerHeight * 0.88);
    const nextH = Math.max(minH, Math.min(maxH, st.startHeight - deltaY));
    setDragHeightPx(nextH);
  };

  const handleSheetTouchEnd = () => {
    const st = dragStateRef.current;
    if (!st.dragging) return;
    st.dragging = false;

    if (!st.moved) {
      // Tap on handle cycles states cleanly
      setDragHeightPx(null);
      onMobileSheetStateChange(
        mobileSheetState === 'collapsed'
          ? 'half'
          : mobileSheetState === 'half'
          ? 'expanded'
          : 'collapsed'
      );
      return;
    }

    const vh = window.innerHeight;
    const collapsedH = 144;
    const halfH = Math.round(vh * 0.48);
    const expandedH = Math.round(vh * 0.85);
    const finalH = dragHeightPx ?? st.startHeight;
    const deltaFromStart = finalH - st.startHeight;

    let nextState: MobileSheetState = mobileSheetState;
    if (Math.abs(deltaFromStart) > 42) {
      if (deltaFromStart > 0) {
        // Swiped up
        nextState = finalH > (halfH + expandedH) * 0.48 ? 'expanded' : mobileSheetState === 'collapsed' ? 'half' : 'expanded';
      } else {
        // Swiped down
        nextState = finalH < (collapsedH + halfH) * 0.52 ? 'collapsed' : mobileSheetState === 'expanded' ? 'half' : 'collapsed';
      }
    } else {
      const dists: { s: MobileSheetState; d: number }[] = [
        { s: 'collapsed', d: Math.abs(finalH - collapsedH) },
        { s: 'half', d: Math.abs(finalH - halfH) },
        { s: 'expanded', d: Math.abs(finalH - expandedH) },
      ];
      dists.sort((a, b) => a.d - b.d);
      nextState = dists[0].s;
    }

    setDragHeightPx(null);
    onMobileSheetStateChange(nextState);
  };

  const renderSearchBar = (capsule: boolean) => (
    <div
      className={`flex items-center gap-2 px-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg ${
        capsule
          ? 'h-11 min-h-[44px] rounded-full'
          : 'h-12 min-h-[48px] md:min-h-[44px] rounded-xl lg:bg-slate-50 lg:dark:bg-slate-800/80 lg:shadow-sm'
      }`}
    >
      <Search className="w-4 h-4 text-slate-400 shrink-0" />
      <input
        type="text"
        value={query}
        onFocus={() => setSearchFocused(true)}
        onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
        onChange={(e) => {
          setQuery(e.target.value);
          if (activeQuickCategory) setActiveQuickCategory(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && searchResults.length > 0) {
            handleSelectSearchOption(searchResults[0]);
          }
        }}
        placeholder={capsule ? '搜尋建築、道路或座標' : '搜尋建築、道路或 MC 座標 (如 120, -450)'}
        className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
      />
      {query && (
        <button
          type="button"
          onClick={() => setQuery('')}
          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          title="清除搜尋"
        >
          <X className="w-4 h-4" />
        </button>
      )}
      <div className="h-5 w-px bg-slate-200 dark:bg-slate-700" />
      <button
        type="button"
        onClick={() => {
          onModeChange('directions');
          onMobileSheetStateChange('half');
        }}
        className={`flex items-center gap-1.5 px-3 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          capsule ? 'min-h-[34px] rounded-full' : 'min-h-[36px] md:min-h-[38px] rounded-lg'
        }`}
        title="開啟路線規劃"
      >
        <Navigation className="w-3.5 h-3.5" />
        <span>導航</span>
      </button>
    </div>
  );

  const renderAutocompleteDropdown = (extraClass = '') => {
    if (!searchFocused || query.trim() === '') return null;
    return (
      <div
        className={`rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden max-h-72 overflow-y-auto custom-scrollbar ${extraClass}`}
      >
        {searchResults.length === 0 ? (
          <div className="px-4 py-5 text-center text-sm text-slate-500 dark:text-slate-400">
            找不到符合「{query}」的地點或道路
          </div>
        ) : (
          searchResults.map((item) => (
            <button
              key={item.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                handleSelectSearchOption(item);
              }}
              className="w-full min-h-[48px] flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 border-b last:border-b-0 border-slate-100 dark:border-slate-800/80 transition-colors cursor-pointer"
            >
              <span className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 text-slate-600 dark:text-slate-300">
                {item.kind === 'road' ? (
                  <RouteIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                ) : item.kind === 'coord' ? (
                  <Crosshair className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                ) : (
                  <MapPin
                    className="w-4 h-4"
                    style={{
                      color: item.building ? getBuildingStyle(item.building.type).color : undefined,
                    }}
                  />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                  {item.title}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {item.subtitle}
                </div>
              </div>
            </button>
          ))
        )}
      </div>
    );
  };

  const renderQuickCategoryChips = (compact = false) => (
    <div
      className={`flex items-center gap-1.5 ${
        compact ? 'overflow-x-auto no-scrollbar py-0.5' : 'flex-wrap'
      }`}
    >
      {QUICK_CATEGORIES.map((cat) => {
        const isActive = activeQuickCategory === cat.id;
        return (
          <button
            key={cat.id}
            type="button"
            onClick={() => {
              setQuery('');
              setSearchFocused(false);
              setActiveQuickCategory((cur) => (cur === cat.id ? null : cat.id));
            }}
            className={`inline-flex items-center gap-1.5 px-3 rounded-full border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              compact ? 'min-h-[36px] shadow-md' : 'min-h-[36px] lg:min-h-[32px]'
            } ${
              isActive
                ? cat.activeClass
                : 'bg-white/95 dark:bg-slate-900/95 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {cat.id === 'gas_station' ? (
              <Fuel className="w-3.5 h-3.5 shrink-0" style={{ color: isActive ? '#FFFFFF' : cat.color }} />
            ) : cat.id === 'system_shop' ? (
              <Store className="w-3.5 h-3.5 shrink-0" style={{ color: isActive ? '#FFFFFF' : cat.color }} />
            ) : (
              <ArrowLeftRight
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: isActive ? '#FFFFFF' : cat.color }}
              />
            )}
            <span>{cat.label}</span>
          </button>
        );
      })}
    </div>
  );

  const renderQuickCategoryDropdown = (extraClass = '') => {
    if (!activeQuickCategory || (searchFocused && query.trim() !== '')) return null;
    const activeMeta = QUICK_CATEGORIES.find((c) => c.id === activeQuickCategory);
    return (
      <div
        className={`rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden flex flex-col max-h-72 ${extraClass}`}
      >
        <div className="px-3.5 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-800/50 shrink-0">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            常用分類 · {activeMeta?.label} ({quickCategoryResults.length})
          </span>
          <button
            type="button"
            onClick={() => setActiveQuickCategory(null)}
            className="min-w-[30px] min-h-[30px] flex items-center justify-center rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 cursor-pointer"
            title="關閉分類清單"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-y-auto custom-scrollbar">
          {quickCategoryResults.length === 0 ? (
            <div className="px-4 py-5 text-center text-xs text-slate-500 dark:text-slate-400">
              目前地圖中尚無「{activeMeta?.label}」設施
            </div>
          ) : (
            quickCategoryResults.map((b) => {
              const dist = cameraCenter
                ? Math.round(Math.hypot(b.x - cameraCenter.x, b.z - cameraCenter.z))
                : null;
              const district = findDistrictForPoint(b, mapData.districts);
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    onSelectBuilding(b, true);
                    setActiveQuickCategory(null);
                  }}
                  className="w-full min-h-[48px] flex items-center gap-3 px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 border-b last:border-b-0 border-slate-100 dark:border-slate-800/80 transition-colors cursor-pointer"
                >
                  <span
                    className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 text-white"
                    style={{ backgroundColor: activeMeta?.color ?? '#3B82F6' }}
                  >
                    {activeQuickCategory === 'gas_station' ? (
                      <Fuel className="w-3.5 h-3.5" />
                    ) : activeQuickCategory === 'system_shop' ? (
                      <Store className="w-3.5 h-3.5" />
                    ) : (
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {b.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate font-mono-num">
                      {district ? `${district} · ` : ''}({Math.round(b.x)}, {Math.round(b.z)})
                    </div>
                  </div>
                  {dist !== null && (
                    <span className="text-[11px] font-mono-num text-slate-400 shrink-0">
                      {dist} 格
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    );
  };

  const renderLocationDetailBody = (sheetStage?: MobileSheetState) => {
    if (!selectedBuilding && !selectedCoord) return null;
    const isCollapsedMobile = sheetStage === 'collapsed';
    const x = activePoint ? Math.round(activePoint.x) : 0;
    const z = activePoint ? Math.round(activePoint.z) : 0;

    return (
      <div className={sheetStage ? 'px-4 pb-4 flex flex-col gap-3' : 'p-4'}>
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base md:text-lg font-semibold text-slate-900 dark:text-slate-50 leading-snug truncate">
              {selectedBuilding ? selectedBuilding.name : '地圖選取位置'}
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <span>{resolvedDistrict}</span>
              <span aria-hidden="true">·</span>
              <span>
                {selectedBuilding
                  ? getBuildingStyle(selectedBuilding.type).label
                  : '自訂地圖位置'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClearSelection}
            className="min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            title="關閉資訊卡片"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Half / Expanded / Desktop: Coordinates + Copy + Notes */}
        {!isCollapsedMobile && (
          <>
            {activePoint && (
              <div className="mt-1 md:mt-3 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/75 border border-slate-200/80 dark:border-slate-700/80 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">MC 座標 (X, Z)</span>
                  <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                    ({x}, {z})
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy('coord', activePoint)}
                    className="min-h-[44px] md:min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {copiedType === 'coord' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-400" />
                    )}
                    <span>{copiedType === 'coord' ? '已複製座標' : '複製座標'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopy('tp', activePoint)}
                    className="min-h-[44px] md:min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {copiedType === 'tp' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Terminal className="w-3.5 h-3.5 text-slate-400" />
                    )}
                    <span>{copiedType === 'tp' ? '已複製指令' : '複製 /tp'}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="md:mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {selectedBuilding?.notes ? selectedBuilding.notes : '此地點暫無額外備註說明。'}
            </div>
          </>
        )}

        {/* Primary Navigation Actions */}
        <div className={sheetStage ? 'flex items-center gap-2' : 'mt-4 flex items-center gap-2'}>
          <button
            type="button"
            onClick={() => {
              const loc = toLocationTargetFromSelection();
              if (loc) {
                onDestinationChange(loc);
                onModeChange('directions');
                onMobileSheetStateChange('half');
              }
            }}
            className="flex-1 min-h-[44px] flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <Navigation className="w-4 h-4" />
            <span>導航至此</span>
          </button>
          {!isCollapsedMobile && (
            <button
              type="button"
              onClick={() => {
                const loc = toLocationTargetFromSelection();
                if (loc) {
                  onOriginChange(loc);
                  onModeChange('directions');
                  onMobileSheetStateChange('half');
                }
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              設為起點
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderDirectionsBody = (sheetStage?: MobileSheetState) => {
    const isCollapsedMobile = sheetStage === 'collapsed';
    const isHalfMobile = sheetStage === 'half';

    if (isCollapsedMobile) {
      return (
        <div className="px-4 pb-4 flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {route
                ? `${route.origin.label} → ${route.destination.label}`
                : '路線規劃與導航'}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {route?.unreachable
                ? route.needsBoat
                  ? '請啟用「船隻」以對渡抵達'
                  : '無法抵達目的地，不予導航'
                : route
                ? `${formatDuration(route.estimatedSeconds)} · 共 ${route.steps.length} 步`
                : '上拉展開以設定起點與終點'}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {route && !route.unreachable && route.segments.length > 0 ? (
              <button
                type="button"
                onClick={onStartSimulation}
                className="min-h-[44px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>開始導航</span>
              </button>
            ) : route?.needsBoat ? (
              <button
                type="button"
                onClick={() => handleToggleVehicle('boat')}
                className="min-h-[44px] px-3.5 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Anchor className="w-3.5 h-3.5" />
                <span>啟用船隻</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onMobileSheetStateChange('half')}
                className="min-h-[44px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
              >
                設定路線
              </button>
            )}
            {(origin || destination || route) && (
              <button
                type="button"
                onClick={onClearRoute}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-rose-600 dark:text-rose-400"
                title="重製導航（清除路線）"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onStartPickMode(null);
                onModeChange('search');
              }}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500"
              title="返回搜尋"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
        {/* Header + Preference Tabs (Tablet/Desktop or Mobile Expanded/Half) */}
        <div className="px-4 pt-2 md:pt-3.5 pb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Navigation className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                路線規劃與導航
              </h2>
            </div>
            <div className="flex items-center gap-1">
              {(origin || destination || route) && (
                <button
                  type="button"
                  onClick={onClearRoute}
                  className="min-h-[44px] lg:min-h-[32px] px-2.5 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                  title="重製導航並清除路線"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>重製導航</span>
                </button>
              )}
              {sheetStage && (
                <button
                  type="button"
                  onClick={() =>
                    onMobileSheetStateChange(isHalfMobile ? 'expanded' : 'half')
                  }
                  className="min-h-[44px] px-2.5 rounded-lg text-xs font-medium text-blue-600 dark:text-blue-400 flex items-center gap-1"
                >
                  {isHalfMobile ? (
                    <>
                      <span>更多設定</span>
                      <ChevronUp className="w-4 h-4" />
                    </>
                  ) : (
                    <>
                      <span>半開</span>
                      <ChevronDown className="w-4 h-4" />
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onStartPickMode(null);
                  onModeChange('search');
                }}
                className="min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                title="返回搜尋"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Route Preference Tabs — larger padding on Tablet/Mobile */}
          <div
            className={`mt-2 grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 ${
              isFlyMode ? 'opacity-50 pointer-events-none' : ''
            }`}
          >
            {(
              [
                { id: 'fastest', label: '最快路徑' },
                { id: 'shortest', label: '最短距離' },
                { id: 'transit', label: '傳送優先' },
              ] as { id: RoutePreference; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onPreferenceChange(tab.id)}
                className={`min-h-[44px] lg:min-h-[34px] py-2 lg:py-1.5 px-2 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  preference === tab.id
                    ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Vehicle Selection & Avoidance — shown on Desktop/Tablet, and in Mobile Expanded */}
          {!isHalfMobile && (
            <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  載具選擇（複選）
                </span>
                <span>僅冰船可走高速公路</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'pedestrian', label: '行人', note: '必選・禁高速' },
                    { id: 'ice_boat', label: '冰船', note: '僅高速公路' },
                    { id: 'horse', label: '馬匹', note: '禁高速公路' },
                    { id: 'pig', label: '豬隻', note: '禁高速公路' },
                    {
                      id: 'boat',
                      label: '船隻',
                      note: '對渡：費雪↔天童、斯和↔青野',
                      span2: true,
                    },
                  ] as { id: VehicleId; label: string; note: string; span2?: boolean }[]
                ).map((v) => {
                  const checked = vehicles.includes(v.id);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => handleToggleVehicle(v.id)}
                      className={`${
                        v.span2 ? 'col-span-2' : ''
                      } min-h-[44px] lg:min-h-[34px] flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
                        checked
                          ? v.id === 'ice_boat'
                            ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200'
                            : v.id === 'boat'
                            ? 'border-cyan-500 bg-cyan-50 dark:bg-cyan-950/50 text-cyan-800 dark:text-cyan-200'
                            : 'border-blue-500/80 bg-blue-50/70 dark:bg-blue-950/35 text-slate-900 dark:text-slate-100'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-1.5">
                        <span
                          className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 ${
                            checked
                              ? v.id === 'boat'
                                ? 'bg-cyan-600 border-cyan-600 text-white'
                                : 'bg-blue-600 border-blue-600 text-white'
                              : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                          }`}
                        >
                          {checked && <Check className="w-2.5 h-2.5" />}
                        </span>
                        <span className="font-medium truncate">{v.label}</span>
                      </div>
                      <span className="text-[10px] text-slate-400 dark:text-slate-400 shrink-0">
                        {v.note}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => handleToggleVehicle('shiwa_fly')}
                className={`mt-1.5 w-full min-h-[44px] lg:min-h-[34px] flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                  isFlyMode
                    ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-200'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-3.5 h-3.5 rounded-full flex items-center justify-center border shrink-0 ${
                      isFlyMode
                        ? 'bg-sky-500 border-sky-500 text-white'
                        : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                    }`}
                  >
                    {isFlyMode && <Wind className="w-2.5 h-2.5" />}
                  </span>
                  <span className="font-medium">斯和人能飛</span>
                </div>
                <span className="text-[10px] text-slate-400 dark:text-slate-400">
                  單選・忽略道路直飛
                </span>
              </button>

              <button
                type="button"
                onClick={() => onAvoidClosedRoadsChange(!avoidClosedRoads)}
                disabled={isFlyMode}
                className={`mt-1.5 w-full min-h-[44px] lg:min-h-[34px] flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                  isFlyMode ? 'opacity-50 pointer-events-none' : ''
                } ${
                  avoidClosedRoads
                    ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/45 text-rose-800 dark:text-rose-200'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 ${
                      avoidClosedRoads
                        ? 'bg-rose-600 border-rose-600 text-white'
                        : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                    }`}
                  >
                    {avoidClosedRoads && <Check className="w-2.5 h-2.5" />}
                  </span>
                  <Ban className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  <span className="font-medium">不走封閉路段</span>
                </div>
                <span className="text-[10px] text-slate-400 dark:text-slate-400">
                  強制繞開施工封閉道路
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Scrollable Body (Origin/Dest + Summary + Steps) */}
        <div className="flex-1 overflow-y-auto custom-scrollbar">
          {/* Origin / Destination Pickers */}
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <div className="flex-1 flex flex-col gap-2 min-w-0">
                {/* Origin Box */}
                <div className="relative">
                  <div
                    className={`flex items-center gap-2 min-h-[44px] lg:h-10 px-2.5 rounded-lg border transition-colors ${
                      pickMode === 'origin'
                        ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70'
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                    <input
                      type="text"
                      value={originInput}
                      onFocus={() => setActiveDirField('origin')}
                      onBlur={() => setTimeout(() => setActiveDirField(null), 180)}
                      onChange={(e) => setOriginInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const sug = getLocationSuggestions(originInput);
                          if (sug.length > 0) {
                            onOriginChange(sug[0]);
                            setActiveDirField(null);
                          }
                        }
                      }}
                      placeholder="起點建築或座標 (如 120, -450)"
                      className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onStartPickMode(pickMode === 'origin' ? null : 'origin')
                      }
                      title="直接點擊地圖設定起點"
                      className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                        pickMode === 'origin'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-blue-600 dark:hover:text-blue-400'
                      }`}
                    >
                      <Crosshair className="w-4 h-4" />
                    </button>
                  </div>

                  {activeDirField === 'origin' && (
                    <div className="absolute left-0 right-0 top-12 z-30 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl max-h-52 overflow-y-auto custom-scrollbar">
                      {getLocationSuggestions(originInput).map((loc, idx) => (
                        <button
                          key={`${loc.label}_${idx}`}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            onOriginChange(loc);
                            setActiveDirField(null);
                          }}
                          className="w-full min-h-[44px] px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-xs border-b last:border-b-0 border-slate-100 dark:border-slate-800 cursor-pointer"
                        >
                          <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                            {loc.building?.type === 'teleport_hub' ? '✦ ' : ''}
                            {loc.label}
                          </span>
                          <span className="text-slate-400 shrink-0">
                            {loc.building ? getBuildingStyle(loc.building.type).label : '座標'}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Destination Box */}
                <div className="relative">
                  <div
                    className={`flex items-center gap-2 min-h-[44px] lg:h-10 px-2.5 rounded-lg border transition-colors ${
                      pickMode === 'destination'
                        ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70'
                    }`}
                  >
                    <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    <input
                      type="text"
                      value={destInput}
                      onFocus={() => setActiveDirField('destination')}
                      onBlur={() => setTimeout(() => setActiveDirField(null), 180)}
                      onChange={(e) => setDestInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const sug = getLocationSuggestions(destInput);
                          if (sug.length > 0) {
                            onDestinationChange(sug[0]);
                            setActiveDirField(null);
                          }
                        }
                      }}
                      placeholder="終點建築或座標 (如 120, -450)"
                      className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onStartPickMode(pickMode === 'destination' ? null : 'destination')
                      }
                      title="直接點擊地圖設定終點"
                      className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                        pickMode === 'destination'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-blue-600 dark:hover:text-blue-400'
                      }`}
                    >
                      <Crosshair className="w-4 h-4" />
                    </button>
                  </div>

                  {activeDirField === 'destination' && (
                    <div className="absolute left-0 right-0 top-12 z-30 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl max-h-52 overflow-y-auto custom-scrollbar">
                      {getLocationSuggestions(destInput).map((loc, idx) => (
                        <button
                          key={`${loc.label}_${idx}`}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            onDestinationChange(loc);
                            setActiveDirField(null);
                          }}
                          className="w-full min-h-[44px] px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-xs border-b last:border-b-0 border-slate-100 dark:border-slate-800 cursor-pointer"
                        >
                          <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                            {loc.building?.type === 'teleport_hub' ? '✦ ' : ''}
                            {loc.label}
                          </span>
                          <span className="text-slate-400 shrink-0">
                            {loc.building ? getBuildingStyle(loc.building.type).label : '座標'}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Swap Origin / Dest Button */}
              <button
                type="button"
                onClick={onSwapLocations}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                title="起終點互換"
              >
                <ArrowUpDown className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Route Summary & Turn-by-Turn Steps */}
          {!origin || !destination ? (
            <div className="p-5 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              請輸入建築或 MC 座標，或點擊{' '}
              <Crosshair className="inline w-3.5 h-3.5 text-blue-600" /> 在地圖上點選起點與終點。
            </div>
          ) : !route ? (
            <div className="p-5 text-center text-sm text-slate-500">
              正在計算最佳路線...
            </div>
          ) : route.unreachable ? (
            <div className="p-4">
              <div
                className={`rounded-xl border p-4 ${
                  route.needsBoat
                    ? 'bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/70'
                    : 'bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/70'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {route.needsBoat ? (
                    <Anchor className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-sm font-semibold ${
                        route.needsBoat
                          ? 'text-amber-900 dark:text-amber-100'
                          : 'text-rose-900 dark:text-rose-100'
                      }`}
                    >
                      {route.needsBoat
                        ? '請啟用船隻'
                        : '無法抵達目的地，不予導航'}
                    </div>
                    <p
                      className={`mt-1 text-xs leading-relaxed ${
                        route.needsBoat
                          ? 'text-amber-800 dark:text-amber-200'
                          : 'text-rose-800 dark:text-rose-200'
                      }`}
                    >
                      {route.notice}
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {route.needsBoat && (
                    <button
                      type="button"
                      onClick={() => handleToggleVehicle('boat')}
                      className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs sm:text-sm font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Anchor className="w-4 h-4" />
                      <span>立即啟用船隻</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClearRoute}
                    className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>重製導航（清除路線）</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div>
              {/* Summary Banner */}
              <div className="px-4 py-3 bg-blue-50/70 dark:bg-blue-950/30 border-b border-blue-100 dark:border-blue-900/50">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="text-base font-bold text-blue-700 dark:text-blue-300">
                      {formatDuration(route.estimatedSeconds)}
                    </span>
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      ({Math.round(route.totalDistance)} 格)
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onFitRoute}
                      className="min-h-[36px] px-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      全覽路線
                    </button>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <button
                      type="button"
                      onClick={onClearRoute}
                      className="min-h-[36px] px-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                    >
                      清除路線
                    </button>
                  </div>
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <span>共 {route.steps.length} 個指引步驟</span>
                  {route.walkDistance > 0 && (
                    <>
                      <span>·</span>
                      <span>含步行接駁</span>
                    </>
                  )}
                  {route.usedTeleport && (
                    <>
                      <span>·</span>
                      <span className="text-purple-600 dark:text-purple-400 font-medium">
                        含傳送 {route.teleportCount} 次
                      </span>
                    </>
                  )}
                  {route.usedFerry && (
                    <>
                      <span>·</span>
                      <span className="text-cyan-700 dark:text-cyan-400 font-medium">
                        含港口對渡 {route.ferryCount} 次
                      </span>
                    </>
                  )}
                </div>

                {route.notice && (
                  <div className="mt-2 text-xs text-amber-700 dark:text-amber-300 leading-snug">
                    {route.notice}
                  </div>
                )}

                {route.segments.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {isSimulating ? (
                      <button
                        type="button"
                        onClick={onStopSimulation}
                        className="flex-1 min-h-[44px] flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-medium transition-colors cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>停止模擬導航</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onStartSimulation}
                        className="flex-1 min-h-[44px] flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-medium shadow-sm transition-colors cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>開始模擬導航</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onClearRoute}
                      className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                      title="重製導航並清除路線"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>清除路線</span>
                    </button>
                    {isHalfMobile && (
                      <button
                        type="button"
                        onClick={() => onMobileSheetStateChange('expanded')}
                        className="min-h-[44px] px-3 rounded-xl border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 text-xs font-medium shrink-0"
                      >
                        轉彎指引
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Turn-by-turn Steps — shown on Desktop/Tablet or Mobile Expanded */}
              {!isHalfMobile && (
                <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {route.steps.map((step, index) => {
                    const isActiveStep = isSimulating && activeStepIndex === index;
                    return (
                      <button
                        key={step.id}
                        ref={isActiveStep ? activeStepRef : undefined}
                        type="button"
                        onClick={() => onFocusPoint(step.focusPoint, 1.35)}
                        className={`w-full min-h-[52px] px-4 py-3 text-left transition-colors flex items-start gap-3 cursor-pointer ${
                          isActiveStep
                            ? 'bg-blue-50/90 dark:bg-blue-950/50'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <span
                          className={`mt-0.5 w-6 h-6 rounded-md flex items-center justify-center text-xs font-semibold shrink-0 ${
                            isActiveStep
                              ? 'bg-blue-600 text-white'
                              : step.kind === 'teleport'
                              ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/50 dark:text-purple-300'
                              : step.kind === 'ferry'
                              ? 'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/50 dark:text-cyan-300'
                              : step.kind === 'fly'
                              ? 'bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300'
                              : step.kind === 'walk'
                              ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                              : 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                          }`}
                        >
                          {step.kind === 'teleport' ? (
                            <Sparkles className="w-3.5 h-3.5" />
                          ) : step.kind === 'ferry' ? (
                            <Anchor className="w-3.5 h-3.5" />
                          ) : step.kind === 'fly' ? (
                            <Wind className="w-3.5 h-3.5" />
                          ) : (
                            index + 1
                          )}
                        </span>
                        <div className="flex-1 min-w-0">
                          <div
                            className={`text-xs sm:text-sm leading-snug ${
                              isActiveStep
                                ? 'font-semibold text-blue-900 dark:text-blue-100'
                                : 'text-slate-800 dark:text-slate-100'
                            }`}
                          >
                            {step.instruction}
                          </div>
                          <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                            <span>{step.turnLabel}</span>
                            <span>·</span>
                            <span>{step.directionLabel}</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const hasMobileSheet =
    !isSimulating && (Boolean(selectedBuilding) || Boolean(selectedCoord) || mode === 'directions');

  const mobileSheetHeightStyle: React.CSSProperties | undefined = dragHeightPx
    ? { height: `${dragHeightPx}px` }
    : mobileSheetState === 'collapsed'
    ? { height: '144px' }
    : mobileSheetState === 'half'
    ? { height: '48dvh' }
    : { height: '85dvh' };

  return (
    <>
      {/* ================= MOBILE (< 768px) ================= */}
      {!isSimulating && (
        <div className="md:hidden">
          {/* Top Capsule Search Bar + Quick Category Chips (leaves space on right for Layer + Settings + Compass buttons) */}
          {mode === 'search' && (
            <>
              <div className="fixed top-3 left-3 right-[108px] z-20">
                {renderSearchBar(true)}
                {renderAutocompleteDropdown('mt-2 fixed left-3 right-3 z-30')}
              </div>
              <div className="fixed top-[62px] left-3 right-[62px] z-20">
                {renderQuickCategoryChips(true)}
                {renderQuickCategoryDropdown('mt-2 fixed left-3 right-3 z-30')}
              </div>
            </>
          )}

          {/* 3-Stage Draggable Bottom Sheet */}
          {hasMobileSheet && (
            <div
              ref={sheetRef}
              style={mobileSheetHeightStyle}
              className={`fixed inset-x-0 bottom-0 z-30 rounded-t-2xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shadow-[0_-10px_30px_rgba(0,0,0,0.16)] flex flex-col overflow-hidden ${
                dragHeightPx !== null ? '' : 'transition-[height] duration-200 ease-out'
              }`}
            >
              {/* Drag Handle Bar */}
              <div
                onTouchStart={handleSheetTouchStart}
                onTouchMove={handleSheetTouchMove}
                onTouchEnd={handleSheetTouchEnd}
                onClick={() => {
                  // Fallback click for desktop devtools mouse testing
                  if (!dragStateRef.current.moved) {
                    onMobileSheetStateChange(
                      mobileSheetState === 'collapsed'
                        ? 'half'
                        : mobileSheetState === 'half'
                        ? 'expanded'
                        : 'collapsed'
                    );
                  }
                }}
                className="touch-none select-none py-3 px-4 flex items-center justify-center shrink-0 cursor-grab active:cursor-grabbing"
                aria-label="拖曳或點擊調整面板高度"
              >
                <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600" />
              </div>

              {mode === 'directions' ? (
                renderDirectionsBody(mobileSheetState)
              ) : (
                <div className="flex-1 overflow-y-auto custom-scrollbar">
                  {renderLocationDetailBody(mobileSheetState)}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================= TABLET (768px-1023px) & DESKTOP (>=1024px) ================= */}
      <div className="hidden md:block">
        {/* Desktop Sidebar Collapse / Expand Toggle Button */}
        <button
          type="button"
          onClick={onToggleCollapse}
          className={`hidden lg:flex fixed top-4 z-20 min-h-[44px] px-3 items-center gap-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-lg text-xs font-medium transition-all duration-300 cursor-pointer ${
            isCollapsed ? 'left-4' : 'left-[408px]'
          }`}
          title={isCollapsed ? '展開側邊欄' : '收合側邊欄'}
        >
          {isCollapsed ? (
            <>
              <PanelLeftOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>展開導航欄</span>
            </>
          ) : (
            <PanelLeftClose className="w-4 h-4" />
          )}
        </button>

        {/* Adaptive Panel: Tablet Translucent Floating Card (340px) vs Desktop Full-Height Fixed Sidebar (396px) */}
        <aside
          className={`fixed z-20 flex flex-col transition-transform duration-300
            md:top-4 md:left-4 md:w-[340px] md:max-h-[calc(100vh-2rem)]
            lg:top-0 lg:left-0 lg:bottom-0 lg:w-[396px] lg:max-h-screen lg:bg-white lg:dark:bg-slate-900 lg:border-r lg:border-slate-200 lg:dark:border-slate-800 lg:shadow-2xl
            ${isCollapsed ? 'lg:-translate-x-full lg:pointer-events-none' : 'lg:translate-x-0'}
          `}
        >
          {mode === 'search' ? (
            <div className="flex flex-col min-h-0 gap-2.5 lg:p-4 lg:gap-3 lg:h-full lg:overflow-y-auto custom-scrollbar">
              {/* Tablet translucent wrapper vs Desktop clean top */}
              <div className="relative md:rounded-2xl md:bg-white/88 md:dark:bg-slate-900/88 md:backdrop-blur-md md:border md:border-slate-200/90 md:dark:border-slate-700/80 md:shadow-xl md:p-2.5 lg:p-0 lg:bg-transparent lg:dark:bg-transparent lg:backdrop-blur-none lg:border-0 lg:shadow-none">
                {renderSearchBar(false)}
                <div className="mt-2">{renderQuickCategoryChips(false)}</div>
                {renderAutocompleteDropdown('mt-1.5')}
                {renderQuickCategoryDropdown('mt-2')}
              </div>

              {(selectedBuilding || selectedCoord) && (
                <div className="rounded-2xl md:bg-white/88 md:dark:bg-slate-900/88 md:backdrop-blur-md lg:bg-white lg:dark:bg-slate-900 lg:backdrop-blur-none border border-slate-200/90 dark:border-slate-800 shadow-lg overflow-hidden">
                  {renderLocationDetailBody()}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col flex-1 min-h-0 rounded-2xl md:bg-white/88 md:dark:bg-slate-900/88 md:backdrop-blur-md md:border md:border-slate-200/90 md:dark:border-slate-700/80 md:shadow-xl lg:rounded-none lg:border-0 lg:shadow-none lg:bg-white lg:dark:bg-slate-900 lg:backdrop-blur-none overflow-hidden">
              {renderDirectionsBody()}
            </div>
          )}
        </aside>
      </div>
    </>
  );
};
