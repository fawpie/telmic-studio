import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import { studioAudioEngine } from '../audio/audioEngine';
import { Cable, Globe, HelpCircle, RefreshCw } from 'lucide-react';

interface SettingsPanelProps {
  onRefreshDevices: () => void;
  onOpenVbWizard: () => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  onRefreshDevices,
  onOpenVbWizard,
}) => {
  const {
    lang,
    setLang,
    t,
    tooltipsEnabled,
    setTooltipsEnabled,
    guideBarEnabled,
    setGuideBarEnabled,
  } = useI18n();

  return (
    <div className="page-container">
      <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>{t.settings.title}</h2>

      <div className="two-col">
        <div className="studio-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Globe size={15} color="#9aa1ae" />
            <strong>{t.settings.language}</strong>
          </div>
          <div className="segmented" style={{ width: 'fit-content' }}>
            <button className={lang === 'tr' ? 'active' : ''} onClick={() => setLang('tr')}>
              Türkçe (TR)
            </button>
            <button className={lang === 'en' ? 'active' : ''} onClick={() => setLang('en')}>
              English (EN)
            </button>
          </div>
        </div>

        <div className="studio-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <HelpCircle size={15} color="#9aa1ae" />
            <strong>{t.settings.guideLevel}</strong>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', color: '#c7cdd8' }}>
            <span>{t.settings.guideTooltipToggle}</span>
            <input
              type="checkbox"
              checked={tooltipsEnabled}
              onChange={(e) => setTooltipsEnabled(e.target.checked)}
            />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', color: '#c7cdd8' }}>
            <span>{t.settings.guideBottomBarToggle}</span>
            <input
              type="checkbox"
              checked={guideBarEnabled}
              onChange={(e) => setGuideBarEnabled(e.target.checked)}
            />
          </label>
        </div>
      </div>

      <div className="studio-card">
        <strong>{t.settings.audioEngineInfo}</strong>
        <div style={{ fontSize: 12, color: '#9aa1ae' }}>
          {t.settings.sampleRate}: <strong style={{ color: '#eceef2' }}>{studioAudioEngine.getSampleRate()} Hz</strong> (Float32 AudioWorklet + Stereo RNNoise + ASRC)
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
          <button className="btn" onClick={onRefreshDevices}>
            <RefreshCw size={13} />
            <span>{t.settings.refreshAudioDevices}</span>
          </button>
          <button className="btn" onClick={onOpenVbWizard}>
            <Cable size={13} />
            <span>{t.settings.openVbWizard}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
