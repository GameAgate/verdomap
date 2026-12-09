import { BuildingType, LayerVisibility, RoadClass } from '../types/map';

export interface BuildingStyleMeta {
  type: BuildingType;
  label: string;
  color: string;
  fillLight: string;
  fillDark: string;
  borderLight: string;
  borderDark: string;
  minZoomForLabel: number;
  priority: number; // higher = shown first at far zoom
  glyph: string;
}

export const BUILDING_STYLES: Record<string, BuildingStyleMeta> = {
  teleport_hub: {
    type: 'teleport_hub',
    label: '傳送廳',
    color: '#7C3AED',
    fillLight: 'rgba(124, 58, 237, 0.22)',
    fillDark: 'rgba(139, 92, 246, 0.28)',
    borderLight: '#6D28D9',
    borderDark: '#A78BFA',
    minZoomForLabel: 0.1,
    priority: 100,
    glyph: '✦',
  },
  city_hall: {
    type: 'city_hall',
    label: '縣廳／府廳',
    color: '#D97706',
    fillLight: 'rgba(217, 119, 6, 0.22)',
    fillDark: 'rgba(245, 158, 11, 0.28)',
    borderLight: '#B45309',
    borderDark: '#FBBF24',
    minZoomForLabel: 0.12,
    priority: 95,
    glyph: '★',
  },
  arena: {
    type: 'arena',
    label: '競技場',
    color: '#DC2626',
    fillLight: 'rgba(220, 38, 38, 0.18)',
    fillDark: 'rgba(239, 68, 68, 0.25)',
    borderLight: '#B91C1C',
    borderDark: '#F87171',
    minZoomForLabel: 0.15,
    priority: 88,
    glyph: '⚔',
  },
  port: {
    type: 'port',
    label: '港口',
    color: '#0284C7',
    fillLight: 'rgba(2, 132, 199, 0.20)',
    fillDark: 'rgba(56, 189, 248, 0.24)',
    borderLight: '#0369A1',
    borderDark: '#38BDF8',
    minZoomForLabel: 0.18,
    priority: 85,
    glyph: '⚓',
  },
  airport: {
    type: 'airport',
    label: '機場',
    color: '#0EA5E9',
    fillLight: 'rgba(14, 165, 233, 0.20)',
    fillDark: 'rgba(56, 189, 248, 0.24)',
    borderLight: '#0369A1',
    borderDark: '#7DD3FC',
    minZoomForLabel: 0.15,
    priority: 86,
    glyph: '✈',
  },
  headquarters: {
    type: 'headquarters',
    label: '機構／公會',
    color: '#4F46E5',
    fillLight: 'rgba(79, 70, 229, 0.18)',
    fillDark: 'rgba(99, 102, 241, 0.24)',
    borderLight: '#4338CA',
    borderDark: '#818CF8',
    minZoomForLabel: 0.55,
    priority: 72,
    glyph: '⚑',
  },
  system_shop: {
    type: 'system_shop',
    label: '系統商店',
    color: '#059669',
    fillLight: 'rgba(5, 150, 105, 0.20)',
    fillDark: 'rgba(16, 185, 129, 0.26)',
    borderLight: '#047857',
    borderDark: '#34D399',
    minZoomForLabel: 0.45,
    priority: 78,
    glyph: '◆',
  },
  gas_station: {
    type: 'gas_station',
    label: '加油站',
    color: '#EA580C',
    fillLight: 'rgba(234, 88, 12, 0.20)',
    fillDark: 'rgba(249, 115, 22, 0.26)',
    borderLight: '#C2410C',
    borderDark: '#FB923C',
    minZoomForLabel: 0.35,
    priority: 82,
    glyph: '油',
  },
  warehouse: {
    type: 'warehouse',
    label: '倉庫',
    color: '#92400E',
    fillLight: 'rgba(146, 64, 14, 0.18)',
    fillDark: 'rgba(180, 83, 9, 0.24)',
    borderLight: '#78350F',
    borderDark: '#F59E0B',
    minZoomForLabel: 0.65,
    priority: 65,
    glyph: '▣',
  },
  public_building: {
    type: 'public_building',
    label: '公共設施',
    color: '#0D9488',
    fillLight: 'rgba(13, 148, 136, 0.17)',
    fillDark: 'rgba(20, 184, 166, 0.22)',
    borderLight: '#0F766E',
    borderDark: '#2DD4BF',
    minZoomForLabel: 0.5,
    priority: 74,
    glyph: '◈',
  },
  landmark: {
    type: 'landmark',
    label: '地標',
    color: '#E11D48',
    fillLight: 'rgba(225, 29, 72, 0.16)',
    fillDark: 'rgba(244, 63, 94, 0.22)',
    borderLight: '#BE123C',
    borderDark: '#FB7185',
    minZoomForLabel: 0.35,
    priority: 80,
    glyph: '◉',
  },
  commercial: {
    type: 'commercial',
    label: '商業區',
    color: '#2563EB',
    fillLight: 'rgba(37, 99, 235, 0.16)',
    fillDark: 'rgba(59, 130, 246, 0.22)',
    borderLight: '#1D4ED8',
    borderDark: '#60A5FA',
    minZoomForLabel: 0.85,
    priority: 55,
    glyph: '▤',
  },
  industrial: {
    type: 'industrial',
    label: '工業機器',
    color: '#64748B',
    fillLight: 'rgba(100, 116, 139, 0.18)',
    fillDark: 'rgba(148, 163, 184, 0.22)',
    borderLight: '#475569',
    borderDark: '#94A3B8',
    minZoomForLabel: 0.95,
    priority: 45,
    glyph: '⚙',
  },
  residential: {
    type: 'residential',
    label: '住宅區',
    color: '#65A30D',
    fillLight: 'rgba(101, 163, 13, 0.15)',
    fillDark: 'rgba(132, 204, 22, 0.20)',
    borderLight: '#4D7C0F',
    borderDark: '#A3E635',
    minZoomForLabel: 1.05,
    priority: 35,
    glyph: '⌂',
  },
};

export function getBuildingStyle(type: string): BuildingStyleMeta {
  return (
    BUILDING_STYLES[type] ?? {
      type,
      label: type || '其他設施',
      color: '#475569',
      fillLight: 'rgba(71, 85, 105, 0.16)',
      fillDark: 'rgba(100, 116, 139, 0.22)',
      borderLight: '#334155',
      borderDark: '#94A3B8',
      minZoomForLabel: 0.85,
      priority: 40,
      glyph: '●',
    }
  );
}

export interface RoadStyleMeta {
  roadClass: RoadClass;
  label: string;
  defaultSpeedWeight: number;
  baseWidth: number;
  casingWidth: number;
  fillLight: string;
  casingLight: string;
  fillDark: string;
  casingDark: string;
  doubleLine?: boolean;
  centerLineColor?: string;
  minZoomForLabel: number;
  order: number;
}

export const ROAD_STYLES: Record<string, RoadStyleMeta> = {
  highway: {
    roadClass: 'highway',
    label: '高速公路',
    defaultSpeedWeight: 120,
    baseWidth: 8.5,
    casingWidth: 12.0,
    fillLight: '#1E3A8A',
    casingLight: '#172554',
    fillDark: '#1E40AF',
    casingDark: '#0F172A',
    doubleLine: false,
    minZoomForLabel: 0.12,
    order: 5,
  },
  expressway: {
    roadClass: 'expressway',
    label: '快速／高架道路',
    defaultSpeedWeight: 95,
    baseWidth: 7.5,
    casingWidth: 11,
    fillLight: '#F97316',
    casingLight: '#C2410C',
    fillDark: '#FB923C',
    casingDark: '#9A3412',
    minZoomForLabel: 0.15,
    order: 4,
  },
  county: {
    roadClass: 'county',
    label: '縣道／縱貫道',
    defaultSpeedWeight: 70,
    baseWidth: 6,
    casingWidth: 9,
    fillLight: '#FACC15',
    casingLight: '#CA8A04',
    fillDark: '#EAB308',
    casingDark: '#854D0E',
    minZoomForLabel: 0.28,
    order: 3,
  },
  avenue: {
    roadClass: 'avenue',
    label: '主要大道',
    defaultSpeedWeight: 50,
    baseWidth: 4.5,
    casingWidth: 7,
    fillLight: '#FFFFFF',
    casingLight: '#CBD5E1',
    fillDark: '#475569',
    casingDark: '#1E293B',
    minZoomForLabel: 0.55,
    order: 2,
  },
  local: {
    roadClass: 'local',
    label: '一般街巷',
    defaultSpeedWeight: 30,
    baseWidth: 2.8,
    casingWidth: 4.6,
    fillLight: '#FFFFFF',
    casingLight: '#E2E8F0',
    fillDark: '#334155',
    casingDark: '#0F172A',
    minZoomForLabel: 1.05,
    order: 1,
  },
};

export function getRoadStyle(roadClass: string): RoadStyleMeta {
  return ROAD_STYLES[roadClass] ?? ROAD_STYLES.local;
}

export function createDefaultLayerVisibility(): LayerVisibility {
  const buildingTypes: Record<string, boolean> = {};
  for (const key of Object.keys(BUILDING_STYLES)) {
    buildingTypes[key] = true;
  }
  const roadClasses: Record<string, boolean> = {};
  for (const key of Object.keys(ROAD_STYLES)) {
    roadClasses[key] = true;
  }
  return {
    buildingTypes,
    roadClasses,
    showDistricts: true,
    showGrid: true,
    showMetro: true,
    showRaceRoutes: true,
  };
}
