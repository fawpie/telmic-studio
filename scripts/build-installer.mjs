import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version || '1.0.0';
const srcDir = path.join(root, 'release', `TelMic-Studio-v${version}-win-x64`);

if (!fs.existsSync(path.join(srcDir, 'TelMic Studio.exe'))) {
  throw new Error(`Packaged app not found at ${srcDir}. Run "npm run package:win" first.`);
}

const isccCandidates = [
  process.env.ISCC_PATH,
  path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Inno Setup 6', 'ISCC.exe'),
  'C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe',
  'C:\\Program Files\\Inno Setup 6\\ISCC.exe',
].filter(Boolean);

const iscc = isccCandidates.find((p) => fs.existsSync(p));
if (!iscc) {
  throw new Error('Inno Setup 6 (ISCC.exe) not found. Install via: winget install JRSoftware.InnoSetup');
}

const issPath = path.join(root, 'scripts', 'installer.iss');
console.log(`[build-installer] Compiling Windows Setup .exe using ${iscc}...`);
execFileSync(
  iscc,
  [`/DAppVersion=${version}`, `/DSourceDir=${srcDir}`, issPath],
  { stdio: 'inherit' }
);

const outExe = path.join(root, 'release', `TelMic-Studio-Setup-${version}.exe`);
if (!fs.existsSync(outExe)) {
  throw new Error(`Expected installer not found: ${outExe}`);
}
const mb = (fs.statSync(outExe).size / (1024 * 1024)).toFixed(2);
console.log(`[build-installer] Success! Created ${outExe} (${mb} MB)`);
