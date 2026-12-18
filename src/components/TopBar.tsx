import React from 'react';
import { ActiveTab, AudioExportFormat, PhoneConnectionStatus } from '../types/audio';
import { AUDIO_EXPORT_FORMATS, formatShortDuration } from '../audio/editorTypes';
import { useI18n } from '../i18n/I18nContext';
import { SmartTooltip } from './SmartTooltip';
import {
  Activity,
  ArrowDownToLine,
  Cable,
  Circle,
  HelpCircle,
  Mic,
  MicOff,
  Scissors,
  Settings,
  Sliders,
  Smartphone,
  Square,
} from 'lucide-react';

interface TopBarProps {
  activeTab: ActiveTab;
  setActiveTab: (t: ActiveTab) => void;
  audioStarted: boolean;
  onStartAudio: () => void;
  phoneStatus: PhoneConnectionStatus | null;
  hasVbCable: boolean;
  onOpenVbWizard: () => void;
  phoneMuted: boolean;
  onTogglePhoneMute: () => void;
  recording: boolean;
  recordingSec: number;
  recFormat: AudioExportFormat;
  setRecFormat: (f: AudioExportFormat) => void;
  onToggleRecord: () => void;
  onHideToTray: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  setActiveTab,
  audioStarted,
  onStartAudio,
  phoneStatus,
  hasVbCable,
  onOpenVbWizard,
  phoneMuted,
  onTogglePhoneMute,
  recording,
  recordingSec,
  recFormat,
  setRecFormat,
  onToggleRecord,
  onHideToTray,
}) => {
  const { lang, setLang, t, tooltipsEnabled, setTooltipsEnabled } = useI18n();
  const isEn = lang === 'en';

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand-mark">
          <div className="brand-logo">
            <Mic size={13} strokeWidth={2.3} />
          </div>
          <span className="brand-title">{t.appName}</span>
        </div>

        {/* Sleek Floating Pill-Rail Navigation */}
        <nav className="nav-rail" aria-label="Main navigation">
          <button
            className={`nav-pill ${activeTab === 'studio' ? 'active' : ''}`}
            onClick={() => setActiveTab('studio')}
          >
            <Sliders size={13} />
            <span>{t.tabs.studio}</span>
          </button>
          <button
            className={`nav-pill ${activeTab === 'phone' ? 'active' : ''}`}
            onClick={() => setActiveTab('phone')}
          >
            <Smartphone size={13} />
            <span>{t.tabs.phone}</span>
            {phoneStatus?.connected && <span className="nav-dot green" />}
          </button>
          <button
            className={`nav-pill ${activeTab === 'editor' ? 'active' : ''}`}
            onClick={() => setActiveTab('editor')}
          >
            <Scissors size={13} />
            <span>{t.tabs.editor}</span>
          </button>
          <button
            className={`nav-pill ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => setActiveTab('settings')}
          >
            <Settings size={13} />
            <span>{t.tabs.settings}</span>
          </button>
        </nav>
      </div>

      <div className="topbar-right">
        {!audioStarted && (
          <button className="btn btn-primary btn-xs" onClick={onStartAudio}>
            <Activity size={12} />
            <span>{t.topBar.startAudio}</span>
          </button>
        )}

        {/* Inline Quick-Record & Format Capsule */}
        <SmartTooltip tipKey="editor.recFormat">
          <div className={`rec-capsule ${recording ? 'live' : ''}`}>
            <button
              className="rec-capsule-btn"
              onClick={onToggleRecord}
              title={recording ? (isEn ? 'Stop Recording' : 'Kaydı Durdur') : (isEn ? 'Start Studio Recording' : 'Stüdyo Kaydı Başlat')}
            >
              {recording ? <Square size={10} fill="currentColor" /> : <Circle size={10} fill="currentColor" />}
              <span>{recording ? formatShortDuration(recordingSec) : 'REC'}</span>
            </button>
            <select
              className="rec-capsule-select"
              value={recFormat}
              disabled={recording}
              onChange={(e) => setRecFormat(e.target.value as AudioExportFormat)}
              aria-label="Recording format"
            >
              {AUDIO_EXPORT_FORMATS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.id.toUpperCase()}
                </option>
              ))}
            </select>
          </div>
        </SmartTooltip>

        {/* Quick Mic Mute */}
        <button
          className={`btn btn-xs ${phoneMuted ? 'btn-danger' : ''}`}
          onClick={onTogglePhoneMute}
          title={phoneMuted ? (isEn ? 'Unmute Phone Mic' : 'Mikrofonu Aç') : (isEn ? 'Mute Phone Mic' : 'Mikrofonu Sustur')}
        >
          {phoneMuted ? <MicOff size={13} /> : <Mic size={13} />}
        </button>

        {/* Compact Phone + VB-CABLE Status Chips */}
        <button className="status-pill" onClick={() => setActiveTab('phone')}>
          <span className={`led ${phoneStatus?.connected ? 'green' : ''}`} />
          <span>
            {phoneStatus?.connected
              ? `${phoneStatus.channels === 2 ? 'Stereo' : 'Mono'} • ${phoneStatus.latencyMs || 3}ms`
              : isEn ? 'No Phone' : 'Telefon Yok'}
          </span>
        </button>

        <button className="status-pill" onClick={onOpenVbWizard} title={hasVbCable ? t.topBar.vbCableOk : t.topBar.vbCableMissing}>
          <Cable size={12} />
          <span className={`led ${hasVbCable ? 'green' : 'amber'}`} />
        </button>

        {/* Quick Send to Background / System Tray */}
        <SmartTooltip tipKey="app.tray">
          <button
            className="btn btn-xs"
            onClick={onHideToTray}
            title={isEn ? 'Run in Background (System Tray)' : 'Arka Plana Al (Sistem Tepsisi)'}
          >
            <ArrowDownToLine size={13} />
          </button>
        </SmartTooltip>

        <button
          className={`btn btn-xs ${tooltipsEnabled ? 'btn-active' : ''}`}
          onClick={() => setTooltipsEnabled(!tooltipsEnabled)}
          title={tooltipsEnabled ? t.topBar.tooltipsOn : t.topBar.tooltipsOff}
        >
          <HelpCircle size={13} />
        </button>

        <button
          className="btn btn-xs"
          onClick={() => setLang(lang === 'tr' ? 'en' : 'tr')}
        >
          {lang.toUpperCase()}
        </button>
      </div>
    </header>
  );
};
