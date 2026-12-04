import React, { useState } from 'react';
import {
  Check,
  Layers,
  LocateFixed,
  Minus,
  Plus,
  Radar,
  RotateCcw,
  Settings,
} from 'lucide-react';
import { BUILDING_STYLES, ROAD_STYLES } from '../constants/mapStyles';
import { LayerVisibility, MapData } from '../types/map';
import { AppSettings, SettingsContent } from './SettingsModal';

interface MapControlsProps {
  mapData: MapData;
  layers: LayerVisibility;
  onLayersChange: (layers: LayerVisibility) => void;
  settings: AppSettings;
  onChangeSettings: (next: AppSettings) => void;
  rotationRad?: number;
  isSimulating?: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitMap: () => void;
  onImportJson: (data: MapData) => void;
  onImportError: (msg: string) => void;
  onResetDefaultMap: () => void;
  onBackToHome: () => void;
  importMessage: { type: 'success' | 'error'; text: string } | null;
  mobileBottomOccupied?: boolean;
  hasActiveRoute?: boolean;
  onResetNavigation?: () => void;
  onEnterMiniRadar?: () => void;
}

export const MapControls: React.FC<MapControlsProps> = ({
  mapData,
  layers,
  onLayersChange,
  settings,
  onChangeSettings,
  rotationRad = 0,
  isSimulating = false,
  onZoomIn,
  onZoomOut,
  onFitMap,
  onImportJson,
  onImportError,
  onResetDefaultMap,
  onBackToHome,
  importMessage,
  mobileBottomOccupied = false,
  hasActiveRoute = false,
  onResetNavigation,
  onEnterMiniRadar,
}) => {
  const [openMenu, setOpenMenu] = useState<'layers' | 'settings' | null>(null);

  const isFollowHeading = settings.headingMode === 'follow_heading';

  const handleToggleHeadingMode = () => {
    onChangeSettings({
      ...settings,
      headingMode: isFollowHeading ? 'north_up' : 'follow_heading',
    });
  };

  const renderCompassButton = (extraClass = '') => (
    <button
      type="button"
      onClick={handleToggleHeadingMode}
      title={
        isFollowHeading
          ? '目前：顯示位置與朝向（點擊切換鎖定北方）'
          : '目前：鎖定北方（點擊切換顯示位置與朝向）'
      }
      aria-label={isFollowHeading ? '切換為鎖定北方' : '切換為顯示位置與朝向'}
      className={`w-11 h-11 md:w-10 md:h-10 rounded-full bg-white/95 md:bg-white dark:bg-slate-900/95 backdrop-blur-md border shadow-lg flex items-center justify-center transition-colors cursor-pointer ${
        isFollowHeading
          ? 'border-blue-500 ring-2 ring-blue-500/25'
          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
      } ${extraClass}`}
    >
      <div
        className="relative w-7 h-7 flex items-center justify-center transition-transform duration-150"
        style={{ transform: `rotate(${rotationRad}rad)` }}
      >
        <svg viewBox="0 0 32 32" className="w-7 h-7" aria-hidden="true">
          <circle
            cx="16"
            cy="16"
            r="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            className="text-slate-200 dark:text-slate-700"
          />
          <polygon points="16,4 19.6,16 12.4,16" fill="#EF4444" />
          <polygon
            points="16,28 19.6,16 12.4,16"
            className="fill-slate-300 dark:fill-slate-600"
          />
          <circle cx="16" cy="16" r="2" className="fill-slate-700 dark:fill-slate-200" />
        </svg>
        <span className="pointer-events-none absolute -top-0.5 text-[8px] font-extrabold leading-none text-rose-600 dark:text-rose-400">
          N
        </span>
      </div>
    </button>
  );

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

  const applyPreset = (preset: 'all' | 'landmarks' | 'common') => {
    const next: Record<string, boolean> = {};
    for (const key of Object.keys(BUILDING_STYLES)) {
      if (preset === 'all') {
        next[key] = true;
      } else if (preset === 'landmarks') {
        next[key] = ['teleport_hub', 'city_hall', 'arena', 'port', 'airport', 'landmark'].includes(
          key
        );
      } else if (preset === 'common') {
        next[key] = ['gas_station', 'system_shop', 'public_building', 'city_hall', 'teleport_hub'].includes(
          key
        );
      }
    }
    onLayersChange({ ...layers, buildingTypes: next });
  };

  return (
    <>
      {/* Top-Right Floating Controls */}
      <div className="fixed top-3 right-3 md:top-4 md:right-4 z-20 flex flex-col items-end gap-2">
        <div className="flex items-center gap-2">
          {/* Layers Button */}
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'layers' ? null : 'layers')}
            className={`min-w-[44px] min-h-[44px] w-11 h-11 md:w-auto lg:min-h-[40px] lg:h-10 md:px-3.5 rounded-full md:rounded-xl border shadow-lg flex items-center justify-center gap-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
              openMenu === 'layers'
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-white/95 md:bg-white/90 lg:bg-white dark:bg-slate-900/95 lg:dark:bg-slate-900 backdrop-blur-md text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
            title="圖層篩選"
          >
            <Layers className="w-4 h-4" />
            <span className="hidden md:inline">圖層</span>
          </button>

          {/* Mini Radar HUD Mode Button */}
          {onEnterMiniRadar && (
            <button
              type="button"
              onClick={onEnterMiniRadar}
              className="min-w-[44px] min-h-[44px] w-11 h-11 md:w-auto lg:min-h-[40px] lg:h-10 md:px-3.5 rounded-full md:rounded-xl border shadow-lg flex items-center justify-center gap-1.5 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap bg-white/95 md:bg-white/90 lg:bg-white dark:bg-slate-900/95 lg:dark:bg-slate-900 backdrop-blur-md text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
              title="迷你雷達模式（懸浮小地圖）"
            >
              <Radar className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span className="hidden lg:inline">迷你雷達</span>
            </button>
          )}

          {/* Settings Button */}
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'settings' ? null : 'settings')}
            className={`min-w-[44px] min-h-[44px] w-11 h-11 md:w-auto lg:min-h-[40px] lg:h-10 md:px-3.5 rounded-full md:rounded-xl border shadow-lg flex items-center justify-center gap-1.5 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
              openMenu === 'settings'
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                : 'bg-white/95 md:bg-white/90 lg:bg-white dark:bg-slate-900/95 lg:dark:bg-slate-900 backdrop-blur-md text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
            title="設定"
          >
            <Settings className="w-4 h-4" />
            <span className="hidden md:inline">設定</span>
          </button>
        </div>

        {/* Floating Reset Navigation / Clear Route Button when route or pins are active */}
        {hasActiveRoute && onResetNavigation && openMenu === null && (
          <button
            type="button"
            onClick={onResetNavigation}
            className="min-h-[44px] lg:min-h-[38px] px-3.5 rounded-full md:rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-rose-200 dark:border-rose-900/70 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 shadow-lg flex items-center gap-1.5 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
            title="重製導航並清除路線"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>清除路線</span>
          </button>
        )}

        {/* Layers Filter Popover */}
        {openMenu === 'layers' && (
          <div className="w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl md:rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-800 shadow-xl p-4 max-h-[calc(100dvh-6rem)] overflow-y-auto custom-scrollbar">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                圖層篩選器
              </h3>
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => applyPreset('all')}
                  className="min-h-[40px] lg:min-h-[30px] px-2.5 py-1.5 lg:py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer font-medium"
                >
                  全部
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('landmarks')}
                  className="min-h-[40px] lg:min-h-[30px] px-2.5 py-1.5 lg:py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer font-medium"
                >
                  傳送/地標
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('common')}
                  className="min-h-[40px] lg:min-h-[30px] px-2.5 py-1.5 lg:py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer font-medium"
                >
                  常用設施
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
                      className={`min-h-[44px] lg:min-h-[34px] flex items-center gap-2 px-2.5 py-2 lg:py-1.5 rounded-lg text-xs text-left border transition-colors cursor-pointer ${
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
                      {checked && (
                        <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                      )}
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
                        className={`min-h-[44px] lg:min-h-[34px] flex items-center justify-between px-3 py-2 lg:py-1.5 rounded-lg text-xs border transition-colors cursor-pointer ${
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
                        {checked && (
                          <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        )}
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
                className="min-h-[44px] lg:min-h-[34px] flex items-center justify-between px-3 py-2 lg:py-1.5 rounded-lg text-xs hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <span>顯示行政區界線與名稱</span>
                <span className="font-medium text-blue-600 dark:text-blue-400">
                  {layers.showDistricts ? '開啟' : '關閉'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onLayersChange({ ...layers, showGrid: !layers.showGrid })}
                className="min-h-[44px] lg:min-h-[34px] flex items-center justify-between px-3 py-2 lg:py-1.5 rounded-lg text-xs hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <span>顯示地圖網格</span>
                <span className="font-medium text-blue-600 dark:text-blue-400">
                  {layers.showGrid ? '開啟' : '關閉'}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Settings Popover */}
        {openMenu === 'settings' && (
          <div className="w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl md:rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-800 shadow-xl p-4 max-h-[calc(100dvh-6rem)] overflow-y-auto custom-scrollbar">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              設定
            </h3>
            <SettingsContent
              settings={settings}
              onChangeSettings={onChangeSettings}
              mapData={mapData}
              onImportJson={onImportJson}
              onImportError={onImportError}
              onResetDefaultMap={onResetDefaultMap}
              onBackToHome={onBackToHome}
              onAfterAction={() => setOpenMenu(null)}
            />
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

      {/* Mobile Compact Compass (top-left during simulation, or below top-right controls when idle) */}
      {isSimulating ? (
        <div className="md:hidden fixed top-3 left-3 z-20">{renderCompassButton()}</div>
      ) : (
        openMenu === null && (
          <div className="md:hidden fixed top-[66px] right-3 z-20">{renderCompassButton()}</div>
        )
      )}

      {/* Bottom-Right Compass + Zoom & Reset Controls (Hidden on Mobile when Bottom Sheet or Simulation Dock occupies bottom) */}
      <div
        className={`fixed bottom-4 right-3 md:right-4 z-20 flex-col items-end gap-2 ${
          mobileBottomOccupied ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="hidden md:flex">{renderCompassButton()}</div>

        <div className="flex flex-col rounded-xl bg-white/95 md:bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden">
          <button
            type="button"
            onClick={onFitMap}
            className="w-11 h-11 lg:w-10 lg:h-10 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-800 transition-colors cursor-pointer"
            title="重置視角 / 地圖總覽"
          >
            <LocateFixed className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onZoomIn}
            className="w-11 h-11 lg:w-10 lg:h-10 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-800 transition-colors cursor-pointer"
            title="放大"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onZoomOut}
            className="w-11 h-11 lg:w-10 lg:h-10 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title="縮小"
          >
            <Minus className="w-4 h-4" />
          </button>
        </div>
      </div>
    </>
  );
};
