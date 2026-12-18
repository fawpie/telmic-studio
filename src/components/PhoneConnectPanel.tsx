import React, { useState } from 'react';
import { AudioTelemetry, PhoneConnectionStatus } from '../types/audio';
import { useI18n } from '../i18n/I18nContext';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  MicOff,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Usb,
  Wifi,
} from 'lucide-react';

interface PhoneConnectPanelProps {
  status: PhoneConnectionStatus | null;
  telemetry: AudioTelemetry;
  jitterTargetMs: number;
  onChangeJitterTarget: (ms: number) => void;
  onRefreshAdb: () => void;
  onRestartAdb: () => Promise<void>;
  onLaunchOnPhone: (serial?: string) => Promise<{ ok: boolean; error?: string }>;
  onInstallApk: (serial?: string) => Promise<{ ok: boolean; error?: string; message?: string }>;
  onOpenApkFolder: () => void;
}

export const PhoneConnectPanel: React.FC<PhoneConnectPanelProps> = ({
  status,
  telemetry,
  jitterTargetMs,
  onChangeJitterTarget,
  onRefreshAdb,
  onRestartAdb,
  onLaunchOnPhone,
  onInstallApk,
  onOpenApkFolder,
}) => {
  const { lang, t } = useI18n();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [installing, setInstalling] = useState(false);
  const [restartingAdb, setRestartingAdb] = useState(false);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch { /* ignore */ }
  };

  const handleInstallApk = async (serial?: string) => {
    setInstalling(true);
    setActionMsg(null);
    const res = await onInstallApk(serial);
    setInstalling(false);
    if (res.ok) {
      setActionMsg({
        ok: true,
        text: res.message || (lang === 'en' ? 'APK installed and launched on phone.' : 'TelMic Studio APK kuruldu ve telefonda açıldı.'),
      });
    } else {
      setActionMsg({ ok: false, text: res.error || 'APK install failed' });
    }
  };

  const handleLaunchBrowser = async (serial?: string) => {
    setActionMsg(null);
    const res = await onLaunchOnPhone(serial);
    if (!res.ok) {
      setActionMsg({ ok: false, text: res.error || 'Error' });
    } else {
      setActionMsg({ ok: true, text: lang === 'en' ? 'Opened browser client on phone.' : 'Tarayıcı istemcisi telefonda açıldı.' });
    }
  };

  const handleRestartAdb = async () => {
    setRestartingAdb(true);
    setActionMsg(null);
    await onRestartAdb();
    setRestartingAdb(false);
  };

  const channelBadge = status?.connected
    ? status.channels === 2
      ? 'STEREO 2ch'
      : 'MONO 1ch'
    : '--';

  return (
    <div className="page-container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>{t.phone.title}</h2>
          <p style={{ margin: '3px 0 0', color: '#9aa1ae', fontSize: 12.5 }}>{t.phone.subtitle}</p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {status?.phoneMuted && (
            <div className="status-pill" style={{ cursor: 'default' }}>
              <MicOff size={12} color="#d49a3a" />
              <span style={{ color: '#d49a3a' }}>{lang === 'en' ? 'Phone Muted' : 'Telefon Susturuldu'}</span>
            </div>
          )}
          <div className="status-pill" style={{ cursor: 'default' }}>
            <span className={`led ${status?.connected ? 'green' : ''}`} />
            <span style={{ color: '#eceef2' }}>
              {status?.connected
                ? `${status.clientName} • ${channelBadge}`
                : t.phone.waitingPhone}
            </span>
          </div>
        </div>
      </div>

      {/* Live Stream Stats */}
      <div className="telemetry-bar">
        <div className="tele-box">
          <span className="tele-label">{t.phone.statusTransport}</span>
          <span className="tele-val">{status?.connected ? status.transport : '--'}</span>
        </div>
        <div className="tele-box">
          <span className="tele-label">{lang === 'en' ? 'AUDIO FORMAT' : 'SES FORMATI'}</span>
          <span className="tele-val">
            {status?.connected ? `${channelBadge} • ${(status.sampleRate / 1000).toFixed(0)}kHz` : '--'}
          </span>
        </div>
        <div className="tele-box">
          <span className="tele-label">{t.phone.statusLatency}</span>
          <span className="tele-val">{status?.connected ? `${status.latencyMs || 3} ms` : '--'}</span>
        </div>
        <div className="tele-box">
          <span className="tele-label">{t.phone.statusPackets}</span>
          <span className="tele-val">{status?.packetsPerSec ?? 0}</span>
        </div>
        <div className="tele-box">
          <span className="tele-label">BUFFER / XRUN</span>
          <span className="tele-val">
            {telemetry.jitterMs.toFixed(1)} ms ({telemetry.underruns})
          </span>
        </div>
      </div>

      {/* Native Android APK Card */}
      <div className="studio-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Smartphone size={18} color="#9aa1ae" />
            <div>
              <strong style={{ fontSize: 13.5 }}>
                {lang === 'en'
                  ? 'Android Companion App (TelMicStudio.apk)'
                  : 'Android Uygulaması (TelMicStudio.apk)'}
              </strong>
              <div style={{ fontSize: 11.5, color: '#9aa1ae', marginTop: 2 }}>
                {lang === 'en'
                  ? 'Stereo 48kHz PCM, Keep Screen On, Mute, background screen-off streaming, USB ADB & Wi-Fi discovery.'
                  : 'Stereo 48 kHz PCM, Ekranı Açık Tut, Sustur (Mute), ekran kapalı kesintisiz çalışma, USB ADB ve Wi-Fi otomatik bulma.'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              className="btn btn-primary"
              disabled={!status?.apkAvailable || installing || !status?.adbDevices.some((d) => d.state === 'device')}
              onClick={() => handleInstallApk()}
            >
              <Download size={13} />
              <span>
                {installing
                  ? (lang === 'en' ? 'Installing...' : 'Kuruluyor...')
                  : (lang === 'en' ? 'Install & Launch via USB' : 'USB ile Telefona Kur & Aç')}
              </span>
            </button>
            <button className="btn" disabled={!status?.apkAvailable} onClick={onOpenApkFolder}>
              <FolderOpen size={13} />
              <span>{lang === 'en' ? 'Show APK File' : 'APK Dosyasını Göster'}</span>
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11.5, color: '#9aa1ae' }}>
            {lang === 'en' ? 'Wi-Fi APK Download:' : 'Wi-Fi APK İndirme Adresi:'}
          </span>
          <div className="code-pill" style={{ flex: 1, minWidth: 220 }}>
            {status?.apkDownloadUrl || 'http://192.168.1.x:47821/apk'}
          </div>
          <button className="btn btn-xs" onClick={() => copyText('apk', status?.apkDownloadUrl || '')}>
            {copiedKey === 'apk' ? <Check size={12} /> : <Copy size={12} />}
            <span>{copiedKey === 'apk' ? t.phone.copied : t.phone.copyUrl}</span>
          </button>
        </div>

        {actionMsg && (
          <div
            style={{
              fontSize: 12,
              padding: '8px 10px',
              borderRadius: 6,
              background: '#101216',
              border: `1px solid ${actionMsg.ok ? '#38b27b' : '#d94a56'}`,
              color: actionMsg.ok ? '#c7e8d8' : '#f3a6ad',
            }}
          >
            {actionMsg.text}
          </div>
        )}
      </div>

      <div className="two-col">
        {/* Card 1: USB ADB Devices */}
        <div className="studio-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Usb size={15} color="#9aa1ae" />
              <strong style={{ fontSize: 13 }}>{t.phone.usbCardTitle}</strong>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn btn-xs" onClick={onRefreshAdb}>
                <RefreshCw size={11} />
                <span>{t.phone.refreshAdb}</span>
              </button>
              <button className="btn btn-xs" onClick={handleRestartAdb} disabled={restartingAdb}>
                <RotateCcw size={11} />
                <span>{restartingAdb ? '...' : (lang === 'en' ? 'Restart ADB' : 'ADB Sıfırla')}</span>
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, color: '#9aa1ae' }}>
            <span className={`led ${status?.adbAvailable ? 'green' : 'red'}`} />
            <span>
              {status?.adbBundled
                ? (lang === 'en' ? 'Bundled platform-tools active (no PC ADB needed)' : 'Gömülü platform-tools aktif (PC\'de ADB gerekmez)')
                : status?.adbAvailable
                  ? (lang === 'en' ? 'System ADB active' : 'Sistem ADB aktif')
                  : t.phone.adbNotFound}
            </span>
          </div>

          {status?.adbError && (
            <div style={{ fontSize: 11, color: '#f3a6ad', background: '#101216', border: '1px solid #3c262a', padding: '7px 9px', borderRadius: 6 }}>
              {status.adbError}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <div className="section-header">{t.phone.adbDevicesTitle}</div>
            {!status || status.adbDevices.length === 0 ? (
              <div style={{ fontSize: 12, color: '#9aa1ae', background: '#101216', padding: 10, borderRadius: 6, border: '1px solid #252932' }}>
                {t.phone.noAdbDevices}
              </div>
            ) : (
              status.adbDevices.map((dev) => (
                <div
                  key={dev.serial}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                    background: '#101216',
                    padding: '9px 11px',
                    borderRadius: 6,
                    border: '1px solid #2c323e',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className={`led ${dev.state === 'device' ? 'green' : 'amber'}`} />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 12.5 }}>{dev.model || dev.serial}</div>
                      <div style={{ fontSize: 10.5, color: '#9aa1ae' }}>
                        {dev.serial} • {dev.state} • {dev.reverseReady ? 'Tunnel OK' : 'Pending'}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      className="btn btn-primary btn-xs"
                      disabled={dev.state !== 'device' || !status?.apkAvailable || installing}
                      onClick={() => handleInstallApk(dev.serial)}
                    >
                      <Download size={11} />
                      <span>{lang === 'en' ? 'Install APK' : 'APK Kur & Aç'}</span>
                    </button>
                    <button
                      className="btn btn-xs"
                      disabled={dev.state !== 'device'}
                      onClick={() => handleLaunchBrowser(dev.serial)}
                    >
                      <ExternalLink size={11} />
                      <span>{lang === 'en' ? 'Browser' : 'Tarayıcı'}</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Card 2: Wi-Fi QR (Browser Mode Fallback) */}
        <div className="studio-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Wifi size={15} color="#9aa1ae" />
            <strong style={{ fontSize: 13 }}>{t.phone.wifiCardTitle}</strong>
          </div>
          <p style={{ margin: 0, color: '#9aa1ae', fontSize: 12, lineHeight: 1.45 }}>{t.phone.wifiCardDesc}</p>

          <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
            {status?.qrDataUrl && (
              <img
                src={status.qrDataUrl}
                alt="QR Code"
                style={{
                  width: 132,
                  height: 132,
                  borderRadius: 8,
                  border: '1px solid #252932',
                  background: '#101216',
                }}
              />
            )}
            <div style={{ flex: 1, minWidth: 180, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="code-pill">{status?.wifiUrl || 'https://192.168.1.x:47822'}</div>
              <button className="btn btn-xs" onClick={() => copyText('wifi', status?.wifiUrl || '')}>
                {copiedKey === 'wifi' ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedKey === 'wifi' ? t.phone.copied : t.phone.copyUrl}</span>
              </button>
              <div style={{ fontSize: 11, color: '#9aa1ae', lineHeight: 1.4 }}>
                {t.phone.wifiCertTip}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Jitter Buffer Tuning */}
      <div className="studio-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <strong>{t.phone.jitterTitle} (ASRC)</strong>
            <div style={{ fontSize: 11.5, color: '#9aa1ae', marginTop: 2 }}>{t.phone.jitterDesc}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button className={`btn btn-xs ${jitterTargetMs <= 16 ? 'btn-active' : ''}`} onClick={() => onChangeJitterTarget(14)}>
              14 ms
            </button>
            <button className={`btn btn-xs ${jitterTargetMs > 16 && jitterTargetMs <= 30 ? 'btn-active' : ''}`} onClick={() => onChangeJitterTarget(24)}>
              24 ms ({lang === 'en' ? 'Recommended' : 'Önerilen'})
            </button>
            <button className={`btn btn-xs ${jitterTargetMs > 30 ? 'btn-active' : ''}`} onClick={() => onChangeJitterTarget(42)}>
              42 ms (Wi-Fi)
            </button>
            <span style={{ fontSize: 13.5, fontWeight: 600, minWidth: 46, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
              {jitterTargetMs} ms
            </span>
          </div>
        </div>
        <input
          type="range"
          className="h-slider"
          min={8}
          max={70}
          step={1}
          value={jitterTargetMs}
          onChange={(e) => onChangeJitterTarget(Number(e.target.value))}
        />
      </div>
    </div>
  );
};
