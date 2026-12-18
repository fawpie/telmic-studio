import { DspChainConfig, DspModuleId, DspPreset, ParametricBand } from '../types/audio';

export const DEFAULT_DSP_ORDER: DspModuleId[] = [
  'aiNoise',
  'noiseGate',
  'parametricEq',
  'graphicEq',
  'deEsser',
  'compressor',
  'agc',
  'pitchFormant',
  'reverbDelay',
  'stereoPan',
  'limiter',
];

export function createDefaultBands(): ParametricBand[] {
  return [
    { id: 'b1', enabled: true, type: 'highpass', frequency: 75, gain: 0, q: 0.71 },
    { id: 'b2', enabled: true, type: 'lowshelf', frequency: 135, gain: 1.5, q: 0.7 },
    { id: 'b3', enabled: true, type: 'peaking', frequency: 310, gain: -1.6, q: 1.5 },
    { id: 'b4', enabled: false, type: 'peaking', frequency: 650, gain: 0, q: 1.2 },
    { id: 'b5', enabled: false, type: 'peaking', frequency: 1400, gain: 0, q: 1.0 },
    { id: 'b6', enabled: true, type: 'peaking', frequency: 3200, gain: 1.4, q: 1.1 },
    { id: 'b7', enabled: false, type: 'peaking', frequency: 5400, gain: 0, q: 1.4 },
    { id: 'b8', enabled: false, type: 'peaking', frequency: 7800, gain: 0, q: 1.8 },
    { id: 'b9', enabled: true, type: 'highshelf', frequency: 11000, gain: 1.2, q: 0.7 },
    { id: 'b10', enabled: false, type: 'lowpass', frequency: 18500, gain: 0, q: 0.71 },
  ];
}

export function createDefaultDspConfig(): DspChainConfig {
  // Default: YouTube / Podcast Realistic Face-to-Face Voice powered by DeepFilterNet3 48kHz AI + Band-Split De-Click
  return {
    masterBypass: false,
    order: [...DEFAULT_DSP_ORDER],
    aiNoise: {
      enabled: true,
      engine: 'deepfilternet',
      strength: 98, // DeepFilterNet3 full 100dB attenuation limit — obliterates PC fan + mid-speech mouse clicks naturally!
      voicePreserve: 72, // Official DF3 sweet-spot post-filter (beta=0.017): dead-silent pauses + realistic warm voice!
      vadSensitivity: 45,
      highPassHz: 75,
      deClickStrength: 0, // DF3 natively erases mouse clicks by -67dB without touching consonants; raise only for loud mechanical switches
      deClickSensitivity: 55,
    },
    noiseGate: {
      enabled: true,
      thresholdDb: -56, // Ultra-gentle floor (DF3 already wipes fan to -76 dB so breaths & endings never chop!)
      attackMs: 3.0,
      holdMs: 160,
      releaseMs: 260,
      rangeDb: -24,
      hysteresisDb: 4,
    },
    parametricEq: {
      enabled: true,
      preGainDb: 0,
      bands: createDefaultBands(),
    },
    graphicEq: {
      enabled: false,
      gains: new Array(31).fill(0),
    },
    deEsser: {
      enabled: true,
      frequencyHz: 7000,
      bandwidthQ: 2.0,
      thresholdDb: -22,
      maxReductionDb: 5.0,
      listenSibilance: false,
    },
    compressor: {
      enabled: true,
      thresholdDb: -20,
      ratio: 2.5, // Transparent broadcast glue — keeps vocal life & dynamics natural!
      kneeDb: 10,
      attackMs: 14,
      releaseMs: 150,
      makeupGainDb: 3.5,
    },
    agc: {
      enabled: false,
      targetLufs: -16,
      maxBoostDb: 8,
      speed: 0.3,
    },
    pitchFormant: {
      enabled: false,
      pitchSemitones: 0,
      formantShift: 0,
      mix: 100,
    },
    reverbDelay: {
      enabled: false,
      reverbMix: 16,
      roomSize: 0.5,
      damping: 0.45,
      delayMix: 0,
      delayTimeMs: 220,
      delayFeedback: 0.25,
    },
    stereoPan: {
      enabled: true,
      pan: 0,
      width: 100, // Strictly 100% neutral (zero comb-filtering!)
      monoSum: false,
    },
    limiter: {
      enabled: true,
      ceilingDb: -1.0,
      releaseMs: 90,
      lookaheadMs: 2,
    },
  };
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

export const BUILTIN_PRESETS: DspPreset[] = [
  {
    id: 'youtube-natural',
    nameTr: 'YouTube / Podcast Doğal (Yüz Yüze)',
    nameEn: 'YouTube / Podcast Natural (Face-to-Face)',
    descriptionTr: 'DeepFilterNet3 48kHz AI ile fan ve fare tıkırtısını silerken gerçek, sıcak, yüz yüze konuşma sesi sunar.',
    descriptionEn: 'Natural, realistic spoken-word tone using DeepFilterNet3 48kHz AI + speech-safe click removal.',
    builtIn: true,
    config: createDefaultDspConfig(),
  },
  {
    id: 'crystal-pure',
    nameTr: 'Kristal Saf Ses (Minimal Müdahale)',
    nameEn: 'Crystal Pure Voice (Minimal Processing)',
    descriptionTr: 'Yalnızca DeepFilterNet3 gürültü temizliği, dip uğultu kesici ve patlama önleyici; EQ/Kompresör olmadan saf ses.',
    descriptionEn: 'Purest natural microphone tone with only DeepFilterNet3 noise cleanup, rumble filter, and safety limiter.',
    builtIn: true,
    config: (() => {
      const c = createDefaultDspConfig();
      c.aiNoise = { enabled: true, engine: 'deepfilternet', strength: 96, voicePreserve: 80, vadSensitivity: 35, highPassHz: 70, deClickStrength: 0, deClickSensitivity: 50 };
      c.noiseGate = { enabled: false, thresholdDb: -56, attackMs: 4, holdMs: 180, releaseMs: 280, rangeDb: -20, hysteresisDb: 4 };
      c.parametricEq.enabled = false;
      c.deEsser.enabled = false;
      c.compressor = { enabled: false, thresholdDb: -18, ratio: 2.0, kneeDb: 10, attackMs: 15, releaseMs: 160, makeupGainDb: 0 };
      c.limiter = { enabled: true, ceilingDb: -1.0, releaseMs: 90, lookaheadMs: 2 };
      return c;
    })(),
  },
  {
    id: 'podcast-warm',
    nameTr: 'Podcast / Stüdyo Sıcak (SM7B Tarzı)',
    nameEn: 'Podcast Studio Warm (SM7B Style)',
    descriptionTr: 'Dolgun bas sıcaklığı, temiz orta frekanslar, yumuşak S harfleri ve yayın seviyesi dengesi.',
    descriptionEn: 'Rich low warmth, clean mids, gentle de-essing, and smooth broadcast dynamics.',
    builtIn: true,
    config: (() => {
      const c = createDefaultDspConfig();
      c.aiNoise = { enabled: true, engine: 'deepfilternet', strength: 98, voicePreserve: 70, vadSensitivity: 45, highPassHz: 75, deClickStrength: 0, deClickSensitivity: 55 };
      c.noiseGate = { enabled: true, thresholdDb: -52, attackMs: 3, holdMs: 150, releaseMs: 240, rangeDb: -28, hysteresisDb: 5 };
      c.parametricEq.bands = [
        { id: 'b1', enabled: true, type: 'highpass', frequency: 78, gain: 0, q: 0.71 },
        { id: 'b2', enabled: true, type: 'lowshelf', frequency: 125, gain: 2.8, q: 0.7 },
        { id: 'b3', enabled: true, type: 'peaking', frequency: 280, gain: -2.4, q: 1.6 },
        { id: 'b4', enabled: true, type: 'peaking', frequency: 650, gain: -0.8, q: 1.3 },
        { id: 'b5', enabled: false, type: 'peaking', frequency: 1600, gain: 0, q: 1.1 },
        { id: 'b6', enabled: true, type: 'peaking', frequency: 3300, gain: 1.8, q: 1.1 },
        { id: 'b7', enabled: true, type: 'peaking', frequency: 5800, gain: 0.8, q: 1.5 },
        { id: 'b8', enabled: false, type: 'peaking', frequency: 8200, gain: 0, q: 2.0 },
        { id: 'b9', enabled: true, type: 'highshelf', frequency: 11500, gain: 1.6, q: 0.7 },
        { id: 'b10', enabled: false, type: 'lowpass', frequency: 18500, gain: 0, q: 0.71 },
      ];
      c.deEsser = { enabled: true, frequencyHz: 6800, bandwidthQ: 2.1, thresholdDb: -24, maxReductionDb: 6.5, listenSibilance: false };
      c.compressor = { enabled: true, thresholdDb: -21, ratio: 3.2, kneeDb: 8, attackMs: 11, releaseMs: 135, makeupGainDb: 4.5 };
      c.limiter = { enabled: true, ceilingDb: -1.0, releaseMs: 80, lookaheadMs: 2 };
      return c;
    })(),
  },
  {
    id: 'gaming-discord',
    nameTr: 'Oyun & Discord (Klavye + Fan Kesici)',
    nameEn: 'Gaming & Discord (Keyboard + Fan Killer)',
    descriptionTr: 'Konuşurken bile mekanik klavye, fare tıklaması ve yüksek PC fanını tam güçte keser.',
    descriptionEn: 'Eliminates mechanical keyboard, mouse clicks, and loud PC fans even mid-sentence.',
    builtIn: true,
    config: (() => {
      const c = createDefaultDspConfig();
      c.aiNoise = { enabled: true, engine: 'deepfilternet', strength: 100, voicePreserve: 55, vadSensitivity: 60, highPassHz: 90, deClickStrength: 60, deClickSensitivity: 60 };
      c.noiseGate = { enabled: true, thresholdDb: -46, attackMs: 2.5, holdMs: 140, releaseMs: 180, rangeDb: -48, hysteresisDb: 5 };
      c.parametricEq.bands = [
        { id: 'b1', enabled: true, type: 'highpass', frequency: 90, gain: 0, q: 0.8 },
        { id: 'b2', enabled: true, type: 'lowshelf', frequency: 150, gain: 1.5, q: 0.7 },
        { id: 'b3', enabled: true, type: 'peaking', frequency: 320, gain: -2.6, q: 1.5 },
        { id: 'b4', enabled: false, type: 'peaking', frequency: 800, gain: 0, q: 1.2 },
        { id: 'b5', enabled: true, type: 'peaking', frequency: 2600, gain: 2.2, q: 1.1 },
        { id: 'b6', enabled: true, type: 'peaking', frequency: 4800, gain: 1.2, q: 1.4 },
        { id: 'b7', enabled: false, type: 'peaking', frequency: 7000, gain: 0, q: 1.8 },
        { id: 'b8', enabled: true, type: 'highshelf', frequency: 11000, gain: 0.8, q: 0.7 },
        { id: 'b9', enabled: false, type: 'lowpass', frequency: 16000, gain: 0, q: 0.71 },
        { id: 'b10', enabled: false, type: 'notch', frequency: 1000, gain: 0, q: 4.0 },
      ];
      c.compressor = { enabled: true, thresholdDb: -22, ratio: 3.6, kneeDb: 7, attackMs: 8, releaseMs: 115, makeupGainDb: 4.5 };
      c.limiter = { enabled: true, ceilingDb: -1.5, releaseMs: 65, lookaheadMs: 2 };
      return c;
    })(),
  },
  {
    id: 'radio-deep',
    nameTr: 'Radyo DJ / Tok Bas Ses',
    nameEn: 'Radio DJ / Deep Broadcast',
    descriptionTr: 'Tok baslar, güçlü yayın kompresyonu ve parlak spiker tınısı.',
    descriptionEn: 'Deep broadcast lows, punchy compression, and airy announcer highs.',
    builtIn: true,
    config: (() => {
      const c = createDefaultDspConfig();
      c.aiNoise = { enabled: true, engine: 'deepfilternet', strength: 98, voicePreserve: 72, vadSensitivity: 45, highPassHz: 60, deClickStrength: 0, deClickSensitivity: 55 };
      c.parametricEq.bands = [
        { id: 'b1', enabled: true, type: 'highpass', frequency: 58, gain: 0, q: 0.71 },
        { id: 'b2', enabled: true, type: 'lowshelf', frequency: 115, gain: 4.5, q: 0.75 },
        { id: 'b3', enabled: true, type: 'peaking', frequency: 260, gain: -3.5, q: 1.8 },
        { id: 'b4', enabled: true, type: 'peaking', frequency: 550, gain: -1.2, q: 1.4 },
        { id: 'b5', enabled: true, type: 'peaking', frequency: 1800, gain: 1.0, q: 1.0 },
        { id: 'b6', enabled: true, type: 'peaking', frequency: 3800, gain: 2.8, q: 1.3 },
        { id: 'b7', enabled: true, type: 'peaking', frequency: 6500, gain: 0.8, q: 1.6 },
        { id: 'b8', enabled: true, type: 'highshelf', frequency: 10500, gain: 2.5, q: 0.7 },
        { id: 'b9', enabled: false, type: 'peaking', frequency: 900, gain: 0, q: 1.2 },
        { id: 'b10', enabled: false, type: 'lowpass', frequency: 18000, gain: 0, q: 0.71 },
      ];
      c.deEsser = { enabled: true, frequencyHz: 6500, bandwidthQ: 2.0, thresholdDb: -25, maxReductionDb: 9, listenSibilance: false };
      c.compressor = { enabled: true, thresholdDb: -23, ratio: 4.5, kneeDb: 6, attackMs: 5, releaseMs: 110, makeupGainDb: 6.0 };
      c.stereoPan = { enabled: true, pan: 0, width: 100, monoSum: false };
      c.limiter = { enabled: true, ceilingDb: -0.8, releaseMs: 65, lookaheadMs: 2 };
      return c;
    })(),
  },
  {
    id: 'studio-vocal-fx',
    nameTr: 'Stüdyo Vokal + Hafif Oda',
    nameEn: 'Studio Vocal + Subtle Room',
    descriptionTr: 'Şarkı veya atmosferik seslendirme için hafif stüdyo odası.',
    descriptionEn: 'Subtle room ambience tailored for singing and voiceover.',
    builtIn: true,
    config: (() => {
      const c = clone(createDefaultDspConfig());
      c.aiNoise = { enabled: true, engine: 'deepfilternet', strength: 75, voicePreserve: 92, vadSensitivity: 30, highPassHz: 65, deClickStrength: 35, deClickSensitivity: 45 };
      c.noiseGate = { enabled: true, thresholdDb: -56, attackMs: 5, holdMs: 160, releaseMs: 280, rangeDb: -22, hysteresisDb: 4 };
      c.reverbDelay = {
        enabled: true,
        reverbMix: 20,
        roomSize: 0.62,
        damping: 0.42,
        delayMix: 6,
        delayTimeMs: 250,
        delayFeedback: 0.2,
      };
      c.compressor = { enabled: true, thresholdDb: -19, ratio: 3.0, kneeDb: 8, attackMs: 12, releaseMs: 145, makeupGainDb: 3.5 };
      return c;
    })(),
  },
  {
    id: 'raw-bypass',
    nameTr: 'Ham (Tüm Efektler Kapalı)',
    nameEn: 'Raw (All DSP Off)',
    descriptionTr: 'Telefon mikrofonunun işlenmemiş ham sesini duymak ve kıyaslamak için.',
    descriptionEn: 'Unprocessed raw phone microphone signal for comparison and soundcheck.',
    builtIn: true,
    config: (() => {
      const c = createDefaultDspConfig();
      c.masterBypass = true;
      return c;
    })(),
  },
];
