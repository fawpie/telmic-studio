import {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  session,
  shell,
  Tray,
} from 'electron';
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
import {
  applyFfmpegFxToPcm,
  AudioExportFormat,
  convertAudioFile,
  decodeMediaToFloat32Pcm,
  encodeFloat32PcmToFile,
  extractAudioFromVideo,
  formatToExtension,
  muxAudioToVideo,
  probeMediaFile,
  resolveFfmpegPath,
} from './ffmpegManager';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let phoneServer: PhoneAudioServer | null = null;
let adbManager: AdbManager | null = null;

let isQuitting = false;
let minimizeToTray = true;
let trayNotifiedOnce = false;
let trayMicMuted = false;
let trayRecording = false;
let recordingsDir = '';

// Single-instance lock: launching again restores existing window from System Tray!
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });
}

// Keep audio running smoothly even if window is minimized or hidden to tray behind a game
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

function getSettingsPath() {
  return path.join(app.getPath('userData'), 'telmic-settings.json');
}

function loadAppSettings() {
  recordingsDir = path.join(app.getPath('documents'), 'TelMic Studio Recordings');
  try {
    const p = getSettingsPath();
    if (fs.existsSync(p)) {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (typeof parsed.minimizeToTray === 'boolean') minimizeToTray = parsed.minimizeToTray;
      if (typeof parsed.recordingsDir === 'string' && parsed.recordingsDir.trim()) {
        recordingsDir = parsed.recordingsDir;
      }
    }
  } catch { /* ignore */ }
  try {
    fs.mkdirSync(recordingsDir, { recursive: true });
  } catch { /* ignore */ }
}

function saveAppSettings() {
  try {
    fs.writeFileSync(
      getSettingsPath(),
      JSON.stringify({ minimizeToTray, recordingsDir }, null, 2)
    );
  } catch { /* ignore */ }
}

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

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function updateTrayMenu() {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    {
      label: 'TelMic Studio — Göster',
      click: () => showMainWindow(),
    },
    { type: 'separator' },
    {
      label: trayMicMuted ? 'Mikrofonu Aç (Unmute)' : 'Mikrofonu Sustur (Mute)',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('app:tray-action', 'toggle-mute');
        }
      },
    },
    {
      label: trayRecording ? '■ Kaydı Durdur' : '● Kaydı Başlat',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('app:tray-action', 'toggle-record');
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Kapatınca Arka Planda Çalıştır',
      type: 'checkbox',
      checked: minimizeToTray,
      click: (item) => {
        minimizeToTray = item.checked;
        saveAppSettings();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('app:tray-mode-changed', minimizeToTray);
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Tamamen Kapat (Çıkış)',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip(
    `TelMic Studio${trayRecording ? ' — ● KAYITTA' : ''}${trayMicMuted ? ' (Susturuldu)' : ' — Aktif'}`
  );
}

function setupSystemTray() {
  if (tray) return;
  const iconPath = resolveAppIcon();
  const img = iconPath ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  tray = new Tray(img);
  tray.on('click', () => showMainWindow());
  tray.on('double-click', () => showMainWindow());
  updateTrayMenu();
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 820,
    minHeight: 580,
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

  mainWindow.on('close', (ev) => {
    if (!isQuitting && minimizeToTray) {
      ev.preventDefault();
      mainWindow?.hide();
      if (!trayNotifiedOnce && tray && process.platform === 'win32') {
        trayNotifiedOnce = true;
        try {
          tray.displayBalloon({
            title: 'TelMic Studio arka planda çalışıyor',
            content: 'Mikrofon ve ses motorun aktif kalır. Geri açmak veya tamamen çıkmak için tepsi simgesini kullan.',
          });
        } catch { /* ignore */ }
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  loadAppSettings();
  setupSystemTray();

  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => {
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

  // ---- Phone & ADB IPCs ----
  ipcMain.handle('phone:get-status', () => phoneServer?.getStatus());
  ipcMain.handle('phone:refresh-adb', async () => {
    if (adbManager) await adbManager.poll(true);
    return phoneServer?.getStatus();
  });
  ipcMain.handle('phone:restart-adb', async () => {
    if (adbManager) await adbManager.restartServer();
    return phoneServer?.getStatus();
  });
  ipcMain.handle('phone:open-browser', async (_ev, serial?: string) => {
    if (!adbManager) return { ok: false, error: 'ADB manager not ready' };
    return adbManager.openBrowserOnPhone(`http://localhost:${USB_HTTP_PORT}`, serial);
  });
  ipcMain.handle('phone:install-apk', async (_ev, serial?: string) => {
    if (!adbManager) return { ok: false, error: 'ADB manager not ready' };
    const apkPath = resolveApkPath();
    if (!apkPath) return { ok: false, error: 'TelMicStudio.apk bulunamadı.' };
    return adbManager.installAndLaunchApk(apkPath, serial);
  });
  ipcMain.handle('phone:open-apk-folder', async () => {
    const apkPath = resolveApkPath();
    if (apkPath) shell.showItemInFolder(apkPath);
  });

  // ---- App, System Tray & Window IPCs ----
  ipcMain.handle('app:open-external', async (_ev, url: string) => {
    if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
      await shell.openExternal(url);
    }
  });
  ipcMain.handle('app:open-sound-settings', async () => {
    if (process.platform === 'win32') exec('start ms-settings:sound');
  });
  ipcMain.handle('app:get-tray-settings', () => ({
    minimizeToTray,
    recordingsDir,
    ffmpegAvailable: fs.existsSync(resolveFfmpegPath()) || resolveFfmpegPath() === 'ffmpeg',
  }));
  ipcMain.handle('app:set-minimize-to-tray', (_ev, enabled: boolean) => {
    minimizeToTray = Boolean(enabled);
    saveAppSettings();
    updateTrayMenu();
    return minimizeToTray;
  });
  ipcMain.handle('app:hide-to-tray', () => {
    mainWindow?.hide();
  });
  ipcMain.handle('app:quit', () => {
    isQuitting = true;
    app.quit();
  });
  ipcMain.handle('app:sync-tray-state', (_ev, state: { muted?: boolean; recording?: boolean }) => {
    if (typeof state.muted === 'boolean') trayMicMuted = state.muted;
    if (typeof state.recording === 'boolean') trayRecording = state.recording;
    updateTrayMenu();
  });
  ipcMain.handle('app:pick-recordings-dir', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: recordingsDir,
    });
    if (!res.canceled && res.filePaths[0]) {
      recordingsDir = res.filePaths[0];
      saveAppSettings();
    }
    return recordingsDir;
  });
  ipcMain.handle('app:open-path-in-folder', async (_ev, targetPath: string) => {
    if (!targetPath) return;
    if (fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory()) {
      await shell.openPath(targetPath);
    } else if (fs.existsSync(targetPath)) {
      shell.showItemInFolder(targetPath);
    }
  });

  // ---- AudioWorklet Assets & Loopback ----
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

  // ---- FFmpeg Pro Audio / Video Studio IPCs ----
  ipcMain.handle('media:pick-files', async (_ev, kind: 'audio' | 'video' | 'all', multi = true) => {
    const filters =
      kind === 'video'
        ? [{ name: 'Video Files', extensions: ['mp4', 'mkv', 'mov', 'avi', 'webm', 'wmv', 'flv', 'm4v'] }]
        : kind === 'audio'
          ? [{ name: 'Audio Files', extensions: ['wav', 'mp3', 'flac', 'ogg', 'opus', 'm4a', 'aac', 'wma', 'aiff', 'aif', 'ac3', 'amr', 'webm', 'mka'] }]
          : [
              {
                name: 'Audio & Video Media',
                extensions: [
                  'wav', 'mp3', 'flac', 'ogg', 'opus', 'm4a', 'aac', 'wma', 'aiff', 'aif', 'ac3', 'webm', 'mka',
                  'mp4', 'mkv', 'mov', 'avi', 'wmv', 'flv', 'm4v',
                ],
              },
            ];
    const res = await dialog.showOpenDialog(mainWindow!, {
      properties: multi ? ['openFile', 'multiSelections'] : ['openFile'],
      filters,
    });
    return res.canceled ? [] : res.filePaths;
  });

  ipcMain.handle('media:pick-save-path', async (_ev, defaultName: string, ext: string) => {
    const cleanExt = (ext || 'wav').replace(/^\./, '');
    const res = await dialog.showSaveDialog(mainWindow!, {
      defaultPath: path.join(recordingsDir || app.getPath('documents'), defaultName),
      filters: [{ name: `${cleanExt.toUpperCase()} File`, extensions: [cleanExt] }],
    });
    return res.canceled ? null : res.filePath || null;
  });

  ipcMain.handle('media:probe', async (_ev, filePath: string) => {
    return probeMediaFile(filePath);
  });

  ipcMain.handle('media:decode-pcm', async (_ev, filePath: string, sampleRate = 48000) => {
    return decodeMediaToFloat32Pcm(filePath, sampleRate);
  });

  ipcMain.handle(
    'media:save-recording',
    async (
      _ev,
      payload: {
        pcmBytes: Uint8Array;
        sampleRate: number;
        channels: 1 | 2;
        format: AudioExportFormat;
        bitrateKbps?: number;
        filePrefix?: string;
        customOutputPath?: string;
        normalizeLufs?: number | null;
      }
    ) => {
      const ext = formatToExtension(payload.format);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const outPath =
        payload.customOutputPath ||
        path.join(recordingsDir, `${payload.filePrefix || 'TelMic_Rec'}_${stamp}.${ext}`);
      return encodeFloat32PcmToFile({
        pcmInterleaved: payload.pcmBytes,
        inputSampleRate: payload.sampleRate,
        inputChannels: payload.channels,
        outputPath: outPath,
        format: payload.format,
        bitrateKbps: payload.bitrateKbps || 256,
        normalizeLufs: payload.normalizeLufs ?? null,
      });
    }
  );

  ipcMain.handle('media:encode-audio', async (_ev, opts) => {
    return encodeFloat32PcmToFile(opts);
  });

  ipcMain.handle('media:convert-file', async (_ev, opts) => {
    return convertAudioFile(opts);
  });

  ipcMain.handle('media:extract-video-audio', async (_ev, opts) => {
    return extractAudioFromVideo(opts);
  });

  ipcMain.handle('media:mux-audio-video', async (_ev, opts) => {
    return muxAudioToVideo(opts);
  });

  ipcMain.handle('media:apply-fx', async (_ev, opts) => {
    return applyFfmpegFxToPcm(opts);
  });

  createMainWindow();

  app.on('activate', () => {
    showMainWindow();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  adbManager?.stop();
  phoneServer?.stop();
  if (tray) {
    tray.destroy();
    tray = null;
  }
});

app.on('window-all-closed', () => {
  if (isQuitting && process.platform !== 'darwin') {
    app.quit();
  }
});
