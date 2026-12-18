import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActiveTab,
  AudioDeviceInfo,
  AudioExportFormat,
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
import { EditorClip, EditorTrack, TRACK_ACCENTS } from './audio/editorTypes';
import { interleaveStereoFloat32 } from './audio/offlineDsp';
import { TopBar } from './components/TopBar';
import { MixerPanel } from './components/MixerPanel';
import { DspRack } from './components/DspRack';
import { PhoneConnectPanel } from './components/PhoneConnectPanel';
import { VbCableWizardModal } from './components/VbCableWizardModal';
import { AudioEditorPanel } from './components/AudioEditorPanel';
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

const INITIAL_EDITOR_TRACKS: EditorTrack[] = [
  {
    id: 'tr-voice',
    name: 'Mikrofon (Efektli)',
    volumeDb: 0,
    pan: 0,
    muted: false,
    solo: false,
    viewMode: 'waveform',
    accent: TRACK_ACCENTS[0],
  },
  {
    id: 'tr-raw',
    name: 'Ham / Müzik',
    volumeDb: 0,
    pan: 0,
    muted: false,
    solo: false,
    viewMode: 'waveform',
    accent: TRACK_ACCENTS[1],
  },
];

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
  const [pcMicError, setPcMicError] = useState<string>('');

  const [phoneStatus, setPhoneStatus] = useState<PhoneConnectionStatus | null>(null);
  const [jitterTargetMs, setJitterTargetMs] = useState<number>(() => {
    const saved = Number(localStorage.getItem('telmic.jitterMs'));
    return Number.isFinite(saved) && saved >= 8 && saved <= 80 ? saved : 24;
  });
  const [vbWizardOpen, setVbWizardOpen] = useState(false);

  // System Tray & FFmpeg settings
  const [minimizeToTray, setMinimizeToTray] = useState(true);
  const [recordingsDir, setRecordingsDir] = useState('');
  const [ffmpegAvailable, setFfmpegAvailable] = useState(true);

  // Live Studio Recorder + Multi-Track Editor state (persists seamlessly across tab switches!)
  const [editorTracks, setEditorTracks] = useState<EditorTrack[]>(INITIAL_EDITOR_TRACKS);
  const [editorClips, setEditorClips] = useState<EditorClip[]>([]);
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [recFormat, setRecFormat] = useState<AudioExportFormat>(() => {
    return (localStorage.getItem('telmic.recFormat') as AudioExportFormat) || 'wav24';
  });
  const [recDual, setRecDual] = useState<boolean>(() => localStorage.getItem('telmic.recDual') === 'true');
  const [recAutoSave, setRecAutoSave] = useState<boolean>(() => localStorage.getItem('telmic.recAutoSave') !== 'false');

  const hasVbCable = devices.some((d) => d.kind === 'audiooutput' && d.isVbCable);

  const refreshDevices = useCallback(async () => {
    const list = await studioAudioEngine.listAudioDevices();
    setDevices(list);

    // Prefer standard 2ch "CABLE Input (VB-Audio Virtual Cable)" over "CABLE In 16ch" so CABLE Output / VoiceMeeter always receives stereo cleanly!
    const vbOut =
      list.find((d) => d.kind === 'audiooutput' && /cable\s*input/i.test(d.label) && !/16ch/i.test(d.label)) ||
      list.find((d) => d.kind === 'audiooutput' && d.isVbCable);
    if (vbOut) {
      setBuses((prev) => {
        if (prev.B1.deviceId) return prev;
        const next = { ...prev, B1: { ...prev.B1, deviceId: vbOut.deviceId } };
        studioAudioEngine.applyBusStates(next);
        return next;
      });
    }

    // If Windows default playback was hijacked by VB-CABLE, auto-route A1 monitor to real physical speakers/headphones
    const defaultOut = list.find((d) => d.kind === 'audiooutput' && d.deviceId === 'default');
    if (defaultOut?.isVbCable) {
      const realOut = list.find(
        (d) =>
          d.kind === 'audiooutput' &&
          !d.isVbCable &&
          d.deviceId !== 'default' &&
          d.deviceId !== 'communications'
      );
      if (realOut) {
        setBuses((prev) => {
          if (prev.A1.deviceId) return prev;
          const next = { ...prev, A1: { ...prev.A1, deviceId: realOut.deviceId } };
          studioAudioEngine.applyBusStates(next);
          return next;
        });
      }
    }

    // Auto-pick first real physical PC/external microphone (avoids accidentally grabbing VB-CABLE Output!)
    const realMic =
      list.find(
        (d) =>
          d.kind === 'audioinput' &&
          !d.isVbCable &&
          d.deviceId !== 'default' &&
          d.deviceId !== 'communications'
      ) || list.find((d) => d.kind === 'audioinput' && !d.isVbCable);
    if (realMic) {
      setChannels((prev) => {
        if (prev.pcMic.deviceId) return prev;
        return { ...prev, pcMic: { ...prev.pcMic, deviceId: realMic.deviceId } };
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

  const handleUpdateChannel = useCallback((id: MixerChannelId, patch: Partial<MixerChannelState>) => {
    setChannels((prev) => {
      const next = { ...prev, [id]: { ...prev[id], ...patch } };
      studioAudioEngine.applyMixerStates(next);
      if (id === 'phone' && typeof patch.muted === 'boolean') {
        window.telmic?.syncTrayState({ muted: patch.muted });
      }
      return next;
    });
  }, []);

  const handleToggleRecord = useCallback(async () => {
    if (!audioStarted) await startAudioEngine();

    if (!studioAudioEngine.isRecording()) {
      const ok = studioAudioEngine.startRecording(recDual);
      if (ok) {
        setRecording(true);
        setRecordingSec(0);
        window.telmic?.syncTrayState({ recording: true });
      }
      return;
    }

    setRecording(false);
    window.telmic?.syncTrayState({ recording: false });
    const takes = await studioAudioEngine.stopRecording();
    if (takes.processed.left.length < 256) return;

    const stampLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const addedClips: EditorClip[] = [];

    // Ensure Track 1 (Processed) & Track 2 (Raw) exist
    const t1Id = editorTracks[0]?.id || 'tr-voice';
    const t2Id = editorTracks[1]?.id || 'tr-raw';
    const existingT1End = editorClips
      .filter((c) => c.trackId === t1Id)
      .reduce((m, c) => Math.max(m, c.startSec + c.durationSec), 0);

    let savedProcPath: string | undefined;
    if (recAutoSave && window.telmic) {
      const res = await window.telmic.saveRecording({
        pcmBuffer: interleaveStereoFloat32(takes.processed.left, takes.processed.right),
        sampleRate: takes.processed.sampleRate,
        channels: 2,
        format: recFormat,
        bitrateKbps: 320,
        filePrefix: 'TelMic_Studio',
      });
      if (res.ok) savedProcPath = res.outputPath;
    }

    addedClips.push({
      id: `rec-proc-${Date.now()}`,
      trackId: t1Id,
      name: `Kayıt ${stampLabel} (${recFormat.toUpperCase()})`,
      startSec: existingT1End > 0 ? existingT1End + 0.25 : 0,
      offsetSec: 0,
      durationSec: takes.processed.durationSec,
      sampleRate: takes.processed.sampleRate,
      left: takes.processed.left,
      right: takes.processed.right,
      gainDb: 0,
      fadeInSec: 0,
      fadeOutSec: 0,
      sourcePath: savedProcPath,
    });

    if (takes.raw && takes.raw.left.length > 256) {
      let savedRawPath: string | undefined;
      if (recAutoSave && window.telmic) {
        const res = await window.telmic.saveRecording({
          pcmBuffer: interleaveStereoFloat32(takes.raw.left, takes.raw.right),
          sampleRate: takes.raw.sampleRate,
          channels: 2,
          format: recFormat,
          bitrateKbps: 320,
          filePrefix: 'TelMic_RAW',
        });
        if (res.ok) savedRawPath = res.outputPath;
      }
      addedClips.push({
        id: `rec-raw-${Date.now() + 1}`,
        trackId: t2Id,
        name: `HAM ${stampLabel}`,
        startSec: existingT1End > 0 ? existingT1End + 0.25 : 0,
        offsetSec: 0,
        durationSec: takes.raw.durationSec,
        sampleRate: takes.raw.sampleRate,
        left: takes.raw.left,
        right: takes.raw.right,
        gainDb: 0,
        fadeInSec: 0,
        fadeOutSec: 0,
        sourcePath: savedRawPath,
      });
    }

    setEditorClips((prev) => [...prev, ...addedClips]);
    setActiveTab('editor');
  }, [audioStarted, startAudioEngine, recDual, recAutoSave, recFormat, editorTracks, editorClips]);

  // Live recording timer ticker
  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(() => {
      setRecordingSec(studioAudioEngine.getRecordingDurationSec());
    }, 200);
    return () => clearInterval(id);
  }, [recording]);

  // Keep latest toggle handlers in ref for Electron System Tray IPC events
  const trayHandlersRef = useRef({ handleToggleRecord, handleUpdateChannel, phoneMuted: channels.phone.muted });
  trayHandlersRef.current = { handleToggleRecord, handleUpdateChannel, phoneMuted: channels.phone.muted };

  // Auto-init audio engine & subscribe to Electron IPCs
  useEffect(() => {
    startAudioEngine();

    const unsubTele = studioAudioEngine.onTelemetry((t) => setTelemetry(t));
    const unsubStatus = window.telmic?.onPhoneStatus((st) => setPhoneStatus(st));
    const unsubPcm = window.telmic?.onPhonePcm((buf, sr, ch) => {
      studioAudioEngine.pushPhonePcmInt16(buf, sr, ch);
    });
    const unsubTrayAction = window.telmic?.onTrayAction((action) => {
      if (action === 'toggle-mute') {
        trayHandlersRef.current.handleUpdateChannel('phone', {
          muted: !trayHandlersRef.current.phoneMuted,
        });
      } else if (action === 'toggle-record') {
        trayHandlersRef.current.handleToggleRecord();
      }
    });
    const unsubTrayMode = window.telmic?.onTrayModeChanged((enabled) => {
      setMinimizeToTray(enabled);
    });

    window.telmic?.getPhoneStatus().then((st) => {
      if (st) setPhoneStatus(st);
    });
    window.telmic?.getTraySettings().then((s) => {
      if (s) {
        setMinimizeToTray(s.minimizeToTray);
        setRecordingsDir(s.recordingsDir);
        setFfmpegAvailable(s.ffmpegAvailable);
      }
    });

    const onDeviceChange = () => refreshDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);

    return () => {
      unsubTele();
      unsubStatus?.();
      unsubPcm?.();
      unsubTrayAction?.();
      unsubTrayMode?.();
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

  const handleTogglePcMic = async (enabled: boolean, deviceId?: string) => {
    if (!audioStarted) await startAudioEngine();
    setPcMicError('');
    const targetId = deviceId !== undefined ? deviceId : channels.pcMic.deviceId;
    const res = await studioAudioEngine.setPcMicInput(enabled, targetId);
    if (!res.ok && enabled) {
      setPcMicError(res.error || 'Mikrofon açılamadı');
    }
    handleUpdateChannel('pcMic', {
      active: enabled && res.ok,
      deviceId: res.deviceId || targetId,
    });
    if (enabled && res.ok) await refreshDevices();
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
        phoneMuted={phoneStatus?.connected ? channels.phone.muted : (channels.pcMic.active ? channels.pcMic.muted : channels.phone.muted)}
        onTogglePhoneMute={() => {
          if (phoneStatus?.connected) {
            handleUpdateChannel('phone', { muted: !channels.phone.muted });
          } else if (channels.pcMic.active) {
            handleUpdateChannel('pcMic', { muted: !channels.pcMic.muted });
          } else {
            handleUpdateChannel('phone', { muted: !channels.phone.muted });
          }
        }}
        recording={recording}
        recordingSec={recordingSec}
        recFormat={recFormat}
        setRecFormat={(f) => {
          setRecFormat(f);
          localStorage.setItem('telmic.recFormat', f);
        }}
        onToggleRecord={handleToggleRecord}
        onHideToTray={() => window.telmic?.hideToTray()}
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
            onRefreshDevices={refreshDevices}
            pcMicError={pcMicError}
            recording={recording}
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

      {activeTab === 'editor' && (
        <AudioEditorPanel
          tracks={editorTracks}
          clips={editorClips}
          setTracks={setEditorTracks}
          setClips={setEditorClips}
          liveDspConfig={dspConfig}
          recording={recording}
          recordingSec={recordingSec}
          recFormat={recFormat}
          setRecFormat={(f) => {
            setRecFormat(f);
            localStorage.setItem('telmic.recFormat', f);
          }}
          recDual={recDual}
          setRecDual={(v) => {
            setRecDual(v);
            localStorage.setItem('telmic.recDual', String(v));
          }}
          recAutoSave={recAutoSave}
          setRecAutoSave={(v) => {
            setRecAutoSave(v);
            localStorage.setItem('telmic.recAutoSave', String(v));
          }}
          recordingsDir={recordingsDir}
          onToggleRecord={handleToggleRecord}
        />
      )}

      {activeTab === 'settings' && (
        <SettingsPanel
          onRefreshDevices={refreshDevices}
          onOpenVbWizard={() => setVbWizardOpen(true)}
          minimizeToTray={minimizeToTray}
          onToggleMinimizeToTray={async (enabled) => {
            const next = await window.telmic?.setMinimizeToTray(enabled);
            setMinimizeToTray(next ?? enabled);
          }}
          recordingsDir={recordingsDir}
          onPickRecordingsDir={async () => {
            const dir = await window.telmic?.pickRecordingsDir();
            if (dir) setRecordingsDir(dir);
          }}
          ffmpegAvailable={ffmpegAvailable}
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
