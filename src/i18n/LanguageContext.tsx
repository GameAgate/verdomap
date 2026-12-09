import React, { createContext, useCallback, useContext, useMemo } from 'react';
import {
  AppLanguage,
  BUILDING_TYPE_LABELS,
  ROAD_CLASS_LABELS,
  toZhCn,
  TranslationKey,
  TRANSLATIONS,
} from './translations';

interface LanguageContextValue {
  language: AppLanguage;
  t: (key: TranslationKey) => string;
  localizeText: (text: string) => string;
  getBuildingLabel: (type: string, fallback: string) => string;
  getRoadLabel: (roadClass: string, fallback: string) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  language: 'zh-TW',
  t: (key) => TRANSLATIONS['zh-TW'][key],
  localizeText: (text) => text,
  getBuildingLabel: (_type, fallback) => fallback,
  getRoadLabel: (_roadClass, fallback) => fallback,
});

interface LanguageProviderProps {
  language: AppLanguage;
  children: React.ReactNode;
}

export const LanguageProvider: React.FC<LanguageProviderProps> = ({ language, children }) => {
  const t = useCallback(
    (key: TranslationKey): string => TRANSLATIONS[language][key] ?? TRANSLATIONS['zh-TW'][key],
    [language]
  );

  const localizeText = useCallback(
    (text: string): string => {
      if (language === 'zh-CN') return toZhCn(text);
      return text;
    },
    [language]
  );

  const getBuildingLabel = useCallback(
    (type: string, fallback: string): string => {
      const mapped = BUILDING_TYPE_LABELS[language][type];
      if (mapped) return mapped;
      return language === 'zh-CN' ? toZhCn(fallback) : fallback;
    },
    [language]
  );

  const getRoadLabel = useCallback(
    (roadClass: string, fallback: string): string => {
      const mapped = ROAD_CLASS_LABELS[language][roadClass];
      if (mapped) return mapped;
      return language === 'zh-CN' ? toZhCn(fallback) : fallback;
    },
    [language]
  );

  const value = useMemo(
    () => ({ language, t, localizeText, getBuildingLabel, getRoadLabel }),
    [getBuildingLabel, getRoadLabel, language, localizeText, t]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export function useI18n(): LanguageContextValue {
  return useContext(LanguageContext);
}
