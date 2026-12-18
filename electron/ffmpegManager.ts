import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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

export interface EncodeAudioOptions {
  pcmInterleaved: Uint8Array; // Float32LE stereo/mono interleaved bytes
  inputSampleRate: number;
  inputChannels: 1 | 2;
  outputPath: string;
  format: AudioExportFormat;
  sampleRate?: number;
  channels?: 1 | 2;
  bitrateKbps?: number;
  normalizeLufs?: number | null; // e.g. -14 or -16
}

export interface ConvertFileOptions {
  inputPath: string;
  outputPath: string;
  format: AudioExportFormat;
  sampleRate?: number;
  channels?: 1 | 2;
  bitrateKbps?: number;
  normalizeLufs?: number | null;
  trimStartSec?: number;
  trimEndSec?: number;
}

export interface ExtractVideoAudioOptions {
  videoPath: string;
  outputPath: string;
  format: AudioExportFormat;
  sampleRate?: number;
  channels?: 1 | 2;
  bitrateKbps?: number;
  normalizeLufs?: number | null;
}

export interface MuxAudioToVideoOptions {
  videoPath: string;
  audioPath?: string; // Either existing audio file on disk...
  pcmInterleaved?: Uint8Array; // ...or direct Float32LE PCM mixdown from Editor!
  pcmSampleRate?: number;
  pcmChannels?: 1 | 2;
  outputPath: string;
  mode: 'replace' | 'mix';
  videoVolume: number; // 0.0 to 2.0 (used in 'mix' mode)
  audioVolume: number; // 0.0 to 2.0
  offsetSec: number; // delay added audio by N seconds
  matchVideoDuration: boolean;
}

export interface FfmpegFxOptions {
  pcmInterleaved: Uint8Array; // Float32LE stereo interleaved
  sampleRate: number;
  channels: 1 | 2;
  effect:
    | 'pitchTempo'
    | 'loudnorm'
    | 'vocalRemove'
    | 'vocalIsolate'
    | 'radioFx'
    | 'telephoneFx'
    | 'studioEcho'
    | 'bassWarmth';
  pitchSemitones?: number;
  tempoRatio?: number;
  targetLufs?: number;
}

export function resolveFfmpegPath(): string {
  const resPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const candidates = [
    ...(resPath ? [path.join(resPath, 'ffmpeg', 'ffmpeg.exe')] : []),
    path.join(__dirname, '../resources/ffmpeg/ffmpeg.exe'),
    path.resolve('resources/ffmpeg/ffmpeg.exe'),
    path.join(__dirname, '../node_modules/ffmpeg-static/ffmpeg.exe'),
    path.resolve('node_modules/ffmpeg-static/ffmpeg.exe'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return 'ffmpeg';
}

function runFfmpeg(
  args: string[],
  stdinBuf?: Buffer
): Promise<{ code: number; stdout: Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    const bin = resolveFfmpegPath();
    const proc = spawn(bin, args, { windowsHide: true });
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];

    proc.stdout.on('data', (d: Buffer) => outChunks.push(d));
    proc.stderr.on('data', (d: Buffer) => errChunks.push(d));
    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      resolve({
        code: code ?? 1,
        stdout: Buffer.concat(outChunks),
        stderr: Buffer.concat(errChunks).toString('utf8'),
      });
    });

    if (stdinBuf && proc.stdin) {
      proc.stdin.on('error', () => { /* ignore EPIPE if ffmpeg exits early */ });
      proc.stdin.end(stdinBuf);
    }
  });
}

export function formatToExtension(fmt: AudioExportFormat): string {
  switch (fmt) {
    case 'wav16':
    case 'wav24':
    case 'wav32':
      return 'wav';
    case 'mp3':
      return 'mp3';
    case 'flac':
      return 'flac';
    case 'm4a':
      return 'm4a';
    case 'ogg':
      return 'ogg';
    case 'opus':
      return 'opus';
    case 'aiff':
      return 'aiff';
    case 'wma':
      return 'wma';
    case 'webm':
      return 'webm';
    default:
      return 'wav';
  }
}

function buildCodecArgs(format: AudioExportFormat, bitrateKbps = 256): string[] {
  const br = `${Math.max(64, Math.min(512, Math.round(bitrateKbps)))}k`;
  switch (format) {
    case 'wav16':
      return ['-c:a', 'pcm_s16le', '-f', 'wav'];
    case 'wav24':
      return ['-c:a', 'pcm_s24le', '-f', 'wav'];
    case 'wav32':
      return ['-c:a', 'pcm_f32le', '-f', 'wav'];
    case 'mp3':
      return ['-c:a', 'libmp3lame', '-b:a', br, '-f', 'mp3'];
    case 'flac':
      return ['-c:a', 'flac', '-compression_level', '6', '-f', 'flac'];
    case 'm4a':
      return ['-c:a', 'aac', '-b:a', br, '-movflags', '+faststart', '-f', 'ipod'];
    case 'ogg':
      return ['-c:a', 'libvorbis', '-b:a', br, '-f', 'ogg'];
    case 'opus':
      return ['-c:a', 'libopus', '-b:a', br, '-vbr', 'on', '-f', 'opus'];
    case 'aiff':
      return ['-c:a', 'pcm_s24be', '-f', 'aiff'];
    case 'wma':
      return ['-c:a', 'wmav2', '-b:a', br, '-f', 'asf'];
    case 'webm':
      return ['-c:a', 'libopus', '-b:a', br, '-f', 'webm'];
    default:
      return ['-c:a', 'pcm_s24le', '-f', 'wav'];
  }
}

export async function probeMediaFile(filePath: string): Promise<MediaProbeResult> {
  const fileName = path.basename(filePath);
  let sizeBytes = 0;
  try {
    sizeBytes = fs.statSync(filePath).size;
  } catch (err) {
    return {
      ok: false,
      filePath,
      fileName,
      sizeBytes: 0,
      durationSec: 0,
      sampleRate: 48000,
      channels: 2,
      audioCodec: '',
      videoCodec: '',
      hasVideo: false,
      hasAudio: false,
      bitrateKbps: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  try {
    const res = await runFfmpeg(['-hide_banner', '-i', filePath]);
    const info = res.stderr;

    let durationSec = 0;
    const durMatch = info.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (durMatch) {
      durationSec =
        Number(durMatch[1]) * 3600 +
        Number(durMatch[2]) * 60 +
        Number(durMatch[3]);
    }

    let bitrateKbps = 0;
    const brMatch = info.match(/bitrate:\s*(\d+)\s*kb\/s/);
    if (brMatch) bitrateKbps = Number(brMatch[1]);

    const audioLine = info.match(/Stream\s+#\d+:\d+[^\n]*Audio:\s*([^\n]+)/);
    const videoLine = info.match(/Stream\s+#\d+:\d+[^\n]*Video:\s*([^\n]+)/);

    let audioCodec = '';
    let sampleRate = 48000;
    let channels = 2;
    if (audioLine) {
      const aStr = audioLine[1];
      audioCodec = aStr.split(',')[0].trim().split(' ')[0];
      const srMatch = aStr.match(/(\d+)\s*Hz/);
      if (srMatch) sampleRate = Number(srMatch[1]);
      if (/\bmono\b/i.test(aStr)) channels = 1;
      else channels = 2;
    }

    let videoCodec = '';
    if (videoLine) {
      videoCodec = videoLine[1].split(',')[0].trim().split(' ')[0];
    }

    return {
      ok: Boolean(audioLine || videoLine),
      filePath,
      fileName,
      sizeBytes,
      durationSec,
      sampleRate,
      channels,
      audioCodec,
      videoCodec,
      hasVideo: Boolean(videoLine),
      hasAudio: Boolean(audioLine),
      bitrateKbps,
      error: !audioLine && !videoLine ? 'Desteklenen ses/video akışı bulunamadı.' : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      filePath,
      fileName,
      sizeBytes,
      durationSec: 0,
      sampleRate: 48000,
      channels: 2,
      audioCodec: '',
      videoCodec: '',
      hasVideo: false,
      hasAudio: false,
      bitrateKbps: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function decodeMediaToFloat32Pcm(
  filePath: string,
  targetSampleRate = 48000
): Promise<{
  ok: boolean;
  pcmBytes?: Uint8Array;
  sampleRate: number;
  channels: 2;
  durationSec: number;
  fileName: string;
  error?: string;
}> {
  const fileName = path.basename(filePath);
  try {
    const res = await runFfmpeg([
      '-hide_banner',
      '-v', 'error',
      '-i', filePath,
      '-vn',
      '-ac', '2',
      '-ar', String(targetSampleRate),
      '-f', 'f32le',
      '-acodec', 'pcm_f32le',
      'pipe:1',
    ]);

    if (res.code !== 0 || res.stdout.byteLength === 0) {
      return {
        ok: false,
        sampleRate: targetSampleRate,
        channels: 2,
        durationSec: 0,
        fileName,
        error: res.stderr.trim() || 'FFmpeg ses akışını çözemedi.',
      };
    }

    const totalFrames = Math.floor(res.stdout.byteLength / 8); // 2ch * 4B float32
    return {
      ok: true,
      pcmBytes: new Uint8Array(res.stdout.buffer, res.stdout.byteOffset, totalFrames * 8),
      sampleRate: targetSampleRate,
      channels: 2,
      durationSec: totalFrames / targetSampleRate,
      fileName,
    };
  } catch (err) {
    return {
      ok: false,
      sampleRate: targetSampleRate,
      channels: 2,
      durationSec: 0,
      fileName,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function encodeFloat32PcmToFile(
  opts: EncodeAudioOptions
): Promise<{ ok: boolean; outputPath: string; sizeBytes?: number; error?: string }> {
  const tmpRaw = path.join(os.tmpdir(), `telmic_raw_${Date.now()}_${Math.random().toString(16).slice(2)}.f32`);
  try {
    fs.mkdirSync(path.dirname(opts.outputPath), { recursive: true });
    fs.writeFileSync(tmpRaw, Buffer.from(opts.pcmInterleaved.buffer, opts.pcmInterleaved.byteOffset, opts.pcmInterleaved.byteLength));

    const outSr = opts.sampleRate || opts.inputSampleRate || 48000;
    const outCh = opts.channels || opts.inputChannels || 2;
    const args: string[] = [
      '-hide_banner',
      '-y',
      '-f', 'f32le',
      '-ar', String(opts.inputSampleRate || 48000),
      '-ac', String(opts.inputChannels || 2),
      '-i', tmpRaw,
    ];

    if (typeof opts.normalizeLufs === 'number' && Number.isFinite(opts.normalizeLufs)) {
      args.push('-af', `loudnorm=I=${opts.normalizeLufs}:TP=-1.0:LRA=11`);
    }

    args.push('-ar', String(outSr), '-ac', String(outCh));
    args.push(...buildCodecArgs(opts.format, opts.bitrateKbps || 256));
    args.push(opts.outputPath);

    const res = await runFfmpeg(args);
    if (res.code !== 0) {
      return { ok: false, outputPath: opts.outputPath, error: res.stderr.trim() || 'FFmpeg encode hatası.' };
    }
    const st = fs.statSync(opts.outputPath);
    return { ok: true, outputPath: opts.outputPath, sizeBytes: st.size };
  } catch (err) {
    return {
      ok: false,
      outputPath: opts.outputPath,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    try { fs.unlinkSync(tmpRaw); } catch { /* ignore */ }
  }
}

export async function convertAudioFile(
  opts: ConvertFileOptions
): Promise<{ ok: boolean; outputPath: string; sizeBytes?: number; error?: string }> {
  try {
    fs.mkdirSync(path.dirname(opts.outputPath), { recursive: true });
    const args: string[] = ['-hide_banner', '-y'];

    if (typeof opts.trimStartSec === 'number' && opts.trimStartSec > 0) {
      args.push('-ss', opts.trimStartSec.toFixed(3));
    }
    args.push('-i', opts.inputPath);
    if (typeof opts.trimEndSec === 'number' && opts.trimEndSec > 0) {
      const dur = opts.trimEndSec - (opts.trimStartSec || 0);
      if (dur > 0.05) args.push('-t', dur.toFixed(3));
    }

    args.push('-vn');

    if (typeof opts.normalizeLufs === 'number' && Number.isFinite(opts.normalizeLufs)) {
      args.push('-af', `loudnorm=I=${opts.normalizeLufs}:TP=-1.0:LRA=11`);
    }
    if (opts.sampleRate) args.push('-ar', String(opts.sampleRate));
    if (opts.channels) args.push('-ac', String(opts.channels));

    args.push(...buildCodecArgs(opts.format, opts.bitrateKbps || 256));
    args.push(opts.outputPath);

    const res = await runFfmpeg(args);
    if (res.code !== 0) {
      return { ok: false, outputPath: opts.outputPath, error: res.stderr.trim() || 'Dönüştürme başarısız.' };
    }
    const st = fs.statSync(opts.outputPath);
    return { ok: true, outputPath: opts.outputPath, sizeBytes: st.size };
  } catch (err) {
    return {
      ok: false,
      outputPath: opts.outputPath,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function extractAudioFromVideo(
  opts: ExtractVideoAudioOptions
): Promise<{ ok: boolean; outputPath: string; sizeBytes?: number; error?: string }> {
  return convertAudioFile({
    inputPath: opts.videoPath,
    outputPath: opts.outputPath,
    format: opts.format,
    sampleRate: opts.sampleRate,
    channels: opts.channels,
    bitrateKbps: opts.bitrateKbps,
    normalizeLufs: opts.normalizeLufs,
  });
}

export async function muxAudioToVideo(
  opts: MuxAudioToVideoOptions
): Promise<{ ok: boolean; outputPath: string; sizeBytes?: number; error?: string }> {
  let tmpAudioPath: string | null = null;
  try {
    fs.mkdirSync(path.dirname(opts.outputPath), { recursive: true });

    let audioInput = opts.audioPath || '';
    if (!audioInput && opts.pcmInterleaved) {
      tmpAudioPath = path.join(os.tmpdir(), `telmic_mux_${Date.now()}.wav`);
      const enc = await encodeFloat32PcmToFile({
        pcmInterleaved: opts.pcmInterleaved,
        inputSampleRate: opts.pcmSampleRate || 48000,
        inputChannels: opts.pcmChannels || 2,
        outputPath: tmpAudioPath,
        format: 'wav24',
      });
      if (!enc.ok) {
        return { ok: false, outputPath: opts.outputPath, error: enc.error || 'Ses tamponu hazırlanamadı.' };
      }
      audioInput = tmpAudioPath;
    }

    if (!audioInput || !fs.existsSync(audioInput)) {
      return { ok: false, outputPath: opts.outputPath, error: 'Eklenecek ses dosyası bulunamadı.' };
    }

    const probe = await probeMediaFile(opts.videoPath);
    const delayMs = Math.max(0, Math.round((opts.offsetSec || 0) * 1000));
    const vVol = Math.max(0, Math.min(3, opts.videoVolume ?? 1.0)).toFixed(2);
    const aVol = Math.max(0, Math.min(3, opts.audioVolume ?? 1.0)).toFixed(2);

    const ext = path.extname(opts.outputPath).toLowerCase();
    const audioCodecArgs =
      ext === '.webm'
        ? ['-c:a', 'libopus', '-b:a', '192k']
        : ['-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart'];

    const args: string[] = ['-hide_banner', '-y', '-i', opts.videoPath, '-i', audioInput];

    const addChain: string[] = [];
    if (delayMs > 0) addChain.push(`adelay=${delayMs}|${delayMs}`);
    addChain.push(`volume=${aVol}`);
    const addedFilter = addChain.join(',');

    if (opts.mode === 'mix' && probe.hasAudio) {
      const fc = `[0:a]volume=${vVol}[va];[1:a]${addedFilter}[aa];[va][aa]amix=inputs=2:duration=${
        opts.matchVideoDuration ? 'first' : 'longest'
      }:dropout_transition=2:normalize=0[aout]`;
      args.push('-filter_complex', fc, '-map', '0:v:0', '-map', '[aout]');
    } else {
      if (delayMs > 0 || Number(aVol) !== 1) {
        args.push('-filter_complex', `[1:a]${addedFilter}[aout]`, '-map', '0:v:0', '-map', '[aout]');
      } else {
        args.push('-map', '0:v:0', '-map', '1:a:0');
      }
    }

    args.push('-c:v', 'copy', ...audioCodecArgs);
    if (opts.matchVideoDuration) {
      args.push('-shortest');
    }
    args.push(opts.outputPath);

    const res = await runFfmpeg(args);
    if (res.code !== 0) {
      return { ok: false, outputPath: opts.outputPath, error: res.stderr.trim() || 'Videoya ses ekleme hatası.' };
    }
    const st = fs.statSync(opts.outputPath);
    return { ok: true, outputPath: opts.outputPath, sizeBytes: st.size };
  } catch (err) {
    return {
      ok: false,
      outputPath: opts.outputPath,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (tmpAudioPath) {
      try { fs.unlinkSync(tmpAudioPath); } catch { /* ignore */ }
    }
  }
}

export async function applyFfmpegFxToPcm(
  opts: FfmpegFxOptions
): Promise<{ ok: boolean; pcmBytes?: Uint8Array; sampleRate: number; channels: 2; error?: string }> {
  const sr = opts.sampleRate || 48000;
  const ch = opts.channels || 2;
  const tmpRaw = path.join(os.tmpdir(), `telmic_fx_${Date.now()}_${Math.random().toString(16).slice(2)}.f32`);

  try {
    fs.writeFileSync(tmpRaw, Buffer.from(opts.pcmInterleaved.buffer, opts.pcmInterleaved.byteOffset, opts.pcmInterleaved.byteLength));

    let af = '';
    switch (opts.effect) {
      case 'pitchTempo': {
        const semi = Math.max(-12, Math.min(12, opts.pitchSemitones ?? 0));
        const tempo = Math.max(0.5, Math.min(2.0, opts.tempoRatio ?? 1.0));
        const pitchScale = Math.pow(2, semi / 12).toFixed(5);
        af = `rubberband=pitch=${pitchScale}:tempo=${tempo.toFixed(4)}:formant=preserved`;
        break;
      }
      case 'loudnorm': {
        const target = Math.max(-24, Math.min(-6, opts.targetLufs ?? -14));
        af = `loudnorm=I=${target}:TP=-1.0:LRA=11`;
        break;
      }
      case 'vocalRemove':
        // Center-channel cancel (Karaoke instrumental extraction)
        af = 'stereotools=mlev=0.02:slev=1.2';
        break;
      case 'vocalIsolate':
        // Center-channel extract + voice band focus
        af = 'stereotools=mlev=1.15:slev=0.05,highpass=f=90,lowpass=f=12000';
        break;
      case 'radioFx':
        af = 'highpass=f=320,lowpass=f=3400,acompressor=threshold=-20dB:ratio=6:attack=4:release=80,volume=1.35';
        break;
      case 'telephoneFx':
        af = 'highpass=f=450,lowpass=f=2800,acompressor=threshold=-18dB:ratio=8,asoftclip=type=tanh';
        break;
      case 'studioEcho':
        af = 'aecho=0.8:0.78:95|190:0.28|0.16';
        break;
      case 'bassWarmth':
        af = 'equalizer=f=120:width_type=o:width=1.4:g=4.5,equalizer=f=300:width_type=o:width=1.2:g=-2.0,equalizer=f=3400:width_type=o:width=1.5:g=2.0';
        break;
    }

    const res = await runFfmpeg([
      '-hide_banner',
      '-v', 'error',
      '-f', 'f32le',
      '-ar', String(sr),
      '-ac', String(ch),
      '-i', tmpRaw,
      '-af', af,
      '-ac', '2',
      '-ar', String(sr),
      '-f', 'f32le',
      '-acodec', 'pcm_f32le',
      'pipe:1',
    ]);

    if (res.code !== 0 || res.stdout.byteLength === 0) {
      return { ok: false, sampleRate: sr, channels: 2, error: res.stderr.trim() || 'FFmpeg efekt işlemi başarısız.' };
    }

    const totalFrames = Math.floor(res.stdout.byteLength / 8);
    return {
      ok: true,
      pcmBytes: new Uint8Array(res.stdout.buffer, res.stdout.byteOffset, totalFrames * 8),
      sampleRate: sr,
      channels: 2,
    };
  } catch (err) {
    return {
      ok: false,
      sampleRate: sr,
      channels: 2,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    try { fs.unlinkSync(tmpRaw); } catch { /* ignore */ }
  }
}
