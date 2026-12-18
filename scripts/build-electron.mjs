import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('dist-electron');
fs.mkdirSync(outDir, { recursive: true });

await esbuild.build({
  entryPoints: ['electron/main.ts', 'electron/preload.ts'],
  outdir: outDir,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['electron', 'bufferutil', 'utf-8-validate'],
  sourcemap: true,
});

// Copy RNNoise WASM assets into public/worklets/rnnoise so AudioWorklet can load them
const rnnoiseSrc = path.resolve('node_modules/@jitsi/rnnoise-wasm/dist');
const rnnoiseDest = path.resolve('public/worklets/rnnoise');
if (fs.existsSync(rnnoiseSrc)) {
  fs.mkdirSync(rnnoiseDest, { recursive: true });
  for (const file of fs.readdirSync(rnnoiseSrc)) {
    if (file.endsWith('.wasm') || file.endsWith('.js')) {
      fs.copyFileSync(path.join(rnnoiseSrc, file), path.join(rnnoiseDest, file));
    }
  }
}

// Copy DeepFilterNet3 48kHz SIMD WASM into public/worklets/deepfilternet
const dfSrc = path.resolve('node_modules/@lofcz/deepfilternet-web/dist/df_bg.wasm');
const dfDestDir = path.resolve('public/worklets/deepfilternet');
if (fs.existsSync(dfSrc)) {
  fs.mkdirSync(dfDestDir, { recursive: true });
  const dfDest = path.join(dfDestDir, 'df_bg.wasm');
  const srcStat = fs.statSync(dfSrc);
  const needCopy = !fs.existsSync(dfDest) || fs.statSync(dfDest).size !== srcStat.size;
  if (needCopy) {
    fs.copyFileSync(dfSrc, dfDest);
  }
}

console.log('[build-electron] Done.');
