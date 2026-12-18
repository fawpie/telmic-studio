import { AudioExportFormat } from '../types/audio';

export interface EditorTrack {
  id: string;
  name: string;
  volumeDb: number; // -36 to +12 dB
  pan: number; // -1 to +1
  muted: boolean;
  solo: boolean;
  viewMode: 'waveform' | 'spectrogram';
  accent: string;
}

export interface EditorClip {
  id: string;
  trackId: string;
  name: string;
  startSec: number; // Position on timeline
  offsetSec: number; // Trim start inside source buffer
  durationSec: number; // Visible active duration
  sampleRate: number;
  left: Float32Array;
  right: Float32Array;
  gainDb: number; // -24 to +24 dB
  fadeInSec: number;
  fadeOutSec: number;
  sourcePath?: string;
}

export interface EditorSnapshot {
  tracks: EditorTrack[];
  clips: EditorClip[];
}

export interface FormatMeta {
  id: AudioExportFormat;
  label: string;
  ext: string;
  lossless: boolean;
  supportsBitrate: boolean;
}

export const AUDIO_EXPORT_FORMATS: FormatMeta[] = [
  { id: 'wav24', label: 'WAV 24-bit (Stüdyo)', ext: 'wav', lossless: true, supportsBitrate: false },
  { id: 'wav16', label: 'WAV 16-bit (CD)', ext: 'wav', lossless: true, supportsBitrate: false },
  { id: 'wav32', label: 'WAV 32-bit Float', ext: 'wav', lossless: true, supportsBitrate: false },
  { id: 'flac', label: 'FLAC (Kayıpsız)', ext: 'flac', lossless: true, supportsBitrate: false },
  { id: 'mp3', label: 'MP3 (Evrensel)', ext: 'mp3', lossless: false, supportsBitrate: true },
  { id: 'm4a', label: 'M4A / AAC (YouTube)', ext: 'm4a', lossless: false, supportsBitrate: true },
  { id: 'ogg', label: 'OGG Vorbis', ext: 'ogg', lossless: false, supportsBitrate: true },
  { id: 'opus', label: 'OPUS (Yüksek Kalite)', ext: 'opus', lossless: false, supportsBitrate: true },
  { id: 'aiff', label: 'AIFF 24-bit (Apple)', ext: 'aiff', lossless: true, supportsBitrate: false },
  { id: 'wma', label: 'WMA (Windows)', ext: 'wma', lossless: false, supportsBitrate: true },
  { id: 'webm', label: 'WebM Audio (Opus)', ext: 'webm', lossless: false, supportsBitrate: true },
];

export const TRACK_ACCENTS = ['#4d8cf4', '#38b27b', '#c68a3e', '#9b7be8', '#d96b75'];

export function getFormatMeta(fmt: AudioExportFormat): FormatMeta {
  return AUDIO_EXPORT_FORMATS.find((f) => f.id === fmt) || AUDIO_EXPORT_FORMATS[0];
}

export function formatTimecode(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  const whole = Math.floor(rem);
  const ms = Math.floor((rem - whole) * 1000);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export function formatShortDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function getTimelineDuration(clips: EditorClip[]): number {
  let maxEnd = 0;
  for (const c of clips) {
    const end = c.startSec + c.durationSec;
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd;
}

/**
 * Mixes all audible tracks & clips (with gain, pan, trim, fade-in/out, and transparent limiter)
 * into clean Stereo Float32 PCM for live playback, FFmpeg export, or Video muxing.
 */
export function renderTimelineMixdown(
  tracks: EditorTrack[],
  clips: EditorClip[],
  sampleRate = 48000,
  rangeStartSec?: number,
  rangeEndSec?: number
): { left: Float32Array; right: Float32Array; sampleRate: number; durationSec: number } {
  const totalEnd = getTimelineDuration(clips);
  const start = Math.max(0, rangeStartSec ?? 0);
  const end = Math.max(start, rangeEndSec ?? totalEnd);
  const dur = end - start;
  const totalFrames = Math.max(1, Math.ceil(dur * sampleRate));

  const outL = new Float32Array(totalFrames);
  const outR = new Float32Array(totalFrames);

  if (clips.length === 0 || dur <= 0.001) {
    return { left: outL, right: outR, sampleRate, durationSec: 0 };
  }

  const anySolo = tracks.some((t) => t.solo);
  const trackMap = new Map(tracks.map((t) => [t.id, t]));

  for (const clip of clips) {
    const tr = trackMap.get(clip.trackId);
    if (!tr) continue;
    if (tr.muted || (anySolo && !tr.solo)) continue;

    const clipStart = clip.startSec;
    const clipEnd = clip.startSec + clip.durationSec;
    if (clipEnd <= start || clipStart >= end) continue;

    const trackGain = tr.volumeDb <= -35.5 ? 0 : Math.pow(10, tr.volumeDb / 20);
    const clipGain = Math.pow(10, (clip.gainDb || 0) / 20);
    const totalGain = trackGain * clipGain;
    if (totalGain <= 1e-6) continue;

    // Constant-power pan
    const angle = ((tr.pan || 0) + 1) * 0.25 * Math.PI;
    const gL = totalGain * Math.cos(angle) * 1.41421356;
    const gR = totalGain * Math.sin(angle) * 1.41421356;

    const segStart = Math.max(start, clipStart);
    const segEnd = Math.min(end, clipEnd);
    const dstStartIdx = Math.floor((segStart - start) * sampleRate);
    const dstEndIdx = Math.min(totalFrames, Math.ceil((segEnd - start) * sampleRate));
    const srRatio = clip.sampleRate / sampleRate;
    const fadeIn = Math.max(0, clip.fadeInSec || 0);
    const fadeOut = Math.max(0, clip.fadeOutSec || 0);
    const clipLen = clip.durationSec;
    const maxSrc = Math.min(clip.left.length, clip.right.length) - 1;
    if (maxSrc < 0) continue;

    for (let i = dstStartIdx; i < dstEndIdx; i++) {
      const tTimeline = start + i / sampleRate;
      const tInClip = tTimeline - clipStart;
      if (tInClip < 0 || tInClip > clipLen) continue;

      let env = 1.0;
      if (fadeIn > 0.0005 && tInClip < fadeIn) {
        env *= 0.5 - 0.5 * Math.cos((Math.PI * tInClip) / fadeIn);
      }
      if (fadeOut > 0.0005 && clipLen - tInClip < fadeOut) {
        env *= 0.5 - 0.5 * Math.cos((Math.PI * Math.max(0, clipLen - tInClip)) / fadeOut);
      }

      const srcPos = (clip.offsetSec + tInClip) * clip.sampleRate;
      const idx0 = Math.floor(srcPos);
      if (idx0 < 0 || idx0 > maxSrc) continue;
      let sL: number;
      let sR: number;
      if (Math.abs(srRatio - 1) < 1e-5 || idx0 >= maxSrc) {
        sL = clip.left[idx0];
        sR = clip.right[idx0];
      } else {
        const frac = srcPos - idx0;
        sL = clip.left[idx0] * (1 - frac) + clip.left[idx0 + 1] * frac;
        sR = clip.right[idx0] * (1 - frac) + clip.right[idx0 + 1] * frac;
      }

      outL[i] += sL * gL * env;
      outR[i] += sR * gR * env;
    }
  }

  // Smooth anti-clip master limiter guard
  for (let i = 0; i < totalFrames; i++) {
    let l = outL[i];
    let r = outR[i];
    if (l > 0.92) l = 0.92 + 0.07 * Math.tanh((l - 0.92) / 0.07);
    else if (l < -0.92) l = -0.92 + 0.07 * Math.tanh((l + 0.92) / 0.07);
    if (r > 0.92) r = 0.92 + 0.07 * Math.tanh((r - 0.92) / 0.07);
    else if (r < -0.92) r = -0.92 + 0.07 * Math.tanh((r + 0.92) / 0.07);
    outL[i] = l;
    outR[i] = r;
  }

  return { left: outL, right: outR, sampleRate, durationSec: totalFrames / sampleRate };
}
