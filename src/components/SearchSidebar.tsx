import React, { useEffect, useMemo, useState } from 'react';
import {
  Anchor,
  ArrowUpDown,
  Ban,
  Check,
  ChevronDown,
  ChevronUp,
  Crosshair,
  MapPin,
  Navigation,
  Play,
  Route as RouteIcon,
  Search,
  Sparkles,
  Square,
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
import { findDistrictForPoint } from '../utils/geometry';

interface SearchSidebarProps {
  mapData: MapData;
  mode: 'search' | 'directions';
  onModeChange: (mode: 'search' | 'directions') => void;
  selectedBuilding: MapBuilding | null;
  selectedCoord: Point2D | null;
  onSelectBuilding: (b: MapBuilding, shouldFly?: boolean) => void;
  onSelectRoad: (roadName: string, center: Point2D) => void;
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
}

interface SearchOption {
  id: string;
  kind: 'building' | 'road';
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
}) => {
  const isFlyMode = vehicles.includes('shiwa_fly');

  const handleToggleVehicle = (id: VehicleId) => {
    if (id === 'shiwa_fly') {
      if (isFlyMode) {
        onVehiclesChange(['pedestrian']);
      } else {
        onVehiclesChange(['shiwa_fly']);
      }
      return;
    }
    if (isFlyMode) {
      onVehiclesChange(id === 'pedestrian' ? ['pedestrian'] : ['pedestrian', id]);
      return;
    }
    if (id === 'pedestrian') {
      // 行人必選
      return;
    }
    if (vehicles.includes(id)) {
      onVehiclesChange(vehicles.filter((v) => v !== id));
    } else {
      onVehiclesChange([...vehicles, id]);
    }
  };
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [mobileExpanded, setMobileExpanded] = useState(true);

  // Direction field text inputs
  const [originInput, setOriginInput] = useState(origin?.label ?? '');
  const [destInput, setDestInput] = useState(destination?.label ?? '');
  const [activeDirField, setActiveDirField] = useState<'origin' | 'destination' | null>(null);
  const activeStepRef = React.useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setOriginInput(origin?.label ?? '');
  }, [origin]);

  useEffect(() => {
    setDestInput(destination?.label ?? '');
  }, [destination]);

  useEffect(() => {
    if (isSimulating && window.innerWidth < 640) {
      setMobileExpanded(false);
    }
  }, [isSimulating]);

  useEffect(() => {
    if (isSimulating && activeStepRef.current) {
      activeStepRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [activeStepIndex, isSimulating]);

  // Precompute road midpoints grouped by road name
  const roadIndex = useMemo(() => {
    const nodeMap = new Map(mapData.nodes.map((n) => [n.id, n]));
    const byName = new Map<string, { name: string; roadClass: string; sumX: number; sumZ: number; count: number }>();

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

    // Buildings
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

    // Roads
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
  }, [mapData.buildings, query, roadIndex]);

  // Options for origin / destination picker dropdown
  const getLocationSuggestions = (inputText: string): LocationTarget[] => {
    const q = inputText.trim().toLowerCase();
    const list: LocationTarget[] = [];

    // Sort teleport hubs & city halls first when query is empty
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

  return (
    <aside className="pointer-events-none fixed inset-x-0 top-0 z-20 p-3 sm:p-4 sm:right-auto sm:w-[404px] flex flex-col gap-2.5 max-h-screen">
      {/* Top Search Card or Directions Card */}
      {mode === 'search' ? (
        <div className="pointer-events-auto relative">
          <div className="flex items-center gap-2 h-12 px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg">
            <Search className="w-4.5 h-4.5 text-slate-400 shrink-0" />
            <input
              type="text"
              value={query}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchResults.length > 0) {
                  const first = searchResults[0];
                  if (first.kind === 'building' && first.building) {
                    onSelectBuilding(first.building, true);
                  } else if (first.kind === 'road' && first.roadName) {
                    onSelectRoad(first.roadName, { x: first.x, z: first.z });
                  }
                  setSearchFocused(false);
                }
              }}
              placeholder="搜尋建築或道路名稱"
              className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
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
                setMobileExpanded(true);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="開啟路線規劃"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>導航</span>
            </button>
          </div>

          {/* Search Autocomplete Dropdown */}
          {searchFocused && query.trim() !== '' && (
            <div className="mt-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden max-h-72 overflow-y-auto custom-scrollbar">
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
                      if (item.kind === 'building' && item.building) {
                        onSelectBuilding(item.building, true);
                      } else if (item.kind === 'road' && item.roadName) {
                        onSelectRoad(item.roadName, { x: item.x, z: item.z });
                      }
                      setSearchFocused(false);
                    }}
                    className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 border-b last:border-b-0 border-slate-100 dark:border-slate-800/80 transition-colors cursor-pointer"
                  >
                    <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 text-slate-600 dark:text-slate-300">
                      {item.kind === 'road' ? (
                        <RouteIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" />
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
          )}

          {/* Location Detail Card */}
          {(selectedBuilding || selectedCoord) && (
            <div className="mt-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden">
              <div className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50 leading-snug truncate">
                      {selectedBuilding ? selectedBuilding.name : '地圖選取位置'}
                    </h2>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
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
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    title="關閉資訊卡片"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Notes */}
                <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {selectedBuilding?.notes ? selectedBuilding.notes : '此地點暫無額外備註說明。'}
                </div>

                {/* Primary Navigation Actions */}
                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const loc = toLocationTargetFromSelection();
                      if (loc) {
                        onDestinationChange(loc);
                        onModeChange('directions');
                        setMobileExpanded(true);
                      }
                    }}
                    className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Navigation className="w-4 h-4" />
                    <span>導航至此</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const loc = toLocationTargetFromSelection();
                      if (loc) {
                        onOriginChange(loc);
                        onModeChange('directions');
                        setMobileExpanded(true);
                      }
                    }}
                    className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    設為起點
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Directions Panel */
        <div className="pointer-events-auto flex flex-col rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden max-h-[calc(100vh-2rem)]">
          {/* Header + Mode Switcher */}
          <div className="px-4 pt-3.5 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Navigation className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  路線規劃與導航
                </h2>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setMobileExpanded((v) => !v)}
                  className="sm:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title={mobileExpanded ? '收合面板' : '展開面板'}
                >
                  {mobileExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onStartPickMode(null);
                    onModeChange('search');
                  }}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  title="返回搜尋"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Route Preference Tabs */}
            <div
              className={`mt-2.5 grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 ${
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
                  className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    preference === tab.id
                      ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-300 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Vehicle Selection (Multi-select + Exclusive Fly Mode) */}
            <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">載具選擇（複選）</span>
                <span>僅冰船可走高速公路</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'pedestrian', label: '行人', note: '必選・禁高速' },
                    { id: 'ice_boat', label: '冰船', note: '僅高速公路' },
                    { id: 'horse', label: '馬匹', note: '禁高速公路' },
                    { id: 'pig', label: '豬隻', note: '禁高速公路' },
                    { id: 'boat', label: '船隻', note: '對渡：費雪↔天童、斯和↔青野', span2: true },
                  ] as { id: VehicleId; label: string; note: string; span2?: boolean }[]
                ).map((v) => {
                  const checked = vehicles.includes(v.id);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => handleToggleVehicle(v.id)}
                      className={`${v.span2 ? 'col-span-2' : ''} flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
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
                className={`mt-1.5 w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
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

              {/* Road Avoidance Toggle */}
              <button
                type="button"
                onClick={() => onAvoidClosedRoadsChange(!avoidClosedRoads)}
                disabled={isFlyMode}
                className={`mt-1.5 w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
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
          </div>

          {mobileExpanded && (
            <>
              {/* Origin / Destination Pickers */}
              <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <div className="flex-1 flex flex-col gap-2 min-w-0">
                    {/* Origin Box */}
                    <div className="relative">
                      <div
                        className={`flex items-center gap-2 h-10 px-2.5 rounded-lg border transition-colors ${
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
                          placeholder="選擇起點或輸入建築名稱"
                          className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onStartPickMode(pickMode === 'origin' ? null : 'origin')
                          }
                          title="直接點擊地圖設定起點"
                          className={`p-1 rounded transition-colors cursor-pointer ${
                            pickMode === 'origin'
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-400 hover:text-blue-600 dark:hover:text-blue-400'
                          }`}
                        >
                          <Crosshair className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {activeDirField === 'origin' && (
                        <div className="absolute left-0 right-0 top-11 z-30 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl max-h-52 overflow-y-auto custom-scrollbar">
                          {getLocationSuggestions(originInput).map((loc, idx) => (
                            <button
                              key={`${loc.label}_${idx}`}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                onOriginChange(loc);
                                setActiveDirField(null);
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-xs border-b last:border-b-0 border-slate-100 dark:border-slate-800 cursor-pointer"
                            >
                              <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                                {loc.building?.type === 'teleport_hub' ? '✦ ' : ''}
                                {loc.label}
                              </span>
                              <span className="text-slate-400 shrink-0">
                                {loc.building ? getBuildingStyle(loc.building.type).label : ''}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Destination Box */}
                    <div className="relative">
                      <div
                        className={`flex items-center gap-2 h-10 px-2.5 rounded-lg border transition-colors ${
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
                          placeholder="選擇終點或輸入建築名稱"
                          className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onStartPickMode(pickMode === 'destination' ? null : 'destination')
                          }
                          title="直接點擊地圖設定終點"
                          className={`p-1 rounded transition-colors cursor-pointer ${
                            pickMode === 'destination'
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-400 hover:text-blue-600 dark:hover:text-blue-400'
                          }`}
                        >
                          <Crosshair className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {activeDirField === 'destination' && (
                        <div className="absolute left-0 right-0 top-11 z-30 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl max-h-52 overflow-y-auto custom-scrollbar">
                          {getLocationSuggestions(destInput).map((loc, idx) => (
                            <button
                              key={`${loc.label}_${idx}`}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                onDestinationChange(loc);
                                setActiveDirField(null);
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-xs border-b last:border-b-0 border-slate-100 dark:border-slate-800 cursor-pointer"
                            >
                              <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                                {loc.building?.type === 'teleport_hub' ? '✦ ' : ''}
                                {loc.label}
                              </span>
                              <span className="text-slate-400 shrink-0">
                                {loc.building ? getBuildingStyle(loc.building.type).label : ''}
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
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                    title="起終點互換"
                  >
                    <ArrowUpDown className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Route Summary & Turn-by-Turn Steps */}
              <div className="flex-1 overflow-y-auto custom-scrollbar">
                {!origin || !destination ? (
                  <div className="p-5 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                    請在上方選擇建築名稱，或點擊輸入框旁的{' '}
                    <Crosshair className="inline w-3.5 h-3.5 text-blue-600" /> 直接在地圖上點選起點與終點。
                  </div>
                ) : !route ? (
                  <div className="p-5 text-center text-sm text-slate-500">
                    正在計算最佳路線...
                  </div>
                ) : (
                  <div>
                    {/* Summary Banner */}
                    <div className="px-4 py-3 bg-blue-50/70 dark:bg-blue-950/30 border-b border-blue-100 dark:border-blue-900/50">
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="flex items-baseline gap-2">
                          <span className="text-base font-bold text-blue-700 dark:text-blue-300">
                            {formatDuration(route.estimatedSeconds)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={onFitRoute}
                            className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            全覽路線
                          </button>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <button
                            type="button"
                            onClick={onClearRoute}
                            className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer"
                          >
                            清除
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

                      {/* Simulated Navigation Primary Trigger */}
                      {route.segments.length > 0 && (
                        <div className="mt-2.5">
                          {isSimulating ? (
                            <button
                              type="button"
                              onClick={onStopSimulation}
                              className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-medium transition-colors cursor-pointer"
                            >
                              <Square className="w-3.5 h-3.5 fill-current" />
                              <span>停止模擬導航</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={onStartSimulation}
                              className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-medium shadow-sm transition-colors cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              <span>開始模擬導航</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Turn-by-turn Steps */}
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {route.steps.map((step, index) => {
                        const isActiveStep = isSimulating && activeStepIndex === index;
                        return (
                          <button
                            key={step.id}
                            ref={isActiveStep ? activeStepRef : undefined}
                            type="button"
                            onClick={() => onFocusPoint(step.focusPoint, 1.35)}
                            className={`w-full px-4 py-3 text-left transition-colors flex items-start gap-3 cursor-pointer ${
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
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </aside>
  );
};
