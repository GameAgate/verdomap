import React, { useEffect, useRef } from 'react';
import {
  Compass,
  Database,
  Globe,
  Home,
  Moon,
  Navigation,
  RotateCcw,
  Signpost,
  SlidersHorizontal,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/LanguageContext';
import { AppLanguage, LANGUAGE_OPTIONS } from '../i18n/translations';
import { MapData, MapHeadingMode } from '../types/map';

export interface AppSettings {
  isDark: boolean;
  language: AppLanguage;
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
  isAdmin?: boolean;
  onImportJson: (data: MapData) => void;
  onImportError: (msg: string) => void;
  onResetDefaultMap: () => void;
  onBackToHome?: () => void;
  onAfterAction?: () => void;
}

interface SwitchRowProps {
  label: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}

const SwitchRow: React.FC<SwitchRowProps> = ({
  label,
  description,
  checked,
  onToggle,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={onToggle}
    className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-slate-100/60 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
  >
    <div className="min-w-0 flex-1">
      <div className="text-xs sm:text-[13px] font-medium text-slate-800 dark:text-slate-100">
        {label}
      </div>
      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
        {description}
      </div>
    </div>
    <span
      aria-hidden="true"
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 ${
        checked ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform duration-200 ${
          checked ? 'translate-x-4.5' : 'translate-x-0.5'
        }`}
      />
    </span>
  </button>
);

export const SettingsContent: React.FC<SettingsContentProps> = ({
  settings,
  onChangeSettings,
  mapData,
  isAdmin = false,
  onImportJson,
  onImportError,
  onResetDefaultMap,
  onBackToHome,
  onAfterAction,
}) => {
  const { language, t } = useI18n();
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

  const statsLine = mapData
    ? language === 'en'
      ? `Nodes ${mapData.nodes.length} · Roads ${mapData.edges.length} · Places ${mapData.buildings.length}`
      : language === 'zh-CN'
      ? `节点 ${mapData.nodes.length} · 道路 ${mapData.edges.length} · 建筑 ${mapData.buildings.length}`
      : `節點 ${mapData.nodes.length} · 道路 ${mapData.edges.length} · 建築 ${mapData.buildings.length}`
    : '';

  return (
    <div className="space-y-5">
      {/* Language & Appearance */}
      <div className="space-y-3">
        <div>
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500 mb-1.5">
            <Globe className="w-3.5 h-3.5 shrink-0" />
            <span>{t('languageSection')}</span>
          </div>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/85">
            {LANGUAGE_OPTIONS.map((opt) => {
              const active = settings.language === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeSettings({ ...settings, language: opt.id })}
                  className={`min-h-[36px] lg:min-h-[32px] py-1 px-2 rounded-lg text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500 mb-1.5">
            {t('appearanceSection')}
          </div>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/85">
            <button
              type="button"
              onClick={() => onChangeSettings({ ...settings, isDark: false })}
              className={`min-h-[38px] lg:min-h-[34px] flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                !settings.isDark
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Sun className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span>{t('lightMode')}</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeSettings({ ...settings, isDark: true })}
              className={`min-h-[38px] lg:min-h-[34px] flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                settings.isDark
                  ? 'bg-slate-700 text-slate-100 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Moon className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <span>{t('darkMode')}</span>
            </button>
          </div>
        </div>

        <div>
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500 mb-1.5">
            <Compass className="w-3.5 h-3.5 shrink-0" />
            <span>{t('headingSection')}</span>
          </div>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/85">
            <button
              type="button"
              onClick={() => onChangeSettings({ ...settings, headingMode: 'north_up' })}
              className={`min-h-[38px] lg:min-h-[34px] flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                settings.headingMode === 'north_up'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Compass className="w-3.5 h-3.5 text-rose-500 shrink-0" />
              <span>{t('northUp')}</span>
            </button>

            <button
              type="button"
              onClick={() => onChangeSettings({ ...settings, headingMode: 'follow_heading' })}
              className={`min-h-[38px] lg:min-h-[34px] flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                settings.headingMode === 'follow_heading'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Navigation className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              <span>{t('followHeading')}</span>
            </button>
          </div>
          <p className="mt-1 px-0.5 text-[11px] text-slate-400 dark:text-slate-500">
            {settings.headingMode === 'north_up' ? t('northUpDesc') : t('followHeadingDesc')}
          </p>
        </div>
      </div>

      {/* Grouped Road Signs Switches */}
      <div>
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500 mb-1.5">
          <Signpost className="w-3.5 h-3.5 shrink-0" />
          <span>{t('roadSignsSection')}</span>
        </div>
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/30 divide-y divide-slate-200/70 dark:divide-slate-800 overflow-hidden">
          <SwitchRow
            label={t('highwayExitSign')}
            description={t('highwayExitSignDesc')}
            checked={settings.showHighwayExitSign}
            onToggle={() =>
              onChangeSettings({
                ...settings,
                showHighwayExitSign: !settings.showHighwayExitSign,
              })
            }
          />
          <SwitchRow
            label={t('intersectionSign')}
            description={t('intersectionSignDesc')}
            checked={settings.showIntersectionSign}
            onToggle={() =>
              onChangeSettings({
                ...settings,
                showIntersectionSign: !settings.showIntersectionSign,
              })
            }
          />
          <SwitchRow
            label={t('remainingDistToggle')}
            description={t('remainingDistToggleDesc')}
            checked={settings.showRemainingDistance}
            onToggle={() =>
              onChangeSettings({
                ...settings,
                showRemainingDistance: !settings.showRemainingDistance,
              })
            }
          />
          <SwitchRow
            label={t('driveTransitionToggle')}
            description={t('driveTransitionToggleDesc')}
            checked={settings.showDriveTransitionAlert}
            onToggle={() =>
              onChangeSettings({
                ...settings,
                showDriveTransitionAlert: !settings.showDriveTransitionAlert,
              })
            }
          />
        </div>
      </div>

      {/* Grouped Display & Route Switches */}
      <div>
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500 mb-1.5">
          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
          <span>{t('advancedSection')}</span>
        </div>
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/30 divide-y divide-slate-200/70 dark:divide-slate-800 overflow-hidden">
          <SwitchRow
            label={t('autoHideUnderground')}
            description={t('autoHideUndergroundDesc')}
            checked={settings.autoHideUnderground}
            onToggle={() =>
              onChangeSettings({
                ...settings,
                autoHideUnderground: !settings.autoHideUnderground,
              })
            }
          />
          <SwitchRow
            label={t('enableWaypoints')}
            description={t('enableWaypointsDesc')}
            checked={settings.enableWaypoints}
            onToggle={() =>
              onChangeSettings({
                ...settings,
                enableWaypoints: !settings.enableWaypoints,
              })
            }
          />
          <SwitchRow
            label={t('hideLabelsOnZoomOut')}
            description={t('hideLabelsOnZoomOutDesc')}
            checked={settings.hideLabelsOnZoomOut}
            onToggle={() =>
              onChangeSettings({
                ...settings,
                hideLabelsOnZoomOut: !settings.hideLabelsOnZoomOut,
              })
            }
          />
        </div>
      </div>

      {/* Map Data Management (Admin Only) */}
      {isAdmin && (
        <div>
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500 mb-1.5">
            <Database className="w-3.5 h-3.5 shrink-0" />
            <span>{t('mapDatabase')}</span>
          </div>

          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/30 p-3.5 space-y-3">
            {mapData ? (
              <div className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                <div className="font-medium truncate">
                  {t('currentlyLoaded')}
                  {mapData.metadata.mapName || t('unnamedMap')}
                </div>
                <div className="mt-0.5 font-mono-num text-[11px] text-slate-400 dark:text-slate-500">
                  {statsLine}
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {t('mapDbLoading')}
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
            />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[38px] lg:min-h-[34px] flex items-center justify-center gap-1.5 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span>{t('reimportJson')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onResetDefaultMap();
                  onAfterAction?.();
                }}
                className="min-h-[38px] lg:min-h-[34px] flex items-center justify-center gap-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>{t('resetDefaultMap')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {onBackToHome && (
        <button
          type="button"
          onClick={() => {
            onBackToHome();
            onAfterAction?.();
          }}
          className="w-full min-h-[38px] lg:min-h-[34px] flex items-center justify-center gap-1.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
        >
          <Home className="w-3.5 h-3.5 shrink-0" />
          <span>{t('backToHome')}</span>
        </button>
      )}
    </div>
  );
};

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  onChangeSettings: (next: AppSettings) => void;
  mapData: MapData | null;
  isAdmin?: boolean;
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
  isAdmin = false,
  onImportJson,
  onImportError,
  onResetDefaultMap,
}) => {
  const { t } = useI18n();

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
        className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <h2
            id="settings-modal-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            {t('settingsTitle')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label={t('closeSettings')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 max-h-[78vh] overflow-y-auto custom-scrollbar">
          <SettingsContent
            settings={settings}
            onChangeSettings={onChangeSettings}
            mapData={mapData}
            isAdmin={isAdmin}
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
