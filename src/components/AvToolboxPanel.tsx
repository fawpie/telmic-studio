import React, { useState } from 'react';
import { AudioExportFormat, MediaProbeResult } from '../types/audio';
import { AUDIO_EXPORT_FORMATS, formatShortDuration, getFormatMeta } from '../audio/editorTypes';
import { useI18n } from '../i18n/I18nContext';
import { SmartTooltip } from './SmartTooltip';
import {
  CheckCircle2,
  Film,
  FolderOpen,
  Layers,
  Music,
  RefreshCw,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';

interface AvToolboxPanelProps {
  hasEditorMix: boolean;
  editorMixDurationSec: number;
  getEditorMixPcm: () => { pcmBuffer: ArrayBuffer; sampleRate: number; channels: 2 } | null;
  onImportDecodedToEditor: (filePath: string) => Promise<void>;
}

export const AvToolboxPanel: React.FC<AvToolboxPanelProps> = ({
  hasEditorMix,
  editorMixDurationSec,
  getEditorMixPcm,
  onImportDecodedToEditor,
}) => {
  const { lang } = useI18n();
  const isEn = lang === 'en';

  // ---- Tool 1: Extract Audio from Video (MP4/MKV/MOV/AVI/WebM -> Audio) ----
  const [exVideo, setExVideo] = useState<MediaProbeResult | null>(null);
  const [exFormat, setExFormat] = useState<AudioExportFormat>('wav24');
  const [exBitrate, setExBitrate] = useState(320);
  const [exSampleRate, setExSampleRate] = useState(48000);
  const [exNormalize, setExNormalize] = useState<string>('none');
  const [exBusy, setExBusy] = useState(false);
  const [exResult, setExResult] = useState<{ ok: boolean; msg: string; path?: string } | null>(null);

  // ---- Tool 2: Add / Replace / Mix Audio onto Video (MP4 + Audio -> MP4) ----
  const [muxVideo, setMuxVideo] = useState<MediaProbeResult | null>(null);
  const [muxAudioSource, setMuxAudioSource] = useState<'file' | 'editor'>(hasEditorMix ? 'editor' : 'file');
  const [muxAudioFile, setMuxAudioFile] = useState<MediaProbeResult | null>(null);
  const [muxMode, setMuxMode] = useState<'replace' | 'mix'>('replace');
  const [muxVideoVol, setMuxVideoVol] = useState(50);
  const [muxAudioVol, setMuxAudioVol] = useState(100);
  const [muxOffsetSec, setMuxOffsetSec] = useState(0);
  const [muxMatchLen, setMuxMatchLen] = useState(true);
  const [muxBusy, setMuxBusy] = useState(false);
  const [muxResult, setMuxResult] = useState<{ ok: boolean; msg: string; path?: string } | null>(null);

  // ---- Tool 3: Universal Batch Audio Format Converter ----
  const [convFiles, setConvFiles] = useState<MediaProbeResult[]>([]);
  const [convFormat, setConvFormat] = useState<AudioExportFormat>('mp3');
  const [convBitrate, setConvBitrate] = useState(320);
  const [convSampleRate, setConvSampleRate] = useState(48000);
  const [convChannels, setConvChannels] = useState<1 | 2>(2);
  const [convNormalize, setConvNormalize] = useState<string>('none');
  const [convBusy, setConvBusy] = useState(false);
  const [convProgress, setConvProgress] = useState('');
  const [convLastOut, setConvLastOut] = useState<string | null>(null);

  const pickExtractVideo = async () => {
    const files = await window.telmic?.pickMediaFiles('video', false);
    if (!files || !files[0]) return;
    const probe = await window.telmic?.probeMedia(files[0]);
    if (probe) {
      setExVideo(probe);
      setExResult(null);
    }
  };

  const runExtractToFile = async () => {
    if (!exVideo || !window.telmic) return;
    const meta = getFormatMeta(exFormat);
    const base = exVideo.fileName.replace(/\.[^.]+$/, '');
    const outPath = await window.telmic.pickSavePath(`${base}_audio.${meta.ext}`, meta.ext);
    if (!outPath) return;

    setExBusy(true);
    setExResult(null);
    const res = await window.telmic.extractVideoAudio({
      videoPath: exVideo.filePath,
      outputPath: outPath,
      format: exFormat,
      sampleRate: exSampleRate,
      bitrateKbps: exBitrate,
      normalizeLufs: exNormalize === 'none' ? null : Number(exNormalize),
    });
    setExBusy(false);
    if (res.ok) {
      setExResult({
        ok: true,
        msg: isEn
          ? `Audio extracted (${((res.sizeBytes || 0) / 1048576).toFixed(2)} MB)`
          : `Ses başarıyla çıkarıldı (${((res.sizeBytes || 0) / 1048576).toFixed(2)} MB)`,
        path: res.outputPath,
      });
    } else {
      setExResult({ ok: false, msg: res.error || 'Extract failed' });
    }
  };

  const runExtractToEditor = async () => {
    if (!exVideo) return;
    setExBusy(true);
    setExResult(null);
    await onImportDecodedToEditor(exVideo.filePath);
    setExBusy(false);
  };

  const pickMuxVideo = async () => {
    const files = await window.telmic?.pickMediaFiles('video', false);
    if (!files || !files[0]) return;
    const probe = await window.telmic?.probeMedia(files[0]);
    if (probe) {
      setMuxVideo(probe);
      setMuxResult(null);
    }
  };

  const pickMuxAudio = async () => {
    const files = await window.telmic?.pickMediaFiles('audio', false);
    if (!files || !files[0]) return;
    const probe = await window.telmic?.probeMedia(files[0]);
    if (probe) {
      setMuxAudioFile(probe);
      setMuxAudioSource('file');
      setMuxResult(null);
    }
  };

  const runMuxVideo = async () => {
    if (!muxVideo || !window.telmic) return;
    let pcmPayload: { pcmBuffer: ArrayBuffer; sampleRate: number; channels: 2 } | null = null;
    if (muxAudioSource === 'editor') {
      pcmPayload = getEditorMixPcm();
      if (!pcmPayload) {
        setMuxResult({
          ok: false,
          msg: isEn ? 'Editor timeline is empty.' : 'Editör zaman çizelgesinde henüz ses yok.',
        });
        return;
      }
    } else if (!muxAudioFile) {
      setMuxResult({
        ok: false,
        msg: isEn ? 'Select an audio file first.' : 'Önce eklenecek ses dosyasını seç.',
      });
      return;
    }

    const extMatch = muxVideo.fileName.match(/\.([^.]+)$/);
    const outExt = extMatch ? extMatch[1].toLowerCase() : 'mp4';
    const safeExt = ['mp4', 'mkv', 'mov', 'webm'].includes(outExt) ? outExt : 'mp4';
    const base = muxVideo.fileName.replace(/\.[^.]+$/, '');
    const outPath = await window.telmic.pickSavePath(`${base}_telmic.${safeExt}`, safeExt);
    if (!outPath) return;

    setMuxBusy(true);
    setMuxResult(null);
    const res = await window.telmic.muxAudioToVideo({
      videoPath: muxVideo.filePath,
      audioPath: muxAudioSource === 'file' ? muxAudioFile?.filePath : undefined,
      pcmBuffer: pcmPayload?.pcmBuffer,
      pcmSampleRate: pcmPayload?.sampleRate,
      pcmChannels: pcmPayload?.channels,
      outputPath: outPath,
      mode: muxMode,
      videoVolume: muxVideoVol / 100,
      audioVolume: muxAudioVol / 100,
      offsetSec: muxOffsetSec,
      matchVideoDuration: muxMatchLen,
    });
    setMuxBusy(false);

    if (res.ok) {
      setMuxResult({
        ok: true,
        msg: isEn
          ? `Video exported losslessly (${((res.sizeBytes || 0) / 1048576).toFixed(2)} MB)`
          : `Video kayıpsız görüntüyle oluşturuldu (${((res.sizeBytes || 0) / 1048576).toFixed(2)} MB)`,
        path: res.outputPath,
      });
    } else {
      setMuxResult({ ok: false, msg: res.error || 'Video mux failed' });
    }
  };

  const addConverterFiles = async () => {
    const paths = await window.telmic?.pickMediaFiles('all', true);
    if (!paths || paths.length === 0) return;
    const probed: MediaProbeResult[] = [];
    for (const p of paths) {
      const info = await window.telmic?.probeMedia(p);
      if (info && info.ok) probed.push(info);
    }
    setConvFiles((prev) => {
      const seen = new Set(prev.map((x) => x.filePath));
      return [...prev, ...probed.filter((x) => !seen.has(x.filePath))];
    });
    setConvProgress('');
  };

  const runBatchConvert = async () => {
    if (convFiles.length === 0 || !window.telmic) return;
    const meta = getFormatMeta(convFormat);

    // If single file, let user pick exact save path; if multiple, pick destination directory
    let singleOutPath: string | null = null;
    let outDir: string | null = null;
    if (convFiles.length === 1) {
      const base = convFiles[0].fileName.replace(/\.[^.]+$/, '');
      singleOutPath = await window.telmic.pickSavePath(`${base}.${meta.ext}`, meta.ext);
      if (!singleOutPath) return;
    } else {
      outDir = await window.telmic.pickRecordingsDir();
      if (!outDir) return;
    }

    setConvBusy(true);
    let okCount = 0;
    let lastPath = '';
    for (let i = 0; i < convFiles.length; i++) {
      const f = convFiles[i];
      setConvProgress(`${i + 1} / ${convFiles.length}: ${f.fileName}`);
      const base = f.fileName.replace(/\.[^.]+$/, '');
      const target = singleOutPath || `${outDir}\\${base}_converted.${meta.ext}`;
      const res = await window.telmic.convertAudioFile({
        inputPath: f.filePath,
        outputPath: target,
        format: convFormat,
        sampleRate: convSampleRate,
        channels: convChannels,
        bitrateKbps: convBitrate,
        normalizeLufs: convNormalize === 'none' ? null : Number(convNormalize),
      });
      if (res.ok) {
        okCount++;
        lastPath = res.outputPath;
      }
    }
    setConvBusy(false);
    setConvLastOut(lastPath || null);
    setConvProgress(
      isEn
        ? `Done: ${okCount}/${convFiles.length} files converted to ${meta.ext.toUpperCase()}`
        : `Tamamlandı: ${okCount}/${convFiles.length} dosya ${meta.ext.toUpperCase()} formatına çevrildi`
    );
  };

  const exMeta = getFormatMeta(exFormat);
  const convMeta = getFormatMeta(convFormat);

  return (
    <div className="toolbox-grid">
      {/* TOOL 1: EXTRACT AUDIO FROM VIDEO */}
      <div className="studio-card toolbox-card">
        <div className="toolbox-card-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Film size={15} color="#4d8cf4" />
            <strong>{isEn ? 'Extract Audio from Video (MP4 / MKV / MOV)' : 'Videodan Ses Çıkar (MP4 / MKV / MOV / AVI)'}</strong>
          </div>
          <span className="pill-tag">FFmpeg</span>
        </div>
        <p className="toolbox-desc">
          {isEn
            ? 'Strip clean audio from any video file to save in 11 studio formats, or load directly into the Multi-Track Editor for AI denoising.'
            : 'Herhangi bir video dosyasının sesini tek tıkla 11 farklı formatta çıkar veya yapay zeka ile temizlemek için doğrudan Editöre yükle.'}
        </p>

        <div className="file-picker-row">
          <button className="btn" onClick={pickExtractVideo}>
            <Upload size={13} />
            <span>{isEn ? 'Choose Video' : 'Video Seç'}</span>
          </button>
          <span className="file-chip">
            {exVideo
              ? `${exVideo.fileName} (${formatShortDuration(exVideo.durationSec)} • ${exVideo.audioCodec || 'audio'})`
              : isEn ? 'No video selected' : 'Video seçilmedi'}
          </span>
        </div>

        <div className="toolbox-form-grid">
          <label className="mini-field">
            <span>{isEn ? 'Format' : 'Çıkış Formatı'}</span>
            <select
              className="studio-select"
              value={exFormat}
              onChange={(e) => setExFormat(e.target.value as AudioExportFormat)}
            >
              {AUDIO_EXPORT_FORMATS.map((f) => (
                <option key={f.id} value={f.id}>{f.label}</option>
              ))}
            </select>
          </label>

          <label className="mini-field">
            <span>{isEn ? 'Sample Rate' : 'Örnekleme'}</span>
            <select
              className="studio-select"
              value={exSampleRate}
              onChange={(e) => setExSampleRate(Number(e.target.value))}
            >
              <option value={44100}>44.1 kHz</option>
              <option value={48000}>48 kHz (Stüdyo)</option>
              <option value={96000}>96 kHz (Hi-Res)</option>
            </select>
          </label>

          {exMeta.supportsBitrate && (
            <label className="mini-field">
              <span>Bitrate</span>
              <select
                className="studio-select"
                value={exBitrate}
                onChange={(e) => setExBitrate(Number(e.target.value))}
              >
                <option value={128}>128 kbps</option>
                <option value={192}>192 kbps</option>
                <option value={256}>256 kbps</option>
                <option value={320}>320 kbps</option>
              </select>
            </label>
          )}

          <label className="mini-field">
            <span>{isEn ? 'Loudness' : 'Ses Seviyesi'}</span>
            <select
              className="studio-select"
              value={exNormalize}
              onChange={(e) => setExNormalize(e.target.value)}
            >
              <option value="none">{isEn ? 'Original' : 'Orijinal'}</option>
              <option value="-14">YouTube (-14 LUFS)</option>
              <option value="-16">Podcast (-16 LUFS)</option>
            </select>
          </label>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
          <SmartTooltip tipKey="editor.extractToEditor">
            <button className="btn btn-active" disabled={!exVideo || exBusy} onClick={runExtractToEditor}>
              <Wand2 size={13} />
              <span>{isEn ? 'Load Audio into Editor' : 'Sesi Editöre Yükle'}</span>
            </button>
          </SmartTooltip>
          <button className="btn btn-primary" disabled={!exVideo || exBusy} onClick={runExtractToFile}>
            <Music size={13} />
            <span>{exBusy ? (isEn ? 'Extracting...' : 'Çıkarılıyor...') : (isEn ? 'Extract & Save File' : 'Sesi Çıkar & Kaydet')}</span>
          </button>
        </div>

        {exResult && (
          <div className={`toolbox-status ${exResult.ok ? 'ok' : 'err'}`}>
            <span>{exResult.msg}</span>
            {exResult.path && (
              <button className="btn btn-xs" onClick={() => window.telmic?.openPathInFolder(exResult.path!)}>
                <FolderOpen size={12} />
                <span>{isEn ? 'Show' : 'Göster'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* TOOL 2: ADD / REPLACE / MIX AUDIO INTO VIDEO */}
      <div className="studio-card toolbox-card">
        <div className="toolbox-card-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Layers size={15} color="#4d8cf4" />
            <strong>{isEn ? 'Add / Replace / Mix Audio in Video (MP4)' : 'Videoya Ses Ekle / Değiştir / Miksle (MP4)'}</strong>
          </div>
          <span className="pill-tag">{isEn ? 'Lossless Video' : 'Kayıpsız Görüntü'}</span>
        </div>
        <p className="toolbox-desc">
          {isEn
            ? 'Replace a video soundtrack or mix voiceover/music over original video audio without re-encoding video quality (-c:v copy).'
            : 'Video görüntüsünü hiç bozmadan (-c:v copy) videonun sesini yeni sesle değiştir veya orijinal sesin üzerine istediğin oranda miksle.'}
        </p>

        <div className="file-picker-row">
          <button className="btn" onClick={pickMuxVideo}>
            <Film size={13} />
            <span>{isEn ? 'Choose Video' : 'Video Seç'}</span>
          </button>
          <span className="file-chip">
            {muxVideo
              ? `${muxVideo.fileName} (${formatShortDuration(muxVideo.durationSec)} • ${muxVideo.videoCodec || 'video'})`
              : isEn ? 'No video selected' : 'Video seçilmedi'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="segmented">
            <button
              className={muxAudioSource === 'editor' ? 'active' : ''}
              onClick={() => setMuxAudioSource('editor')}
            >
              {isEn ? `Editor Mix (${formatShortDuration(editorMixDurationSec)})` : `Editör Miksi (${formatShortDuration(editorMixDurationSec)})`}
            </button>
            <button
              className={muxAudioSource === 'file' ? 'active' : ''}
              onClick={() => setMuxAudioSource('file')}
            >
              {isEn ? 'Audio File' : 'Ses Dosyası Seç'}
            </button>
          </div>

          {muxAudioSource === 'file' && (
            <button className="btn btn-xs" onClick={pickMuxAudio}>
              <Music size={12} />
              <span>{muxAudioFile ? muxAudioFile.fileName : isEn ? 'Browse Audio...' : 'Dosya Gözat...'}</span>
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div className="segmented">
            <button className={muxMode === 'replace' ? 'active' : ''} onClick={() => setMuxMode('replace')}>
              {isEn ? 'Replace Audio' : 'Orijinal Sesi Değiştir'}
            </button>
            <button className={muxMode === 'mix' ? 'active' : ''} onClick={() => setMuxMode('mix')}>
              {isEn ? 'Mix Over Video' : 'Üzerine Miksle'}
            </button>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#9aa1ae', cursor: 'pointer' }}>
            <input type="checkbox" checked={muxMatchLen} onChange={(e) => setMuxMatchLen(e.target.checked)} />
            <span>{isEn ? 'Trim to video length' : 'Video süresine kırp'}</span>
          </label>
        </div>

        <div className="toolbox-form-grid">
          {muxMode === 'mix' && (
            <label className="mini-field">
              <span>{isEn ? `Video Audio: ${muxVideoVol}%` : `Video Orijinal Sesi: %${muxVideoVol}`}</span>
              <input
                type="range"
                className="h-slider"
                min={0}
                max={200}
                value={muxVideoVol}
                onChange={(e) => setMuxVideoVol(Number(e.target.value))}
              />
            </label>
          )}

          <label className="mini-field">
            <span>{isEn ? `Added Audio: ${muxAudioVol}%` : `Eklenen Ses: %${muxAudioVol}`}</span>
            <input
              type="range"
              className="h-slider"
              min={0}
              max={200}
              value={muxAudioVol}
              onChange={(e) => setMuxAudioVol(Number(e.target.value))}
            />
          </label>

          <label className="mini-field">
            <span>{isEn ? 'Start Offset (sec)' : 'Başlangıç Kaydırma (sn)'}</span>
            <input
              type="number"
              className="studio-input"
              min={0}
              max={3600}
              step={0.1}
              value={muxOffsetSec}
              onChange={(e) => setMuxOffsetSec(Math.max(0, Number(e.target.value) || 0))}
            />
          </label>
        </div>

        <div style={{ marginTop: 4 }}>
          <button
            className="btn btn-primary"
            disabled={!muxVideo || muxBusy || (muxAudioSource === 'editor' && !hasEditorMix) || (muxAudioSource === 'file' && !muxAudioFile)}
            onClick={runMuxVideo}
          >
            <CheckCircle2 size={13} />
            <span>{muxBusy ? (isEn ? 'Rendering Video...' : 'Video İşleniyor...') : (isEn ? 'Export Video with Audio' : 'Sesli Videoyu Oluştur')}</span>
          </button>
        </div>

        {muxResult && (
          <div className={`toolbox-status ${muxResult.ok ? 'ok' : 'err'}`}>
            <span>{muxResult.msg}</span>
            {muxResult.path && (
              <button className="btn btn-xs" onClick={() => window.telmic?.openPathInFolder(muxResult.path!)}>
                <FolderOpen size={12} />
                <span>{isEn ? 'Show' : 'Göster'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* TOOL 3: UNIVERSAL MULTI-FORMAT AUDIO CONVERTER */}
      <div className="studio-card toolbox-card" style={{ gridColumn: '1 / -1' }}>
        <div className="toolbox-card-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <RefreshCw size={15} color="#4d8cf4" />
            <strong>{isEn ? 'Universal Audio Format Converter (11+ Formats & Batch)' : 'Evrensel Ses Formatı Dönüştürücü (11+ Format & Toplu Çevirme)'}</strong>
          </div>
          <span className="pill-tag">WAV • FLAC • MP3 • M4A • OGG • OPUS • AIFF • WMA • WebM</span>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="btn" onClick={addConverterFiles}>
            <Upload size={13} />
            <span>{isEn ? 'Add Audio / Video Files' : '+ Ses veya Video Dosyaları Ekle'}</span>
          </button>
          {convFiles.length > 0 && (
            <button className="btn btn-xs btn-danger" onClick={() => { setConvFiles([]); setConvProgress(''); }}>
              <Trash2 size={12} />
              <span>{isEn ? 'Clear List' : 'Listeyi Temizle'}</span>
            </button>
          )}
          <span style={{ fontSize: 11.5, color: '#9aa1ae' }}>
            {convFiles.length > 0
              ? (isEn ? `${convFiles.length} file(s) queued` : `${convFiles.length} dosya sıraya alındı`)
              : (isEn ? 'Supports WAV, MP3, FLAC, M4A, AAC, OGG, OPUS, WMA, AIFF, AC3, MP4, MKV, MOV, WebM...' : 'WAV, MP3, FLAC, M4A, AAC, OGG, OPUS, WMA, AIFF, AC3, MP4, MKV, MOV, WebM destekler')}
          </span>
        </div>

        {convFiles.length > 0 && (
          <div className="conv-file-list">
            {convFiles.map((f) => (
              <div key={f.filePath} className="conv-file-row">
                <span style={{ color: '#eceef2', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {f.fileName}
                </span>
                <span style={{ color: '#697180', fontSize: 11 }}>
                  {formatShortDuration(f.durationSec)} • {(f.audioCodec || '?').toUpperCase()} • {Math.round(f.sampleRate / 1000)}kHz
                </span>
                <button
                  className="btn btn-xs"
                  onClick={() => setConvFiles((prev) => prev.filter((x) => x.filePath !== f.filePath))}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="toolbox-form-grid">
          <label className="mini-field">
            <span>{isEn ? 'Target Format' : 'Hedef Format'}</span>
            <select
              className="studio-select"
              value={convFormat}
              onChange={(e) => setConvFormat(e.target.value as AudioExportFormat)}
            >
              {AUDIO_EXPORT_FORMATS.map((f) => (
                <option key={f.id} value={f.id}>{f.label}</option>
              ))}
            </select>
          </label>

          {convMeta.supportsBitrate && (
            <label className="mini-field">
              <span>Bitrate</span>
              <select
                className="studio-select"
                value={convBitrate}
                onChange={(e) => setConvBitrate(Number(e.target.value))}
              >
                <option value={128}>128 kbps</option>
                <option value={192}>192 kbps</option>
                <option value={256}>256 kbps</option>
                <option value={320}>320 kbps (Maks.)</option>
              </select>
            </label>
          )}

          <label className="mini-field">
            <span>{isEn ? 'Sample Rate' : 'Örnekleme'}</span>
            <select
              className="studio-select"
              value={convSampleRate}
              onChange={(e) => setConvSampleRate(Number(e.target.value))}
            >
              <option value={44100}>44.1 kHz</option>
              <option value={48000}>48 kHz</option>
              <option value={96000}>96 kHz</option>
            </select>
          </label>

          <label className="mini-field">
            <span>{isEn ? 'Channels' : 'Kanal'}</span>
            <select
              className="studio-select"
              value={convChannels}
              onChange={(e) => setConvChannels(Number(e.target.value) as 1 | 2)}
            >
              <option value={2}>Stereo (2ch)</option>
              <option value={1}>Mono (1ch)</option>
            </select>
          </label>

          <label className="mini-field">
            <span>{isEn ? 'Loudness Normalize' : 'Ses Seviyesi (LUFS)'}</span>
            <select
              className="studio-select"
              value={convNormalize}
              onChange={(e) => setConvNormalize(e.target.value)}
            >
              <option value="none">{isEn ? 'Keep Original' : 'Orijinal Kalsın'}</option>
              <option value="-14">YouTube / Spotify (-14 LUFS)</option>
              <option value="-16">Podcast / Yayın (-16 LUFS)</option>
            </select>
          </label>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
          <button
            className="btn btn-primary"
            disabled={convFiles.length === 0 || convBusy}
            onClick={runBatchConvert}
          >
            <RefreshCw size={13} />
            <span>
              {convBusy
                ? (isEn ? 'Converting...' : 'Dönüştürülüyor...')
                : (isEn ? `Convert ${convFiles.length || ''} File(s)` : `Dönüştür (${convFiles.length} Dosya)`)}
            </span>
          </button>

          {convProgress && <span style={{ fontSize: 12, color: '#9aa1ae' }}>{convProgress}</span>}

          {convLastOut && (
            <button className="btn btn-xs" onClick={() => window.telmic?.openPathInFolder(convLastOut)}>
              <FolderOpen size={12} />
              <span>{isEn ? 'Open Folder' : 'Klasörde Göster'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
