import type { PhoneConnectionStatus } from './audio';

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
}

declare global {
  interface Window {
    telmic?: TelMicBridgeApi;
  }
}

export {};
