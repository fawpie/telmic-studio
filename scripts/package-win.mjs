import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version || '1.0.0';

const electronDist = path.join(root, 'node_modules', 'electron', 'dist');
if (!fs.existsSync(path.join(electronDist, 'electron.exe'))) {
  throw new Error('Electron Windows runtime not found at node_modules/electron/dist/electron.exe');
}

const releaseRoot = path.join(root, 'release');
const appOutDir = path.join(releaseRoot, `TelMic-Studio-v${version}-win-x64`);
fs.rmSync(appOutDir, { recursive: true, force: true });
fs.mkdirSync(appOutDir, { recursive: true });

console.log(`[package-win] Copying Electron runtime to ${appOutDir}...`);
fs.cpSync(electronDist, appOutDir, { recursive: true });

// Rename electron.exe -> TelMic Studio.exe
fs.renameSync(path.join(appOutDir, 'electron.exe'), path.join(appOutDir, 'TelMic Studio.exe'));

// Remove default_app.asar so Electron boots resources/app directly
const defaultAsar = path.join(appOutDir, 'resources', 'default_app.asar');
if (fs.existsSync(defaultAsar)) fs.rmSync(defaultAsar, { force: true });

// Populate resources/app
const appResDir = path.join(appOutDir, 'resources', 'app');
fs.mkdirSync(appResDir, { recursive: true });

fs.writeFileSync(
  path.join(appResDir, 'package.json'),
  JSON.stringify(
    {
      name: pkg.name,
      version: pkg.version,
      description: pkg.description,
      main: 'dist-electron/main.js',
    },
    null,
    2
  )
);

fs.cpSync(path.join(root, 'dist'), path.join(appResDir, 'dist'), { recursive: true });
fs.cpSync(path.join(root, 'dist-electron'), path.join(appResDir, 'dist-electron'), { recursive: true });
if (fs.existsSync(path.join(root, 'build'))) {
  fs.cpSync(path.join(root, 'build'), path.join(appResDir, 'build'), { recursive: true });
}

// Bundle self-contained ADB platform-tools (so users don't need Android SDK installed!)
const adbSrcDir = path.join(root, 'resources', 'platform-tools');
if (fs.existsSync(path.join(adbSrcDir, 'adb.exe'))) {
  const adbOutDir = path.join(appOutDir, 'resources', 'platform-tools');
  fs.mkdirSync(adbOutDir, { recursive: true });
  for (const file of ['adb.exe', 'AdbWinApi.dll', 'AdbWinUsbApi.dll']) {
    const src = path.join(adbSrcDir, file);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(adbOutDir, file));
  }
  console.log('[package-win] Bundled standalone ADB platform-tools.');
}

// Bundle Android Companion APK for one-click USB installation from the app
const apkSrc = path.join(root, 'dist-apk', 'TelMicStudio.apk');
if (fs.existsSync(apkSrc)) {
  const apkOutDir = path.join(appOutDir, 'resources', 'apk');
  fs.mkdirSync(apkOutDir, { recursive: true });
  fs.copyFileSync(apkSrc, path.join(apkOutDir, 'TelMicStudio.apk'));
  console.log('[package-win] Bundled TelMicStudio.apk.');
}

// Bundle FFmpeg for offline Audio Editor / Wide Format Converter / Video-Audio Toolbox
const ffmpegCandidates = [
  path.join(root, 'resources', 'ffmpeg', 'ffmpeg.exe'),
  path.join(root, 'node_modules', 'ffmpeg-static', 'ffmpeg.exe'),
];
const ffmpegSrc = ffmpegCandidates.find((p) => fs.existsSync(p));
if (ffmpegSrc) {
  const ffmpegOutDir = path.join(appOutDir, 'resources', 'ffmpeg');
  fs.mkdirSync(ffmpegOutDir, { recursive: true });
  fs.copyFileSync(ffmpegSrc, path.join(ffmpegOutDir, 'ffmpeg.exe'));
  console.log('[package-win] Bundled FFmpeg binary.');
}

console.log(`[package-win] Standalone portable folder ready: ${appOutDir}`);
