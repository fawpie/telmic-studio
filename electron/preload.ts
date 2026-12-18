import { contextBridge, ipcRenderer } from 'electron';
import type { PhoneConnectionStatus } from '../src/types/audio';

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
    if (!bytes) return null;
    const copy = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(copy).set(bytes);
    return copy;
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
      const copy = new ArrayBuffer(buffer.byteLength);
      new Uint8Array(copy).set(buffer);
      cb(copy, sampleRate, channels === 2 ? 2 : 1);
    };
    ipcRenderer.on('phone:pcm', handler);
    return () => ipcRenderer.removeListener('phone:pcm', handler);
  },
};

contextBridge.exposeInMainWorld('telmic', api);
