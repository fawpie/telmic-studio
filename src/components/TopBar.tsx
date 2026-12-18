import React from 'react';
import { ActiveTab, PhoneConnectionStatus } from '../types/audio';
import { useI18n } from '../i18n/I18nContext';
import {
  Activity,
  Cable,
  HelpCircle,
  Mic,
  Scissors,
  Settings,
  Sliders,
  Smartphone,
} from 'lucide-react';

interface TopBarProps {
  activeTab: ActiveTab;
  setActiveTab: (t: ActiveTab) => void;
  audioStarted: boolean;
  onStartAudio: () => void;
  phoneStatus: PhoneConnectionStatus | null;
  hasVbCable: boolean;
  onOpenVbWizard: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  setActiveTab,
  audioStarted,
  onStartAudio,
  phoneStatus,
  hasVbCable,
  onOpenVbWizard,
}) => {
  const { lang, setLang, t, tooltipsEnabled, setTooltipsEnabled } = useI18n();

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand-mark">
          <div className="brand-logo">
            <Mic size={14} strokeWidth={2.2} />
          </div>
          <span className="brand-title">{t.appName}</span>
        </div>

        <nav className="nav-tabs">
          <button
            className={`nav-tab ${activeTab === 'studio' ? 'active' : ''}`}
            onClick={() => setActiveTab('studio')}
          >
            <Sliders size={13} />
            <span>{t.tabs.studio}</span>
          </button>
          <button
            className={`nav-tab ${activeTab === 'phone' ? 'active' : ''}`}
            onClick={() => setActiveTab('phone')}
          >
            <Smartphone size={13} />
            <span>{t.tabs.phone}</span>
          </button>
          <button
            className={`nav-tab ${activeTab === 'editor' ? 'active' : ''}`}
            onClick={() => setActiveTab('editor')}
          >
            <Scissors size={13} />
            <span>{t.tabs.editor}</span>
          </button>
          <button
            className={`nav-tab ${activeTab === 'settings' ? 'active' : ''}`}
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

        <button className="status-pill" onClick={() => setActiveTab('phone')}>
          <span className={`led ${phoneStatus?.connected ? 'green' : ''}`} />
          <span>
            {phoneStatus?.connected
              ? `${phoneStatus.channels === 2 ? 'Stereo' : 'Mono'} • ${phoneStatus.latencyMs || 3} ms`
              : t.topBar.phoneDisconnected}
          </span>
        </button>

        <button className="status-pill" onClick={onOpenVbWizard}>
          <Cable size={12} />
          <span>{hasVbCable ? t.topBar.vbCableOk : t.topBar.vbCableMissing}</span>
          <span className={`led ${hasVbCable ? 'green' : 'amber'}`} />
        </button>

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
