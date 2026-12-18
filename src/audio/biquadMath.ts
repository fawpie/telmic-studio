import { EqFilterType, ParametricBand } from '../types/audio';

const TWO_PI = Math.PI * 2;

export interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

export function computeBiquadCoeffs(
  type: EqFilterType,
  freq: number,
  gainDb: number,
  q: number,
  sr = 48000
): BiquadCoeffs {
  const f = Math.max(15, Math.min(sr * 0.48, freq));
  const Q = Math.max(0.1, Math.min(20, q || 0.707));
  const w0 = (TWO_PI * f) / sr;
  const cosW = Math.cos(w0);
  const sinW = Math.sin(w0);
  const alpha = sinW / (2 * Q);
  const A = Math.pow(10, (gainDb || 0) / 40);

  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;

  switch (type) {
    case 'highpass':
      b0 = (1 + cosW) * 0.5;
      b1 = -(1 + cosW);
      b2 = (1 + cosW) * 0.5;
      a0 = 1 + alpha;
      a1 = -2 * cosW;
      a2 = 1 - alpha;
      break;
    case 'lowpass':
      b0 = (1 - cosW) * 0.5;
      b1 = 1 - cosW;
      b2 = (1 - cosW) * 0.5;
      a0 = 1 + alpha;
      a1 = -2 * cosW;
      a2 = 1 - alpha;
      break;
    case 'bandpass':
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
      a0 = 1 + alpha;
      a1 = -2 * cosW;
      a2 = 1 - alpha;
      break;
    case 'notch':
      b0 = 1;
      b1 = -2 * cosW;
      b2 = 1;
      a0 = 1 + alpha;
      a1 = -2 * cosW;
      a2 = 1 - alpha;
      break;
    case 'lowshelf': {
      const qClamped = Math.max(0.2, Math.min(2.0, Q));
      const inner = (A + 1 / A) * (1 / qClamped - 1) + 2;
      const sAlpha = inner > 0 ? 2 * Math.sqrt(A) * (sinW / 2) * Math.sqrt(inner) : 2 * Math.sqrt(A) * alpha;
      b0 = A * ((A + 1) - (A - 1) * cosW + sAlpha);
      b1 = 2 * A * ((A - 1) - (A + 1) * cosW);
      b2 = A * ((A + 1) - (A - 1) * cosW - sAlpha);
      a0 = (A + 1) + (A - 1) * cosW + sAlpha;
      a1 = -2 * ((A - 1) + (A + 1) * cosW);
      a2 = (A + 1) + (A - 1) * cosW - sAlpha;
      break;
    }
    case 'highshelf': {
      const qClamped = Math.max(0.2, Math.min(2.0, Q));
      const inner = (A + 1 / A) * (1 / qClamped - 1) + 2;
      const sAlpha = inner > 0 ? 2 * Math.sqrt(A) * (sinW / 2) * Math.sqrt(inner) : 2 * Math.sqrt(A) * alpha;
      b0 = A * ((A + 1) + (A - 1) * cosW + sAlpha);
      b1 = -2 * A * ((A - 1) + (A + 1) * cosW);
      b2 = A * ((A + 1) + (A - 1) * cosW - sAlpha);
      a0 = (A + 1) - (A - 1) * cosW + sAlpha;
      a1 = 2 * ((A - 1) - (A + 1) * cosW);
      a2 = (A + 1) - (A - 1) * cosW - sAlpha;
      break;
    }
    case 'peaking':
    default:
      b0 = 1 + alpha * A;
      b1 = -2 * cosW;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * cosW;
      a2 = 1 - alpha / A;
      break;
  }

  return {
    b0: b0 / a0,
    b1: b1 / a0,
    b2: b2 / a0,
    a1: a1 / a0,
    a2: a2 / a0,
  };
}

export function evalBiquadMagnitudeDb(c: BiquadCoeffs, freq: number, sr = 48000): number {
  const w = (TWO_PI * freq) / sr;
  const cos1 = Math.cos(w);
  const cos2 = Math.cos(2 * w);
  const sin1 = Math.sin(w);
  const sin2 = Math.sin(2 * w);

  const numRe = c.b0 + c.b1 * cos1 + c.b2 * cos2;
  const numIm = -(c.b1 * sin1 + c.b2 * sin2);
  const denRe = 1 + c.a1 * cos1 + c.a2 * cos2;
  const denIm = -(c.a1 * sin1 + c.a2 * sin2);

  const magSq = (numRe * numRe + numIm * numIm) / Math.max(1e-18, denRe * denRe + denIm * denIm);
  return 10 * Math.log10(Math.max(1e-12, magSq));
}

export function evalCombinedEqDb(
  bands: ParametricBand[],
  preGainDb: number,
  freq: number,
  sr = 48000
): number {
  let total = preGainDb;
  for (const band of bands) {
    if (!band.enabled) continue;
    const coeffs = computeBiquadCoeffs(band.type, band.frequency, band.gain, band.q, sr);
    total += evalBiquadMagnitudeDb(coeffs, freq, sr);
  }
  return total;
}

export function freqToX(freq: number, width: number, minF = 20, maxF = 20000): number {
  const logMin = Math.log10(minF);
  const logMax = Math.log10(maxF);
  const t = (Math.log10(Math.max(minF, Math.min(maxF, freq))) - logMin) / (logMax - logMin);
  return t * width;
}

export function xToFreq(x: number, width: number, minF = 20, maxF = 20000): number {
  const logMin = Math.log10(minF);
  const logMax = Math.log10(maxF);
  const t = Math.max(0, Math.min(1, x / Math.max(1, width)));
  return Math.pow(10, logMin + t * (logMax - logMin));
}

export function dbToY(db: number, height: number, rangeDb = 24): number {
  const t = (rangeDb - db) / (2 * rangeDb);
  return t * height;
}

export function yToDb(y: number, height: number, rangeDb = 24): number {
  const t = Math.max(0, Math.min(1, y / Math.max(1, height)));
  return rangeDb - t * 2 * rangeDb;
}
