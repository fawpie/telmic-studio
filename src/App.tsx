import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActiveTab,
  AudioDeviceInfo,
  AudioTelemetry,
  BusState,
  DspChainConfig,
  DspPreset,
  MixerChannelId,
  MixerChannelState,
  PhoneConnectionStatus,
  ViewMode,
} from './types/audio';
import { BUILTIN_PRESETS, createDefaultDspConfig } from './audio/presets';
import { studioAudioEngine } from './audio/audioEngine';
import { TopBar } from './components/TopBar';
import { MixerPanel } from './components/MixerPanel';
import { DspRack } from './components/DspRack';
import { PhoneConnectPanel } from './components/PhoneConnectPanel';
import { VbCableWizardModal } from './components/VbCableWizardModal';
import { EditorPreviewPanel } from './components/EditorPreviewPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { StudioGuideBar } from './components/SmartTooltip';
import { useI18n } from './i18n/I18nContext';

const INITIAL_TELEMETRY: AudioTelemetry = {
  inputPeakDb: -96,
  inputRmsDb: -96,
  outputPeakDb: -96,
  outputRmsDb: -96,
  momentaryLufs: -70,
  gateOpen: true,
  compGrDb: 0,
  deEsserGrDb: 0,
  limiterGrDb: 0,
  agcGainDb: 0,
  rnnoiseActive: false,
  rnnoiseVad: 0,
  aiEngineActive: 'none',
  dfReady: false,
  clickSuppressedDb: 0,
  clicksBlockedCount: 0,
  jitterMs: 0,
  underruns: 0,
  overruns: 0,
  channelPeaks: { phone: -96, pcMic: -96, system: -96, soundboard: -96 },
  busPeaks: { B1: -96, A1: -96, REC: -96 },
};

const INITIAL_CHANNELS: Record<MixerChannelId, MixerChannelState> = {
  phone: {
    id: 'phone',
    gainDb: 0,
    pan: 0,
    muted: false,
    solo: false,
    dspEnabled: true,
    routeB1: true,
    routeA1: false,
    routeRec: true,
    active: true,
  },
  pcMic: {
    id: 'pcMic',
    gainDb: 0,
    pan: 0,
    muted: false,
    solo: false,
    dspEnabled: true,
    routeB1: true,
    routeA1: false,
    routeRec: true,
    active: false,
  },
  system: {
    id: 'system',
    gainDb: -6,
    pan: 0,
    muted: false,
    solo: false,
    dspEnabled: false,
    routeB1: false,
    routeA1: true,
    routeRec: false,
    active: false,
  },
  soundboard: {
    id: 'soundboard',
    gainDb: -3,
    pan: 0,
    muted: false,
    solo: false,
    dspEnabled: false,
    routeB1: true,
    routeA1: true,
    routeRec: true,
    active: false,
  },
};

const INITIAL_BUSES: Record<'B1' | 'A1' | 'REC', BusState> = {
  B1: { id: 'B1', gainDb: 0, muted: false, deviceId: '' },
  A1: { id: 'A1', gainDb: -3, muted: false, deviceId: '' },
  REC: { id: 'REC', gainDb: 0, muted: false, deviceId: '' },
};

function loadSavedCustomPresets(): DspPreset[] {
  try {
    const raw = localStorage.getItem('telmic.customPresets');
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return [];
}

const DSP_STORAGE_VERSION = 'v5-df3-verified';

function loadInitialDsp(): DspChainConfig {
  const def = createDefaultDspConfig();
  try {
    const ver = localStorage.getItem('telmic.dspVersion');
    if (ver !== DSP_STORAGE_VERSION) {
      localStorage.setItem('telmic.dspVersion', DSP_STORAGE_VERSION);
      localStorage.setItem('telmic.dspConfig', JSON.stringify(def));
      return def;
    }
    const raw = localStorage.getItem('telmic.dspConfig');
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...def,
        ...parsed,
        aiNoise: { ...def.aiNoise, ...(parsed.aiNoise || {}) },
        noiseGate: { ...def.noiseGate, ...(parsed.noiseGate || {}) },
        parametricEq: { ...def.parametricEq, ...(parsed.parametricEq || {}) },
        graphicEq: { ...def.graphicEq, ...(parsed.graphicEq || {}) },
        deEsser: { ...def.deEsser, ...(parsed.deEsser || {}) },
        compressor: { ...def.compressor, ...(parsed.compressor || {}) },
        agc: { ...def.agc, ...(parsed.agc || {}) },
        pitchFormant: { ...def.pitchFormant, ...(parsed.pitchFormant || {}) },
        reverbDelay: { ...def.reverbDelay, ...(parsed.reverbDelay || {}) },
        stereoPan: { ...def.stereoPan, ...(parsed.stereoPan || {}) },
        limiter: { ...def.limiter, ...(parsed.limiter || {}) },
      };
    }
  } catch { /* ignore */ }
  return def;
}

export const App: React.FC = () => {
  const { lang } = useI18n();
  const [activeTab, setActiveTab] = useState<ActiveTab>('studio');
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    return localStorage.getItem('telmic.viewMode') === 'easy' ? 'easy' : 'pro';
  });

  const [customPresets, setCustomPresets] = useState<DspPreset[]>(loadSavedCustomPresets);
  const allPresets = [...BUILTIN_PRESETS, ...customPresets];
  const [activePresetId, setActivePresetId] = useState<string>('youtube-natural');

  const [dspConfig, setDspConfig] = useState<DspChainConfig>(loadInitialDsp);
  const [abSlot, setAbSlot] = useState<'A' | 'B'>('A');
  const abStoreRef = useRef<{ A: DspChainConfig; B: DspChainConfig }>({
    A: dspConfig,
    B: BUILTIN_PRESETS[1].config,
  });

  const [channels, setChannels] = useState<Record<MixerChannelId, MixerChannelState>>(INITIAL_CHANNELS);
  const [buses, setBuses] = useState<Record<'B1' | 'A1' | 'REC', BusState>>(INITIAL_BUSES);
  const [devices, setDevices] = useState<AudioDeviceInfo[]>([]);
  const [telemetry, setTelemetry] = useState<AudioTelemetry>(INITIAL_TELEMETRY);
  const [audioStarted, setAudioStarted] = useState(false);
  const [testToneOn, setTestToneOn] = useState(false);

  const [phoneStatus, setPhoneStatus] = useState<PhoneConnectionStatus | null>(null);
  const [jitterTargetMs, setJitterTargetMs] = useState<number>(() => {
    const saved = Number(localStorage.getItem('telmic.jitterMs'));
    return Number.isFinite(saved) && saved >= 8 && saved <= 80 ? saved : 24;
  });
  const [vbWizardOpen, setVbWizardOpen] = useState(false);

  const hasVbCable = devices.some((d) => d.kind === 'audiooutput' && d.isVbCable);

  const refreshDevices = useCallback(async () => {
    const list = await studioAudioEngine.listAudioDevices();
    setDevices(list);

    const vbOut = list.find((d) => d.kind === 'audiooutput' && d.isVbCable);
    if (vbOut) {
      setBuses((prev) => {
        if (prev.B1.deviceId) return prev;
        const next = { ...prev, B1: { ...prev.B1, deviceId: vbOut.deviceId } };
        studioAudioEngine.applyBusStates(next);
        return next;
      });
    }
  }, []);

  const startAudioEngine = useCallback(async () => {
    try {
      await studioAudioEngine.init(dspConfig, channels, buses);
      studioAudioEngine.setPhoneJitterMs(jitterTargetMs);
      setAudioStarted(true);
      await refreshDevices();
    } catch (err) {
      console.error('[App] Audio init failed:', err);
    }
  }, [dspConfig, channels, buses, jitterTargetMs, refreshDevices]);

  // Auto-init audio engine & subscribe to Electron phone IPC
  useEffect(() => {
    startAudioEngine();

    const unsubTele = studioAudioEngine.onTelemetry((t) => setTelemetry(t));

    const unsubStatus = window.telmic?.onPhoneStatus((st) => setPhoneStatus(st));
    const unsubPcm = window.telmic?.onPhonePcm((buf, sr, ch) => {
      studioAudioEngine.pushPhonePcmInt16(buf, sr, ch);
    });

    window.telmic?.getPhoneStatus().then((st) => {
      if (st) setPhoneStatus(st);
    });

    const onDeviceChange = () => refreshDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);

    return () => {
      unsubTele();
      unsubStatus?.();
      unsubPcm?.();
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
    };
  }, []);

  // Push DSP changes to AudioWorklet & persist
  const handleDspChange = (next: DspChainConfig) => {
    setDspConfig(next);
    abStoreRef.current[abSlot] = next;
    studioAudioEngine.updateDspConfig(next);
    try {
      localStorage.setItem('telmic.dspConfig', JSON.stringify(next));
    } catch { /* ignore */ }
  };

  const handleSelectPreset = (id: string) => {
    const found = allPresets.find((p) => p.id === id);
    if (!found) return;
    setActivePresetId(id);
    const cloned: DspChainConfig = JSON.parse(JSON.stringify(found.config));
    handleDspChange(cloned);
  };

  const handleSaveCustomPreset = () => {
    const defaultName = lang === 'en' ? `My Studio Profile ${customPresets.length + 1}` : `Özel Profilim ${customPresets.length + 1}`;
    const name = window.prompt(lang === 'en' ? 'Preset name:' : 'Yeni profil adı:', defaultName);
    if (!name || !name.trim()) return;
    const newPreset: DspPreset = {
      id: `custom-${Date.now()}`,
      nameTr: name.trim(),
      nameEn: name.trim(),
      descriptionTr: 'Kullanıcı tarafından kaydedilen özel DSP profili.',
      descriptionEn: 'User saved custom DSP profile.',
      config: JSON.parse(JSON.stringify(dspConfig)),
    };
    const nextList = [...customPresets, newPreset];
    setCustomPresets(nextList);
    setActivePresetId(newPreset.id);
    localStorage.setItem('telmic.customPresets', JSON.stringify(nextList));
  };

  const handleToggleAb = () => {
    const nextSlot = abSlot === 'A' ? 'B' : 'A';
    abStoreRef.current[abSlot] = dspConfig;
    const restored = abStoreRef.current[nextSlot];
    setAbSlot(nextSlot);
    setDspConfig(restored);
    studioAudioEngine.updateDspConfig(restored);
  };

  const handleUpdateChannel = (id: MixerChannelId, patch: Partial<MixerChannelState>) => {
    setChannels((prev) => {
      const next = { ...prev, [id]: { ...prev[id], ...patch } };
      studioAudioEngine.applyMixerStates(next);
      return next;
    });
  };

  const handleTogglePcMic = async (enabled: boolean, deviceId?: string) => {
    if (!audioStarted) await startAudioEngine();
    const ok = await studioAudioEngine.setPcMicInput(enabled, deviceId);
    handleUpdateChannel('pcMic', { active: enabled && ok, deviceId });
    if (enabled && ok) await refreshDevices();
  };

  const handleToggleSystemAudio = async (enabled: boolean) => {
    if (!audioStarted) await startAudioEngine();
    const ok = await studioAudioEngine.setSystemAudioInput(enabled);
    handleUpdateChannel('system', { active: enabled && ok });
  };

  const handleUpdateBus = (id: 'B1' | 'A1' | 'REC', patch: Partial<BusState>) => {
    setBuses((prev) => {
      const next = { ...prev, [id]: { ...prev[id], ...patch } };
      studioAudioEngine.applyBusStates(next);
      return next;
    });
  };

  const handleToggleTestTone = async () => {
    if (!audioStarted) await startAudioEngine();
    const next = !testToneOn;
    setTestToneOn(next);
    studioAudioEngine.toggleTestTone(next);
  };

  const handleViewMode = (m: ViewMode) => {
    setViewMode(m);
    localStorage.setItem('telmic.viewMode', m);
  };

  return (
    <div className="studio-shell">
      <TopBar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        audioStarted={audioStarted}
        onStartAudio={startAudioEngine}
        phoneStatus={phoneStatus}
        hasVbCable={hasVbCable}
        onOpenVbWizard={() => setVbWizardOpen(true)}
      />

      {activeTab === 'studio' && (
        <div className="workspace">
          <MixerPanel
            channels={channels}
            buses={buses}
            telemetry={telemetry}
            devices={devices}
            phoneStatus={phoneStatus}
            testToneOn={testToneOn}
            onToggleTestTone={handleToggleTestTone}
            onUpdateChannel={handleUpdateChannel}
            onTogglePcMic={handleTogglePcMic}
            onToggleSystemAudio={handleToggleSystemAudio}
            onUpdateBus={handleUpdateBus}
            onOpenVbWizard={() => setVbWizardOpen(true)}
          />
          <DspRack
            config={dspConfig}
            viewMode={viewMode}
            setViewMode={handleViewMode}
            presets={allPresets}
            activePresetId={activePresetId}
            onSelectPreset={handleSelectPreset}
            onSaveCustomPreset={handleSaveCustomPreset}
            abSlot={abSlot}
            onToggleAb={handleToggleAb}
            onToggleMasterBypass={() =>
              handleDspChange({ ...dspConfig, masterBypass: !dspConfig.masterBypass })
            }
            telemetry={telemetry}
            onChange={handleDspChange}
          />
        </div>
      )}

      {activeTab === 'phone' && (
        <PhoneConnectPanel
          status={phoneStatus}
          telemetry={telemetry}
          jitterTargetMs={jitterTargetMs}
          onChangeJitterTarget={(ms) => {
            setJitterTargetMs(ms);
            localStorage.setItem('telmic.jitterMs', String(ms));
            studioAudioEngine.setPhoneJitterMs(ms);
          }}
          onRefreshAdb={async () => {
            const st = await window.telmic?.refreshAdb();
            if (st) setPhoneStatus(st);
          }}
          onRestartAdb={async () => {
            const st = await window.telmic?.restartAdb();
            if (st) setPhoneStatus(st);
          }}
          onLaunchOnPhone={async (serial) => {
            if (!window.telmic) return { ok: false, error: 'Electron bridge unavailable' };
            return window.telmic.openPhoneBrowser(serial);
          }}
          onInstallApk={async (serial) => {
            if (!window.telmic) return { ok: false, error: 'Electron bridge unavailable' };
            return window.telmic.installPhoneApk(serial);
          }}
          onOpenApkFolder={() => {
            window.telmic?.openApkFolder();
          }}
        />
      )}

      {activeTab === 'editor' && <EditorPreviewPanel />}

      {activeTab === 'settings' && (
        <SettingsPanel
          onRefreshDevices={refreshDevices}
          onOpenVbWizard={() => setVbWizardOpen(true)}
        />
      )}

      <StudioGuideBar />

      <VbCableWizardModal
        open={vbWizardOpen}
        hasVbCable={hasVbCable}
        onClose={() => setVbWizardOpen(false)}
        onRefreshDevices={refreshDevices}
      />
    </div>
  );
};

export default App;
