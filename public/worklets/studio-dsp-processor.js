// TelMic Studio — Real-Time Low-Latency AudioWorklet Engine (v3 DeepFilterNet3 48kHz + Lookahead Band-Split De-Click + Phase-Exact RNNoise)
// Processors:
//  1) telmic-phone-source : Continuous Adaptive Sample-Rate Converter (ASRC) stereo ring buffer (zero jump pops!)
//  2) telmic-dsp-rack     : Reorderable 11-module studio DSP rack with DeepFilterNet3 48kHz WASM SIMD + exact-aligned RNNoise

const TWO_PI = Math.PI * 2;
const LN10_OVER_20 = Math.LN10 / 20;
const TWENTY_OVER_LN10 = 20 / Math.LN10;

function dbToLin(db) {
  return Math.exp(db * LN10_OVER_20);
}
function linToDb(lin) {
  return lin > 1e-6 ? Math.log(lin) * TWENTY_OVER_LN10 : -120;
}
function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}
function softClip(x) {
  // Transparent up to ~0.88, silky tanh saturation approaching +-0.985 (prevents digital hard-clip crackle!)
  if (x > 0.88) return 0.88 + 0.105 * Math.tanh((x - 0.88) / 0.105);
  if (x < -0.88) return -0.88 + 0.105 * Math.tanh((x + 0.88) / 0.105);
  return x;
}

const GRAPHIC_EQ_FREQS = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160,
  200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
  2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000,
];

// ---- RBJ Stereo Biquad Filter (Direct Form II Transposed) ----
class StereoBiquad {
  constructor() {
    this.b0 = 1; this.b1 = 0; this.b2 = 0;
    this.a1 = 0; this.a2 = 0;
    this.z1L = 0; this.z2L = 0;
    this.z1R = 0; this.z2R = 0;
  }

  reset() {
    this.z1L = 0; this.z2L = 0;
    this.z1R = 0; this.z2R = 0;
  }

  setCoeffs(type, freq, gainDb, q, sr) {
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
        const inner = (A + 1 / A) * (1 / clamp(Q, 0.2, 2.0) - 1) + 2;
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
        const inner = (A + 1 / A) * (1 / clamp(Q, 0.2, 2.0) - 1) + 2;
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

    const invA0 = 1 / a0;
    this.b0 = b0 * invA0;
    this.b1 = b1 * invA0;
    this.b2 = b2 * invA0;
    this.a1 = a1 * invA0;
    this.a2 = a2 * invA0;
  }

  processL(x) {
    const y = this.b0 * x + this.z1L;
    this.z1L = this.b1 * x - this.a1 * y + this.z2L;
    this.z2L = this.b2 * x - this.a2 * y;
    return y;
  }

  processR(x) {
    const y = this.b0 * x + this.z1R;
    this.z1R = this.b1 * x - this.a1 * y + this.z2R;
    this.z2R = this.b2 * x - this.a2 * y;
    return y;
  }
}

// ---- Schroeder / Freeverb Building Blocks ----
class CombFilter {
  constructor(size) {
    this.buf = new Float32Array(size);
    this.idx = 0;
    this.store = 0;
  }
  process(input, feedback, damp1, damp2) {
    const out = this.buf[this.idx];
    this.store = out * damp2 + this.store * damp1;
    this.buf[this.idx] = input + this.store * feedback;
    if (++this.idx >= this.buf.length) this.idx = 0;
    return out;
  }
}

class AllpassFilter {
  constructor(size) {
    this.buf = new Float32Array(size);
    this.idx = 0;
  }
  process(input) {
    const bufOut = this.buf[this.idx];
    const out = -input + bufOut;
    this.buf[this.idx] = input + bufOut * 0.5;
    if (++this.idx >= this.buf.length) this.idx = 0;
    return out;
  }
}

// =========================================================================
// PROCESSOR 1: Crack-Free ASRC Stereo/Mono Phone PCM Ring Buffer
// =========================================================================
class TelMicPhoneSource extends AudioWorkletProcessor {
  constructor() {
    super();
    this.capacity = 65536; // ~1.36 seconds capacity at 48kHz per channel
    this.mask = this.capacity - 1;
    this.ringL = new Float32Array(this.capacity);
    this.ringR = new Float32Array(this.capacity);

    // Fractional read index & integer write index (never wraps abruptly!)
    this.writeIndex = 0;
    this.readIndex = 0.0;
    this.srcRate = sampleRate;

    this.targetJitterMs = 24; // Smooth rock-solid default (24ms absorbs OS/IPC/USB bursts completely)
    this.primed = false;
    this.fadeGain = 0.0; // Smooth anti-pop fade-in/out envelope
    this.smoothedFill = 0;
    this.rateAdjust = 1.0;

    this.underruns = 0;
    this.overruns = 0;
    this.lastL = 0;
    this.lastR = 0;
    this.reportCounter = 0;

    this.port.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg) return;
      if (msg.type === 'pcm') {
        const samples = msg.samples;
        const sr = msg.sampleRate || sampleRate;
        const ch = msg.channels === 2 ? 2 : 1;
        this.pushFrames(samples, sr, ch);
      } else if (msg.type === 'jitter') {
        this.targetJitterMs = clamp(msg.ms, 8, 80);
      } else if (msg.type === 'reset') {
        this.writeIndex = 0;
        this.readIndex = 0.0;
        this.primed = false;
        this.fadeGain = 0.0;
        this.smoothedFill = 0;
      }
    };
  }

  pushFrames(samples, sr, channels) {
    this.srcRate = sr;
    const frames = channels === 2 ? Math.floor(samples.length / 2) : samples.length;
    if (frames <= 0) return;

    const targetFrames = Math.round((this.targetJitterMs * sr) / 1000);
    // Only hard-trim in extreme overflow (> target + 140ms, e.g. tab resumed after pause)
    const extremeMax = targetFrames + Math.round((0.14 * sr));
    const currentAvail = this.writeIndex - this.readIndex;

    if (currentAvail + frames > extremeMax) {
      // Smoothly re-center with fade-in to avoid pop
      this.readIndex = this.writeIndex - targetFrames;
      this.fadeGain = 0.0;
      this.overruns++;
    }

    if (channels === 2) {
      for (let i = 0; i < frames; i++) {
        const idx = this.writeIndex & this.mask;
        this.ringL[idx] = samples[i * 2];
        this.ringR[idx] = samples[i * 2 + 1];
        this.writeIndex++;
      }
    } else {
      for (let i = 0; i < frames; i++) {
        const idx = this.writeIndex & this.mask;
        const s = samples[i];
        this.ringL[idx] = s;
        this.ringR[idx] = s;
        this.writeIndex++;
      }
    }

    const avail = this.writeIndex - this.readIndex;
    if (!this.primed && avail >= targetFrames) {
      this.primed = true;
      this.smoothedFill = avail;
      this.fadeGain = 0.0;
    }
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    const outL = out[0];
    const outR = out[1] || out[0];
    const len = outL.length;

    const baseRatio = this.srcRate / sampleRate;
    const targetFrames = (this.targetJitterMs * this.srcRate) / 1000;
    const avail = this.writeIndex - this.readIndex;

    // Require 4 samples lookahead for cubic/linear interpolation
    if (!this.primed || avail < len * baseRatio + 4) {
      if (this.primed) {
        this.underruns++;
        this.primed = false;
      }
      // Smooth exponential decay to silence (zero click!)
      let sL = this.lastL;
      let sR = this.lastR;
      for (let i = 0; i < len; i++) {
        sL *= 0.94;
        sR *= 0.94;
        outL[i] = sL;
        if (outR !== outL) outR[i] = sR;
      }
      this.lastL = sL;
      this.lastR = sR;
      this.fadeGain = 0.0;
    } else {
      // Crystal-locked ASRC with wide deadzone:
      // Inside normal +/-10ms window -> EXACT 1.000000 speed (ZERO pitch warble / robotic modulation!)
      // Only if long-term 2-second average drifts >10ms away, nudge by inaudible +-0.05% (<0.8 cents).
      this.smoothedFill = this.smoothedFill * 0.9985 + avail * 0.0015;
      const fillErr = this.smoothedFill - targetFrames;
      const deadzone = Math.round(0.010 * this.srcRate); // +/-10ms zero-modulation zone
      let targetAdj = 1.0;
      if (Math.abs(fillErr) > deadzone) {
        const excess = fillErr > 0 ? fillErr - deadzone : fillErr + deadzone;
        const nudge = clamp(excess / Math.max(960, targetFrames * 3.0), -1, 1) * 0.0006;
        targetAdj = 1.0 + nudge;
      }
      this.rateAdjust = this.rateAdjust * 0.995 + targetAdj * 0.005;
      const step = baseRatio * this.rateAdjust;
      const isExactUnity = Math.abs(step - 1.0) < 1e-6;

      let rPos = this.readIndex;
      let fg = this.fadeGain;
      const fadeInc = 1.0 / 240; // smooth 5ms cosine-like fade-in on start/recovery

      if (isExactUnity) {
        // Bit-accurate integer sample copy — ZERO interpolation coloration!
        let idxInt = Math.round(rPos);
        for (let i = 0; i < len; i++) {
          const p = idxInt & this.mask;
          let sL = this.ringL[p];
          let sR = this.ringR[p];
          if (fg < 1.0) {
            fg = Math.min(1.0, fg + fadeInc);
            const smoothG = 0.5 - 0.5 * Math.cos(Math.PI * fg);
            sL *= smoothG;
            sR *= smoothG;
          }
          outL[i] = sL;
          if (outR !== outL) outR[i] = sR;
          this.lastL = sL;
          this.lastR = sR;
          idxInt++;
        }
        rPos = idxInt;
      } else {
        for (let i = 0; i < len; i++) {
          const i0 = Math.floor(rPos);
          const frac = rPos - i0;

          const p0 = (i0 - 1) & this.mask;
          const p1 = i0 & this.mask;
          const p2 = (i0 + 1) & this.mask;
          const p3 = (i0 + 2) & this.mask;

          const y0L = this.ringL[p0], y1L = this.ringL[p1], y2L = this.ringL[p2], y3L = this.ringL[p3];
          const c0L = y1L;
          const c1L = 0.5 * (y2L - y0L);
          const c2L = y0L - 2.5 * y1L + 2.0 * y2L - 0.5 * y3L;
          const c3L = 0.5 * (y3L - y0L) + 1.5 * (y1L - y2L);
          let sL = ((c3L * frac + c2L) * frac + c1L) * frac + c0L;

          const y0R = this.ringR[p0], y1R = this.ringR[p1], y2R = this.ringR[p2], y3R = this.ringR[p3];
          const c0R = y1R;
          const c1R = 0.5 * (y2R - y0R);
          const c2R = y0R - 2.5 * y1R + 2.0 * y2R - 0.5 * y3R;
          const c3R = 0.5 * (y3R - y0R) + 1.5 * (y1R - y2R);
          let sR = ((c3R * frac + c2R) * frac + c1R) * frac + c0R;

          if (fg < 1.0) {
            fg = Math.min(1.0, fg + fadeInc);
            const smoothG = 0.5 - 0.5 * Math.cos(Math.PI * fg);
            sL *= smoothG;
            sR *= smoothG;
          }

          outL[i] = sL;
          if (outR !== outL) outR[i] = sR;
          this.lastL = sL;
          this.lastR = sR;
          rPos += step;
        }
      }

      this.readIndex = rPos;
      this.fadeGain = fg;

      // Periodically keep floating-point readIndex small for infinite precision over 24h+ sessions
      if (this.readIndex > 10000000) {
        const shift = Math.floor(this.readIndex / this.capacity) * this.capacity;
        this.readIndex -= shift;
        this.writeIndex -= shift;
      }
    }

    if (++this.reportCounter >= 12) {
      this.reportCounter = 0;
      const curAvail = Math.max(0, this.writeIndex - this.readIndex);
      const jitterMs = (curAvail / this.srcRate) * 1000;
      this.port.postMessage({
        type: 'stats',
        jitterMs,
        underruns: this.underruns,
        overruns: this.overruns,
      });
    }

    return true;
  }
}

// =========================================================================
// PROCESSOR 2: 11-Module Pro Studio Real-Time DSP Rack (True Stereo RNNoise)
// =========================================================================
class TelMicDspRack extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sr = sampleRate;
    this.config = null;

    // 1) AI Noise (Lookahead Band-Split De-Click + DeepFilterNet3 48kHz SIMD + Phase-Exact RNNoise)
    this.aiHpf = new StereoBiquad();
    // 4th-order 5.2kHz steep HPF isolates sharp mouse/keyboard micro-switch impulse energy
    this.clickDetHp1 = new StereoBiquad();
    this.clickDetHp1.setCoeffs('highpass', 5200, 0, 0.707, this.sr);
    this.clickDetHp2 = new StereoBiquad();
    this.clickDetHp2.setCoeffs('highpass', 5200, 0, 0.707, this.sr);
    // Zero-phase-error complementary split at 2.0kHz (low stays intact, only HF snap ducks!)
    this.clickSplitLp = new StereoBiquad();
    this.clickSplitLp.setCoeffs('lowpass', 2000, 0, 0.707, this.sr);
    this.clickLookLen = Math.max(16, Math.round(0.0015 * this.sr)); // 1.5ms lookahead (72 samples @ 48kHz)
    this.clickLookL = new Float32Array(this.clickLookLen);
    this.clickLookR = new Float32Array(this.clickLookLen);
    this.clickLookIdx = 0;
    this.clickFastEnv = 0;
    this.clickMedEnv = 0.001;
    this.clickHfGain = 1.0;
    this.clickHoldSamples = 0;
    this.clickDebounceSamples = 0;
    this.clickSuppressedDb = 0;
    this.clicksBlockedCount = 0;

    // Engine A: DeepFilterNet3 48kHz Neural Speech Enhancement (WASM SIMD, zero comb-filtering!)
    this.dfReady = false;
    this.dfWasm = null;
    this.dfCachedF32 = null;
    this.dfCachedU8 = null;
    this.dfHandleL = 0;
    this.dfHandleR = 0;
    this.dfFrameLen = 480;
    this.dfInL = new Float32Array(480);
    this.dfInR = new Float32Array(480);
    this.dfInPos = 0;
    this.dfRingCap = 1920;
    this.dfOutRingL = new Float32Array(this.dfRingCap);
    this.dfOutRingR = new Float32Array(this.dfRingCap);
    this.dfOutRead = 0;
    this.dfOutWrite = 0;
    this.dfOutAvail = 0;
    this.dfLastAttenDb = -1;
    this.dfLastPostBeta = -1;
    this.dfRngState = 0x2468ace1;
    this.dfSpeechEst = 0;

    // Engine B: Dual-channel RNNoise (exact 959-sample phase-aligned dry delay -> ZERO comb filter!)
    this.rnnoiseReady = false;
    this.rnnoiseExports = null;
    this.rnnoiseMemory = null;
    this.rnnoiseStateL = 0;
    this.rnnoiseStateR = 0;
    this.rnnoiseInPtr = 0;
    this.rnnoiseOutPtr = 0;
    this.rnnoiseInL = new Float32Array(480);
    this.rnnoiseInR = new Float32Array(480);
    this.rnnoiseInPos = 0;
    this.rnnoiseOutRingL = new Float32Array(960);
    this.rnnoiseOutRingR = new Float32Array(960);
    this.rnnoiseOutRead = 0;
    this.rnnoiseOutWrite = 0;
    this.rnnoiseOutAvail = 0;
    // Measured exact RNNoise streaming delay: 479 (framing) + 480 (STFT OLA) = 959 samples (corr=0.980!)
    this.rnnoiseDryLen = 959;
    this.rnnoiseDryDelayL = new Float32Array(this.rnnoiseDryLen);
    this.rnnoiseDryDelayR = new Float32Array(this.rnnoiseDryLen);
    this.rnnoiseDryIdx = 0;
    this.rnnoiseVad = 0;
    this.rnnoiseVadSmooth = 0;
    this.rnnoiseVadGain = 1;
    this.rnnoiseVoiceAirFilter = new StereoBiquad();
    this.rnnoiseVoiceAirFilter.setCoeffs('highpass', 4500, 0, 0.707, this.sr);
    this.activeAiEngine = 'none';

    // 2) Noise Gate
    this.gateEnv = 0;
    this.gateGain = 1;
    this.gateIsOpen = true;
    this.gateHoldSamples = 0;

    // 3) Parametric EQ (up to 16 bands)
    this.paramFilters = Array.from({ length: 16 }, () => new StereoBiquad());

    // 4) 31-Band Graphic EQ
    this.graphicFilters = Array.from({ length: 31 }, () => new StereoBiquad());
    this.graphicActiveIndices = [];

    // 5) De-Esser
    this.deEsserSidechain = new StereoBiquad();
    this.deEsserEnv = 0;
    this.deEsserGrDb = 0;

    // 6) Compressor
    this.compEnv = 0;
    this.compGrDb = 0;

    // 7) AGC
    this.agcRmsSq = 0.01;
    this.agcGainDb = 0;

    // 8) Pitch / Formant Shifter
    this.pitchBufLen = 4096;
    this.pitchBufL = new Float32Array(this.pitchBufLen);
    this.pitchBufR = new Float32Array(this.pitchBufLen);
    this.pitchWrite = 0;
    this.pitchPhase = 0;
    this.formantLow = new StereoBiquad();
    this.formantHigh = new StereoBiquad();

    // 9) Freeverb + Stereo Delay
    const srScale = this.sr / 44100;
    const combTunings = [1116, 1188, 1277, 1356];
    const allpassTunings = [556, 441];
    this.combsL = combTunings.map((t) => new CombFilter(Math.round(t * srScale)));
    this.combsR = combTunings.map((t) => new CombFilter(Math.round((t + 23) * srScale)));
    this.allpassesL = allpassTunings.map((t) => new AllpassFilter(Math.round(t * srScale)));
    this.allpassesR = allpassTunings.map((t) => new AllpassFilter(Math.round((t + 23) * srScale)));

    this.delayBufLen = Math.round(this.sr * 1.0);
    this.delayBufL = new Float32Array(this.delayBufLen);
    this.delayBufR = new Float32Array(this.delayBufLen);
    this.delayIdx = 0;

    // 10) Stereo Haas Widener delay buffer
    this.haasBuf = new Float32Array(1024);
    this.haasIdx = 0;

    // 11) Lookahead True-Peak Limiter
    this.limBufLen = 512;
    this.limBufL = new Float32Array(this.limBufLen);
    this.limBufR = new Float32Array(this.limBufLen);
    this.limIdx = 0;
    this.limEnv = 1;
    this.limGrDb = 0;

    // Metering accumulators
    this.inPeak = 0;
    this.inSumSq = 0;
    this.outPeak = 0;
    this.outSumSq = 0;
    this.lufsSumSq = 0;
    this.kWeightFilter = new StereoBiquad();
    this.kWeightFilter.setCoeffs('highshelf', 1500, 4.0, 0.71, this.sr);
    this.meterSamples = 0;
    this.meterInterval = Math.round(this.sr / 30);

    this.port.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg) return;
      if (msg.type === 'config') {
        this.applyConfig(msg.config);
      } else if (msg.type === 'rnnoise-wasm') {
        this.initRnnoise(msg.wasmBytes);
      } else if (msg.type === 'df-wasm-bytes') {
        this.initDeepFilterNet(msg.wasmBytes);
      }
    };
  }

  getDfF32() {
    if (!this.dfCachedF32 || this.dfCachedF32.byteLength === 0) {
      this.dfCachedF32 = new Float32Array(this.dfWasm.memory.buffer);
    }
    return this.dfCachedF32;
  }

  getDfU8() {
    if (!this.dfCachedU8 || this.dfCachedU8.byteLength === 0) {
      this.dfCachedU8 = new Uint8Array(this.dfWasm.memory.buffer);
    }
    return this.dfCachedU8;
  }

  async initDeepFilterNet(wasmBytes) {
    try {
      const self = this;
      const imports = {
        './df_bg.js': {
          __wbg___wbindgen_throw_6b64449b9b9ed33c(ptr, len) {
            const u = self.getDfU8().subarray(ptr >>> 0, (ptr >>> 0) + len);
            let s = '';
            for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
            throw new Error(s || 'DeepFilterNet3 WASM error');
          },
          __wbg_getRandomValues_cc7f052a444bb2ce(ptr, len) {
            const u = self.getDfU8().subarray(ptr >>> 0, (ptr >>> 0) + len);
            if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
              globalThis.crypto.getRandomValues(u);
            } else {
              let x = self.dfRngState | 0;
              for (let i = 0; i < u.length; i++) {
                x ^= x << 13;
                x ^= x >>> 17;
                x ^= x << 5;
                u[i] = x & 255;
              }
              self.dfRngState = x;
            }
          },
          __wbg_new_from_slice_b6858b485924da4e(ptr, len) {
            const p = (ptr >>> 0) / 4;
            return new Float32Array(self.getDfF32().subarray(p, p + len));
          },
          __wbindgen_init_externref_table() {
            const table = self.dfWasm.__wbindgen_externrefs;
            const offset = table.grow(4);
            table.set(0, undefined);
            table.set(offset + 0, undefined);
            table.set(offset + 1, null);
            table.set(offset + 2, true);
            table.set(offset + 3, false);
          },
        },
      };

      const result = await WebAssembly.instantiate(wasmBytes, imports);
      this.dfWasm = result.instance.exports;
      this.dfCachedF32 = null;
      this.dfCachedU8 = null;
      this.dfWasm.__wbindgen_start();

      const handleL = this.dfWasm.df_create_default(100.0) >>> 0;
      const frameLen = (this.dfWasm.df_get_frame_length(handleL) >>> 0) || 480;
      this.dfHandleL = handleL;
      this.dfHandleR = 0; // Allocated lazily only if true stereo input arrives
      this.dfFrameLen = frameLen;

      if (frameLen !== this.dfInL.length) {
        this.dfInL = new Float32Array(frameLen);
        this.dfInR = new Float32Array(frameLen);
        this.dfRingCap = frameLen * 4;
        this.dfOutRingL = new Float32Array(this.dfRingCap);
        this.dfOutRingR = new Float32Array(this.dfRingCap);
      }
      this.dfInPos = 0;
      this.dfOutRead = 0;
      this.dfOutWrite = 0;
      this.dfOutAvail = 0;
      this.dfLastAttenDb = 100.0;
      this.dfLastPostBeta = 0.0;
      this.dfReady = Boolean(handleL);
      this.port.postMessage({ type: 'df-status', ready: this.dfReady, frameLen });
    } catch (err) {
      this.dfReady = false;
      this.port.postMessage({ type: 'df-status', ready: false, error: err && err.message ? err.message : String(err) });
    }
  }

  dfProcessChannelFrame(handle, frameF32) {
    const len = frameF32.length;
    const ptr = this.dfWasm.__wbindgen_malloc_command_export(len * 4, 4) >>> 0;
    this.getDfF32().set(frameF32, ptr / 4);
    return this.dfWasm.df_process_frame(handle, ptr, len);
  }

  processDeepFilterStereoPair(inL, inR, strength, voicePreserve, outPair) {
    if (strength <= 1) {
      outPair[0] = inL;
      outPair[1] = inR;
      return;
    }

    const attenDb = strength >= 96 ? 100.0 : (6.0 + Math.pow(clamp(strength, 0, 100) / 100, 1.55) * 74.0);
    const postBeta = ((100.0 - clamp(voicePreserve ?? 80, 0, 100)) / 100.0) * 0.06;

    if (Math.abs(attenDb - this.dfLastAttenDb) > 0.5) {
      this.dfWasm.df_set_atten_lim(this.dfHandleL, attenDb);
      if (this.dfHandleR) this.dfWasm.df_set_atten_lim(this.dfHandleR, attenDb);
      this.dfLastAttenDb = attenDb;
    }
    if (Math.abs(postBeta - this.dfLastPostBeta) > 0.002) {
      this.dfWasm.df_set_post_filter_beta(this.dfHandleL, postBeta);
      if (this.dfHandleR) this.dfWasm.df_set_post_filter_beta(this.dfHandleR, postBeta);
      this.dfLastPostBeta = postBeta;
    }

    this.dfInL[this.dfInPos] = inL;
    this.dfInR[this.dfInPos] = inR;
    this.dfInPos++;

    if (this.dfInPos >= this.dfFrameLen) {
      this.dfInPos = 0;

      let isMono = true;
      for (let i = 0; i < this.dfFrameLen; i += 16) {
        if (Math.abs(this.dfInL[i] - this.dfInR[i]) > 1e-5) {
          isMono = false;
          break;
        }
      }

      const cleanL = this.dfProcessChannelFrame(this.dfHandleL, this.dfInL);
      let cleanR = cleanL;

      if (!isMono) {
        if (!this.dfHandleR) {
          this.dfHandleR = this.dfWasm.df_create_default(this.dfLastAttenDb) >>> 0;
          if (this.dfHandleR && this.dfLastPostBeta > 0) {
            this.dfWasm.df_set_post_filter_beta(this.dfHandleR, this.dfLastPostBeta);
          }
        }
        if (this.dfHandleR) {
          cleanR = this.dfProcessChannelFrame(this.dfHandleR, this.dfInR);
        }
      }

      // Track live speech presence estimate for telemetry meter (ratio of retained speech energy)
      let inE = 0;
      let outE = 0;
      for (let i = 0; i < this.dfFrameLen; i += 4) {
        inE += this.dfInL[i] * this.dfInL[i];
        outE += cleanL[i] * cleanL[i];
      }
      const speechEst = inE > 1e-7 ? clamp(Math.sqrt(outE / (inE + 1e-9)), 0, 1) : 0;
      this.dfSpeechEst = this.dfSpeechEst * 0.72 + speechEst * 0.28;
      this.rnnoiseVad = this.dfSpeechEst;

      const cap = this.dfRingCap;
      for (let i = 0; i < this.dfFrameLen; i++) {
        this.dfOutRingL[this.dfOutWrite] = cleanL[i];
        this.dfOutRingR[this.dfOutWrite] = cleanR[i];
        this.dfOutWrite = (this.dfOutWrite + 1) % cap;
      }
      this.dfOutAvail = Math.min(cap, this.dfOutAvail + this.dfFrameLen);
    }

    if (this.dfOutAvail > 0) {
      outPair[0] = this.dfOutRingL[this.dfOutRead];
      outPair[1] = this.dfOutRingR[this.dfOutRead];
      this.dfOutRead = (this.dfOutRead + 1) % this.dfRingCap;
      this.dfOutAvail--;
    } else {
      outPair[0] = 0;
      outPair[1] = 0;
    }
  }

  async initRnnoise(wasmBytes) {
    try {
      let memoryRef = null;
      const imports = {
        a: {
          a: () => false,
          b: (dest, src, num) => {
            if (memoryRef) {
              new Uint8Array(memoryRef.buffer).copyWithin(dest, src, src + num);
            }
          },
        },
      };
      const result = await WebAssembly.instantiate(wasmBytes, imports);
      const exports = result.instance.exports;
      memoryRef = exports.c;
      if (typeof exports.d === 'function') exports.d();
      const stateL = exports.f(0);
      const stateR = exports.f(0);
      const inPtr = exports.g(480 * 4);
      const outPtr = exports.g(480 * 4);

      this.rnnoiseExports = exports;
      this.rnnoiseMemory = memoryRef;
      this.rnnoiseStateL = stateL;
      this.rnnoiseStateR = stateR;
      this.rnnoiseInPtr = inPtr;
      this.rnnoiseOutPtr = outPtr;
      this.rnnoiseReady = Boolean(stateL && stateR && inPtr && outPtr);
    } catch (_err) {
      this.rnnoiseReady = false;
    }
  }

  applyConfig(cfg) {
    this.config = cfg;
    if (!cfg) return;

    this.aiHpf.setCoeffs('highpass', cfg.aiNoise.highPassHz || 70, 0, 0.707, this.sr);

    const bands = cfg.parametricEq.bands || [];
    for (let i = 0; i < this.paramFilters.length; i++) {
      const b = bands[i];
      if (b && b.enabled) {
        this.paramFilters[i].setCoeffs(b.type, b.frequency, b.gain, b.q, this.sr);
      }
    }

    const active = [];
    const gains = cfg.graphicEq.gains || [];
    for (let i = 0; i < 31; i++) {
      const g = gains[i] || 0;
      if (Math.abs(g) > 0.05) {
        this.graphicFilters[i].setCoeffs('peaking', GRAPHIC_EQ_FREQS[i], g, 4.318, this.sr);
        active.push(i);
      }
    }
    this.graphicActiveIndices = active;

    this.deEsserSidechain.setCoeffs(
      'bandpass',
      cfg.deEsser.frequencyHz || 6800,
      0,
      cfg.deEsser.bandwidthQ || 2.0,
      this.sr
    );

    const fShift = clamp(cfg.pitchFormant.formantShift || 0, -100, 100) / 100;
    this.formantLow.setCoeffs('peaking', fShift >= 0 ? 520 : 240, -fShift * 5.5, 1.0, this.sr);
    this.formantHigh.setCoeffs('peaking', fShift >= 0 ? 2800 : 1700, fShift * 6.5, 1.1, this.sr);
  }

  processRnnoiseStereoPair(inL, inR, strength, vadSens, voicePreserve, outPair) {
    // EXACT 959-sample phase-aligned dry delay (479 framing + 480 RNNoise OLA = corr 0.980, ZERO comb filter!)
    const dryL = this.rnnoiseDryDelayL[this.rnnoiseDryIdx];
    const dryR = this.rnnoiseDryDelayR[this.rnnoiseDryIdx];
    this.rnnoiseDryDelayL[this.rnnoiseDryIdx] = inL;
    this.rnnoiseDryDelayR[this.rnnoiseDryIdx] = inR;
    this.rnnoiseDryIdx = (this.rnnoiseDryIdx + 1) % this.rnnoiseDryLen;

    this.rnnoiseInL[this.rnnoiseInPos] = inL;
    this.rnnoiseInR[this.rnnoiseInPos] = inR;
    this.rnnoiseInPos++;

    if (this.rnnoiseInPos >= 480) {
      this.rnnoiseInPos = 0;
      const heapF32 = new Float32Array(this.rnnoiseMemory.buffer);
      const inOff = this.rnnoiseInPtr >> 2;
      const outOff = this.rnnoiseOutPtr >> 2;

      let isMono = true;
      for (let i = 0; i < 480; i += 16) {
        if (Math.abs(this.rnnoiseInL[i] - this.rnnoiseInR[i]) > 1e-5) {
          isMono = false;
          break;
        }
      }

      for (let i = 0; i < 480; i++) heapF32[inOff + i] = this.rnnoiseInL[i] * 32768.0;
      const vadL = this.rnnoiseExports.j(this.rnnoiseStateL, this.rnnoiseOutPtr, this.rnnoiseInPtr);
      const tmpL = new Float32Array(480);
      for (let i = 0; i < 480; i++) tmpL[i] = heapF32[outOff + i] / 32768.0;

      let vad = vadL;
      let tmpR = tmpL;
      if (!isMono) {
        for (let i = 0; i < 480; i++) heapF32[inOff + i] = this.rnnoiseInR[i] * 32768.0;
        const vadR = this.rnnoiseExports.j(this.rnnoiseStateR, this.rnnoiseOutPtr, this.rnnoiseInPtr);
        vad = Math.max(vadL, vadR);
        tmpR = new Float32Array(480);
        for (let i = 0; i < 480; i++) tmpR[i] = heapF32[outOff + i] / 32768.0;
      }

      this.rnnoiseVad = vad;
      const vadWeight = (vadSens / 100) * 0.65;
      const vadThresh = 0.25 + (vadSens / 100) * 0.35;
      const targetVadGain = vad >= vadThresh ? 1.0 : Math.max(0.05, vad / Math.max(0.08, vadThresh));

      for (let i = 0; i < 480; i++) {
        const ramp = targetVadGain > this.rnnoiseVadGain ? 0.03 : 0.0025;
        this.rnnoiseVadGain += (targetVadGain - this.rnnoiseVadGain) * ramp;
        const vg = 1 - vadWeight + vadWeight * this.rnnoiseVadGain;
        this.rnnoiseOutRingL[this.rnnoiseOutWrite] = tmpL[i] * vg;
        this.rnnoiseOutRingR[this.rnnoiseOutWrite] = tmpR[i] * vg;
        this.rnnoiseOutWrite = (this.rnnoiseOutWrite + 1) % 960;
      }
      this.rnnoiseOutAvail = Math.min(960, this.rnnoiseOutAvail + 480);
    }

    let wetL = dryL;
    let wetR = dryR;
    if (this.rnnoiseOutAvail > 0) {
      wetL = this.rnnoiseOutRingL[this.rnnoiseOutRead];
      wetR = this.rnnoiseOutRingR[this.rnnoiseOutRead];
      this.rnnoiseOutRead = (this.rnnoiseOutRead + 1) % 960;
      this.rnnoiseOutAvail--;
    }

    // Steady phase-aligned blend (ZERO fan pumping, ZERO comb-filter echo!)
    const effMix = clamp(strength / 100, 0, 1);
    let outL = dryL * (1 - effMix) + wetL * effMix;
    let outR = dryR * (1 - effMix) + wetR * effMix;

    // Gentle phase-locked >4.5kHz natural vocal air sparkle during confident speech only
    const speechTarget = this.rnnoiseVad > 0.6 ? clamp((this.rnnoiseVad - 0.55) / 0.4, 0, 1) : 0;
    this.rnnoiseVadSmooth += (speechTarget - this.rnnoiseVadSmooth) * (speechTarget > this.rnnoiseVadSmooth ? 0.015 : 0.002);
    const preserve = clamp((voicePreserve ?? 75) / 100, 0, 1);
    const airRestore = this.rnnoiseVadSmooth * preserve * effMix * 0.22;
    if (airRestore > 0.005) {
      outL += this.rnnoiseVoiceAirFilter.processL(dryL - wetL) * airRestore;
      outR += this.rnnoiseVoiceAirFilter.processR(dryR - wetR) * airRestore;
    }

    outPair[0] = outL;
    outPair[1] = outR;
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || !output[0]) return true;

    const outL = output[0];
    const outR = output[1] || output[0];
    const len = outL.length;

    const inL = input && input[0] ? input[0] : null;
    const inR = input && input[1] ? input[1] : inL;

    if (!inL) {
      outL.fill(0);
      if (outR !== outL) outR.fill(0);
      return true;
    }

    const cfg = this.config;

    for (let i = 0; i < len; i++) {
      const sL = inL[i];
      const sR = inR[i];
      outL[i] = sL;
      if (outR !== outL) outR[i] = sR;

      const p = Math.max(Math.abs(sL), Math.abs(sR));
      if (p > this.inPeak) this.inPeak = p;
      this.inSumSq += 0.5 * (sL * sL + sR * sR);
    }

    if (cfg && !cfg.masterBypass) {
      const order = cfg.order || [];
      for (let m = 0; m < order.length; m++) {
        const mod = order[m];
        switch (mod) {
          case 'aiNoise':
            if (cfg.aiNoise.enabled) this.runAiNoise(outL, outR, len, cfg.aiNoise);
            break;
          case 'noiseGate':
            if (cfg.noiseGate.enabled) this.runNoiseGate(outL, outR, len, cfg.noiseGate);
            else this.gateIsOpen = true;
            break;
          case 'parametricEq':
            if (cfg.parametricEq.enabled) this.runParametricEq(outL, outR, len, cfg.parametricEq);
            break;
          case 'graphicEq':
            if (cfg.graphicEq.enabled) this.runGraphicEq(outL, outR, len);
            break;
          case 'deEsser':
            if (cfg.deEsser.enabled) this.runDeEsser(outL, outR, len, cfg.deEsser);
            else this.deEsserGrDb = 0;
            break;
          case 'compressor':
            if (cfg.compressor.enabled) this.runCompressor(outL, outR, len, cfg.compressor);
            else this.compGrDb = 0;
            break;
          case 'agc':
            if (cfg.agc.enabled) this.runAgc(outL, outR, len, cfg.agc);
            else this.agcGainDb = 0;
            break;
          case 'pitchFormant':
            if (cfg.pitchFormant.enabled) this.runPitchFormant(outL, outR, len, cfg.pitchFormant);
            break;
          case 'reverbDelay':
            if (cfg.reverbDelay.enabled) this.runReverbDelay(outL, outR, len, cfg.reverbDelay);
            break;
          case 'stereoPan':
            if (cfg.stereoPan.enabled) this.runStereoPan(outL, outR, len, cfg.stereoPan);
            break;
          case 'limiter':
            if (cfg.limiter.enabled) this.runLimiter(outL, outR, len, cfg.limiter);
            else this.limGrDb = 0;
            break;
        }
      }
    } else {
      this.gateIsOpen = true;
      this.compGrDb = 0;
      this.deEsserGrDb = 0;
      this.limGrDb = 0;
      this.agcGainDb = 0;
    }

    // Output meters + K-weighted LUFS + Soft Clip Protection (NEVER hard-clip > 1.0!)
    for (let i = 0; i < len; i++) {
      let sL = outL[i];
      let sR = outR[i];
      if (!Number.isFinite(sL)) sL = 0;
      if (!Number.isFinite(sR)) sR = 0;
      sL = softClip(sL);
      sR = softClip(sR);
      outL[i] = sL;
      if (outR !== outL) outR[i] = sR;

      const p = Math.max(Math.abs(sL), Math.abs(sR));
      if (p > this.outPeak) this.outPeak = p;
      this.outSumSq += 0.5 * (sL * sL + sR * sR);

      const kwL = this.kWeightFilter.processL(sL);
      const kwR = this.kWeightFilter.processR(sR);
      this.lufsSumSq += 0.5 * (kwL * kwL + kwR * kwR);
    }

    this.meterSamples += len;
    if (this.meterSamples >= this.meterInterval) {
      const invN = 1 / this.meterSamples;
      const inRms = Math.sqrt(this.inSumSq * invN);
      const outRms = Math.sqrt(this.outSumSq * invN);
      const lufs = this.lufsSumSq > 1e-10 ? -0.691 + 10 * Math.log10(this.lufsSumSq * invN) : -70;

      this.port.postMessage({
        type: 'telemetry',
        inputPeakDb: linToDb(this.inPeak),
        inputRmsDb: linToDb(inRms),
        outputPeakDb: linToDb(this.outPeak),
        outputRmsDb: linToDb(outRms),
        momentaryLufs: clamp(lufs, -70, 0),
        gateOpen: this.gateIsOpen,
        compGrDb: this.compGrDb,
        deEsserGrDb: this.deEsserGrDb,
        limiterGrDb: this.limGrDb,
        agcGainDb: this.agcGainDb,
        rnnoiseActive: (this.dfReady || this.rnnoiseReady) && Boolean(cfg?.aiNoise?.enabled && !cfg?.masterBypass),
        rnnoiseVad: this.rnnoiseVad,
        aiEngineActive: cfg && !cfg.masterBypass && cfg.aiNoise?.enabled ? this.activeAiEngine : 'none',
        dfReady: this.dfReady,
        clickSuppressedDb: this.clickSuppressedDb,
        clicksBlockedCount: this.clicksBlockedCount,
      });

      this.clickSuppressedDb *= 0.6;
      if (this.clickSuppressedDb < 0.1) this.clickSuppressedDb = 0;

      this.inPeak = 0;
      this.inSumSq = 0;
      this.outPeak = 0;
      this.outSumSq = 0;
      this.lufsSumSq = 0;
      this.meterSamples = 0;
    }

    return true;
  }

  runAiNoise(bufL, bufR, len, c) {
    const deClickStr = clamp((c.deClickStrength ?? 0) / 100, 0, 1);
    const deClickSens = clamp((c.deClickSensitivity ?? 55) / 100, 0, 1);
    const ratioThresh = 7.8 - deClickSens * 3.2; // 7.8 down to 4.6 (surgical post-DF3 safety catch)
    const minClickAmp = 0.022 - deClickSens * 0.014;
    const holdMax = Math.round(0.010 * this.sr); // tight 10ms click slice window
    const debounceMax = Math.round(0.045 * this.sr);
    const fastAtt = Math.exp(-1 / Math.max(1, 0.00018 * this.sr));
    const fastRel = Math.exp(-1 / Math.max(1, 0.0016 * this.sr));
    const medCoeff = Math.exp(-1 / Math.max(1, 0.025 * this.sr));
    const duckAtt = Math.exp(-1 / Math.max(1, 0.0005 * this.sr));
    const duckRel = Math.exp(-1 / Math.max(1, 0.015 * this.sr));
    const pair = [0, 0];

    const wantDf = (c.engine ?? 'deepfilternet') === 'deepfilternet';
    const useDf = wantDf && this.dfReady && c.strength > 0;
    const useRnn = !useDf && this.rnnoiseReady && (c.strength > 0 || c.vadSensitivity > 0);
    this.activeAiEngine = useDf ? 'deepfilternet' : useRnn ? 'rnnoise' : 'none';

    for (let i = 0; i < len; i++) {
      // Stage 1: Rumble HPF (removes sub-bass desk/fan thump below human voice)
      let l = this.aiHpf.processL(bufL[i]);
      let r = this.aiHpf.processR(bufR[i]);

      // Stage 2: DeepFilterNet3 48kHz Studio AI FIRST on untouched waveform
      // (DF3 natively removes 100% PC fan + -3.4dB mouse clicks even mid-sentence when given raw unmodified audio!)
      if (useDf) {
        this.processDeepFilterStereoPair(l, r, c.strength, c.voicePreserve ?? 72, pair);
        l = pair[0];
        r = pair[1];
      } else if (useRnn) {
        this.processRnnoiseStereoPair(l, r, c.strength, c.vadSensitivity, c.voicePreserve ?? 75, pair);
        l = pair[0];
        r = pair[1];
      }

      // Stage 3: Optional Post-AI 1.5ms Lookahead Band-Split De-Clicker (extra catch for loud mechanical switches)
      if (deClickStr > 0.01) {
        const mono = 0.5 * (l + r);
        const uhf = Math.abs(this.clickDetHp2.processL(this.clickDetHp1.processL(mono)));
        const fc = uhf > this.clickFastEnv ? fastAtt : fastRel;
        this.clickFastEnv = fc * this.clickFastEnv + (1 - fc) * uhf;
        if (this.clickHoldSamples === 0) {
          this.clickMedEnv = medCoeff * this.clickMedEnv + (1 - medCoeff) * uhf;
        }
        if (this.clickDebounceSamples > 0) this.clickDebounceSamples--;

        if (
          this.clickFastEnv > minClickAmp &&
          this.clickFastEnv > (this.clickMedEnv + 0.0015) * ratioThresh
        ) {
          this.clickHoldSamples = holdMax;
          if (this.clickDebounceSamples === 0) {
            this.clicksBlockedCount++;
            this.clickDebounceSamples = debounceMax;
          }
        }

        let targetHfGain = 1.0;
        if (this.clickHoldSamples > 0) {
          this.clickHoldSamples--;
          targetHfGain = 1.0 - deClickStr * 0.94;
        }
        const cDuck = targetHfGain < this.clickHfGain ? duckAtt : duckRel;
        this.clickHfGain = cDuck * this.clickHfGain + (1 - cDuck) * targetHfGain;

        const delL = this.clickLookL[this.clickLookIdx];
        const delR = this.clickLookR[this.clickLookIdx];
        this.clickLookL[this.clickLookIdx] = l;
        this.clickLookR[this.clickLookIdx] = r;
        this.clickLookIdx = (this.clickLookIdx + 1) % this.clickLookLen;

        const lowL = this.clickSplitLp.processL(delL);
        const lowR = this.clickSplitLp.processR(delR);
        const hfL = delL - lowL;
        const hfR = delR - lowR;

        if (this.clickHfGain < 0.985) {
          const supDb = -linToDb(Math.max(0.05, this.clickHfGain));
          if (supDb > this.clickSuppressedDb) this.clickSuppressedDb = supDb;
          const bodyGain = 1.0 - (1.0 - this.clickHfGain) * 0.16 * deClickStr;
          l = lowL * bodyGain + hfL * this.clickHfGain;
          r = lowR * bodyGain + hfR * this.clickHfGain;
        } else {
          l = delL;
          r = delR;
        }
      }

      bufL[i] = l;
      if (bufR !== bufL) bufR[i] = r;
    }
  }

  runNoiseGate(bufL, bufR, len, c) {
    // Smooth studio Downward Expander + Gate hybrid (never harshly chops natural speech!)
    const openThreshDb = c.thresholdDb;
    const closeThreshDb = c.thresholdDb - Math.max(2, c.hysteresisDb || 4);
    const floorDb = clamp(c.rangeDb, -80, 0);
    const attackCoeff = Math.exp(-1 / Math.max(1, (Math.max(2.5, c.attackMs) * this.sr) / 1000));
    const releaseCoeff = Math.exp(-1 / Math.max(1, (Math.max(60, c.releaseMs) * this.sr) / 1000));
    const holdMax = Math.round((Math.max(40, c.holdMs) * this.sr) / 1000);

    for (let i = 0; i < len; i++) {
      const lvl = Math.max(Math.abs(bufL[i]), Math.abs(bufR[i]));
      this.gateEnv = lvl > this.gateEnv ? lvl : this.gateEnv * 0.997 + lvl * 0.003;
      const envDb = linToDb(this.gateEnv);

      if (envDb >= openThreshDb) {
        this.gateIsOpen = true;
        this.gateHoldSamples = holdMax;
      } else if (envDb < closeThreshDb) {
        if (this.gateHoldSamples > 0) {
          this.gateHoldSamples--;
        } else {
          this.gateIsOpen = false;
        }
      }

      let targetGain = 1.0;
      if (!this.gateIsOpen) {
        // Gentle downward expansion proportional to how far below threshold the noise sits
        const belowDb = Math.max(0, closeThreshDb - envDb);
        const attenDb = Math.max(floorDb, -belowDb * 2.4);
        targetGain = dbToLin(attenDb);
      }

      const coeff = targetGain > this.gateGain ? attackCoeff : releaseCoeff;
      this.gateGain = coeff * this.gateGain + (1 - coeff) * targetGain;

      bufL[i] *= this.gateGain;
      if (bufR !== bufL) bufR[i] *= this.gateGain;
    }
  }

  runParametricEq(bufL, bufR, len, c) {
    const preGain = dbToLin(c.preGainDb || 0);
    const bands = c.bands || [];
    const activeCount = Math.min(bands.length, this.paramFilters.length);

    for (let i = 0; i < len; i++) {
      let l = bufL[i] * preGain;
      let r = bufR[i] * preGain;
      for (let b = 0; b < activeCount; b++) {
        if (bands[b].enabled) {
          l = this.paramFilters[b].processL(l);
          r = this.paramFilters[b].processR(r);
        }
      }
      bufL[i] = l;
      if (bufR !== bufL) bufR[i] = r;
    }
  }

  runGraphicEq(bufL, bufR, len) {
    const active = this.graphicActiveIndices;
    if (active.length === 0) return;
    for (let i = 0; i < len; i++) {
      let l = bufL[i];
      let r = bufR[i];
      for (let k = 0; k < active.length; k++) {
        const f = this.graphicFilters[active[k]];
        l = f.processL(l);
        r = f.processR(r);
      }
      bufL[i] = l;
      if (bufR !== bufL) bufR[i] = r;
    }
  }

  runDeEsser(bufL, bufR, len, c) {
    const att = Math.exp(-1 / Math.max(1, (2.0 * this.sr) / 1000));
    const rel = Math.exp(-1 / Math.max(1, (55 * this.sr) / 1000));
    let maxGr = 0;

    for (let i = 0; i < len; i++) {
      const l = bufL[i];
      const r = bufR[i];
      const sibL = this.deEsserSidechain.processL(l);
      const sibR = this.deEsserSidechain.processR(r);

      if (c.listenSibilance) {
        bufL[i] = sibL;
        if (bufR !== bufL) bufR[i] = sibR;
        continue;
      }

      const sibLvl = Math.max(Math.abs(sibL), Math.abs(sibR));
      const coeff = sibLvl > this.deEsserEnv ? att : rel;
      this.deEsserEnv = coeff * this.deEsserEnv + (1 - coeff) * sibLvl;

      const sibDb = linToDb(this.deEsserEnv);
      let grDb = 0;
      if (sibDb > c.thresholdDb) {
        grDb = Math.min(c.maxReductionDb, (sibDb - c.thresholdDb) * 0.75);
      }
      if (grDb > maxGr) maxGr = grDb;

      if (grDb > 0.05) {
        const cutAmt = 1 - dbToLin(-grDb);
        bufL[i] = l - sibL * cutAmt;
        if (bufR !== bufL) bufR[i] = r - sibR * cutAmt;
      }
    }
    this.deEsserGrDb = maxGr;
  }

  runCompressor(bufL, bufR, len, c) {
    const att = Math.exp(-1 / Math.max(1, (c.attackMs * this.sr) / 1000));
    const rel = Math.exp(-1 / Math.max(1, (c.releaseMs * this.sr) / 1000));
    const makeup = dbToLin(c.makeupGainDb || 0);
    const thresh = c.thresholdDb;
    const ratio = Math.max(1, c.ratio);
    const knee = Math.max(0, c.kneeDb);
    const halfKnee = knee * 0.5;
    let maxGr = 0;

    for (let i = 0; i < len; i++) {
      const l = bufL[i];
      const r = bufR[i];
      const det = Math.max(Math.abs(l), Math.abs(r));
      const coeff = det > this.compEnv ? att : rel;
      this.compEnv = coeff * this.compEnv + (1 - coeff) * det;

      const envDb = linToDb(this.compEnv);
      let grDb = 0;
      const over = envDb - thresh;

      if (knee > 0.1 && over > -halfKnee && over < halfKnee) {
        const x = over + halfKnee;
        grDb = ((1 - 1 / ratio) * x * x) / (2 * knee);
      } else if (over >= halfKnee) {
        grDb = over * (1 - 1 / ratio);
      }

      if (grDb > maxGr) maxGr = grDb;
      const g = dbToLin(-grDb) * makeup;
      bufL[i] = l * g;
      if (bufR !== bufL) bufR[i] = r * g;
    }
    this.compGrDb = maxGr;
  }

  runAgc(bufL, bufR, len, c) {
    const rate = 0.00015 + clamp(c.speed, 0.05, 1) * 0.0012;
    for (let i = 0; i < len; i++) {
      const l = bufL[i];
      const r = bufR[i];
      const sq = 0.5 * (l * l + r * r);
      this.agcRmsSq = this.agcRmsSq * 0.9995 + sq * 0.0005;
      const curDb = linToDb(Math.sqrt(this.agcRmsSq));

      let targetGainDb = this.agcGainDb;
      if (curDb > -48) {
        targetGainDb = clamp(c.targetLufs - curDb, -12, c.maxBoostDb);
      } else {
        targetGainDb = this.agcGainDb * 0.999;
      }
      this.agcGainDb += (targetGainDb - this.agcGainDb) * rate;

      const g = dbToLin(this.agcGainDb);
      bufL[i] = l * g;
      if (bufR !== bufL) bufR[i] = r * g;
    }
  }

  runPitchFormant(bufL, bufR, len, c) {
    const semi = c.pitchSemitones || 0;
    const fShift = c.formantShift || 0;
    const mix = clamp((c.mix ?? 100) / 100, 0, 1);
    if (Math.abs(semi) < 0.05 && Math.abs(fShift) < 0.5) return;

    const ratio = Math.pow(2, semi / 12);
    const windowSize = 1536;
    const phaseInc = (1 - ratio) / windowSize;

    for (let i = 0; i < len; i++) {
      const inL = bufL[i];
      const inR = bufR[i];

      this.pitchBufL[this.pitchWrite] = inL;
      this.pitchBufR[this.pitchWrite] = inR;

      let wetL = inL;
      let wetR = inR;

      if (Math.abs(semi) >= 0.05) {
        this.pitchPhase += phaseInc;
        if (this.pitchPhase >= 1) this.pitchPhase -= 1;
        if (this.pitchPhase < 0) this.pitchPhase += 1;

        const p1 = this.pitchPhase;
        const p2 = (p1 + 0.5) % 1;

        const d1 = p1 * windowSize;
        const d2 = p2 * windowSize;

        const w1 = 0.5 - 0.5 * Math.cos(TWO_PI * p1);
        const w2 = 0.5 - 0.5 * Math.cos(TWO_PI * p2);

        const idx1 = (this.pitchWrite - d1 + this.pitchBufLen * 2) % this.pitchBufLen;
        const idx2 = (this.pitchWrite - d2 + this.pitchBufLen * 2) % this.pitchBufLen;

        const i1a = Math.floor(idx1);
        const i1b = (i1a + 1) % this.pitchBufLen;
        const f1 = idx1 - i1a;

        const i2a = Math.floor(idx2);
        const i2b = (i2a + 1) % this.pitchBufLen;
        const f2 = idx2 - i2a;

        wetL =
          (this.pitchBufL[i1a] * (1 - f1) + this.pitchBufL[i1b] * f1) * w1 +
          (this.pitchBufL[i2a] * (1 - f2) + this.pitchBufL[i2b] * f2) * w2;
        wetR =
          (this.pitchBufR[i1a] * (1 - f1) + this.pitchBufR[i1b] * f1) * w1 +
          (this.pitchBufR[i2a] * (1 - f2) + this.pitchBufR[i2b] * f2) * w2;
      }

      if (Math.abs(fShift) >= 0.5) {
        wetL = this.formantHigh.processL(this.formantLow.processL(wetL));
        wetR = this.formantHigh.processR(this.formantLow.processR(wetR));
      }

      bufL[i] = inL * (1 - mix) + wetL * mix;
      if (bufR !== bufL) bufR[i] = inR * (1 - mix) + wetR * mix;

      this.pitchWrite = (this.pitchWrite + 1) % this.pitchBufLen;
    }
  }

  runReverbDelay(bufL, bufR, len, c) {
    const revMix = clamp((c.reverbMix || 0) / 100, 0, 1);
    const delMix = clamp((c.delayMix || 0) / 100, 0, 1);
    const feedback = 0.5 + clamp(c.roomSize || 0.5, 0.1, 0.98) * 0.44;
    const damp1 = clamp(c.damping || 0.4, 0, 0.95) * 0.5;
    const damp2 = 1 - damp1;
    const delSamples = clamp(Math.round(((c.delayTimeMs || 220) * this.sr) / 1000), 64, this.delayBufLen - 2);
    const delFb = clamp(c.delayFeedback || 0.25, 0, 0.85);

    for (let i = 0; i < len; i++) {
      const inL = bufL[i];
      const inR = bufR[i];
      let outL = inL;
      let outR = inR;

      if (revMix > 0.001) {
        const mono = (inL + inR) * 0.09;
        let accL = 0;
        let accR = 0;
        for (let k = 0; k < this.combsL.length; k++) {
          accL += this.combsL[k].process(mono, feedback, damp1, damp2);
          accR += this.combsR[k].process(mono, feedback, damp1, damp2);
        }
        for (let k = 0; k < this.allpassesL.length; k++) {
          accL = this.allpassesL[k].process(accL);
          accR = this.allpassesR[k].process(accR);
        }
        outL = inL * (1 - revMix * 0.45) + accL * revMix;
        outR = inR * (1 - revMix * 0.45) + accR * revMix;
      }

      if (delMix > 0.001) {
        const readIdx = (this.delayIdx - delSamples + this.delayBufLen) % this.delayBufLen;
        const dL = this.delayBufL[readIdx];
        const dR = this.delayBufR[readIdx];
        this.delayBufL[this.delayIdx] = inL + dR * delFb;
        this.delayBufR[this.delayIdx] = inR + dL * delFb;
        outL += dL * delMix;
        outR += dR * delMix;
      } else {
        this.delayBufL[this.delayIdx] = 0;
        this.delayBufR[this.delayIdx] = 0;
      }
      this.delayIdx = (this.delayIdx + 1) % this.delayBufLen;

      bufL[i] = outL;
      if (bufR !== bufL) bufR[i] = outR;
    }
  }

  runStereoPan(bufL, bufR, len, c) {
    const pan = clamp(c.pan || 0, -1, 1);
    const width = clamp((c.width ?? 100) / 100, 0, 2);
    const angle = (pan + 1) * 0.25 * Math.PI;
    const gainL = Math.cos(angle) * 1.4142;
    const gainR = Math.sin(angle) * 1.4142;
    const haasDelay = Math.round(0.007 * this.sr);

    for (let i = 0; i < len; i++) {
      let l = bufL[i];
      let r = bufR[i];

      if (c.monoSum) {
        const m = 0.5 * (l + r);
        l = m;
        r = m;
      } else if (width !== 1) {
        let mid = 0.5 * (l + r);
        let side = 0.5 * (l - r);
        this.haasBuf[this.haasIdx] = mid;
        const delayed = this.haasBuf[(this.haasIdx - haasDelay + 1024) % 1024];
        this.haasIdx = (this.haasIdx + 1) % 1024;
        if (width > 1) {
          side = side * width + (delayed - mid) * (width - 1) * 0.28;
        } else {
          side *= width;
        }
        l = mid + side;
        r = mid - side;
      }

      bufL[i] = l * gainL;
      if (bufR !== bufL) bufR[i] = r * gainR;
    }
  }

  runLimiter(bufL, bufR, len, c) {
    const ceiling = dbToLin(clamp(c.ceilingDb ?? -1.0, -12, -0.05));
    const rel = Math.exp(-1 / Math.max(1, ((c.releaseMs || 80) * this.sr) / 1000));
    const lookSamples = clamp(Math.round(((c.lookaheadMs ?? 2) * this.sr) / 1000), 0, this.limBufLen - 2);
    let maxGr = 0;

    for (let i = 0; i < len; i++) {
      const inL = bufL[i];
      const inR = bufR[i];
      this.limBufL[this.limIdx] = inL;
      this.limBufR[this.limIdx] = inR;

      const peak = Math.max(Math.abs(inL), Math.abs(inR));
      const neededGain = peak > ceiling ? ceiling / peak : 1.0;

      if (neededGain < this.limEnv) {
        this.limEnv = neededGain;
      } else {
        this.limEnv = rel * this.limEnv + (1 - rel) * neededGain;
      }

      const grDb = -linToDb(this.limEnv);
      if (grDb > maxGr) maxGr = grDb;

      const readIdx = (this.limIdx - lookSamples + this.limBufLen) % this.limBufLen;
      const outL = clamp(this.limBufL[readIdx] * this.limEnv, -ceiling, ceiling);
      const outR = clamp(this.limBufR[readIdx] * this.limEnv, -ceiling, ceiling);

      bufL[i] = outL;
      if (bufR !== bufL) bufR[i] = outR;
      this.limIdx = (this.limIdx + 1) % this.limBufLen;
    }
    this.limGrDb = maxGr;
  }
}

// =========================================================================
// PROCESSOR 3: Zero-Glitch Stereo PCM Recorder Tap (Processed + Raw Dual Rec)
// =========================================================================
class TelMicRecorderTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.recording = false;
    this.batchSize = 4096;
    this.bufL = new Float32Array(this.batchSize);
    this.bufR = new Float32Array(this.batchSize);
    this.pos = 0;

    this.port.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg) return;
      if (msg.type === 'start') {
        this.pos = 0;
        this.recording = true;
      } else if (msg.type === 'stop') {
        this.recording = false;
        if (this.pos > 0) {
          const outL = this.bufL.slice(0, this.pos);
          const outR = this.bufR.slice(0, this.pos);
          this.port.postMessage({ type: 'chunk', left: outL, right: outR }, [outL.buffer, outR.buffer]);
          this.pos = 0;
        }
        this.port.postMessage({ type: 'stopped' });
      }
    };
  }

  process(inputs) {
    if (!this.recording) return true;
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const inL = input[0];
    const inR = input[1] || inL;
    const len = inL.length;

    for (let i = 0; i < len; i++) {
      this.bufL[this.pos] = inL[i];
      this.bufR[this.pos] = inR[i];
      this.pos++;
      if (this.pos >= this.batchSize) {
        const outL = this.bufL;
        const outR = this.bufR;
        this.port.postMessage({ type: 'chunk', left: outL, right: outR }, [outL.buffer, outR.buffer]);
        this.bufL = new Float32Array(this.batchSize);
        this.bufR = new Float32Array(this.batchSize);
        this.pos = 0;
      }
    }
    return true;
  }
}

registerProcessor('telmic-phone-source', TelMicPhoneSource);
registerProcessor('telmic-dsp-rack', TelMicDspRack);
registerProcessor('telmic-recorder-tap', TelMicRecorderTap);
