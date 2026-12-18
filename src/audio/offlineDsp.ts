import { DspChainConfig, GRAPHIC_EQ_FREQS } from '../types/audio';

const TWO_PI = Math.PI * 2;
const LN10_OVER_20 = Math.LN10 / 20;
const TWENTY_OVER_LN10 = 20 / Math.LN10;

function dbToLin(db: number): number {
  return Math.exp(db * LN10_OVER_20);
}
function linToDb(lin: number): number {
  return lin > 1e-6 ? Math.log(lin) * TWENTY_OVER_LN10 : -120;
}
function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}

export function interleaveStereoFloat32(left: Float32Array, right: Float32Array): ArrayBuffer {
  const len = Math.min(left.length, right.length);
  const out = new Float32Array(len * 2);
  for (let i = 0; i < len; i++) {
    out[i * 2] = left[i];
    out[i * 2 + 1] = right[i];
  }
  return out.buffer;
}

export function deinterleaveStereoFloat32(buf: ArrayBuffer): { left: Float32Array; right: Float32Array } {
  const f32 = new Float32Array(buf);
  const frames = Math.floor(f32.length / 2);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    left[i] = f32[i * 2];
    right[i] = f32[i * 2 + 1];
  }
  return { left, right };
}

export function analyzeAudioStats(left: Float32Array, right: Float32Array) {
  let peak = 0;
  let sumSq = 0;
  const n = Math.min(left.length, right.length);
  for (let i = 0; i < n; i++) {
    const l = left[i];
    const r = right[i];
    const p = Math.max(Math.abs(l), Math.abs(r));
    if (p > peak) peak = p;
    sumSq += 0.5 * (l * l + r * r);
  }
  const rms = n > 0 ? Math.sqrt(sumSq / n) : 0;
  return {
    peakDb: linToDb(peak),
    rmsDb: linToDb(rms),
  };
}

export function normalizePeakStereo(
  left: Float32Array,
  right: Float32Array,
  targetDb = -1.0
): { left: Float32Array; right: Float32Array } {
  const n = Math.min(left.length, right.length);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const p = Math.max(Math.abs(left[i]), Math.abs(right[i]));
    if (p > peak) peak = p;
  }
  const targetLin = dbToLin(targetDb);
  const gain = peak > 1e-6 ? targetLin / peak : 1;
  const outL = new Float32Array(n);
  const outR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    outL[i] = clamp(left[i] * gain, -1, 1);
    outR[i] = clamp(right[i] * gain, -1, 1);
  }
  return { left: outL, right: outR };
}

export function applyGainDbStereo(
  left: Float32Array,
  right: Float32Array,
  gainDb: number
): { left: Float32Array; right: Float32Array } {
  const g = dbToLin(gainDb);
  const n = Math.min(left.length, right.length);
  const outL = new Float32Array(n);
  const outR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    outL[i] = clamp(left[i] * g, -1, 1);
    outR[i] = clamp(right[i] * g, -1, 1);
  }
  return { left: outL, right: outR };
}

export function applyFadesStereo(
  left: Float32Array,
  right: Float32Array,
  fadeInSamples: number,
  fadeOutSamples: number
): { left: Float32Array; right: Float32Array } {
  const n = Math.min(left.length, right.length);
  const outL = new Float32Array(left.subarray(0, n));
  const outR = new Float32Array(right.subarray(0, n));
  const fi = Math.min(n, Math.max(0, Math.round(fadeInSamples)));
  const fo = Math.min(n, Math.max(0, Math.round(fadeOutSamples)));
  for (let i = 0; i < fi; i++) {
    const w = 0.5 - 0.5 * Math.cos((Math.PI * i) / fi);
    outL[i] *= w;
    outR[i] *= w;
  }
  for (let i = 0; i < fo; i++) {
    const idx = n - 1 - i;
    const w = 0.5 - 0.5 * Math.cos((Math.PI * i) / fo);
    outL[idx] *= w;
    outR[idx] *= w;
  }
  return { left: outL, right: outR };
}

export function reverseStereo(left: Float32Array, right: Float32Array) {
  const n = Math.min(left.length, right.length);
  const outL = new Float32Array(n);
  const outR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    outL[i] = left[n - 1 - i];
    outR[i] = right[n - 1 - i];
  }
  return { left: outL, right: outR };
}

export function invertPhaseStereo(left: Float32Array, right: Float32Array) {
  const n = Math.min(left.length, right.length);
  const outL = new Float32Array(n);
  const outR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    outL[i] = -left[i];
    outR[i] = -right[i];
  }
  return { left: outL, right: outR };
}

export function monoSumStereo(left: Float32Array, right: Float32Array) {
  const n = Math.min(left.length, right.length);
  const outL = new Float32Array(n);
  const outR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const m = 0.5 * (left[i] + right[i]);
    outL[i] = m;
    outR[i] = m;
  }
  return { left: outL, right: outR };
}

/**
 * Smart YouTube/Podcast Auto-Silence Remover with click-free cosine crossfade splices!
 */
export function autoRemoveSilenceStereo(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  thresholdDb = -40,
  minSilenceMs = 420,
  padMs = 80
): { left: Float32Array; right: Float32Array; removedSec: number; cuts: number } {
  const n = Math.min(left.length, right.length);
  const win = Math.max(128, Math.round(0.01 * sampleRate)); // 10ms analysis hops
  const threshLin = dbToLin(thresholdDb);
  const numWins = Math.ceil(n / win);
  const isActive = new Uint8Array(numWins);

  for (let w = 0; w < numWins; w++) {
    const s0 = w * win;
    const s1 = Math.min(n, s0 + win);
    let sumSq = 0;
    for (let i = s0; i < s1; i++) {
      sumSq += 0.5 * (left[i] * left[i] + right[i] * right[i]);
    }
    const rms = Math.sqrt(sumSq / Math.max(1, s1 - s0));
    isActive[w] = rms >= threshLin ? 1 : 0;
  }

  // Dilate active zones by padMs on both sides
  const padWins = Math.max(1, Math.round(padMs / 10));
  const keep = new Uint8Array(numWins);
  for (let w = 0; w < numWins; w++) {
    if (isActive[w]) {
      const a = Math.max(0, w - padWins);
      const b = Math.min(numWins - 1, w + padWins);
      for (let k = a; k <= b; k++) keep[k] = 1;
    }
  }

  // Bridge silences shorter than minSilenceMs
  const minSilWins = Math.max(2, Math.round(minSilenceMs / 10));
  let i = 0;
  while (i < numWins) {
    if (keep[i] === 0) {
      let j = i;
      while (j < numWins && keep[j] === 0) j++;
      if (j - i < minSilWins) {
        for (let k = i; k < j; k++) keep[k] = 1;
      }
      i = j;
    } else {
      i++;
    }
  }

  // Collect kept segments
  const segs: Array<[number, number]> = [];
  i = 0;
  while (i < numWins) {
    if (keep[i] === 1) {
      let j = i;
      while (j < numWins && keep[j] === 1) j++;
      segs.push([i * win, Math.min(n, j * win)]);
      i = j;
    } else {
      i++;
    }
  }

  if (segs.length === 0) {
    return { left: left.slice(), right: right.slice(), removedSec: 0, cuts: 0 };
  }

  const xfade = Math.round(0.012 * sampleRate); // 12ms smooth splice crossfade
  let totalOut = 0;
  for (let s = 0; s < segs.length; s++) {
    totalOut += segs[s][1] - segs[s][0];
    if (s > 0) totalOut -= Math.min(xfade, Math.floor((segs[s][1] - segs[s][0]) / 2));
  }

  const outL = new Float32Array(Math.max(1, totalOut));
  const outR = new Float32Array(Math.max(1, totalOut));
  let writePos = 0;

  for (let s = 0; s < segs.length; s++) {
    const [a, b] = segs[s];
    const segLen = b - a;
    const ov = s > 0 ? Math.min(xfade, Math.floor(segLen / 2), writePos) : 0;
    const startWrite = writePos - ov;

    for (let k = 0; k < ov; k++) {
      const t = k / ov;
      const wIn = 0.5 - 0.5 * Math.cos(Math.PI * t);
      const wOut = 1 - wIn;
      outL[startWrite + k] = outL[startWrite + k] * wOut + left[a + k] * wIn;
      outR[startWrite + k] = outR[startWrite + k] * wOut + right[a + k] * wIn;
    }
    for (let k = ov; k < segLen; k++) {
      outL[startWrite + k] = left[a + k];
      outR[startWrite + k] = right[a + k];
    }
    writePos = startWrite + segLen;
  }

  const finalL = outL.subarray(0, writePos);
  const finalR = outR.subarray(0, writePos);
  return {
    left: new Float32Array(finalL),
    right: new Float32Array(finalR),
    removedSec: Math.max(0, (n - writePos) / sampleRate),
    cuts: Math.max(0, segs.length - 1),
  };
}

// ---- Offline DeepFilterNet3 48kHz AI Denoiser (runs directly in renderer!) ----
let cachedDfModule: WebAssembly.Module | null = null;

async function getDfModule(): Promise<WebAssembly.Module> {
  if (cachedDfModule) return cachedDfModule;
  let bytes = await window.telmic?.readWorkletAsset('worklets/deepfilternet/df_bg.wasm');
  if (!bytes) {
    const resp = await fetch(new URL('./worklets/deepfilternet/df_bg.wasm', window.location.href).href);
    bytes = await resp.arrayBuffer();
  }
  cachedDfModule = await WebAssembly.compile(bytes);
  return cachedDfModule;
}

export async function runOfflineDeepFilterNet3(
  left: Float32Array,
  right: Float32Array,
  attenuationLimitDb = 100,
  postFilterBeta = 0.018
): Promise<{ left: Float32Array; right: Float32Array }> {
  const mod = await getDfModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let wasm: any = null;
  let cF32: Float32Array | null = null;
  let cU8: Uint8Array | null = null;
  let rng = 0x13579bdf;
  const getF32 = () => (!cF32 || cF32.byteLength === 0 ? (cF32 = new Float32Array(wasm.memory.buffer)) : cF32);
  const getU8 = () => (!cU8 || cU8.byteLength === 0 ? (cU8 = new Uint8Array(wasm.memory.buffer)) : cU8);

  const inst = await WebAssembly.instantiate(mod, {
    './df_bg.js': {
      __wbg___wbindgen_throw_6b64449b9b9ed33c(ptr: number, len: number) {
        const u = getU8().subarray(ptr >>> 0, (ptr >>> 0) + len);
        let s = '';
        for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
        throw new Error(s || 'DF3 error');
      },
      __wbg_getRandomValues_cc7f052a444bb2ce(ptr: number, len: number) {
        const u = getU8().subarray(ptr >>> 0, (ptr >>> 0) + len);
        for (let i = 0; i < u.length; i++) {
          rng ^= rng << 13;
          rng ^= rng >>> 17;
          rng ^= rng << 5;
          u[i] = rng & 255;
        }
      },
      __wbg_new_from_slice_b6858b485924da4e(ptr: number, len: number) {
        return new Float32Array(getF32().subarray((ptr >>> 0) / 4, (ptr >>> 0) / 4 + len));
      },
      __wbindgen_init_externref_table() {
        const t = wasm.__wbindgen_externrefs;
        const o = t.grow(4);
        t.set(0, undefined);
        t.set(o, undefined);
        t.set(o + 1, null);
        t.set(o + 2, true);
        t.set(o + 3, false);
      },
    },
  });

  wasm = inst.exports;
  wasm.__wbindgen_start();

  const handle = wasm.df_create_default(attenuationLimitDb) >>> 0;
  if (postFilterBeta > 0) wasm.df_set_post_filter_beta(handle, postFilterBeta);
  const frameLen = (wasm.df_get_frame_length(handle) >>> 0) || 480;

  const n = Math.min(left.length, right.length);
  let isMono = true;
  for (let i = 0; i < n; i += 64) {
    if (Math.abs(left[i] - right[i]) > 1e-4) {
      isMono = false;
      break;
    }
  }

  const processChan = (src: Float32Array, h: number) => {
    // Pad by 1440 samples (30ms DF3 latency) at end so we compensate group delay cleanly!
    const latency = 1440;
    const paddedLen = Math.ceil((src.length + latency) / frameLen) * frameLen;
    const padded = new Float32Array(paddedLen);
    padded.set(src, 0);
    const outFull = new Float32Array(paddedLen);
    const frames = paddedLen / frameLen;
    for (let f = 0; f < frames; f++) {
      const ptr = wasm.__wbindgen_malloc_command_export(frameLen * 4, 4) >>> 0;
      getF32().set(padded.subarray(f * frameLen, (f + 1) * frameLen), ptr / 4);
      const res: Float32Array = wasm.df_process_frame(h, ptr, frameLen);
      outFull.set(res, f * frameLen);
    }
    // Strip exact 30ms DF3 latency so clip stays sample-aligned on timeline!
    return outFull.slice(latency, latency + src.length);
  };

  const outL = processChan(left.subarray(0, n), handle);
  wasm.df_free(handle);

  let outR: Float32Array;
  if (isMono) {
    outR = new Float32Array(outL);
  } else {
    const handleR = wasm.df_create_default(attenuationLimitDb) >>> 0;
    if (postFilterBeta > 0) wasm.df_set_post_filter_beta(handleR, postFilterBeta);
    outR = processChan(right.subarray(0, n), handleR);
    wasm.df_free(handleR);
  }

  return { left: outL, right: outR };
}

// ---- Offline Mirror of Live Studio DSP Chain ----
class OfflineBiquad {
  b0 = 1; b1 = 0; b2 = 0; a1 = 0; a2 = 0;
  z1L = 0; z2L = 0; z1R = 0; z2R = 0;

  set(type: string, freq: number, gainDb: number, q: number, sr: number) {
    const f = clamp(freq, 15, sr * 0.48);
    const Q = clamp(q || 0.707, 0.1, 20);
    const w0 = (TWO_PI * f) / sr;
    const cosW = Math.cos(w0);
    const sinW = Math.sin(w0);
    const alpha = sinW / (2 * Q);
    const A = Math.pow(10, (gainDb || 0) / 40);
    let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;

    switch (type) {
      case 'highpass':
        b0 = (1 + cosW) * 0.5; b1 = -(1 + cosW); b2 = (1 + cosW) * 0.5;
        a0 = 1 + alpha; a1 = -2 * cosW; a2 = 1 - alpha;
        break;
      case 'lowpass':
        b0 = (1 - cosW) * 0.5; b1 = 1 - cosW; b2 = (1 - cosW) * 0.5;
        a0 = 1 + alpha; a1 = -2 * cosW; a2 = 1 - alpha;
        break;
      case 'bandpass':
        b0 = alpha; b1 = 0; b2 = -alpha;
        a0 = 1 + alpha; a1 = -2 * cosW; a2 = 1 - alpha;
        break;
      case 'notch':
        b0 = 1; b1 = -2 * cosW; b2 = 1;
        a0 = 1 + alpha; a1 = -2 * cosW; a2 = 1 - alpha;
        break;
      case 'lowshelf': {
        const inner = (A + 1 / A) * (1 / clamp(Q, 0.2, 2.0) - 1) + 2;
        const sa = inner > 0 ? 2 * Math.sqrt(A) * (sinW / 2) * Math.sqrt(inner) : 2 * Math.sqrt(A) * alpha;
        b0 = A * ((A + 1) - (A - 1) * cosW + sa); b1 = 2 * A * ((A - 1) - (A + 1) * cosW); b2 = A * ((A + 1) - (A - 1) * cosW - sa);
        a0 = (A + 1) + (A - 1) * cosW + sa; a1 = -2 * ((A - 1) + (A + 1) * cosW); a2 = (A + 1) + (A - 1) * cosW - sa;
        break;
      }
      case 'highshelf': {
        const inner = (A + 1 / A) * (1 / clamp(Q, 0.2, 2.0) - 1) + 2;
        const sa = inner > 0 ? 2 * Math.sqrt(A) * (sinW / 2) * Math.sqrt(inner) : 2 * Math.sqrt(A) * alpha;
        b0 = A * ((A + 1) + (A - 1) * cosW + sa); b1 = -2 * A * ((A - 1) + (A + 1) * cosW); b2 = A * ((A + 1) + (A - 1) * cosW - sa);
        a0 = (A + 1) - (A - 1) * cosW + sa; a1 = 2 * ((A - 1) - (A + 1) * cosW); a2 = (A + 1) - (A - 1) * cosW - sa;
        break;
      }
      default:
        b0 = 1 + alpha * A; b1 = -2 * cosW; b2 = 1 - alpha * A;
        a0 = 1 + alpha / A; a1 = -2 * cosW; a2 = 1 - alpha / A;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }

  pL(x: number) { const y = this.b0 * x + this.z1L; this.z1L = this.b1 * x - this.a1 * y + this.z2L; this.z2L = this.b2 * x - this.a2 * y; return y; }
  pR(x: number) { const y = this.b0 * x + this.z1R; this.z1R = this.b1 * x - this.a1 * y + this.z2R; this.z2R = this.b2 * x - this.a2 * y; return y; }
}

export async function applyLiveDspChainOffline(
  left: Float32Array,
  right: Float32Array,
  sr: number,
  cfg: DspChainConfig
): Promise<{ left: Float32Array; right: Float32Array }> {
  const n = Math.min(left.length, right.length);
  let bufL: Float32Array = new Float32Array(left.subarray(0, n));
  let bufR: Float32Array = new Float32Array(right.subarray(0, n));
  if (cfg.masterBypass) return { left: bufL, right: bufR };

  for (const mod of cfg.order) {
    if (mod === 'aiNoise' && cfg.aiNoise.enabled) {
      const hpf = new OfflineBiquad();
      hpf.set('highpass', cfg.aiNoise.highPassHz || 75, 0, 0.707, sr);
      for (let i = 0; i < n; i++) {
        bufL[i] = hpf.pL(bufL[i]);
        bufR[i] = hpf.pR(bufR[i]);
      }
      if (cfg.aiNoise.strength > 1) {
        const attenDb =
          cfg.aiNoise.strength >= 96
            ? 100
            : 6 + Math.pow(cfg.aiNoise.strength / 100, 1.55) * 74;
        const beta = ((100 - clamp(cfg.aiNoise.voicePreserve ?? 75, 0, 100)) / 100) * 0.06;
        const df = await runOfflineDeepFilterNet3(bufL, bufR, attenDb, beta);
        bufL = df.left;
        bufR = df.right;
      }
    } else if (mod === 'noiseGate' && cfg.noiseGate.enabled) {
      const c = cfg.noiseGate;
      const openT = c.thresholdDb;
      const closeT = c.thresholdDb - Math.max(2, c.hysteresisDb || 4);
      const floorDb = clamp(c.rangeDb, -80, 0);
      const att = Math.exp(-1 / Math.max(1, (Math.max(2.5, c.attackMs) * sr) / 1000));
      const rel = Math.exp(-1 / Math.max(1, (Math.max(60, c.releaseMs) * sr) / 1000));
      const holdMax = Math.round((Math.max(40, c.holdMs) * sr) / 1000);
      let env = 0, gain = 1, open = true, hold = 0;
      for (let i = 0; i < n; i++) {
        const lvl = Math.max(Math.abs(bufL[i]), Math.abs(bufR[i]));
        env = lvl > env ? lvl : env * 0.997 + lvl * 0.003;
        const db = linToDb(env);
        if (db >= openT) { open = true; hold = holdMax; }
        else if (db < closeT) { if (hold > 0) hold--; else open = false; }
        let tgt = 1;
        if (!open) tgt = dbToLin(Math.max(floorDb, -(closeT - db) * 2.4));
        const co = tgt > gain ? att : rel;
        gain = co * gain + (1 - co) * tgt;
        bufL[i] *= gain;
        bufR[i] *= gain;
      }
    } else if (mod === 'parametricEq' && cfg.parametricEq.enabled) {
      const pre = dbToLin(cfg.parametricEq.preGainDb || 0);
      const filters = cfg.parametricEq.bands
        .filter((b) => b.enabled)
        .map((b) => {
          const f = new OfflineBiquad();
          f.set(b.type, b.frequency, b.gain, b.q, sr);
          return f;
        });
      for (let i = 0; i < n; i++) {
        let l = bufL[i] * pre;
        let r = bufR[i] * pre;
        for (let k = 0; k < filters.length; k++) {
          l = filters[k].pL(l);
          r = filters[k].pR(r);
        }
        bufL[i] = l;
        bufR[i] = r;
      }
    } else if (mod === 'graphicEq' && cfg.graphicEq.enabled) {
      const filters: OfflineBiquad[] = [];
      for (let k = 0; k < 31; k++) {
        const g = cfg.graphicEq.gains[k] || 0;
        if (Math.abs(g) > 0.05) {
          const f = new OfflineBiquad();
          f.set('peaking', GRAPHIC_EQ_FREQS[k], g, 4.318, sr);
          filters.push(f);
        }
      }
      if (filters.length > 0) {
        for (let i = 0; i < n; i++) {
          let l = bufL[i];
          let r = bufR[i];
          for (let k = 0; k < filters.length; k++) {
            l = filters[k].pL(l);
            r = filters[k].pR(r);
          }
          bufL[i] = l;
          bufR[i] = r;
        }
      }
    } else if (mod === 'deEsser' && cfg.deEsser.enabled) {
      const c = cfg.deEsser;
      const sc = new OfflineBiquad();
      sc.set('bandpass', c.frequencyHz || 7000, 0, c.bandwidthQ || 2, sr);
      const att = Math.exp(-1 / Math.max(1, (2 * sr) / 1000));
      const rel = Math.exp(-1 / Math.max(1, (55 * sr) / 1000));
      let env = 0;
      for (let i = 0; i < n; i++) {
        const sl = sc.pL(bufL[i]);
        const srS = sc.pR(bufR[i]);
        const lvl = Math.max(Math.abs(sl), Math.abs(srS));
        env = (lvl > env ? att : rel) * env + (1 - (lvl > env ? att : rel)) * lvl;
        const db = linToDb(env);
        if (db > c.thresholdDb) {
          const gr = Math.min(c.maxReductionDb, (db - c.thresholdDb) * 0.75);
          const cut = 1 - dbToLin(-gr);
          bufL[i] -= sl * cut;
          bufR[i] -= srS * cut;
        }
      }
    } else if (mod === 'compressor' && cfg.compressor.enabled) {
      const c = cfg.compressor;
      const att = Math.exp(-1 / Math.max(1, (c.attackMs * sr) / 1000));
      const rel = Math.exp(-1 / Math.max(1, (c.releaseMs * sr) / 1000));
      const makeup = dbToLin(c.makeupGainDb || 0);
      const knee = Math.max(0, c.kneeDb);
      const hk = knee * 0.5;
      const ratio = Math.max(1, c.ratio);
      let env = 0;
      for (let i = 0; i < n; i++) {
        const det = Math.max(Math.abs(bufL[i]), Math.abs(bufR[i]));
        env = (det > env ? att : rel) * env + (1 - (det > env ? att : rel)) * det;
        const over = linToDb(env) - c.thresholdDb;
        let gr = 0;
        if (knee > 0.1 && over > -hk && over < hk) {
          const x = over + hk;
          gr = ((1 - 1 / ratio) * x * x) / (2 * knee);
        } else if (over >= hk) {
          gr = over * (1 - 1 / ratio);
        }
        const g = dbToLin(-gr) * makeup;
        bufL[i] *= g;
        bufR[i] *= g;
      }
    } else if (mod === 'limiter' && cfg.limiter.enabled) {
      const ceil = dbToLin(clamp(cfg.limiter.ceilingDb ?? -1.0, -12, -0.05));
      const rel = Math.exp(-1 / Math.max(1, ((cfg.limiter.releaseMs || 80) * sr) / 1000));
      let env = 1;
      for (let i = 0; i < n; i++) {
        const pk = Math.max(Math.abs(bufL[i]), Math.abs(bufR[i]));
        const need = pk > ceil ? ceil / pk : 1;
        env = need < env ? need : rel * env + (1 - rel) * need;
        bufL[i] = clamp(bufL[i] * env, -ceil, ceil);
        bufR[i] = clamp(bufR[i] * env, -ceil, ceil);
      }
    }
  }

  return { left: bufL, right: bufR };
}

// ---- Fast Radix-2 FFT for Live Spectrogram View inside Audio Editor ----
export function computeFftMagnitudes(signal: Float32Array, fftSize = 256): Float32Array {
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  const len = Math.min(fftSize, signal.length);
  for (let i = 0; i < len; i++) {
    const win = 0.5 - 0.5 * Math.cos((TWO_PI * i) / (fftSize - 1));
    re[i] = signal[i] * win;
  }

  // Bit-reversal permutation
  let j = 0;
  for (let i = 1; i < fftSize; i++) {
    let bit = fftSize >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
    }
  }

  // Iterative Cooley-Tukey FFT
  for (let size = 2; size <= fftSize; size <<= 1) {
    const half = size >> 1;
    const step = -TWO_PI / size;
    const wReStep = Math.cos(step);
    const wImStep = Math.sin(step);
    for (let i = 0; i < fftSize; i += size) {
      let wRe = 1;
      let wIm = 0;
      for (let k = 0; k < half; k++) {
        const uRe = re[i + k];
        const uIm = im[i + k];
        const vRe = re[i + k + half] * wRe - im[i + k + half] * wIm;
        const vIm = re[i + k + half] * wIm + im[i + k + half] * wRe;
        re[i + k] = uRe + vRe;
        im[i + k] = uIm + vIm;
        re[i + k + half] = uRe - vRe;
        im[i + k + half] = uIm - vIm;
        const nextWRe = wRe * wReStep - wIm * wImStep;
        wIm = wRe * wImStep + wIm * wReStep;
        wRe = nextWRe;
      }
    }
  }

  const bins = fftSize >> 1;
  const mags = new Float32Array(bins);
  const scale = 2 / fftSize;
  for (let i = 0; i < bins; i++) {
    const mag = Math.hypot(re[i], im[i]) * scale;
    mags[i] = clamp((linToDb(mag) + 90) / 85, 0, 1);
  }
  return mags;
}
