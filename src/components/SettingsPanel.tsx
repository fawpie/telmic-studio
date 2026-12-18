import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import { studioAudioEngine } from '../audio/audioEngine';
import { ArrowDownToLine, Cable, FolderOpen, Globe, HelpCircle, Power, RefreshCw } from 'lucide-react';

interface SettingsPanelProps {
  onRefreshDevices: () => void;
  onOpenVbWizard: () => void;
  minimizeToTray: boolean;
  onToggleMinimizeToTray: (enabled: boolean) => void;
  recordingsDir: string;
  onPickRecordingsDir: () => void;
  ffmpegAvailable: boolean;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  onRefreshDevices,
  onOpenVbWizard,
  minimizeToTray,
  onToggleMinimizeToTray,
  recordingsDir,
  onPickRecordingsDir,
  ffmpegAvailable,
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
  const isEn = lang === 'en';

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

      {/* System Tray / Background Operation Card */}
      <div className="studio-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <ArrowDownToLine size={15} color="#4d8cf4" />
          <strong>{isEn ? 'Background Mode & System Tray' : 'Arka Planda Çalışma & Sistem Tepsisi'}</strong>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', color: '#c7cdd8' }}>
          <span>
            {isEn
              ? 'Minimize to Windows System Tray when closing window (keeps mic, AI noise filter & VB-CABLE live during games)'
              : 'Pencereyi kapatınca (X) uygulamayı kapatma, Sistem Tepsisine küçült (oyunlarda ve yayınlarda mikrofon arka planda kesintisiz çalışsın)'}
          </span>
          <input
            type="checkbox"
            checked={minimizeToTray}
            onChange={(e) => onToggleMinimizeToTray(e.target.checked)}
          />
        </label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
          <button className="btn" onClick={() => window.telmic?.hideToTray()}>
            <ArrowDownToLine size={13} />
            <span>{isEn ? 'Minimize to Tray Now' : 'Şimdi Arka Plana Al'}</span>
          </button>
          <button className="btn btn-danger" onClick={() => window.telmic?.quitApp()}>
            <Power size={13} />
            <span>{isEn ? 'Quit TelMic Studio Completely' : 'Uygulamadan Tamamen Çık'}</span>
          </button>
        </div>
      </div>

      {/* Recordings Folder Card */}
      <div className="studio-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <FolderOpen size={15} color="#9aa1ae" />
          <strong>{isEn ? 'Studio Recordings Folder' : 'Varsayılan Kayıt Klasörü'}</strong>
        </div>
        <div style={{ fontSize: 12, color: '#9aa1ae', wordBreak: 'break-all' }}>
          {recordingsDir || 'Documents\\TelMic Studio Recordings'}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn" onClick={onPickRecordingsDir}>
            <FolderOpen size={13} />
            <span>{isEn ? 'Change Folder' : 'Klasörü Değiştir'}</span>
          </button>
          {recordingsDir && (
            <button className="btn" onClick={() => window.telmic?.openPathInFolder(recordingsDir)}>
              <span>{isEn ? 'Open in Explorer' : 'Klasörü Aç'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="studio-card">
        <strong>{t.settings.audioEngineInfo}</strong>
        <div style={{ fontSize: 12, color: '#9aa1ae' }}>
          {t.settings.sampleRate}: <strong style={{ color: '#eceef2' }}>{studioAudioEngine.getSampleRate()} Hz</strong> (Float32 AudioWorklet • DeepFilterNet3 48kHz SIMD + Phase-Exact RNNoise + ASRC)
        </div>
        <div style={{ fontSize: 12, color: '#9aa1ae' }}>
          FFmpeg Media Engine:{' '}
          <strong style={{ color: ffmpegAvailable ? '#38b27b' : '#d49a3a' }}>
            {ffmpegAvailable ? (isEn ? 'Ready (11+ Audio Formats & MP4 Video Tools)' : 'Hazır (11+ Ses Formatı & MP4 Video Araçları)') : 'Missing'}
          </strong>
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
