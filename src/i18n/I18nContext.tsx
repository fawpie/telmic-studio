import React, { createContext, useContext, useMemo, useState } from 'react';
import { Language } from '../types/audio';
import { SmartTipEntry, TranslationBundle } from './types';
import { TR_TRANSLATIONS } from './tr';
import { EN_TRANSLATIONS } from './en';

interface I18nContextValue {
  lang: Language;
  setLang: (l: Language) => void;
  t: TranslationBundle;
  tooltipsEnabled: boolean;
  setTooltipsEnabled: (v: boolean) => void;
  guideBarEnabled: boolean;
  setGuideBarEnabled: (v: boolean) => void;
  activeTipKey: string | null;
  activeTip: SmartTipEntry | null;
  setActiveTipKey: (key: string | null) => void;
  shiftHeld: boolean;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Language>(() => {
    const saved = localStorage.getItem('telmic.lang');
    return saved === 'en' ? 'en' : 'tr';
  });
  const [tooltipsEnabled, setTooltipsEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('telmic.tooltips');
    return saved !== 'false';
  });
  const [guideBarEnabled, setGuideBarEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('telmic.guidebar');
    return saved !== 'false';
  });
  const [activeTipKey, setActiveTipKey] = useState<string | null>(null);
  const [shiftHeld, setShiftHeld] = useState(false);

  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftHeld(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftHeld(false);
    };
    const blur = () => setShiftHeld(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);

  const setLang = (l: Language) => {
    setLangState(l);
    localStorage.setItem('telmic.lang', l);
  };

  const handleSetTooltips = (v: boolean) => {
    setTooltipsEnabled(v);
    localStorage.setItem('telmic.tooltips', String(v));
  };

  const handleSetGuideBar = (v: boolean) => {
    setGuideBarEnabled(v);
    localStorage.setItem('telmic.guidebar', String(v));
  };

  const t = lang === 'en' ? EN_TRANSLATIONS : TR_TRANSLATIONS;
  const activeTip = activeTipKey ? t.tips[activeTipKey] ?? null : null;

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      setLang,
      t,
      tooltipsEnabled,
      setTooltipsEnabled: handleSetTooltips,
      guideBarEnabled,
      setGuideBarEnabled: handleSetGuideBar,
      activeTipKey,
      activeTip,
      setActiveTipKey,
      shiftHeld,
    }),
    [lang, t, tooltipsEnabled, guideBarEnabled, activeTipKey, activeTip, shiftHeld]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used within I18nProvider');
  return ctx;
}
