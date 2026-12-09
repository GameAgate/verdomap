import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  FileText,
  LogIn,
  LogOut,
  MessageSquarePlus,
  Navigation,
  Settings,
  Shield,
} from 'lucide-react';
import { useI18n } from '../i18n/LanguageContext';
import { MapData } from '../types/map';
import { AuthUser } from '../utils/auth';
import { ChangelogModal } from './ChangelogModal';
import { HowToUseModal } from './HowToUseModal';
import { RoleGroupBadge } from './RoleGroupBadge';
import { AppSettings, SettingsModal } from './SettingsModal';

interface HomePageProps {
  settings: AppSettings;
  onChangeSettings: (next: AppSettings) => void;
  mapData: MapData | null;
  currentUser: AuthUser | null;
  onStart: () => void;
  onOpenFeedback: () => void;
  onOpenAuth: () => void;
  onOpenAdmin: () => void;
  onLogout: () => void;
  onImportJson: (data: MapData) => void;
  onImportError: (msg: string) => void;
  onResetDefaultMap: () => void;
}

interface DemoCar {
  road: 'hMain' | 'hLocal' | 'vCounty' | 'vHighway';
  dir: 1 | -1;
  pos: number; // normalized [0..1]
  speed: number; // normalized units per sec
  color: string;
  length: number;
  width: number;
}

const INITIAL_CARS: DemoCar[] = [
  { road: 'hMain', dir: 1, pos: 0.12, speed: 0.058, color: '#DC2626', length: 24, width: 12 },
  { road: 'hMain', dir: -1, pos: 0.74, speed: 0.048, color: '#F8FAFC', length: 22, width: 11 },
  { road: 'hLocal', dir: 1, pos: 0.42, speed: 0.036, color: '#0284C7', length: 22, width: 11 },
  { road: 'vCounty', dir: 1, pos: 0.25, speed: 0.052, color: '#F59E0B', length: 26, width: 12 },
  { road: 'vCounty', dir: -1, pos: 0.82, speed: 0.044, color: '#475569', length: 22, width: 11 },
  { road: 'vHighway', dir: 1, pos: 0.55, speed: 0.082, color: '#38BDF8', length: 24, width: 12 },
];

export const HomePage: React.FC<HomePageProps> = ({
  settings,
  onChangeSettings,
  mapData,
  currentUser,
  onStart,
  onOpenFeedback,
  onOpenAuth,
  onOpenAdmin,
  onLogout,
  onImportJson,
  onImportError,
  onResetDefaultMap,
}) => {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [howToOpen, setHowToOpen] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cars = INITIAL_CARS.map((c) => ({ ...c }));
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    let lastTime = performance.now();

    const drawScene = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      if (!reducedMotion) {
        for (const car of cars) {
          car.pos += car.dir * car.speed * dt;
          if (car.pos > 1.08) car.pos = -0.08;
          if (car.pos < -0.08) car.pos = 1.08;
        }
      }

      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      const dark = settings.isDark;

      // Minimalist cartographic background
      ctx.fillStyle = dark ? '#0B1220' : '#EEF2F6';
      ctx.fillRect(0, 0, w, h);

      // Subtle square grid
      const grid = 64;
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.06)' : 'rgba(148, 163, 184, 0.20)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= w; x += grid) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, h);
      }
      for (let y = 0; y <= h; y += grid) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(w, y + 0.5);
      }
      ctx.stroke();

      // Road coordinates proportional to viewport
      const yMain = Math.round(h * 0.24);
      const yLocal = Math.round(h * 0.78);
      const xCounty = Math.round(w * 0.18);
      const xHighway = Math.round(w * 0.82);

      // Simple minimalist city blocks & green patches
      ctx.fillStyle = dark ? 'rgba(30, 41, 59, 0.45)' : 'rgba(226, 232, 240, 0.75)';
      ctx.fillRect(xCounty + 42, yMain + 38, 110, 72);
      ctx.fillRect(xHighway - 160, yLocal - 110, 120, 74);
      ctx.fillRect(xCounty - 130, yLocal + 34, 96, 60);

      ctx.fillStyle = dark ? 'rgba(16, 185, 129, 0.08)' : 'rgba(134, 239, 172, 0.24)';
      ctx.fillRect(xHighway + 32, yMain + 36, 92, 86);
      ctx.fillRect(xCounty + 46, yLocal - 102, 88, 66);

      const drawRoad = (
        x1: number,
        y1: number,
        x2: number,
        y2: number,
        casingW: number,
        fillW: number,
        casingColor: string,
        fillColor: string,
        centerDash?: string
      ) => {
        ctx.lineCap = 'butt';
        ctx.strokeStyle = casingColor;
        ctx.lineWidth = casingW;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.strokeStyle = fillColor;
        ctx.lineWidth = fillW;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        if (centerDash) {
          ctx.strokeStyle = centerDash;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([12, 10]);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      };

      // Local street (white)
      drawRoad(
        0,
        yLocal,
        w,
        yLocal,
        24,
        20,
        dark ? '#1E293B' : '#CBD5E1',
        dark ? '#334155' : '#FFFFFF'
      );

      // County road (yellow)
      drawRoad(
        xCounty,
        0,
        xCounty,
        h,
        32,
        26,
        dark ? '#854D0E' : '#CA8A04',
        dark ? '#EAB308' : '#FACC15',
        dark ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.65)'
      );

      // Expressway (orange)
      drawRoad(
        0,
        yMain,
        w,
        yMain,
        36,
        30,
        dark ? '#9A3412' : '#C2410C',
        dark ? '#FB923C' : '#F97316',
        'rgba(255,255,255,0.45)'
      );

      // Highway overpass (harmonious royal cobalt)
      drawRoad(
        xHighway,
        0,
        xHighway,
        h,
        40,
        32,
        dark ? '#243D7A' : '#2E4DA7',
        dark ? '#4B79E6' : '#4F75E3',
        'rgba(219, 234, 254, 0.45)'
      );

      // Draw simple flat 2D top-down vehicles in lanes
      const drawCar = (car: DemoCar) => {
        let cx = 0;
        let cy = 0;
        let angle = 0;
        const laneOffset = 7;

        if (car.road === 'hMain') {
          cx = car.pos * w;
          cy = yMain + (car.dir > 0 ? laneOffset : -laneOffset);
          angle = car.dir > 0 ? 0 : Math.PI;
        } else if (car.road === 'hLocal') {
          cx = car.pos * w;
          cy = yLocal + (car.dir > 0 ? 5 : -5);
          angle = car.dir > 0 ? 0 : Math.PI;
        } else if (car.road === 'vCounty') {
          cx = xCounty + (car.dir > 0 ? -laneOffset : laneOffset);
          cy = car.pos * h;
          angle = car.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
        } else {
          cx = xHighway + (car.dir > 0 ? -8 : 8);
          cy = car.pos * h;
          angle = car.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
        }

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);

        ctx.fillStyle = 'rgba(15, 23, 42, 0.18)';
        ctx.beginPath();
        ctx.roundRect(-car.length / 2 + 1, -car.width / 2 + 1.5, car.length, car.width, 3);
        ctx.fill();

        ctx.fillStyle = car.color;
        ctx.strokeStyle = dark ? '#0F172A' : '#334155';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(-car.length / 2, -car.width / 2, car.length, car.width, 3);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = dark ? '#0F172A' : '#1E293B';
        ctx.fillRect(car.length * 0.1, -car.width * 0.34, car.length * 0.22, car.width * 0.68);

        ctx.fillStyle = '#FEF08A';
        ctx.fillRect(car.length / 2 - 2, -car.width * 0.36, 2, 2.2);
        ctx.fillRect(car.length / 2 - 2, car.width * 0.36 - 2.2, 2, 2.2);

        ctx.restore();
      };

      for (const car of cars) {
        drawCar(car);
      }

      ctx.restore();

      if (!reducedMotion) {
        rafId = requestAnimationFrame(drawScene);
      }
    };

    rafId = requestAnimationFrame(drawScene);
    return () => cancelAnimationFrame(rafId);
  }, [settings.isDark]);

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-slate-100 dark:bg-slate-950 flex flex-col justify-between p-4 sm:p-6">
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none"
        aria-hidden="true"
      />

      <div
        className="pointer-events-none absolute inset-0 bg-radial from-transparent via-slate-950/5 to-slate-950/20 dark:via-slate-950/25 dark:to-slate-950/60"
        aria-hidden="true"
      />

      {/* Top Navigation Bar */}
      <header className="relative z-10 w-full max-w-5xl mx-auto flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white/85 dark:bg-slate-900/85 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/80 shadow-sm">
          <span className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
            <Navigation className="w-4 h-4" />
          </span>
          <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            {t('appName')}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {currentUser ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/85 dark:bg-slate-900/85 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/80 shadow-sm">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 px-1 truncate max-w-[120px]">
                {currentUser.mcId}
              </span>
              <RoleGroupBadge
                roleGroup={currentUser.roleGroup}
                isMapCreator={currentUser.role === 'admin'}
                compact
              />
              {currentUser.role === 'admin' && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="min-h-[32px] px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>{t('adminShort')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onLogout}
                className="min-h-[32px] px-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                title={t('logoutAccount')}
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('logout')}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[40px] px-3.5 rounded-xl bg-white/88 dark:bg-slate-900/88 backdrop-blur-md border border-slate-200/90 dark:border-slate-700/80 hover:bg-white dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>{t('loginRegister')}</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Hero Entry Panel */}
      <main className="relative z-10 flex-1 flex items-center justify-center py-4">
        <div className="w-full max-w-md rounded-2xl bg-white/92 dark:bg-slate-900/92 backdrop-blur-xl border border-slate-200/90 dark:border-slate-800/90 shadow-[0_24px_60px_-15px_rgba(15,23,42,0.22)] dark:shadow-[0_24px_60px_-15px_rgba(0,0,0,0.65)] p-6 sm:p-8">
          <div className="text-center">
            <div className="mx-auto mb-4 w-12 h-12 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-lg shadow-blue-600/25">
              <Navigation className="w-6 h-6" />
            </div>
            <h1 className="text-[clamp(1.85rem,4vw,2.45rem)] font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-tight text-balance">
              {t('appName')}
            </h1>
            <p className="mt-2 text-sm font-medium text-slate-600 dark:text-slate-300 leading-relaxed">
              {t('homeSubtitle')}
            </p>
          </div>

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onStart}
              className="w-full min-h-[48px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white text-base font-semibold flex items-center justify-center gap-2 shadow-md shadow-blue-600/20 transition-all cursor-pointer whitespace-nowrap"
            >
              <Navigation className="w-4 h-4 shrink-0" />
              <span>{t('startNavigation')}</span>
            </button>

            <button
              type="button"
              onClick={() => setHowToOpen(true)}
              className="w-full min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>{t('howToUse')}</span>
            </button>
          </div>

          {/* Hairline-separated Quick Utility Grid */}
          <div className="mt-6 pt-5 border-t border-slate-200/80 dark:border-slate-800 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="min-h-[64px] px-2 py-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Settings className="w-4 h-4 text-slate-600 dark:text-slate-300" />
              <span className="text-xs font-medium whitespace-nowrap">{t('systemSettings')}</span>
            </button>

            <button
              type="button"
              onClick={() => setChangelogOpen(true)}
              className="min-h-[64px] px-2 py-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <FileText className="w-4 h-4 text-slate-600 dark:text-slate-300" />
              <span className="text-xs font-medium whitespace-nowrap">{t('changelog')}</span>
            </button>

            <button
              type="button"
              onClick={onOpenFeedback}
              className="min-h-[64px] px-2 py-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <MessageSquarePlus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span className="text-xs font-medium whitespace-nowrap">{t('feedbackBtn')}</span>
            </button>
          </div>
        </div>
      </main>

      {/* Bottom Footer */}
      <footer className="relative z-10 w-full max-w-5xl mx-auto flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
        <span className="font-mono-num font-medium">{t('versionLabel')}</span>
        <span className="font-medium">{t('authorityShort')}</span>
      </footer>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onChangeSettings={onChangeSettings}
        mapData={mapData}
        isAdmin={currentUser?.role === 'admin'}
        onImportJson={onImportJson}
        onImportError={onImportError}
        onResetDefaultMap={onResetDefaultMap}
      />

      <ChangelogModal
        open={changelogOpen}
        onClose={() => setChangelogOpen(false)}
      />

      <HowToUseModal
        open={howToOpen}
        onClose={() => setHowToOpen(false)}
        onStartApp={onStart}
      />
    </div>
  );
};
