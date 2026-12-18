import type { AudioExportFormat, MediaProbeResult, PhoneConnectionStatus } from './audio';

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

declare global {
  interface Window {
    telmic?: TelMicBridgeApi;
  }
}

export {};
