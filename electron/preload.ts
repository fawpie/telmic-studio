import { contextBridge, ipcRenderer } from 'electron';
import type { AudioExportFormat, MediaProbeResult, PhoneConnectionStatus } from '../src/types/audio';

export interface TelMicBridgeApi {
  getPhoneStatus: () => Promise<PhoneConnectionStatus>;
  refreshAdb: () => Promise<PhoneConnectionStatus>;
  restartAdb: () => Promise<PhoneConnectionStatus>;
  openPhoneBrowser: (serial?: string) => Promise<{ ok: boolean; error?: string }>;
  installPhoneApk: (serial?: string) => Promise<{ ok: boolean; error?: string; message?: string }>;
  openApkFolder: () => Promise<void>;
  openExternalUrl: (url: string) => Promise<void>;
  openWindowsSoundSettings: () => Promise<void>;
  getSystemAudioSourceId: () => Promise<string | null>;
  readWorkletAsset: (relPath: string) => Promise<ArrayBuffer | null>;
  onPhoneStatus: (cb: (status: PhoneConnectionStatus) => void) => () => void;
  onPhonePcm: (cb: (data: ArrayBuffer, sampleRate: number, channels: 1 | 2) => void) => () => void;

  // System Tray & App Background controls
  getTraySettings: () => Promise<{ minimizeToTray: boolean; recordingsDir: string; ffmpegAvailable: boolean }>;
  setMinimizeToTray: (enabled: boolean) => Promise<boolean>;
  hideToTray: () => Promise<void>;
  quitApp: () => Promise<void>;
  syncTrayState: (state: { muted?: boolean; recording?: boolean }) => Promise<void>;
  pickRecordingsDir: () => Promise<string>;
  openPathInFolder: (targetPath: string) => Promise<void>;
  onTrayAction: (cb: (action: 'toggle-mute' | 'toggle-record') => void) => () => void;
  onTrayModeChanged: (cb: (enabled: boolean) => void) => () => void;

  // FFmpeg Pro Audio/Video Media Engine
  pickMediaFiles: (kind: 'audio' | 'video' | 'all', multi?: boolean) => Promise<string[]>;
  pickSavePath: (defaultName: string, ext: string) => Promise<string | null>;
  probeMedia: (filePath: string) => Promise<MediaProbeResult>;
  decodeMediaToPcm: (
    filePath: string,
    sampleRate?: number
  ) => Promise<{
    ok: boolean;
    pcmBuffer?: ArrayBuffer;
    sampleRate: number;
    channels: 2;
    durationSec: number;
    fileName: string;
    error?: string;
  }>;
  saveRecording: (payload: {
    pcmBuffer: ArrayBuffer;
    sampleRate: number;
    channels: 1 | 2;
    format: AudioExportFormat;
    bitrateKbps?: number;
    filePrefix?: string;
    customOutputPath?: string;
    normalizeLufs?: number | null;
  }) => Promise<{ ok: boolean; outputPath: string; sizeBytes?: number; error?: string }>;
  encodeAudioFromPcm: (opts: {
    pcmBuffer: ArrayBuffer;
    inputSampleRate: number;
    inputChannels: 1 | 2;
    outputPath: string;
    format: AudioExportFormat;
    sampleRate?: number;
    channels?: 1 | 2;
    bitrateKbps?: number;
    normalizeLufs?: number | null;
  }) => Promise<{ ok: boolean; outputPath: string; sizeBytes?: number; error?: string }>;
  convertAudioFile: (opts: {
    inputPath: string;
    outputPath: string;
    format: AudioExportFormat;
    sampleRate?: number;
    channels?: 1 | 2;
    bitrateKbps?: number;
    normalizeLufs?: number | null;
    trimStartSec?: number;
    trimEndSec?: number;
  }) => Promise<{ ok: boolean; outputPath: string; sizeBytes?: number; error?: string }>;
  extractVideoAudio: (opts: {
    videoPath: string;
    outputPath: string;
    format: AudioExportFormat;
    sampleRate?: number;
    channels?: 1 | 2;
    bitrateKbps?: number;
    normalizeLufs?: number | null;
  }) => Promise<{ ok: boolean; outputPath: string; sizeBytes?: number; error?: string }>;
  muxAudioToVideo: (opts: {
    videoPath: string;
    audioPath?: string;
    pcmBuffer?: ArrayBuffer;
    pcmSampleRate?: number;
    pcmChannels?: 1 | 2;
    outputPath: string;
    mode: 'replace' | 'mix';
    videoVolume: number;
    audioVolume: number;
    offsetSec: number;
    matchVideoDuration: boolean;
  }) => Promise<{ ok: boolean; outputPath: string; sizeBytes?: number; error?: string }>;
  applyFfmpegFx: (opts: {
    pcmBuffer: ArrayBuffer;
    sampleRate: number;
    channels: 1 | 2;
    effect:
      | 'pitchTempo'
      | 'loudnorm'
      | 'vocalRemove'
      | 'vocalIsolate'
      | 'radioFx'
      | 'telephoneFx'
      | 'studioEcho'
      | 'bassWarmth';
    pitchSemitones?: number;
    tempoRatio?: number;
    targetLufs?: number;
  }) => Promise<{ ok: boolean; pcmBuffer?: ArrayBuffer; sampleRate: number; channels: 2; error?: string }>;
}

function u8ToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

const api: TelMicBridgeApi = {
  getPhoneStatus: () => ipcRenderer.invoke('phone:get-status'),
  refreshAdb: () => ipcRenderer.invoke('phone:refresh-adb'),
  restartAdb: () => ipcRenderer.invoke('phone:restart-adb'),
  openPhoneBrowser: (serial?: string) => ipcRenderer.invoke('phone:open-browser', serial),
  installPhoneApk: (serial?: string) => ipcRenderer.invoke('phone:install-apk', serial),
  openApkFolder: () => ipcRenderer.invoke('phone:open-apk-folder'),
  openExternalUrl: (url: string) => ipcRenderer.invoke('app:open-external', url),
  openWindowsSoundSettings: () => ipcRenderer.invoke('app:open-sound-settings'),
  getSystemAudioSourceId: () => ipcRenderer.invoke('audio:get-loopback-source'),
  readWorkletAsset: async (relPath: string) => {
    const bytes: Uint8Array | null = await ipcRenderer.invoke('audio:read-worklet-asset', relPath);
    return bytes ? u8ToArrayBuffer(bytes) : null;
  },
  onPhoneStatus: (cb) => {
    const handler = (_ev: Electron.IpcRendererEvent, status: PhoneConnectionStatus) => cb(status);
    ipcRenderer.on('phone:status', handler);
    return () => ipcRenderer.removeListener('phone:status', handler);
  },
  onPhonePcm: (cb) => {
    const handler = (
      _ev: Electron.IpcRendererEvent,
      buffer: Uint8Array,
      sampleRate: number,
      channels: 1 | 2
    ) => {
      cb(u8ToArrayBuffer(buffer), sampleRate, channels === 2 ? 2 : 1);
    };
    ipcRenderer.on('phone:pcm', handler);
    return () => ipcRenderer.removeListener('phone:pcm', handler);
  },

  // System Tray
  getTraySettings: () => ipcRenderer.invoke('app:get-tray-settings'),
  setMinimizeToTray: (enabled: boolean) => ipcRenderer.invoke('app:set-minimize-to-tray', enabled),
  hideToTray: () => ipcRenderer.invoke('app:hide-to-tray'),
  quitApp: () => ipcRenderer.invoke('app:quit'),
  syncTrayState: (state) => ipcRenderer.invoke('app:sync-tray-state', state),
  pickRecordingsDir: () => ipcRenderer.invoke('app:pick-recordings-dir'),
  openPathInFolder: (targetPath: string) => ipcRenderer.invoke('app:open-path-in-folder', targetPath),
  onTrayAction: (cb) => {
    const handler = (_ev: Electron.IpcRendererEvent, action: 'toggle-mute' | 'toggle-record') => cb(action);
    ipcRenderer.on('app:tray-action', handler);
    return () => ipcRenderer.removeListener('app:tray-action', handler);
  },
  onTrayModeChanged: (cb) => {
    const handler = (_ev: Electron.IpcRendererEvent, enabled: boolean) => cb(enabled);
    ipcRenderer.on('app:tray-mode-changed', handler);
    return () => ipcRenderer.removeListener('app:tray-mode-changed', handler);
  },

  // FFmpeg Media Engine
  pickMediaFiles: (kind, multi = true) => ipcRenderer.invoke('media:pick-files', kind, multi),
  pickSavePath: (defaultName, ext) => ipcRenderer.invoke('media:pick-save-path', defaultName, ext),
  probeMedia: (filePath) => ipcRenderer.invoke('media:probe', filePath),
  decodeMediaToPcm: async (filePath, sampleRate = 48000) => {
    const res = await ipcRenderer.invoke('media:decode-pcm', filePath, sampleRate);
    if (!res.ok || !res.pcmBytes) {
      return { ok: false, sampleRate: res.sampleRate, channels: 2 as const, durationSec: 0, fileName: res.fileName, error: res.error };
    }
    return {
      ok: true,
      pcmBuffer: u8ToArrayBuffer(res.pcmBytes),
      sampleRate: res.sampleRate,
      channels: 2 as const,
      durationSec: res.durationSec,
      fileName: res.fileName,
    };
  },
  saveRecording: (payload) =>
    ipcRenderer.invoke('media:save-recording', {
      ...payload,
      pcmBytes: new Uint8Array(payload.pcmBuffer),
    }),
  encodeAudioFromPcm: (opts) =>
    ipcRenderer.invoke('media:encode-audio', {
      ...opts,
      pcmInterleaved: new Uint8Array(opts.pcmBuffer),
    }),
  convertAudioFile: (opts) => ipcRenderer.invoke('media:convert-file', opts),
  extractVideoAudio: (opts) => ipcRenderer.invoke('media:extract-video-audio', opts),
  muxAudioToVideo: (opts) =>
    ipcRenderer.invoke('media:mux-audio-video', {
      ...opts,
      pcmInterleaved: opts.pcmBuffer ? new Uint8Array(opts.pcmBuffer) : undefined,
    }),
  applyFfmpegFx: async (opts) => {
    const res = await ipcRenderer.invoke('media:apply-fx', {
      ...opts,
      pcmInterleaved: new Uint8Array(opts.pcmBuffer),
    });
    if (!res.ok || !res.pcmBytes) {
      return { ok: false, sampleRate: res.sampleRate, channels: 2 as const, error: res.error };
    }
    return {
      ok: true,
      pcmBuffer: u8ToArrayBuffer(res.pcmBytes),
      sampleRate: res.sampleRate,
      channels: 2 as const,
    };
  },
};

contextBridge.exposeInMainWorld('telmic', api);
