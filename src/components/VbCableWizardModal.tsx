import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import { Cable, CheckCircle2, Download, RefreshCw, Settings, X } from 'lucide-react';

interface VbCableWizardModalProps {
  open: boolean;
  hasVbCable: boolean;
  onClose: () => void;
  onRefreshDevices: () => void;
}

export const VbCableWizardModal: React.FC<VbCableWizardModalProps> = ({
  open,
  hasVbCable,
  onClose,
  onRefreshDevices,
}) => {
  const { t } = useI18n();
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Cable size={17} color="#9aa1ae" />
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{t.vbWizard.title}</h3>
          </div>
          <button className="btn btn-xs" onClick={onClose}>
            <X size={13} />
          </button>
        </div>

        <p style={{ margin: 0, color: '#9aa1ae', lineHeight: 1.5 }}>{t.vbWizard.subtitle}</p>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 12px',
            borderRadius: 6,
            background: '#101216',
            border: `1px solid ${hasVbCable ? '#38b27b' : '#d49a3a'}`,
            color: hasVbCable ? '#c7e8d8' : '#ebd09d',
          }}
        >
          {hasVbCable && <CheckCircle2 size={16} color="#38b27b" />}
          <span>{hasVbCable ? t.vbWizard.detectedBanner : t.vbWizard.missingBanner}</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {[
            { title: t.vbWizard.step1Title, desc: t.vbWizard.step1Desc },
            { title: t.vbWizard.step2Title, desc: t.vbWizard.step2Desc },
            { title: t.vbWizard.step3Title, desc: t.vbWizard.step3Desc },
          ].map((s) => (
            <div
              key={s.title}
              style={{
                background: '#1a1d22',
                border: '1px solid #252932',
                borderRadius: 6,
                padding: '9px 11px',
              }}
            >
              <div style={{ fontWeight: 600, color: '#eceef2', marginBottom: 2 }}>{s.title}</div>
              <div style={{ fontSize: 11.5, color: '#9aa1ae', lineHeight: 1.45 }}>{s.desc}</div>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
          <button className="btn btn-primary" onClick={() => window.telmic?.openExternalUrl('https://vb-audio.com/Cable/')}>
            <Download size={13} />
            <span>{t.vbWizard.downloadBtn}</span>
          </button>
          <button className="btn" onClick={() => window.telmic?.openWindowsSoundSettings()}>
            <Settings size={13} />
            <span>{t.vbWizard.openSoundBtn}</span>
          </button>
          <button className="btn" onClick={onRefreshDevices}>
            <RefreshCw size={13} />
            <span>{t.vbWizard.refreshDevicesBtn}</span>
          </button>
          <button className="btn" style={{ marginLeft: 'auto' }} onClick={onClose}>
            {t.vbWizard.closeBtn}
          </button>
        </div>
      </div>
    </div>
  );
};
