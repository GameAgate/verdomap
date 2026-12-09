import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Compass,
  FileEdit,
  Navigation,
  Search,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/LanguageContext';

interface HowToUseModalProps {
  open: boolean;
  onClose: () => void;
  onStartApp?: () => void;
}

interface GuideStep {
  id: string;
  badge: string;
  title: string;
  summary: string;
  bullets: string[];
}

const GUIDE_STEPS: Record<'zh-TW' | 'zh-CN' | 'en', GuideStep[]> = {
  'zh-TW': [
    {
      id: 'search',
      badge: '01 · 地圖探索',
      title: '快速搜尋地標、分類與座標卡片',
      summary: '輸入建築名稱、道路或 MC 座標 (X, Z)，或使用上方常用分類一鍵篩選設施。',
      bullets: [
        '點擊「加油站 / 系統商店 / 交易所 / 私人書籤」快速列出附近設施與距離。',
        '點選地點後可切換「導航 / 評論 / 照片」分頁，一鍵複製座標與 /tp 指令。',
        '縮小至大尺度時會自動以灰色向量面積標示市區聚落，保持國道與縣道清晰。',
      ],
    },
    {
      id: 'vehicles',
      badge: '02 · 路線規劃',
      title: '選擇載具偏好與中途停靠站',
      summary: '依照實際交通工具勾選圖標，系統會套用維爾多全境通行規則與渡輪航線。',
      bullets: [
        '行人／馬匹／豬隻禁行高速公路；「冰船」專用高速公路；「船隻」可搭港口對渡。',
        '若起終點必須跨海但未勾選船隻，畫面會提示「請啟用船隻」；完全隔離則不予導航。',
        '支援在起終點間新增 1～3 個中途停靠站，並可搜尋路線 100 格內的加油站或商店。',
      ],
    },
    {
      id: 'sim',
      badge: '03 · 模擬導航',
      title: '即時路牌倒數、交流道與左右駕警示',
      summary: '點擊「開始模擬導航」即可預覽沿途轉彎、國道盾牌徽章與地下道透視效果。',
      bullets: [
        '頂部路牌即時倒數距離下一轉彎／出口剩餘格數，行駛國道會顯示 E4 / E5 出口預告。',
        '經過左右駕切換節點時會跳出醒目提醒，避免逆向行駛。',
        '點擊右下／左上指北針可隨時切換「鎖定北方」或「顯示位置與朝向」。',
      ],
    },
    {
      id: 'community',
      badge: '04 · 社群協作',
      title: '自由補充地點說明、評分照片與勘誤',
      summary: '每位玩家都能為地點撰寫補充說明，並協助回報新建築或道路錯誤。',
      bullets: [
        '所有人都可在地點卡片「導航」分頁中點擊「新增說明」，內容會公開並顯示撰寫者名稱。',
        '登入 MC ID 後即可於「評論」與「照片」分頁給星評價與上傳實景照片。',
        '發現路網缺漏或名稱誤植時，點擊「勘誤」即可自動整理文字前往公會討論串回報。',
      ],
    },
  ],
  'zh-CN': [
    {
      id: 'search',
      badge: '01 · 地图探索',
      title: '快速搜索地标、分类与坐标卡片',
      summary: '输入建筑名称、道路或 MC 坐标 (X, Z)，或使用上方常用分类一键筛选设施。',
      bullets: [
        '点击「加油站 / 系统商店 / 交易所 / 私人书签」快速列出附近设施与距离。',
        '点选地点后可切换「导航 / 评论 / 照片」分页，一键复制坐标与 /tp 指令。',
        '缩小至大尺度时会自动以灰色向量面积标示市区聚落，保持国道与县道清晰。',
      ],
    },
    {
      id: 'vehicles',
      badge: '02 · 路线规划',
      title: '选择载具偏好与中途停靠站',
      summary: '依照实际交通工具勾选图标，系统会套用维尔多全境通行规则与渡轮航线。',
      bullets: [
        '行人／马匹／猪只禁行高速公路；「冰船」专用高速公路；「船只」可搭港口对渡。',
        '若起终点必须跨海但未勾选船只，画面会提示「请启用船只」；完全隔离则不予导航。',
        '支持在起终点间新增 1～3 个中途停靠站，并可搜索路线 100 格内的加油站或商店。',
      ],
    },
    {
      id: 'sim',
      badge: '03 · 模拟导航',
      title: '实时路牌倒数、交流道与左右驾警示',
      summary: '点击「开始模拟导航」即可预览沿途转弯、国道盾牌徽章与地下道透视效果。',
      bullets: [
        '顶部路牌实时倒数距离下一转弯／出口剩余格数，行驶国道会显示 E4 / E5 出口预告。',
        '经过左右驾切换节点时会跳出醒目提醒，避免逆向行驶。',
        '点击右下／左上指北针可随时切换「锁定北方」或「显示位置与朝向」。',
      ],
    },
    {
      id: 'community',
      badge: '04 · 社群协作',
      title: '自由补充地点说明、评分照片与勘误',
      summary: '每位玩家都能为地点撰写补充说明，并协助回报新建筑或道路错误。',
      bullets: [
        '所有人都可在地点卡片「导航」分页中点击「新增说明」，内容会公开并显示撰写者名称。',
        '登入 MC ID 后即可于「评论」与「照片」分页给星评价与上传实景照片。',
        '发现路网缺漏或名称误植时，点击「勘误」即可自动整理文字前往公会讨论串回报。',
      ],
    },
  ],
  en: [
    {
      id: 'search',
      badge: '01 · Explore',
      title: 'Search Landmarks, Categories & Coordinate Cards',
      summary: 'Type any building, road, or MC coordinates (X, Z), or tap a quick category chip.',
      bullets: [
        'Filter Gas Stations, System Shops, Exchanges, and Private Bookmarks sorted by distance.',
        'Switch between Navigate, Reviews, and Photos tabs; copy coordinates or /tp commands in one tap.',
        'Macro zoom automatically summarizes urban clusters as clean grey vector zones.',
      ],
    },
    {
      id: 'vehicles',
      badge: '02 · Plan Route',
      title: 'Choose Vehicles & Intermediate Stops',
      summary: 'Select your travel modes—the router enforces highway, local, and ferry rules.',
      bullets: [
        'Pedestrian/Horse/Pig avoid highways; Ice Boat is highway-only; Boat unlocks cross-sea ferries.',
        'If a ferry is required but Boat is off, the planner prompts you to enable Boat.',
        'Add up to 3 waypoints or search for gas stations/shops within 100 blocks of your route.',
      ],
    },
    {
      id: 'sim',
      badge: '03 · Simulate',
      title: 'Live Turn Countdown, Exit Signs & Traffic Alerts',
      summary: 'Start navigation simulation to preview turns, E4/E5 shields, and tunnel x-ray.',
      bullets: [
        'Top overhead sign counts down blocks to turns and forecasts upcoming highway exits.',
        'Alerts pop up before LHD / RHD traffic transition checkpoints.',
        'Tap the compass anytime to toggle Lock North Up vs Follow Heading rotation.',
      ],
    },
    {
      id: 'community',
      badge: '04 · Collaborate',
      title: 'Add Place Notes, Reviews, Photos & Map Fixes',
      summary: 'Anyone can add helpful notes to a place with automatic author attribution.',
      bullets: [
        'Tap "Add Note" inside any place Navigate tab to share entrance tips—shown with your name.',
        'Sign in with your MC ID to post star ratings, reviews, and location photos.',
        'Spot a missing road or typo? Use the Feedback form to format a ready-to-paste report.',
      ],
    },
  ],
};

const StepIllustration: React.FC<{ stepId: string }> = ({ stepId }) => {
  if (stepId === 'search') {
    return (
      <svg viewBox="0 0 420 176" className="w-full h-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950" aria-hidden="true">
        {/* Background cartography */}
        <rect x="0" y="0" width="420" height="176" className="fill-slate-100 dark:fill-slate-900" />
        <polygon points="35,45 135,28 165,98 62,126" className="fill-slate-300/60 dark:fill-slate-700/45 stroke-slate-400/50" strokeWidth="1.2" />
        <line x1="0" y1="138" x2="420" y2="108" stroke="#FACC15" strokeWidth="7" />
        <line x1="210" y1="0" x2="245" y2="176" stroke="#4F75E3" strokeWidth="9" />
        {/* Search bar */}
        <rect x="18" y="14" width="210" height="28" rx="14" className="fill-white dark:fill-slate-800 stroke-slate-300 dark:stroke-slate-600" strokeWidth="1.2" />
        <circle cx="34" cy="28" r="5" fill="none" stroke="#64748B" strokeWidth="1.6" />
        <line x1="38" y1="32" x2="41" y2="35" stroke="#64748B" strokeWidth="1.6" />
        <rect x="48" y="24" width="96" height="8" rx="4" className="fill-slate-300 dark:fill-slate-600" />
        {/* Category chips */}
        <rect x="18" y="49" width="54" height="18" rx="9" fill="#EA580C" />
        <rect x="77" y="49" width="60" height="18" rx="9" fill="#059669" />
        <rect x="142" y="49" width="54" height="18" rx="9" fill="#4F46E5" />
        {/* Location detail card */}
        <rect x="242" y="16" width="160" height="142" rx="12" className="fill-white dark:fill-slate-800 stroke-slate-200 dark:stroke-slate-700" strokeWidth="1.2" />
        <rect x="254" y="28" width="92" height="10" rx="4" className="fill-slate-800 dark:fill-slate-100" />
        {/* Tabs: Nav / Reviews / Photos */}
        <rect x="254" y="47" width="136" height="22" rx="7" className="fill-slate-100 dark:fill-slate-900" />
        <rect x="257" y="50" width="42" height="16" rx="5" className="fill-white dark:fill-slate-700" />
        <rect x="267" y="55" width="22" height="6" rx="2" fill="#2563EB" />
        <rect x="311" y="55" width="22" height="6" rx="2" className="fill-slate-400" />
        <rect x="355" y="55" width="22" height="6" rx="2" className="fill-slate-400" />
        {/* Coords + 3 icon buttons */}
        <rect x="254" y="76" width="136" height="30" rx="8" className="fill-slate-50 dark:fill-slate-900/70 stroke-slate-200 dark:stroke-slate-700" strokeWidth="1" />
        <rect x="262" y="87" width="54" height="8" rx="3" className="fill-slate-600 dark:fill-slate-300" />
        <rect x="328" y="82" width="16" height="16" rx="4" className="fill-white dark:fill-slate-800 stroke-slate-300 dark:stroke-slate-600" strokeWidth="1" />
        <rect x="348" y="82" width="16" height="16" rx="4" className="fill-white dark:fill-slate-800 stroke-slate-300 dark:stroke-slate-600" strokeWidth="1" />
        <rect x="368" y="82" width="16" height="16" rx="4" fill="#FEF3C7" stroke="#F59E0B" strokeWidth="1" />
        {/* Navigate CTA */}
        <rect x="254" y="118" width="90" height="26" rx="8" fill="#2563EB" />
        <rect x="349" y="118" width="41" height="26" rx="8" className="fill-slate-100 dark:fill-slate-700" />
      </svg>
    );
  }

  if (stepId === 'vehicles') {
    return (
      <svg viewBox="0 0 420 176" className="w-full h-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950" aria-hidden="true">
        <rect x="0" y="0" width="420" height="176" className="fill-slate-100 dark:fill-slate-900" />
        {/* Ocean split on right */}
        <path d="M270,0 L420,0 L420,176 L245,176 Q262,88 270,0 Z" fill="rgba(186, 230, 253, 0.72)" />
        {/* Highway cobalt + Ferry dashed cyan */}
        <path d="M40,132 L160,118 L248,68" fill="none" stroke="#4F75E3" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M248,68 L355,95" fill="none" stroke="#0891B2" strokeWidth="4" strokeDasharray="7 5" strokeLinecap="round" />
        {/* Active Route */}
        <path d="M40,132 L160,118 L248,68 L355,95" fill="none" stroke="#1A73E8" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
        {/* Origin / Waypoint / Port / Destination Pins */}
        <circle cx="40" cy="132" r="8" fill="#10B981" stroke="#FFFFFF" strokeWidth="2.5" />
        <circle cx="160" cy="118" r="8" fill="#4F46E5" stroke="#FFFFFF" strokeWidth="2.5" />
        <text x="160" y="121.5" textAnchor="middle" fill="#FFFFFF" fontSize="9" fontWeight="700">1</text>
        <circle cx="248" cy="68" r="7" fill="#0891B2" stroke="#FFFFFF" strokeWidth="2" />
        <circle cx="355" cy="95" r="8" fill="#EF4444" stroke="#FFFFFF" strokeWidth="2.5" />
        {/* Vehicle Icon Bar Mockup */}
        <rect x="18" y="14" width="214" height="38" rx="10" className="fill-white dark:fill-slate-800 stroke-slate-200 dark:stroke-slate-700" strokeWidth="1.2" />
        <rect x="26" y="21" width="28" height="24" rx="6" fill="#DBEAFE" stroke="#2563EB" strokeWidth="1.2" />
        <rect x="60" y="21" width="28" height="24" rx="6" fill="#DBEAFE" stroke="#2563EB" strokeWidth="1.2" />
        <rect x="94" y="21" width="28" height="24" rx="6" className="fill-slate-100 dark:fill-slate-700" />
        <rect x="128" y="21" width="28" height="24" rx="6" className="fill-slate-100 dark:fill-slate-700" />
        <rect x="162" y="21" width="28" height="24" rx="6" fill="#CFFAFE" stroke="#0891B2" strokeWidth="1.2" />
        <rect x="196" y="21" width="28" height="24" rx="6" className="fill-slate-100 dark:fill-slate-700" />
        <circle cx="40" cy="33" r="4" fill="#2563EB" />
        <polygon points="74,26 81,38 67,38" fill="#2563EB" />
        <circle cx="176" cy="33" r="4.5" fill="none" stroke="#0891B2" strokeWidth="2" />
      </svg>
    );
  }

  if (stepId === 'sim') {
    return (
      <svg viewBox="0 0 420 176" className="w-full h-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950" aria-hidden="true">
        <rect x="0" y="0" width="420" height="176" className="fill-slate-100 dark:fill-slate-900" />
        {/* Road + Tunnel + Route */}
        <line x1="28" y1="150" x2="395" y2="122" stroke="#4F75E3" strokeWidth="11" strokeLinecap="round" />
        <line x1="185" y1="138" x2="395" y2="122" stroke="#1A73E8" strokeWidth="5" strokeLinecap="round" />
        {/* Top Green Navigation Banner */}
        <rect x="64" y="14" width="252" height="44" rx="10" fill="#047857" stroke="#A7F3D0" strokeWidth="1.2" />
        <rect x="74" y="23" width="26" height="26" rx="7" fill="#065F46" />
        <path d="M87,42 L87,30 L94,30" fill="none" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        {/* Shield badge E4 */}
        <rect x="110" y="23" width="24" height="15" rx="4" fill="#065F46" stroke="#FFFFFF" strokeWidth="1" />
        <text x="122" y="33.5" textAnchor="middle" fill="#FFFFFF" fontSize="9" fontWeight="800">E4</text>
        <rect x="140" y="25" width="94" height="10" rx="4" fill="#FFFFFF" />
        <rect x="110" y="42" width="128" height="7" rx="3" fill="#A7F3D0" />
        {/* RHD / LHD Transition Alert Banner */}
        <rect x="86" y="65" width="208" height="28" rx="8" fill="#FBBF24" stroke="#0F172A" strokeWidth="1.6" />
        <rect x="95" y="71" width="16" height="16" rx="4" fill="#0F172A" />
        <text x="103" y="82.5" textAnchor="middle" fill="#FDE68A" fontSize="10" fontWeight="800">⇄</text>
        <rect x="118" y="74" width="142" height="9" rx="4" fill="#0F172A" />
        {/* Compass in corner */}
        <circle cx="378" cy="36" r="18" className="fill-white dark:fill-slate-800 stroke-slate-300 dark:stroke-slate-600" strokeWidth="1.4" />
        <polygon points="378,22 382,36 374,36" fill="#EF4444" />
        <polygon points="378,50 382,36 374,36" className="fill-slate-300 dark:fill-slate-600" />
        {/* Player Arrow */}
        <polygon points="186,128 202,137 188,142 182,148" fill="#2563EB" stroke="#FFFFFF" strokeWidth="2" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 420 176" className="w-full h-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950" aria-hidden="true">
      <rect x="0" y="0" width="420" height="176" className="fill-slate-100 dark:fill-slate-900" />
      {/* Note Card on left */}
      <rect x="20" y="18" width="184" height="140" rx="12" className="fill-white dark:fill-slate-800 stroke-slate-200 dark:stroke-slate-700" strokeWidth="1.2" />
      <rect x="32" y="30" width="66" height="9" rx="4" className="fill-slate-800 dark:fill-slate-100" />
      <rect x="136" y="27" width="56" height="16" rx="6" fill="#2563EB" />
      <rect x="32" y="50" width="160" height="44" rx="8" className="fill-slate-50 dark:fill-slate-900 stroke-slate-200 dark:stroke-slate-700" strokeWidth="1" />
      <rect x="42" y="60" width="136" height="7" rx="3" className="fill-slate-600 dark:fill-slate-300" />
      <rect x="42" y="74" width="84" height="6" rx="3" fill="#2563EB" />
      <rect x="32" y="102" width="160" height="42" rx="8" className="fill-slate-50 dark:fill-slate-900 stroke-slate-200 dark:stroke-slate-700" strokeWidth="1" />
      <rect x="42" y="112" width="122" height="7" rx="3" className="fill-slate-600 dark:fill-slate-300" />
      <rect x="42" y="126" width="76" height="6" rx="3" fill="#059669" />
      {/* Reviews / Photos + Report Card on right */}
      <rect x="218" y="18" width="182" height="140" rx="12" className="fill-white dark:fill-slate-800 stroke-slate-200 dark:stroke-slate-700" strokeWidth="1.2" />
      <text x="232" y="39" fill="#F59E0B" fontSize="13" fontWeight="700">★★★★★</text>
      <rect x="308" y="29" width="78" height="8" rx="4" className="fill-slate-400" />
      <rect x="232" y="52" width="72" height="52" rx="8" className="fill-blue-100 dark:fill-blue-950/60 stroke-blue-300 dark:stroke-blue-800" strokeWidth="1" />
      <circle cx="252" cy="70" r="6" fill="#FBBF24" />
      <polygon points="236,98 258,76 276,92 288,82 300,98" fill="#3B82F6" />
      <rect x="314" y="52" width="72" height="52" rx="8" className="fill-emerald-100 dark:fill-emerald-950/60 stroke-emerald-300 dark:stroke-emerald-800" strokeWidth="1" />
      <rect x="232" y="116" width="154" height="28" rx="8" fill="#EFF6FF" stroke="#BFDBFE" strokeWidth="1" />
      <rect x="244" y="126" width="96" height="8" rx="4" fill="#1D4ED8" />
    </svg>
  );
};

export const HowToUseModal: React.FC<HowToUseModalProps> = ({ open, onClose, onStartApp }) => {
  const { language, t } = useI18n();
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  if (!open) return null;

  const steps = GUIDE_STEPS[language] ?? GUIDE_STEPS['zh-TW'];
  const current = steps[stepIdx] ?? steps[0];

  const getIcon = (id: string) => {
    if (id === 'search') return <Search className="w-4 h-4 text-blue-600 dark:text-blue-400" />;
    if (id === 'vehicles') return <Navigation className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
    if (id === 'sim') return <Compass className="w-4 h-4 text-amber-600 dark:text-amber-400" />;
    return <FileEdit className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-xs p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="howto-modal-title"
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <h2
                id="howto-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
              >
                {t('howToTitle')}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
              {t('howToSubtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Close guide"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Navigation Tabs */}
        <div className="px-5 pt-3.5 pb-2 grid grid-cols-4 gap-1.5">
          {steps.map((s, idx) => {
            const active = idx === stepIdx;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStepIdx(idx)}
                className={`min-h-[38px] px-2 py-1.5 rounded-xl border text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="font-mono-num">0{idx + 1}</span>
              </button>
            );
          })}
        </div>

        <div className="p-5 pt-2 max-h-[70vh] overflow-y-auto custom-scrollbar space-y-4">
          <StepIllustration stepId={current.id} />

          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
              {getIcon(current.id)}
              <span>{current.badge}</span>
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
              {current.title}
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {current.summary}
            </p>
          </div>

          <ul className="space-y-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 p-3.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            {current.bullets.map((line) => (
              <li key={line} className="flex items-start gap-2">
                <span className="text-blue-600 dark:text-blue-400 font-bold select-none">•</span>
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-900/80">
          <button
            type="button"
            disabled={stepIdx === 0}
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-35 flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>{t('howToPrev')}</span>
          </button>

          {stepIdx < steps.length - 1 ? (
            <button
              type="button"
              onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
              className="min-h-[38px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>{t('howToNext')}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onClose();
                onStartApp?.();
              }}
              className="min-h-[38px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>{t('howToDone')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
