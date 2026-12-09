import React, { useEffect, useRef } from 'react';
import {
  Check,
  Compass,
  Home,
  Moon,
  Navigation,
  RotateCcw,
  Signpost,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { MapData, MapHeadingMode } from '../types/map';

export interface AppSettings {
  isDark: boolean;
  showHighwayExitSign: boolean;
  showIntersectionSign: boolean;
  headingMode: MapHeadingMode;
  autoHideUnderground: boolean;
  showRemainingDistance: boolean;
  showDriveTransitionAlert: boolean;
  hideLabelsOnZoomOut: boolean;
  enableWaypoints: boolean;
}

interface SettingsContentProps {
  settings: AppSettings;
  onChangeSettings: (next: AppSettings) => void;
  mapData: MapData | null;
  onImportJson: (data: MapData) => void;
  onImportError: (msg: string) => void;
  onResetDefaultMap: () => void;
  onBackToHome?: () => void;
  onAfterAction?: () => void;
}

export const SettingsContent: React.FC<SettingsContentProps> = ({
  settings,
  onChangeSettings,
  mapData,
  onImportJson,
  onImportError,
  onResetDefaultMap,
  onBackToHome,
  onAfterAction,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
          labels: Array.isArray(parsed.labels) ? parsed.labels : [],
          districts: Array.isArray(parsed.districts) ? parsed.districts : [],
          waterAreas: Array.isArray(parsed.waterAreas) ? parsed.waterAreas : [],
          greenAreas: Array.isArray(parsed.greenAreas) ? parsed.greenAreas : [],
          metroStations: Array.isArray(parsed.metroStations) ? parsed.metroStations : [],
          metroEdges: Array.isArray(parsed.metroEdges) ? parsed.metroEdges : [],
          raceRoutes: Array.isArray(parsed.raceRoutes) ? parsed.raceRoutes : [],
        });
        onAfterAction?.();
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
    <div className="space-y-4">
      {/* Light / Dark Appearance */}
      <div>
        <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
          顯示外觀
        </div>
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => onChangeSettings({ ...settings, isDark: false })}
            className={`min-h-[44px] lg:min-h-[34px] flex items-center justify-center gap-1.5 py-2 lg:py-1.5 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              !settings.isDark
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Sun className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span>淺色模式</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeSettings({ ...settings, isDark: true })}
            className={`min-h-[44px] lg:min-h-[34px] flex items-center justify-center gap-1.5 py-2 lg:py-1.5 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              settings.isDark
                ? 'bg-slate-700 text-slate-100 shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Moon className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span>深色模式</span>
          </button>
        </div>
      </div>

      {/* Road Sign Auxiliary Toggles */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
          <Signpost className="w-3.5 h-3.5 shrink-0" />
          <span>導航路牌輔助</span>
        </div>
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() =>
              onChangeSettings({
                ...settings,
                showHighwayExitSign: !settings.showHighwayExitSign,
              })
            }
            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
              settings.showHighwayExitSign
                ? 'border-emerald-500/70 bg-emerald-50/70 dark:bg-emerald-950/35 text-slate-900 dark:text-slate-100'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400'
            }`}
          >
            <div className="min-w-0">
              <div className="font-medium">高速公路出口路牌</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                顯示下一出口與下下一個出口
              </div>
            </div>
            <span
              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                settings.showHighwayExitSign
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
              }`}
            >
              {settings.showHighwayExitSign && <Check className="w-3 h-3" />}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeSettings({
                ...settings,
                showIntersectionSign: !settings.showIntersectionSign,
              })
            }
            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
              settings.showIntersectionSign
                ? 'border-blue-500/70 bg-blue-50/70 dark:bg-blue-950/35 text-slate-900 dark:text-slate-100'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400'
            }`}
          >
            <div className="min-w-0">
              <div className="font-medium">一般道路路口路牌</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                行駛一般道路時顯示交叉路口路名
              </div>
            </div>
            <span
              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                settings.showIntersectionSign
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
              }`}
            >
              {settings.showIntersectionSign && <Check className="w-3 h-3" />}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeSettings({
                ...settings,
                showRemainingDistance: !settings.showRemainingDistance,
              })
            }
            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
              settings.showRemainingDistance
                ? 'border-blue-500/70 bg-blue-50/70 dark:bg-blue-950/35 text-slate-900 dark:text-slate-100'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400'
            }`}
          >
            <div className="min-w-0">
              <div className="font-medium">顯示下個步驟剩餘格數</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                模擬導航路牌即時倒數距離下一轉彎或出口格數
              </div>
            </div>
            <span
              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                settings.showRemainingDistance
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
              }`}
            >
              {settings.showRemainingDistance && <Check className="w-3 h-3" />}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeSettings({
                ...settings,
                showDriveTransitionAlert: !settings.showDriveTransitionAlert,
              })
            }
            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
              settings.showDriveTransitionAlert
                ? 'border-amber-500/70 bg-amber-50/70 dark:bg-amber-950/35 text-slate-900 dark:text-slate-100'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400'
            }`}
          >
            <div className="min-w-0">
              <div className="font-medium">顯示左右駕切換警示</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                經過左右駕切換節點時顯示靠左／靠右行駛提醒
              </div>
            </div>
            <span
              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                settings.showDriveTransitionAlert
                  ? 'bg-amber-600 border-amber-600 text-white'
                  : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
              }`}
            >
              {settings.showDriveTransitionAlert && <Check className="w-3 h-3" />}
            </span>
          </button>
        </div>
      </div>

      {/* Navigation & Display Feature Toggles */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
        <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
          進階圖層與導航模式
        </div>
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() =>
              onChangeSettings({
                ...settings,
                autoHideUnderground: !settings.autoHideUnderground,
              })
            }
            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
              settings.autoHideUnderground
                ? 'border-cyan-500/70 bg-cyan-50/70 dark:bg-cyan-950/35 text-slate-900 dark:text-slate-100'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400'
            }`}
          >
            <div className="min-w-0">
              <div className="font-medium">自動隱藏地下道</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                在地面行駛時隱藏地下道，進入後自動透視浮現
              </div>
            </div>
            <span
              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                settings.autoHideUnderground
                  ? 'bg-cyan-600 border-cyan-600 text-white'
                  : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
              }`}
            >
              {settings.autoHideUnderground && <Check className="w-3 h-3" />}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeSettings({
                ...settings,
                enableWaypoints: !settings.enableWaypoints,
              })
            }
            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
              settings.enableWaypoints
                ? 'border-indigo-500/70 bg-indigo-50/70 dark:bg-indigo-950/35 text-slate-900 dark:text-slate-100'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400'
            }`}
          >
            <div className="min-w-0">
              <div className="font-medium">停靠站新增</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                允許在起終點之間新增 1～3 個中途停靠站
              </div>
            </div>
            <span
              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                settings.enableWaypoints
                  ? 'bg-indigo-600 border-indigo-600 text-white'
                  : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
              }`}
            >
              {settings.enableWaypoints && <Check className="w-3 h-3" />}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeSettings({
                ...settings,
                hideLabelsOnZoomOut: !settings.hideLabelsOnZoomOut,
              })
            }
            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
              settings.hideLabelsOnZoomOut
                ? 'border-blue-500/70 bg-blue-50/70 dark:bg-blue-950/35 text-slate-900 dark:text-slate-100'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400'
            }`}
          >
            <div className="min-w-0">
              <div className="font-medium">縮小畫面隱藏部分標示</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                縮小時自動隱藏次要地標與一般街道路名，保留主要幹線
              </div>
            </div>
            <span
              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                settings.hideLabelsOnZoomOut
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
              }`}
            >
              {settings.hideLabelsOnZoomOut && <Check className="w-3 h-3" />}
            </span>
          </button>
        </div>
      </div>

      {/* Map Heading Orientation Setting */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
          <Compass className="w-3.5 h-3.5 shrink-0" />
          <span>地圖朝向與定位</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onChangeSettings({ ...settings, headingMode: 'north_up' })}
            className={`min-h-[44px] lg:min-h-[38px] flex flex-col items-start justify-center px-3 py-2 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
              settings.headingMode === 'north_up'
                ? 'border-blue-500 bg-blue-50/80 dark:bg-blue-950/40 text-blue-900 dark:text-blue-100'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <div className="flex items-center gap-1.5 font-medium">
              <Compass className="w-3.5 h-3.5 text-rose-500 shrink-0" />
              <span>鎖定北方</span>
            </div>
            <div className="mt-0.5 text-[10px] opacity-75">上方永遠保持正北</div>
          </button>

          <button
            type="button"
            onClick={() => onChangeSettings({ ...settings, headingMode: 'follow_heading' })}
            className={`min-h-[44px] lg:min-h-[38px] flex flex-col items-start justify-center px-3 py-2 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
              settings.headingMode === 'follow_heading'
                ? 'border-blue-500 bg-blue-50/80 dark:bg-blue-950/40 text-blue-900 dark:text-blue-100'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <div className="flex items-center gap-1.5 font-medium">
              <Navigation className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              <span>顯示位置與朝向</span>
            </div>
            <div className="mt-0.5 text-[10px] opacity-75">行進時依朝向旋轉</div>
          </button>
        </div>
      </div>

      {/* Map Data Management */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
        <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
          地圖資料庫
        </div>
        {mapData ? (
          <div className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <div>目前載入：{mapData.metadata.mapName || '未命名地圖'}</div>
            <div className="mt-0.5 font-mono-num text-slate-500 dark:text-slate-400">
              節點 {mapData.nodes.length} · 道路 {mapData.edges.length} · 建築{' '}
              {mapData.buildings.length}
            </div>
          </div>
        ) : (
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            載入中或尚未選擇自訂資料庫
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleFileChange}
          className="hidden"
        />

        <div className="mt-3 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full min-h-[44px] lg:min-h-[36px] flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 shrink-0" />
            <span>重新匯入 JSON</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onResetDefaultMap();
              onAfterAction?.();
            }}
            className="w-full min-h-[44px] lg:min-h-[36px] flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>恢復預設地圖資料</span>
          </button>

          {onBackToHome && (
            <button
              type="button"
              onClick={() => {
                onBackToHome();
                onAfterAction?.();
              }}
              className="w-full min-h-[44px] lg:min-h-[36px] flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <Home className="w-3.5 h-3.5 shrink-0" />
              <span>返回主頁面</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  onChangeSettings: (next: AppSettings) => void;
  mapData: MapData | null;
  onImportJson: (data: MapData) => void;
  onImportError: (msg: string) => void;
  onResetDefaultMap: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  settings,
  onChangeSettings,
  mapData,
  onImportJson,
  onImportError,
  onResetDefaultMap,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-xs p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div
        className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <h2
            id="settings-modal-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            設定
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="關閉設定"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 max-h-[75vh] overflow-y-auto custom-scrollbar">
          <SettingsContent
            settings={settings}
            onChangeSettings={onChangeSettings}
            mapData={mapData}
            onImportJson={onImportJson}
            onImportError={onImportError}
            onResetDefaultMap={onResetDefaultMap}
            onAfterAction={onClose}
          />
        </div>
      </div>
    </div>
  );
};
