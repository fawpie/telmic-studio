import { app, BrowserWindow, desktopCapturer, ipcMain, session, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { exec } from 'node:child_process';
import { AdbManager } from './adbManager';
import {
  NATIVE_TCP_PORT,
  PhoneAudioServer,
  resolveApkPath,
  USB_HTTP_PORT,
} from './phoneServer';

let mainWindow: BrowserWindow | null = null;
let phoneServer: PhoneAudioServer | null = null;
let adbManager: AdbManager | null = null;

// Keep audio running smoothly even if window is minimized or behind a game
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

function resolveAppIcon(): string | undefined {
  const candidates = [
    path.join(__dirname, '../build/icon.ico'),
    path.join(__dirname, '../build/icon.png'),
    path.resolve('build/icon.ico'),
    path.resolve('build/icon.png'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 760,
    minHeight: 560,
    backgroundColor: '#0e1013',
    title: 'TelMic Studio',
    icon: resolveAppIcon(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  // Automatically grant microphone & desktop capture permissions in local app
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    if (permission === 'media' || permission === 'display-capture') {
      callback(true);
      return;
    }
    callback(true);
  });

  // Enable WASAPI desktop loopback audio for System Audio mixer strip
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen'] });
      if (sources.length > 0) {
        callback({ video: sources[0], audio: 'loopback' });
        return;
      }
    } catch (err) {
      console.error('[DisplayMedia] error:', err);
    }
    callback({});
  });

  phoneServer = new PhoneAudioServer({
    onStatus: (status) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('phone:status', status);
      }
    },
    onPcmAudio: (int16Buf, sampleRate, channels) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('phone:pcm', new Uint8Array(int16Buf), sampleRate, channels);
      }
    },
  });

  await phoneServer.start();

  adbManager = new AdbManager([USB_HTTP_PORT, NATIVE_TCP_PORT]);
  adbManager.start((info) => {
    phoneServer?.updateAdbState(info);
  });

  ipcMain.handle('phone:get-status', () => {
    return phoneServer?.getStatus();
  });

  ipcMain.handle('phone:refresh-adb', async () => {
    if (adbManager) {
      await adbManager.poll(true);
    }
    return phoneServer?.getStatus();
  });

  ipcMain.handle('phone:restart-adb', async () => {
    if (adbManager) {
      await adbManager.restartServer();
    }
    return phoneServer?.getStatus();
  });

  ipcMain.handle('phone:open-browser', async (_ev, serial?: string) => {
    if (!adbManager) return { ok: false, error: 'ADB manager not ready' };
    return adbManager.openBrowserOnPhone(`http://localhost:${USB_HTTP_PORT}`, serial);
  });

  ipcMain.handle('phone:install-apk', async (_ev, serial?: string) => {
    if (!adbManager) return { ok: false, error: 'ADB manager not ready' };
    const apkPath = resolveApkPath();
    if (!apkPath) {
      return { ok: false, error: 'TelMicStudio.apk bulunamadı (henüz derlenmemiş).' };
    }
    return adbManager.installAndLaunchApk(apkPath, serial);
  });

  ipcMain.handle('phone:open-apk-folder', async () => {
    const apkPath = resolveApkPath();
    if (apkPath) {
      shell.showItemInFolder(apkPath);
    }
  });

  ipcMain.handle('app:open-external', async (_ev, url: string) => {
    if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
      await shell.openExternal(url);
    }
  });

  ipcMain.handle('app:open-sound-settings', async () => {
    if (process.platform === 'win32') {
      exec('start ms-settings:sound');
    }
  });

  ipcMain.handle('audio:get-loopback-source', async () => {
    const sources = await desktopCapturer.getSources({ types: ['screen'] });
    return sources[0]?.id ?? null;
  });

  ipcMain.handle('audio:read-worklet-asset', async (_ev, relPath: string) => {
    const allowed = new Set([
      'worklets/studio-dsp-processor.js',
      'worklets/rnnoise/rnnoise.wasm',
      'worklets/deepfilternet/df_bg.wasm',
    ]);
    if (!allowed.has(relPath)) return null;
    const candidates = [
      path.join(__dirname, '../dist', relPath),
      path.join(__dirname, '../public', relPath),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) {
        return new Uint8Array(fs.readFileSync(p));
      }
    }
    return null;
  });

  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  adbManager?.stop();
  phoneServer?.stop();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
