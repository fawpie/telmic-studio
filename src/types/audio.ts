export type Language = 'tr' | 'en';
export type ViewMode = 'easy' | 'pro';
export type ActiveTab = 'studio' | 'phone' | 'editor' | 'settings';

export type EqFilterType =
  | 'peaking'
  | 'lowshelf'
  | 'highshelf'
  | 'highpass'
  | 'lowpass'
  | 'notch'
  | 'bandpass';

export interface ParametricBand {
  id: string;
  enabled: boolean;
  type: EqFilterType;
  frequency: number; // 20 - 20000 Hz
  gain: number; // -24 to +24 dB
  q: number; // 0.1 to 18
}

export type DspModuleId =
  | 'aiNoise'
  | 'noiseGate'
  | 'parametricEq'
  | 'graphicEq'
  | 'deEsser'
  | 'compressor'
  | 'agc'
  | 'pitchFormant'
  | 'reverbDelay'
  | 'stereoPan'
  | 'limiter';

export type AiNoiseEngine = 'deepfilternet' | 'rnnoise';

export interface AiNoiseConfig {
  enabled: boolean;
  engine: AiNoiseEngine; // 'deepfilternet' (48kHz studio neural) or 'rnnoise' (ultra-low latency)
  strength: number; // 0 to 100 %
  voicePreserve: number; // 0 to 100 % (DF3 post-filter naturalness / RNNoise air preserve)
  vadSensitivity: number; // 0 to 100 % (used by RNNoise VAD gate)
  highPassHz: number; // 20 to 200 Hz rumble filter
  deClickStrength: number; // 0 to 100 % (Lookahead Band-Split De-Click — works even while speaking!)
  deClickSensitivity: number; // 0 to 100 %
}

export interface NoiseGateConfig {
  enabled: boolean;
  thresholdDb: number; // -80 to -10 dB
  attackMs: number; // 0.5 to 50 ms
  holdMs: number; // 10 to 500 ms
  releaseMs: number; // 20 to 1000 ms
  rangeDb: number; // -80 to 0 dB (attenuation floor)
  hysteresisDb: number; // 0 to 12 dB
}

export interface ParametricEqConfig {
  enabled: boolean;
  preGainDb: number; // -12 to +12 dB
  bands: ParametricBand[];
}

export interface GraphicEqConfig {
  enabled: boolean;
  gains: number[]; // 31 ISO bands (-18 to +18 dB)
}

export interface DeEsserConfig {
  enabled: boolean;
  frequencyHz: number; // 3500 to 10500 Hz
  bandwidthQ: number; // 0.7 to 5.0
  thresholdDb: number; // -50 to 0 dB
  maxReductionDb: number; // 0 to 24 dB
  listenSibilance: boolean;
}

export interface CompressorConfig {
  enabled: boolean;
  thresholdDb: number; // -50 to 0 dB
  ratio: number; // 1 to 20
  kneeDb: number; // 0 to 24 dB
  attackMs: number; // 0.5 to 100 ms
  releaseMs: number; // 10 to 1000 ms
  makeupGainDb: number; // -6 to +24 dB
}

export interface AgcConfig {
  enabled: boolean;
  targetLufs: number; // -24 to -8 LUFS
  maxBoostDb: number; // 0 to 24 dB
  speed: number; // 0.1 to 1.0
}

export interface PitchFormantConfig {
  enabled: boolean;
  pitchSemitones: number; // -12 to +12
  formantShift: number; // -100 to +100 (warmth/throat tilt)
  mix: number; // 0 to 100 %
}

export interface ReverbDelayConfig {
  enabled: boolean;
  reverbMix: number; // 0 to 100 %
  roomSize: number; // 0.1 to 0.98
  damping: number; // 0.0 to 1.0
  delayMix: number; // 0 to 100 %
  delayTimeMs: number; // 20 to 800 ms
  delayFeedback: number; // 0 to 0.85
}

export interface StereoPanConfig {
  enabled: boolean;
  pan: number; // -1 to +1
  width: number; // 0 to 200 % (100 = normal, >100 widens mono via subtle Haas/decorrelation)
  monoSum: boolean;
}

export interface LimiterConfig {
  enabled: boolean;
  ceilingDb: number; // -12 to -0.1 dBTP
  releaseMs: number; // 10 to 500 ms
  lookaheadMs: number; // 0 to 5 ms
}

export interface DspChainConfig {
  masterBypass: boolean;
  order: DspModuleId[];
  aiNoise: AiNoiseConfig;
  noiseGate: NoiseGateConfig;
  parametricEq: ParametricEqConfig;
  graphicEq: GraphicEqConfig;
  deEsser: DeEsserConfig;
  compressor: CompressorConfig;
  agc: AgcConfig;
  pitchFormant: PitchFormantConfig;
  reverbDelay: ReverbDelayConfig;
  stereoPan: StereoPanConfig;
  limiter: LimiterConfig;
}

export type MixerChannelId = 'phone' | 'pcMic' | 'system' | 'soundboard';

export interface MixerChannelState {
  id: MixerChannelId;
  gainDb: number; // -48 to +18 dB
  pan: number; // -1 to +1
  muted: boolean;
  solo: boolean;
  dspEnabled: boolean;
  routeB1: boolean; // Virtual Mic (Discord/OBS/Games)
  routeA1: boolean; // Headphone Monitor
  routeRec: boolean; // Internal Recorder Bus
  deviceId?: string; // For pcMic
  active: boolean;
}

export interface BusState {
  id: 'B1' | 'A1' | 'REC';
  gainDb: number;
  muted: boolean;
  deviceId: string;
}

export interface AudioTelemetry {
  inputPeakDb: number;
  inputRmsDb: number;
  outputPeakDb: number;
  outputRmsDb: number;
  momentaryLufs: number;
  gateOpen: boolean;
  compGrDb: number;
  deEsserGrDb: number;
  limiterGrDb: number;
  agcGainDb: number;
  rnnoiseActive: boolean;
  rnnoiseVad: number;
  aiEngineActive: 'deepfilternet' | 'rnnoise' | 'none';
  dfReady: boolean;
  clickSuppressedDb: number;
  clicksBlockedCount: number;
  jitterMs: number;
  underruns: number;
  overruns: number;
  channelPeaks: Record<MixerChannelId, number>;
  busPeaks: {
    B1: number;
    A1: number;
    REC: number;
  };
}

export interface DspPreset {
  id: string;
  nameTr: string;
  nameEn: string;
  descriptionTr: string;
  descriptionEn: string;
  builtIn?: boolean;
  config: DspChainConfig;
}

export interface AdbDevice {
  serial: string;
  state: string;
  model?: string;
  reverseReady: boolean;
}

export interface PhoneConnectionStatus {
  connected: boolean;
  transport: 'none' | 'usb-adb' | 'wifi-ws' | 'tcp-native';
  clientName: string;
  clientIp: string;
  sampleRate: number;
  channels: 1 | 2;
  audioSourceLabel?: string;
  latencyMs: number;
  packetsPerSec: number;
  phoneMuted: boolean;
  usbPort: number;
  wifiPort: number;
  tcpPort: number;
  lanIps: string[];
  usbUrl: string;
  wifiUrl: string;
  apkDownloadUrl: string;
  apkAvailable: boolean;
  qrDataUrl: string;
  adbAvailable: boolean;
  adbBundled: boolean;
  adbError?: string;
  adbDevices: AdbDevice[];
}

export interface AudioDeviceInfo {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
  isVbCable: boolean;
}

export const GRAPHIC_EQ_FREQS = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160,
  200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
  2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000,
] as const;

export type AudioExportFormat =
  | 'wav24'
  | 'wav16'
  | 'wav32'
  | 'mp3'
  | 'flac'
  | 'm4a'
  | 'ogg'
  | 'opus'
  | 'aiff'
  | 'wma'
  | 'webm';

export interface MediaProbeResult {
  ok: boolean;
  filePath: string;
  fileName: string;
  sizeBytes: number;
  durationSec: number;
  sampleRate: number;
  channels: number;
  audioCodec: string;
  videoCodec: string;
  hasVideo: boolean;
  hasAudio: boolean;
  bitrateKbps: number;
  error?: string;
}

export interface RecordedTake {
  id: string;
  name: string;
  kind: 'processed' | 'raw';
  sampleRate: number;
  left: Float32Array;
  right: Float32Array;
  durationSec: number;
  savedPath?: string;
  format: AudioExportFormat;
}
