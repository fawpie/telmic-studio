import React from 'react';
import {
  AudioDeviceInfo,
  AudioTelemetry,
  BusState,
  MixerChannelId,
  MixerChannelState,
  PhoneConnectionStatus,
} from '../types/audio';
import { useI18n } from '../i18n/I18nContext';
import { VuMeter } from './VuMeter';
import { SmartTooltip } from './SmartTooltip';
import {
  Cable,
  Disc,
  Headphones,
  Mic,
  MonitorSpeaker,
  Radio,
  RefreshCw,
  Smartphone,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';

interface MixerPanelProps {
  channels: Record<MixerChannelId, MixerChannelState>;
  buses: Record<'B1' | 'A1' | 'REC', BusState>;
  telemetry: AudioTelemetry;
  devices: AudioDeviceInfo[];
  phoneStatus: PhoneConnectionStatus | null;
  testToneOn: boolean;
  onToggleTestTone: () => void;
  onUpdateChannel: (id: MixerChannelId, patch: Partial<MixerChannelState>) => void;
  onTogglePcMic: (enabled: boolean, deviceId?: string) => void;
  onToggleSystemAudio: (enabled: boolean) => void;
  onUpdateBus: (id: 'B1' | 'A1' | 'REC', patch: Partial<BusState>) => void;
  onOpenVbWizard: () => void;
  onRefreshDevices: () => void;
  pcMicError?: string;
  recording?: boolean;
}

export const MixerPanel: React.FC<MixerPanelProps> = ({
  channels,
  buses,
  telemetry,
  devices,
  phoneStatus,
  testToneOn,
  onToggleTestTone,
  onUpdateChannel,
  onTogglePcMic,
  onToggleSystemAudio,
  onUpdateBus,
  onOpenVbWizard,
  onRefreshDevices,
  pcMicError,
  recording,
}) => {
  const { t } = useI18n();
  // Sort real physical microphones first, putting virtual VB-CABLE loopback inputs last
  const inputDevices = [...devices.filter((d) => d.kind === 'audioinput')].sort(
    (a, b) => Number(a.isVbCable) - Number(b.isVbCable)
  );
  const outputDevices = devices.filter((d) => d.kind === 'audiooutput');
  const monitorOutputDevices = [...outputDevices].sort(
    (a, b) => Number(a.isVbCable) - Number(b.isVbCable)
  );
  const hasVbCable = outputDevices.some((d) => d.isVbCable);

  const channelMeta: Record<
    MixerChannelId,
    { label: string; sub: string; icon: React.ReactNode; live: boolean }
  > = {
    phone: {
      label: t.mixer.channels.phone,
      sub: phoneStatus?.connected ? phoneStatus.transport : t.mixer.channels.phoneSub,
      icon: <Smartphone size={13} color="#9aa1ae" />,
      live: Boolean(phoneStatus?.connected || testToneOn),
    },
    pcMic: {
      label: t.mixer.channels.pcMic,
      sub: t.mixer.channels.pcMicSub,
      icon: <Mic size={13} color="#9aa1ae" />,
      live: channels.pcMic.active,
    },
    system: {
      label: t.mixer.channels.system,
      sub: t.mixer.channels.systemSub,
      icon: <MonitorSpeaker size={13} color="#9aa1ae" />,
      live: channels.system.active,
    },
    soundboard: {
      label: t.mixer.channels.soundboard,
      sub: t.mixer.channels.soundboardSub,
      icon: <Sparkles size={13} color="#697180" />,
      live: false,
    },
  };

  return (
    <aside className="mixer-pane">
      <div className="section-header">
        <span>{t.mixer.inputs}</span>
        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <button
            className="btn btn-xs"
            onClick={onRefreshDevices}
            title="Ses cihazlarını yenile (Harici USB / Kulaklık mikrofonu)"
          >
            <RefreshCw size={11} />
          </button>
          <button
            className={`btn btn-xs ${testToneOn ? 'btn-active' : ''}`}
            onClick={onToggleTestTone}
            title="180Hz test signal"
          >
            <Radio size={11} />
            <span>{t.mixer.testTone}</span>
          </button>
        </div>
      </div>

      <div className="mixer-grid">
        {(['phone', 'pcMic', 'system', 'soundboard'] as MixerChannelId[]).map((id) => {
          const ch = channels[id];
          const meta = channelMeta[id];
          const peak = telemetry.channelPeaks[id] ?? -96;

          return (
            <div key={id} className={`channel-strip ${meta.live ? 'live' : ''}`}>
              <div className="strip-header-slot">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                  {meta.icon}
                  <span className="strip-name">{meta.label}</span>
                </div>
                <div className="strip-sub">{meta.sub}</div>

                <div style={{ width: '100%', marginTop: 4, display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'center' }}>
                  {id === 'pcMic' && (
                    <>
                      <button
                        className={`route-btn ${ch.active ? 'on' : ''}`}
                        style={{ width: '100%' }}
                        onClick={() => onTogglePcMic(!ch.active, ch.deviceId)}
                      >
                        {ch.active ? t.mixer.disableInput : t.mixer.enableInput}
                      </button>
                      <select
                        className="studio-select"
                        style={{ width: '100%', fontSize: 10, padding: '2px 4px' }}
                        value={ch.deviceId || ''}
                        onChange={(e) => {
                          const devId = e.target.value;
                          onUpdateChannel('pcMic', { deviceId: devId });
                          if (devId) {
                            // Selecting a PC/External microphone activates it immediately!
                            onTogglePcMic(true, devId);
                          } else if (ch.active) {
                            onTogglePcMic(true, '');
                          }
                        }}
                      >
                        <option value="">{t.mixer.selectDevice}</option>
                        {inputDevices.map((d) => (
                          <option key={d.deviceId} value={d.deviceId}>
                            {d.isVbCable ? `[VB] ${d.label}` : d.label}
                          </option>
                        ))}
                      </select>
                      {pcMicError && (
                        <div style={{ fontSize: 9.5, color: '#f3a6ad', textAlign: 'center', lineHeight: 1.2 }}>
                          {pcMicError}
                        </div>
                      )}
                    </>
                  )}

                  {id === 'system' && (
                    <SmartTooltip tipKey="mixer.system">
                      <button
                        className={`route-btn ${ch.active ? 'on' : ''}`}
                        style={{ width: '100%' }}
                        onClick={() => onToggleSystemAudio(!ch.active)}
                      >
                        {ch.active ? t.mixer.disableInput : t.mixer.enableInput}
                      </button>
                    </SmartTooltip>
                  )}

                  {id === 'phone' && (
                    <div
                      style={{
                        fontSize: 9.5,
                        fontWeight: 600,
                        padding: '2px 7px',
                        borderRadius: 4,
                        background: '#101216',
                        color: phoneStatus?.phoneMuted
                          ? '#d49a3a'
                          : phoneStatus?.connected
                            ? '#38b27b'
                            : '#697180',
                        border: '1px solid #252932',
                      }}
                    >
                      {phoneStatus?.phoneMuted
                        ? 'MUTE'
                        : phoneStatus?.connected
                          ? (phoneStatus.channels === 2 ? 'STEREO' : 'MONO')
                          : 'IDLE'}
                    </div>
                  )}

                  {id === 'soundboard' && (
                    <div style={{ fontSize: 9.5, color: '#697180', textAlign: 'center' }}>
                      {t.mixer.phase4Note}
                    </div>
                  )}
                </div>
              </div>

              <SmartTooltip tipKey="mixer.gain">
                <div className="fader-meter-row">
                  <div className="v-fader-wrap">
                    <input
                      type="range"
                      className="v-fader"
                      min={-48}
                      max={18}
                      step={0.5}
                      value={ch.gainDb}
                      onChange={(e) => onUpdateChannel(id, { gainDb: Number(e.target.value) })}
                      onDoubleClick={() => onUpdateChannel(id, { gainDb: 0 })}
                    />
                  </div>
                  <VuMeter db={peak} height={132} width={10} segments={20} />
                </div>
              </SmartTooltip>

              <div
                style={{
                  fontSize: 10.5,
                  fontVariantNumeric: 'tabular-nums',
                  color: '#c7cdd8',
                  fontWeight: 600,
                }}
              >
                {ch.gainDb <= -47.5 ? '-∞ dB' : `${ch.gainDb > 0 ? '+' : ''}${ch.gainDb.toFixed(1)} dB`}
              </div>

              <div className="route-grid">
                <SmartTooltip tipKey="mixer.b1">
                  <button
                    className={`route-btn ${ch.routeB1 ? 'on' : ''}`}
                    style={{ width: '100%' }}
                    onClick={() => onUpdateChannel(id, { routeB1: !ch.routeB1 })}
                  >
                    B1
                  </button>
                </SmartTooltip>
                <SmartTooltip tipKey="mixer.a1">
                  <button
                    className={`route-btn ${ch.routeA1 ? 'on' : ''}`}
                    style={{ width: '100%' }}
                    onClick={() => onUpdateChannel(id, { routeA1: !ch.routeA1 })}
                  >
                    A1
                  </button>
                </SmartTooltip>
                <SmartTooltip tipKey="mixer.rec">
                  <button
                    className={`route-btn ${ch.routeRec ? 'on' : ''}`}
                    style={{ width: '100%' }}
                    onClick={() => onUpdateChannel(id, { routeRec: !ch.routeRec })}
                  >
                    REC
                  </button>
                </SmartTooltip>
                <SmartTooltip tipKey="mixer.dsp">
                  <button
                    className={`route-btn ${ch.dspEnabled ? 'on' : ''}`}
                    style={{ width: '100%' }}
                    onClick={() => onUpdateChannel(id, { dspEnabled: !ch.dspEnabled })}
                  >
                    {t.mixer.dsp}
                  </button>
                </SmartTooltip>
              </div>

              <div className="route-grid">
                <SmartTooltip tipKey="mixer.mute">
                  <button
                    className={`route-btn ${ch.muted ? 'on-mute' : ''}`}
                    style={{ width: '100%' }}
                    onClick={() => onUpdateChannel(id, { muted: !ch.muted })}
                  >
                    {t.mixer.mute}
                  </button>
                </SmartTooltip>
                <SmartTooltip tipKey="mixer.solo">
                  <button
                    className={`route-btn ${ch.solo ? 'on-solo' : ''}`}
                    style={{ width: '100%' }}
                    onClick={() => onUpdateChannel(id, { solo: !ch.solo })}
                  >
                    {t.mixer.solo}
                  </button>
                </SmartTooltip>
              </div>
            </div>
          );
        })}
      </div>

      {/* Master Output Buses */}
      <div className="section-header" style={{ marginTop: 4 }}>
        <span>{t.mixer.outputs}</span>
        <span style={{ fontSize: 10.5, color: '#9aa1ae' }}>
          {telemetry.momentaryLufs > -68 ? `${telemetry.momentaryLufs.toFixed(1)} ${t.mixer.lufs}` : `-- ${t.mixer.lufs}`}
        </span>
      </div>

      <div className="bus-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Cable size={14} color="#9aa1ae" />
            <div>
              <div style={{ fontWeight: 600, fontSize: 12 }}>{t.mixer.buses.B1}</div>
              <div style={{ fontSize: 10, color: '#697180' }}>{t.mixer.buses.B1Sub}</div>
            </div>
          </div>
          <button
            className={`btn btn-xs ${buses.B1.muted ? 'btn-danger' : ''}`}
            onClick={() => onUpdateBus('B1', { muted: !buses.B1.muted })}
          >
            {buses.B1.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <select
            className="studio-select"
            style={{ flex: 1, fontSize: 11 }}
            value={buses.B1.deviceId}
            onChange={(e) => onUpdateBus('B1', { deviceId: e.target.value })}
          >
            <option value="">{t.mixer.noVbCableShort}</option>
            {outputDevices.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.isVbCable ? `[VB] ${d.label}` : d.label}
              </option>
            ))}
          </select>
          {!hasVbCable && (
            <button className="btn btn-xs btn-warn" onClick={onOpenVbWizard}>
              {t.mixer.setupVbCable}
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="range"
            className="h-slider"
            min={-48}
            max={12}
            step={0.5}
            value={buses.B1.gainDb}
            onChange={(e) => onUpdateBus('B1', { gainDb: Number(e.target.value) })}
            onDoubleClick={() => onUpdateBus('B1', { gainDb: 0 })}
          />
          <span style={{ fontSize: 11, minWidth: 46, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: '#9aa1ae' }}>
            {buses.B1.gainDb > 0 ? '+' : ''}{buses.B1.gainDb.toFixed(1)} dB
          </span>
        </div>
        <VuMeter db={telemetry.busPeaks.B1} orientation="horizontal" height={9} segments={28} />
      </div>

      <div className="bus-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Headphones size={14} color="#9aa1ae" />
            <div>
              <div style={{ fontWeight: 600, fontSize: 12 }}>{t.mixer.buses.A1}</div>
              <div style={{ fontSize: 10, color: '#697180' }}>{t.mixer.buses.A1Sub}</div>
            </div>
          </div>
          <button
            className={`btn btn-xs ${buses.A1.muted ? 'btn-danger' : ''}`}
            onClick={() => onUpdateBus('A1', { muted: !buses.A1.muted })}
          >
            {buses.A1.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
          </button>
        </div>

        <select
          className="studio-select"
          style={{ width: '100%', fontSize: 11 }}
          value={buses.A1.deviceId}
          onChange={(e) => onUpdateBus('A1', { deviceId: e.target.value })}
        >
          <option value="">Default System Output</option>
          {monitorOutputDevices.map((d) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.isVbCable ? `[VB] ${d.label}` : d.label}
            </option>
          ))}
        </select>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="range"
            className="h-slider"
            min={-48}
            max={12}
            step={0.5}
            value={buses.A1.gainDb}
            onChange={(e) => onUpdateBus('A1', { gainDb: Number(e.target.value) })}
            onDoubleClick={() => onUpdateBus('A1', { gainDb: 0 })}
          />
          <span style={{ fontSize: 11, minWidth: 46, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: '#9aa1ae' }}>
            {buses.A1.gainDb > 0 ? '+' : ''}{buses.A1.gainDb.toFixed(1)} dB
          </span>
        </div>
        <VuMeter db={telemetry.busPeaks.A1} orientation="horizontal" height={9} segments={28} />
      </div>

      <div className="bus-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Disc size={14} color="#9aa1ae" />
            <div>
              <div style={{ fontWeight: 600, fontSize: 12 }}>{t.mixer.buses.REC}</div>
              <div style={{ fontSize: 10, color: '#697180' }}>{t.mixer.buses.RECSub}</div>
            </div>
          </div>
          <span style={{ fontSize: 10, color: recording ? '#f08e96' : '#38b27b', fontWeight: 700 }}>
            {recording ? '● REC' : 'READY'}
          </span>
        </div>
        <VuMeter db={telemetry.busPeaks.REC} orientation="horizontal" height={8} segments={28} />
      </div>
    </aside>
  );
};
