import React, { useRef, useState } from 'react';
import {
  Check,
  Layers,
  LocateFixed,
  Minus,
  Moon,
  Plus,
  RotateCcw,
  Settings,
  Sun,
  Upload,
} from 'lucide-react';
import { BUILDING_STYLES, ROAD_STYLES } from '../constants/mapStyles';
import { LayerVisibility, MapData } from '../types/map';

interface MapControlsProps {
  mapData: MapData;
  layers: LayerVisibility;
  onLayersChange: (layers: LayerVisibility) => void;
  isDark: boolean;
  onToggleDark: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitMap: () => void;
  onImportJson: (data: MapData) => void;
  onImportError: (msg: string) => void;
  onResetDefaultMap: () => void;
  importMessage: { type: 'success' | 'error'; text: string } | null;
}

export const MapControls: React.FC<MapControlsProps> = ({
  mapData,
  layers,
  onLayersChange,
  isDark,
  onToggleDark,
  onZoomIn,
  onZoomOut,
  onFitMap,
  onImportJson,
  onImportError,
  onResetDefaultMap,
  importMessage,
}) => {
  const [openMenu, setOpenMenu] = useState<'layers' | 'settings' | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const toggleBuildingType = (type: string) => {
    onLayersChange({
      ...layers,
      buildingTypes: {
        ...layers.buildingTypes,
        [type]: !(layers.buildingTypes[type] !== false),
      },
    });
  };

  const toggleRoadClass = (cls: string) => {
    onLayersChange({
      ...layers,
      roadClasses: {
        ...layers.roadClasses,
        [cls]: !(layers.roadClasses[cls] !== false),
      },
    });
  };

  const applyPreset = (preset: 'all' | 'landmarks' | 'shops') => {
    const next: Record<string, boolean> = {};
    for (const key of Object.keys(BUILDING_STYLES)) {
      if (preset === 'all') {
        next[key] = true;
      } else if (preset === 'landmarks') {
        next[key] = ['teleport_hub', 'city_hall', 'arena', 'port', 'airport', 'landmark'].includes(
          key
        );
      } else if (preset === 'shops') {
        next[key] = ['system_shop', 'commercial', 'teleport_hub'].includes(key);
      }
    }
    onLayersChange({ ...layers, buildingTypes: next });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) {
          throw new Error('JSON 缺少 nodes 或 edges 欄位');
        }
        onImportJson({
          metadata: parsed.metadata ?? { mapName: file.name.replace(/\.json$/i, '') },
          nodes: parsed.nodes,
          edges: parsed.edges,
          intersections: parsed.intersections ?? [],
          buildings: Array.isArray(parsed.buildings) ? parsed.buildings : [],
          districts: Array.isArray(parsed.districts) ? parsed.districts : [],
          metroStations: Array.isArray(parsed.metroStations) ? parsed.metroStations : [],
          metroEdges: Array.isArray(parsed.metroEdges) ? parsed.metroEdges : [],
        });
        setOpenMenu(null);
      } catch (err) {
        onImportError(
          `匯入失敗：${err instanceof Error ? err.message : '無效的 JSON 檔案'}`
        );
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  return (
    <>
      {/* Top-Right Floating Controls */}
      <div className="fixed top-4 right-4 z-20 flex flex-col items-end gap-2">
        <div className="flex items-center gap-2">
          {/* Layers Button */}
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'layers' ? null : 'layers')}
            className={`h-10 px-3.5 rounded-xl border shadow-lg flex items-center gap-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
              openMenu === 'layers'
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span className="hidden sm:inline">圖層</span>
          </button>

          {/* Theme Switch */}
          <button
            type="button"
            onClick={onToggleDark}
            className="h-10 w-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title={isDark ? '切換日間淺色地圖' : '切換夜間深色地圖'}
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Settings / Import JSON Button */}
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'settings' ? null : 'settings')}
            className={`h-10 px-3 rounded-xl border shadow-lg flex items-center gap-1.5 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
              openMenu === 'settings'
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
            title="地圖設定與匯入 JSON"
          >
            <Settings className="w-4 h-4" />
            <span className="hidden md:inline">設定</span>
          </button>
        </div>

        {/* Layers Filter Popover */}
        {openMenu === 'layers' && (
          <div className="w-80 max-w-[calc(100vw-2rem)] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-4 max-h-[calc(100vh-6rem)] overflow-y-auto custom-scrollbar">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                圖層篩選器
              </h3>
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => applyPreset('all')}
                  className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  全部
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('landmarks')}
                  className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  傳送/地標
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('shops')}
                  className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  系統商店
                </button>
              </div>
            </div>

            {/* Building Layers */}
            <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                建築與區域分類
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {Object.values(BUILDING_STYLES).map((st) => {
                  const checked = layers.buildingTypes[st.type] !== false;
                  return (
                    <button
                      key={st.type}
                      type="button"
                      onClick={() => toggleBuildingType(st.type)}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left border transition-colors cursor-pointer ${
                        checked
                          ? 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-800 dark:text-slate-100'
                          : 'border-transparent text-slate-400 dark:text-slate-500 opacity-60 hover:opacity-100'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: st.color }}
                      />
                      <span className="truncate flex-1">{st.label}</span>
                      {checked && <Check className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Road Layers */}
            <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                道路等級
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {Object.values(ROAD_STYLES)
                  .sort((a, b) => b.order - a.order)
                  .map((rs) => {
                    const checked = layers.roadClasses[rs.roadClass] !== false;
                    return (
                      <button
                        key={rs.roadClass}
                        type="button"
                        onClick={() => toggleRoadClass(rs.roadClass)}
                        className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer ${
                          checked
                            ? 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-800 dark:text-slate-100'
                            : 'border-transparent text-slate-400 opacity-60 hover:opacity-100'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="w-4 h-1.5 rounded-full border border-slate-400/50"
                            style={{ backgroundColor: rs.fillLight }}
                          />
                          <span>{rs.label}</span>
                        </div>
                        {checked && <Check className="w-3 h-3 text-blue-600 dark:text-blue-400" />}
                      </button>
                    );
                  })}
              </div>
            </div>

            {/* Extra Overlays */}
            <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onLayersChange({ ...layers, showDistricts: !layers.showDistricts })
                }
                className="flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <span>顯示行政區界線與名稱</span>
                <span className="font-medium text-blue-600 dark:text-blue-400">
                  {layers.showDistricts ? '開啟' : '關閉'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onLayersChange({ ...layers, showGrid: !layers.showGrid })}
                className="flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <span>顯示地圖網格</span>
                <span className="font-medium text-blue-600 dark:text-blue-400">
                  {layers.showGrid ? '開啟' : '關閉'}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Settings & JSON Import Popover */}
        {openMenu === 'settings' && (
          <div className="w-76 max-w-[calc(100vw-2rem)] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              地圖資料庫設定
            </h3>
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              <div>目前載入：{mapData.metadata.mapName || '未命名地圖'}</div>
              <div className="mt-0.5 font-mono-num">
                節點 {mapData.nodes.length} · 道路 {mapData.edges.length} · 建築{' '}
                {mapData.buildings.length}
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
            />

            <div className="mt-3.5 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>重新匯入 JSON</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onResetDefaultMap();
                  setOpenMenu(null);
                }}
                className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>恢復預設地圖資料</span>
              </button>
            </div>
          </div>
        )}

        {importMessage && (
          <div
            className={`px-3.5 py-2 rounded-lg text-xs font-medium shadow-md border ${
              importMessage.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/90 dark:text-emerald-200 dark:border-emerald-800'
                : 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/90 dark:text-rose-200 dark:border-rose-800'
            }`}
          >
            {importMessage.text}
          </div>
        )}
      </div>

      {/* Bottom-Right Zoom & Reset Controls */}
      <div className="fixed bottom-4 right-4 z-20 flex flex-col items-end gap-2">
        <div className="flex flex-col rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden">
          <button
            type="button"
            onClick={onFitMap}
            className="w-10 h-10 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-800 transition-colors cursor-pointer"
            title="回到地圖總覽"
          >
            <LocateFixed className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onZoomIn}
            className="w-10 h-10 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-800 transition-colors cursor-pointer"
            title="放大"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onZoomOut}
            className="w-10 h-10 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title="縮小"
          >
            <Minus className="w-4 h-4" />
          </button>
        </div>
      </div>
    </>
  );
};
