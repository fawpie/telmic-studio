import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioExportFormat, DspChainConfig } from '../types/audio';
import {
  AUDIO_EXPORT_FORMATS,
  EditorClip,
  EditorSnapshot,
  EditorTrack,
  formatShortDuration,
  formatTimecode,
  getFormatMeta,
  getTimelineDuration,
  renderTimelineMixdown,
  TRACK_ACCENTS,
} from '../audio/editorTypes';
import {
  analyzeAudioStats,
  applyFadesStereo,
  applyLiveDspChainOffline,
  autoRemoveSilenceStereo,
  computeFftMagnitudes,
  deinterleaveStereoFloat32,
  interleaveStereoFloat32,
  invertPhaseStereo,
  monoSumStereo,
  normalizePeakStereo,
  reverseStereo,
  runOfflineDeepFilterNet3,
} from '../audio/offlineDsp';
import { AvToolboxPanel } from './AvToolboxPanel';
import { SmartTooltip } from './SmartTooltip';
import { useI18n } from '../i18n/I18nContext';
import {
  Circle,
  Copy,
  Download,
  Film,
  FolderOpen,
  Layers,
  MousePointer,
  Pause,
  Play,
  Plus,
  Redo2,
  Repeat,
  RotateCcw,
  Scissors,
  Sliders,
  Sparkles,
  Square,
  TextSelect,
  Trash2,
  Undo2,
  Upload,
  Volume2,
  Wand2,
  Wrench,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface AudioEditorPanelProps {
  tracks: EditorTrack[];
  clips: EditorClip[];
  setTracks: React.Dispatch<React.SetStateAction<EditorTrack[]>>;
  setClips: React.Dispatch<React.SetStateAction<EditorClip[]>>;
  liveDspConfig: DspChainConfig;
  recording: boolean;
  recordingSec: number;
  recFormat: AudioExportFormat;
  setRecFormat: (f: AudioExportFormat) => void;
  recDual: boolean;
  setRecDual: (v: boolean) => void;
  recAutoSave: boolean;
  setRecAutoSave: (v: boolean) => void;
  recordingsDir: string;
  onToggleRecord: () => void;
}

type EditorSubView = 'daw' | 'toolbox';
type ToolMode = 'select' | 'razor' | 'region';
type FxDockTab = 'clean' | 'edit' | 'creative';

const RULER_H = 28;
const TRACK_H = 88;

export const AudioEditorPanel: React.FC<AudioEditorPanelProps> = ({
  tracks,
  clips,
  setTracks,
  setClips,
  liveDspConfig,
  recording,
  recordingSec,
  recFormat,
  setRecFormat,
  recDual,
  setRecDual,
  recAutoSave,
  setRecAutoSave,
  recordingsDir,
  onToggleRecord,
}) => {
  const { lang } = useI18n();
  const isEn = lang === 'en';

  const [subView, setSubView] = useState<EditorSubView>('daw');
  const [tool, setTool] = useState<ToolMode>('select');
  const [fxTab, setFxTab] = useState<FxDockTab>('clean');

  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [pxPerSec, setPxPerSec] = useState<number>(80);
  const [playheadSec, setPlayheadSec] = useState<number>(0);
  const [loopEnabled, setLoopEnabled] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [selection, setSelection] = useState<{ start: number; end: number } | null>(null);

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState<EditorSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditorSnapshot[]>([]);

  // Processing & status
  const [busyMsg, setBusyMsg] = useState<string>('');
  const [statusNotice, setStatusNotice] = useState<{ text: string; path?: string } | null>(null);

  // Silence remover params
  const [silThreshDb, setSilThreshDb] = useState<number>(-40);
  const [silMinMs, setSilMinMs] = useState<number>(400);
  const [silPadMs, setSilPadMs] = useState<number>(80);

  // Pitch / Tempo FX params
  const [fxTempo, setFxTempo] = useState<number>(1.0);
  const [fxPitch, setFxPitch] = useState<number>(0);

  // Export modal state
  const [exportOpen, setExportOpen] = useState<boolean>(false);
  const [expFormat, setExpFormat] = useState<AudioExportFormat>('wav24');
  const [expBitrate, setExpBitrate] = useState<number>(320);
  const [expSampleRate, setExpSampleRate] = useState<number>(48000);
  const [expChannels, setExpChannels] = useState<1 | 2>(2);
  const [expNormalize, setExpNormalize] = useState<string>('none');
  const [expOnlySelection, setExpOnlySelection] = useState<boolean>(false);

  // Playback engine refs
  const playCtxRef = useRef<AudioContext | null>(null);
  const playSrcRef = useRef<AudioBufferSourceNode | null>(null);
  const playStartCtxTimeRef = useRef<number>(0);
  const playOffsetRef = useRef<number>(0);
  const playEndSecRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);

  // Canvas & interaction refs
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragStateRef = useRef<{
    kind: 'playhead' | 'region' | 'move' | 'trimL' | 'trimR' | 'fadeIn' | 'fadeOut';
    clipId?: string;
    startX: number;
    startY: number;
    anchorSec: number;
    origStartSec: number;
    origOffsetSec: number;
    origDurSec: number;
    origTrackId: string;
    origFadeIn: number;
    origFadeOut: number;
    snapshotSaved: boolean;
  } | null>(null);

  const totalDuration = useMemo(() => Math.max(12, getTimelineDuration(clips) + 4), [clips]);
  const contentDuration = useMemo(() => getTimelineDuration(clips), [clips]);
  const selectedClip = useMemo(
    () => clips.find((c) => c.id === selectedClipId) || null,
    [clips, selectedClipId]
  );
  const selectedClipStats = useMemo(() => {
    if (!selectedClip) return null;
    return analyzeAudioStats(selectedClip.left, selectedClip.right);
  }, [selectedClip]);

  const pushUndo = useCallback(() => {
    setUndoStack((prev) => [...prev.slice(-24), { tracks: [...tracks], clips: [...clips] }]);
    setRedoStack([]);
  }, [tracks, clips]);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, { tracks: [...tracks], clips: [...clips] }]);
      setTracks(last.tracks);
      setClips(last.clips);
      return prev.slice(0, -1);
    });
  }, [tracks, clips, setTracks, setClips]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [...u, { tracks: [...tracks], clips: [...clips] }]);
      setTracks(next.tracks);
      setClips(next.clips);
      return prev.slice(0, -1);
    });
  }, [tracks, clips, setTracks, setClips]);

  // ---- Stop Playback cleanly ----
  const stopPlayback = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (playSrcRef.current) {
      try {
        playSrcRef.current.onended = null;
        playSrcRef.current.stop();
        playSrcRef.current.disconnect();
      } catch { /* ignore */ }
      playSrcRef.current = null;
    }
    setIsPlaying(false);
  }, []);

  useEffect(() => () => stopPlayback(), [stopPlayback]);

  // ---- Start Playback from playhead (or Loop Selection) ----
  const startPlayback = useCallback(async () => {
    if (clips.length === 0) return;
    stopPlayback();

    const rangeStart = loopEnabled && selection ? Math.min(selection.start, selection.end) : 0;
    const rangeEnd = loopEnabled && selection ? Math.max(selection.start, selection.end) : contentDuration;
    if (rangeEnd - rangeStart < 0.02) return;

    const startFrom =
      loopEnabled && selection
        ? (playheadSec >= rangeStart && playheadSec < rangeEnd - 0.05 ? playheadSec : rangeStart)
        : (playheadSec >= contentDuration - 0.05 ? 0 : playheadSec);

    const mix = renderTimelineMixdown(tracks, clips, 48000, rangeStart, rangeEnd);
    if (mix.left.length < 2) return;

    if (!playCtxRef.current || playCtxRef.current.state === 'closed') {
      playCtxRef.current = new AudioContext({ sampleRate: 48000 });
    }
    const ctx = playCtxRef.current;
    if (ctx.state === 'suspended') await ctx.resume();

    const buf = ctx.createBuffer(2, mix.left.length, mix.sampleRate);
    buf.getChannelData(0).set(mix.left);
    buf.getChannelData(1).set(mix.right);

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = Boolean(loopEnabled);
    src.connect(ctx.destination);

    const bufOffset = Math.max(0, startFrom - rangeStart);
    playStartCtxTimeRef.current = ctx.currentTime;
    playOffsetRef.current = startFrom;
    playEndSecRef.current = rangeEnd;
    playSrcRef.current = src;

    src.onended = () => {
      if (playSrcRef.current === src) {
        stopPlayback();
        setPlayheadSec(rangeStart);
      }
    };

    src.start(0, bufOffset);
    setIsPlaying(true);

    const tick = () => {
      if (!playCtxRef.current || !playSrcRef.current) return;
      const elapsed = playCtxRef.current.currentTime - playStartCtxTimeRef.current;
      let cur = playOffsetRef.current + elapsed;
      if (loopEnabled && rangeEnd > rangeStart) {
        cur = rangeStart + ((cur - rangeStart) % (rangeEnd - rangeStart));
      } else if (cur >= rangeEnd) {
        setPlayheadSec(rangeEnd);
        stopPlayback();
        return;
      }
      setPlayheadSec(cur);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [clips, tracks, playheadSec, loopEnabled, selection, contentDuration, stopPlayback]);

  const togglePlay = useCallback(() => {
    if (isPlaying) stopPlayback();
    else startPlayback();
  }, [isPlaying, stopPlayback, startPlayback]);

  // ---- Import ANY audio or video file into timeline ----
  const importMediaFilePath = useCallback(
    async (filePath: string, targetTrackId?: string) => {
      if (!window.telmic) return;
      setBusyMsg(isEn ? 'Decoding media via FFmpeg...' : 'FFmpeg ile medya çözülüyor...');
      const res = await window.telmic.decodeMediaToPcm(filePath, 48000);
      setBusyMsg('');
      if (!res.ok || !res.pcmBuffer) {
        setStatusNotice({ text: res.error || (isEn ? 'Failed to open file.' : 'Dosya açılamadı.') });
        return;
      }
      const { left, right } = deinterleaveStereoFloat32(res.pcmBuffer);
      pushUndo();

      let trackId = targetTrackId || tracks[0]?.id;
      if (!trackId) {
        const newTr: EditorTrack = {
          id: `tr-${Date.now()}`,
          name: isEn ? 'Track 1' : 'Kanal 1',
          volumeDb: 0,
          pan: 0,
          muted: false,
          solo: false,
          viewMode: 'waveform',
          accent: TRACK_ACCENTS[0],
        };
        setTracks([newTr]);
        trackId = newTr.id;
      }

      // Place after existing clips on that track or at 0
      let startSec = 0;
      const existingOnTrack = clips.filter((c) => c.trackId === trackId);
      if (existingOnTrack.length > 0) {
        startSec = Math.max(...existingOnTrack.map((c) => c.startSec + c.durationSec));
      }

      const newClip: EditorClip = {
        id: `clip-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
        trackId,
        name: res.fileName,
        startSec,
        offsetSec: 0,
        durationSec: left.length / res.sampleRate,
        sampleRate: res.sampleRate,
        left,
        right,
        gainDb: 0,
        fadeInSec: 0,
        fadeOutSec: 0,
        sourcePath: filePath,
      };
      setClips((prev) => [...prev, newClip]);
      setSelectedClipId(newClip.id);
      setSubView('daw');
      setStatusNotice({
        text: isEn
          ? `Imported "${res.fileName}" (${formatShortDuration(newClip.durationSec)})`
          : `"${res.fileName}" editöre eklendi (${formatShortDuration(newClip.durationSec)})`,
      });
    },
    [clips, tracks, pushUndo, setTracks, setClips, isEn]
  );

  const handleImportDialog = async () => {
    const paths = await window.telmic?.pickMediaFiles('all', true);
    if (!paths || paths.length === 0) return;
    for (let i = 0; i < paths.length; i++) {
      await importMediaFilePath(paths[i], tracks[Math.min(i, Math.max(0, tracks.length - 1))]?.id);
    }
  };

  // ---- Track Operations ----
  const addTrack = () => {
    pushUndo();
    const idx = tracks.length;
    setTracks((prev) => [
      ...prev,
      {
        id: `tr-${Date.now()}`,
        name: isEn ? `Track ${idx + 1}` : `Kanal ${idx + 1}`,
        volumeDb: 0,
        pan: 0,
        muted: false,
        solo: false,
        viewMode: 'waveform',
        accent: TRACK_ACCENTS[idx % TRACK_ACCENTS.length],
      },
    ]);
  };

  const removeTrack = (trackId: string) => {
    if (tracks.length <= 1) return;
    pushUndo();
    setTracks((prev) => prev.filter((t) => t.id !== trackId));
    setClips((prev) => prev.filter((c) => c.trackId !== trackId));
  };

  // ---- Clip Operations ----
  const splitClipAt = useCallback(
    (clipId: string, splitSec: number) => {
      const c = clips.find((x) => x.id === clipId);
      if (!c) return;
      const rel = splitSec - c.startSec;
      if (rel <= 0.04 || rel >= c.durationSec - 0.04) return;
      pushUndo();

      const leftClip: EditorClip = {
        ...c,
        durationSec: rel,
        fadeOutSec: Math.min(c.fadeOutSec, rel * 0.4),
      };
      const rightClip: EditorClip = {
        ...c,
        id: `clip-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
        name: `${c.name} (2)`,
        startSec: c.startSec + rel,
        offsetSec: c.offsetSec + rel,
        durationSec: c.durationSec - rel,
        fadeInSec: Math.min(c.fadeInSec, (c.durationSec - rel) * 0.4),
      };

      setClips((prev) => prev.flatMap((x) => (x.id === c.id ? [leftClip, rightClip] : [x])));
      setSelectedClipId(rightClip.id);
    },
    [clips, pushUndo, setClips]
  );

  const handleSplitAtPlayhead = useCallback(() => {
    const target =
      (selectedClip && playheadSec > selectedClip.startSec + 0.04 && playheadSec < selectedClip.startSec + selectedClip.durationSec - 0.04
        ? selectedClip
        : clips.find((c) => playheadSec > c.startSec + 0.04 && playheadSec < c.startSec + c.durationSec - 0.04)) || null;
    if (target) splitClipAt(target.id, playheadSec);
  }, [selectedClip, clips, playheadSec, splitClipAt]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedClip) return;
    pushUndo();
    setClips((prev) => prev.filter((c) => c.id !== selectedClip.id));
    setSelectedClipId(null);
  }, [selectedClip, pushUndo, setClips]);

  const handleDuplicateSelected = useCallback(() => {
    if (!selectedClip) return;
    pushUndo();
    const copy: EditorClip = {
      ...selectedClip,
      id: `clip-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      name: `${selectedClip.name} (Copy)`,
      startSec: selectedClip.startSec + selectedClip.durationSec + 0.15,
      left: new Float32Array(selectedClip.left),
      right: new Float32Array(selectedClip.right),
    };
    setClips((prev) => [...prev, copy]);
    setSelectedClipId(copy.id);
  }, [selectedClip, pushUndo, setClips]);

  // ---- Materialize active trimmed portion of selectedClip (or exact selected region!) ----
  const getActiveClipAndRange = (): {
    clip: EditorClip;
    sampleStart: number;
    sampleEnd: number;
    isPartialRegion: boolean;
  } | null => {
    const c = selectedClip || clips[0];
    if (!c) return null;
    const clipStartSample = Math.max(0, Math.round(c.offsetSec * c.sampleRate));
    const clipEndSample = Math.min(c.left.length, Math.round((c.offsetSec + c.durationSec) * c.sampleRate));

    if (selection) {
      const sA = Math.min(selection.start, selection.end);
      const sB = Math.max(selection.start, selection.end);
      const ovA = Math.max(sA, c.startSec);
      const ovB = Math.min(sB, c.startSec + c.durationSec);
      if (ovB - ovA > 0.02) {
        const regStart = Math.max(clipStartSample, Math.round((c.offsetSec + (ovA - c.startSec)) * c.sampleRate));
        const regEnd = Math.min(clipEndSample, Math.round((c.offsetSec + (ovB - c.startSec)) * c.sampleRate));
        if (regEnd > regStart) {
          return { clip: c, sampleStart: regStart, sampleEnd: regEnd, isPartialRegion: true };
        }
      }
    }
    return { clip: c, sampleStart: clipStartSample, sampleEnd: clipEndSample, isPartialRegion: false };
  };

  // Replace processed samples back into the clip (supports length-changing transforms like Silence Cut or Tempo!)
  const commitProcessedClipSamples = (
    clip: EditorClip,
    sampleStart: number,
    sampleEnd: number,
    newL: Float32Array,
    newR: Float32Array,
    isPartialRegion: boolean
  ) => {
    pushUndo();
    const oldStart = Math.max(0, Math.round(clip.offsetSec * clip.sampleRate));
    const oldEnd = Math.min(clip.left.length, Math.round((clip.offsetSec + clip.durationSec) * clip.sampleRate));

    let finalL: Float32Array;
    let finalR: Float32Array;

    if (!isPartialRegion) {
      finalL = newL;
      finalR = newR;
    } else {
      const preLen = Math.max(0, sampleStart - oldStart);
      const postLen = Math.max(0, oldEnd - sampleEnd);
      finalL = new Float32Array(preLen + newL.length + postLen);
      finalR = new Float32Array(preLen + newR.length + postLen);
      if (preLen > 0) {
        finalL.set(clip.left.subarray(oldStart, sampleStart), 0);
        finalR.set(clip.right.subarray(oldStart, sampleStart), 0);
      }
      finalL.set(newL, preLen);
      finalR.set(newR, preLen);
      if (postLen > 0) {
        finalL.set(clip.left.subarray(sampleEnd, oldEnd), preLen + newL.length);
        finalR.set(clip.right.subarray(sampleEnd, oldEnd), preLen + newR.length);
      }
    }

    const updated: EditorClip = {
      ...clip,
      left: finalL,
      right: finalR,
      offsetSec: 0,
      durationSec: finalL.length / clip.sampleRate,
    };
    setClips((prev) => prev.map((x) => (x.id === clip.id ? updated : x)));
    setSelectedClipId(clip.id);
  };

  // ---- Studio Processing Actions ----
  const runTransform = async (
    label: string,
    fn: (
      segL: Float32Array,
      segR: Float32Array,
      sr: number
    ) => Promise<{ left: Float32Array; right: Float32Array; note?: string }> | { left: Float32Array; right: Float32Array; note?: string }
  ) => {
    const ctx = getActiveClipAndRange();
    if (!ctx) return;
    stopPlayback();
    setBusyMsg(label);
    await new Promise((r) => setTimeout(r, 20)); // allow UI spinner paint
    try {
      const segL = ctx.clip.left.slice(ctx.sampleStart, ctx.sampleEnd);
      const segR = ctx.clip.right.slice(ctx.sampleStart, ctx.sampleEnd);
      const out = await fn(segL, segR, ctx.clip.sampleRate);
      commitProcessedClipSamples(ctx.clip, ctx.sampleStart, ctx.sampleEnd, out.left, out.right, ctx.isPartialRegion);
      setStatusNotice({ text: out.note || `${label} ✓` });
    } catch (err) {
      setStatusNotice({ text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyMsg('');
    }
  };

  const handleTrimToSelection = () => {
    const ctx = getActiveClipAndRange();
    if (!ctx || !ctx.isPartialRegion) {
      setStatusNotice({ text: isEn ? 'Select a time region first (drag on ruler or use Region tool).' : 'Önce bir zaman bölgesi seç (cetvelde sürükle veya Bölge Seç aracını kullan).' });
      return;
    }
    pushUndo();
    const newL = ctx.clip.left.slice(ctx.sampleStart, ctx.sampleEnd);
    const newR = ctx.clip.right.slice(ctx.sampleStart, ctx.sampleEnd);
    const relOffsetSec = (ctx.sampleStart - Math.round(ctx.clip.offsetSec * ctx.clip.sampleRate)) / ctx.clip.sampleRate;
    setClips((prev) =>
      prev.map((x) =>
        x.id === ctx.clip.id
          ? {
              ...x,
              startSec: x.startSec + Math.max(0, relOffsetSec),
              offsetSec: 0,
              durationSec: newL.length / x.sampleRate,
              left: newL,
              right: newR,
            }
          : x
      )
    );
    setSelection(null);
    setStatusNotice({ text: isEn ? 'Trimmed clip to selection.' : 'Klip seçili bölgeye kırpıldı.' });
  };

  const handleCutRegionClose = () => {
    const ctx = getActiveClipAndRange();
    if (!ctx || !ctx.isPartialRegion) {
      setStatusNotice({ text: isEn ? 'Highlight a region to cut first.' : 'Önce kesilecek bölgeyi işaretle.' });
      return;
    }
    commitProcessedClipSamples(ctx.clip, ctx.sampleStart, ctx.sampleEnd, new Float32Array(0), new Float32Array(0), true);
    setSelection(null);
    setStatusNotice({ text: isEn ? 'Cut selected region and closed gap.' : 'Seçili bölge kesildi ve boşluk birleştirildi.' });
  };

  const handleSilenceRegion = () => {
    runTransform(isEn ? 'Silencing selection' : 'Bölge sessizleştiriliyor', (l, r) => ({
      left: new Float32Array(l.length),
      right: new Float32Array(r.length),
    }));
  };

  const handleFfmpegClipFx = (
    effect:
      | 'pitchTempo'
      | 'loudnorm'
      | 'vocalRemove'
      | 'vocalIsolate'
      | 'radioFx'
      | 'telephoneFx'
      | 'studioEcho'
      | 'bassWarmth',
    label: string,
    extra?: { pitchSemitones?: number; tempoRatio?: number; targetLufs?: number }
  ) => {
    runTransform(label, async (l, r, sr) => {
      if (!window.telmic) throw new Error('FFmpeg IPC unavailable');
      const res = await window.telmic.applyFfmpegFx({
        pcmBuffer: interleaveStereoFloat32(l, r),
        sampleRate: sr,
        channels: 2,
        effect,
        ...extra,
      });
      if (!res.ok || !res.pcmBuffer) throw new Error(res.error || 'FFmpeg FX failed');
      return deinterleaveStereoFloat32(res.pcmBuffer);
    });
  };

  // ---- Export Mixdown Modal Action ----
  const handleExportMixdown = async () => {
    if (!window.telmic || clips.length === 0) return;
    const meta = getFormatMeta(expFormat);
    const stamp = new Date().toISOString().slice(0, 10);
    const outPath = await window.telmic.pickSavePath(`TelMic_Mix_${stamp}.${meta.ext}`, meta.ext);
    if (!outPath) return;

    setBusyMsg(isEn ? `Exporting ${meta.label}...` : `${meta.label} dışa aktarılıyor...`);
    const rStart = expOnlySelection && selection ? Math.min(selection.start, selection.end) : 0;
    const rEnd = expOnlySelection && selection ? Math.max(selection.start, selection.end) : contentDuration;
    const mix = renderTimelineMixdown(tracks, clips, 48000, rStart, rEnd);
    const pcmBuffer = interleaveStereoFloat32(mix.left, mix.right);

    const res = await window.telmic.encodeAudioFromPcm({
      pcmBuffer,
      inputSampleRate: mix.sampleRate,
      inputChannels: 2,
      outputPath: outPath,
      format: expFormat,
      sampleRate: expSampleRate,
      channels: expChannels,
      bitrateKbps: expBitrate,
      normalizeLufs: expNormalize === 'none' ? null : Number(expNormalize),
    });
    setBusyMsg('');
    setExportOpen(false);
    if (res.ok) {
      setStatusNotice({
        text: isEn
          ? `Exported ${meta.ext.toUpperCase()} (${((res.sizeBytes || 0) / 1048576).toFixed(2)} MB)`
          : `${meta.ext.toUpperCase()} dışa aktarıldı (${((res.sizeBytes || 0) / 1048576).toFixed(2)} MB)`,
        path: res.outputPath,
      });
    } else {
      setStatusNotice({ text: res.error || 'Export error' });
    }
  };

  // ---- Keyboard Shortcuts inside DAW Editor ----
  useEffect(() => {
    if (subView !== 'daw') return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicateSelected();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selection && selectedClip) {
          e.preventDefault();
          handleCutRegionClose();
        } else if (selectedClip) {
          e.preventDefault();
          handleDeleteSelected();
        }
      } else if (e.key.toLowerCase() === 's' && !e.ctrlKey) {
        e.preventDefault();
        handleSplitAtPlayhead();
      } else if (e.key.toLowerCase() === 'v') {
        setTool('select');
      } else if (e.key.toLowerCase() === 'c' && !e.ctrlKey) {
        setTool('razor');
      } else if (e.key.toLowerCase() === 'r') {
        setTool('region');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [subView, togglePlay, handleUndo, handleRedo, handleDuplicateSelected, handleDeleteSelected, handleSplitAtPlayhead, selection, selectedClip]);

  // ---- High-DPI Multi-Track Timeline Canvas Renderer (Waveform + Real FFT Spectrogram!) ----
  const canvasWidth = Math.max(780, Math.ceil(totalDuration * pxPerSec) + 80);
  const canvasHeight = RULER_H + Math.max(1, tracks.length) * TRACK_H;

  useEffect(() => {
    if (subView !== 'daw') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvasWidth * dpr);
    canvas.height = Math.round(canvasHeight * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1) Background & track lanes
    ctx.fillStyle = '#0f1115';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    for (let t = 0; t < tracks.length; t++) {
      const y0 = RULER_H + t * TRACK_H;
      ctx.fillStyle = t % 2 === 0 ? '#111419' : '#14171d';
      ctx.fillRect(0, y0, canvasWidth, TRACK_H);
      ctx.strokeStyle = '#1f242e';
      ctx.beginPath();
      ctx.moveTo(0, y0 + TRACK_H - 0.5);
      ctx.lineTo(canvasWidth, y0 + TRACK_H - 0.5);
      ctx.stroke();

      // Center zero line
      ctx.strokeStyle = 'rgba(255,255,255,0.04)';
      ctx.beginPath();
      ctx.moveTo(0, y0 + TRACK_H * 0.5);
      ctx.lineTo(canvasWidth, y0 + TRACK_H * 0.5);
      ctx.stroke();
    }

    // 2) Adaptive grid & time ruler
    ctx.fillStyle = '#16191f';
    ctx.fillRect(0, 0, canvasWidth, RULER_H);
    ctx.strokeStyle = '#262b35';
    ctx.beginPath();
    ctx.moveTo(0, RULER_H - 0.5);
    ctx.lineTo(canvasWidth, RULER_H - 0.5);
    ctx.stroke();

    const stepSec = pxPerSec >= 180 ? 0.5 : pxPerSec >= 75 ? 1 : pxPerSec >= 32 ? 2 : pxPerSec >= 14 ? 5 : 10;
    ctx.font = '10px "Segoe UI", monospace';
    ctx.textBaseline = 'top';
    for (let s = 0; s <= totalDuration; s += stepSec) {
      const x = Math.round(s * pxPerSec) + 0.5;
      ctx.strokeStyle = 'rgba(255,255,255,0.04)';
      ctx.beginPath();
      ctx.moveTo(x, RULER_H);
      ctx.lineTo(x, canvasHeight);
      ctx.stroke();

      ctx.strokeStyle = '#3b4250';
      ctx.beginPath();
      ctx.moveTo(x, RULER_H - 8);
      ctx.lineTo(x, RULER_H);
      ctx.stroke();

      ctx.fillStyle = '#8b93a2';
      const label = stepSec < 1 ? `${s.toFixed(1)}s` : formatShortDuration(s);
      ctx.fillText(label, x + 4, 6);
    }

    // 3) Render clips per track
    const trackIndexMap = new Map(tracks.map((tr, i) => [tr.id, { tr, idx: i }]));
    for (const clip of clips) {
      const entry = trackIndexMap.get(clip.trackId);
      if (!entry) continue;
      const { tr, idx } = entry;
      const x0 = clip.startSec * pxPerSec;
      const w = Math.max(4, clip.durationSec * pxPerSec);
      const y0 = RULER_H + idx * TRACK_H + 4;
      const h = TRACK_H - 8;
      const isSel = clip.id === selectedClipId;
      const headH = 18;
      const waveY = y0 + headH;
      const waveH = h - headH - 2;

      // Clip container
      ctx.fillStyle = isSel ? '#1c2638' : '#181c23';
      ctx.fillRect(x0, y0, w, h);

      // Clip title header strip
      ctx.fillStyle = isSel ? 'rgba(77,140,244,0.34)' : 'rgba(255,255,255,0.05)';
      ctx.fillRect(x0, y0, w, headH);

      // Waveform OR Real FFT Spectrogram!
      const gainLin = Math.pow(10, (clip.gainDb || 0) / 20);
      const startSample = Math.max(0, Math.floor(clip.offsetSec * clip.sampleRate));
      const visSamples = Math.max(1, Math.floor(clip.durationSec * clip.sampleRate));
      const maxBuf = Math.min(clip.left.length, clip.right.length);

      ctx.save();
      ctx.beginPath();
      ctx.rect(x0 + 1, waveY, Math.max(1, w - 2), waveH);
      ctx.clip();

      if (tr.viewMode === 'spectrogram') {
        // Real STFT Spectrogram rendering (256-pt Hann FFT!)
        const colW = Math.max(2, Math.floor(w / Math.min(260, Math.max(24, w / 2))));
        const fftSize = 256;
        const winBuf = new Float32Array(fftSize);
        const bins = fftSize >> 1;
        for (let px = 0; px < w; px += colW) {
          const frac = px / w;
          const center = startSample + Math.floor(frac * visSamples);
          for (let k = 0; k < fftSize; k++) {
            const si = center + k;
            winBuf[k] = si >= 0 && si < maxBuf ? 0.5 * (clip.left[si] + clip.right[si]) * gainLin : 0;
          }
          const mags = computeFftMagnitudes(winBuf, fftSize);
          const rows = 28;
          const rowH = waveH / rows;
          for (let r = 0; r < rows; r++) {
            // Log-like frequency bin mapping so speech fundamentals & harmonics look crystal clear!
            const bFrac = Math.pow(r / rows, 1.65);
            const bin = Math.min(bins - 1, Math.floor(bFrac * (bins - 1)));
            const v = mags[bin];
            if (v < 0.08) continue;
            const red = Math.round(v > 0.65 ? 240 : v * 120);
            const grn = Math.round(v > 0.45 ? 160 + (v - 0.45) * 140 : v * 210);
            const blu = Math.round(70 + (1 - Math.abs(v - 0.45)) * 180);
            ctx.fillStyle = `rgba(${red},${grn},${blu},${(0.2 + v * 0.8).toFixed(2)})`;
            ctx.fillRect(x0 + px, waveY + waveH - (r + 1) * rowH, colW + 0.5, rowH + 0.5);
          }
        }
      } else {
        // Hi-Res Min/Max Stereo Waveform
        const midY = waveY + waveH * 0.5;
        const halfH = waveH * 0.46;
        const spp = Math.max(1, visSamples / w);
        ctx.fillStyle = tr.muted ? 'rgba(130,138,150,0.45)' : isSel ? '#74aaf8' : tr.accent;

        for (let px = 0; px < w; px++) {
          const s0 = startSample + Math.floor(px * spp);
          const s1 = Math.min(maxBuf, startSample + Math.max(s0 - startSample + 1, Math.floor((px + 1) * spp)));
          if (s0 >= maxBuf) break;
          let minV = 0;
          let maxV = 0;
          const stride = Math.max(1, Math.floor((s1 - s0) / 36));
          for (let k = s0; k < s1; k += stride) {
            const v = 0.5 * (clip.left[k] + clip.right[k]) * gainLin;
            if (v < minV) minV = v;
            if (v > maxV) maxV = v;
          }
          // Visual fade envelope preview
          const tRel = (px / w) * clip.durationSec;
          let fEnv = 1;
          if (clip.fadeInSec > 0.001 && tRel < clip.fadeInSec) fEnv *= tRel / clip.fadeInSec;
          if (clip.fadeOutSec > 0.001 && clip.durationSec - tRel < clip.fadeOutSec) {
            fEnv *= Math.max(0, (clip.durationSec - tRel) / clip.fadeOutSec);
          }
          const top = midY - Math.min(1, maxV * fEnv) * halfH;
          const bot = midY - Math.max(-1, minV * fEnv) * halfH;
          ctx.fillRect(x0 + px, top, 1, Math.max(1.2, bot - top));
        }
      }

      // Visual Fade-In / Fade-Out diagonal overlay
      if (clip.fadeInSec > 0.01) {
        const fw = Math.min(w, clip.fadeInSec * pxPerSec);
        ctx.fillStyle = 'rgba(0,0,0,0.42)';
        ctx.beginPath();
        ctx.moveTo(x0, waveY);
        ctx.lineTo(x0 + fw, waveY);
        ctx.lineTo(x0, waveY + waveH);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#9ac0fa';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x0, waveY + waveH);
        ctx.lineTo(x0 + fw, waveY);
        ctx.stroke();
      }
      if (clip.fadeOutSec > 0.01) {
        const fw = Math.min(w, clip.fadeOutSec * pxPerSec);
        ctx.fillStyle = 'rgba(0,0,0,0.42)';
        ctx.beginPath();
        ctx.moveTo(x0 + w, waveY);
        ctx.lineTo(x0 + w - fw, waveY);
        ctx.lineTo(x0 + w, waveY + waveH);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#9ac0fa';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x0 + w - fw, waveY);
        ctx.lineTo(x0 + w, waveY + waveH);
        ctx.stroke();
      }

      // Clip title label
      ctx.fillStyle = isSel ? '#ffffff' : '#cfd5e0';
      ctx.font = '600 10.5px "Segoe UI", sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        `${clip.name}${Math.abs(clip.gainDb) >= 0.1 ? ` (${clip.gainDb > 0 ? '+' : ''}${clip.gainDb.toFixed(1)}dB)` : ''}`,
        x0 + 6,
        y0 + headH * 0.5
      );
      ctx.restore();

      // Clip border + top corner fade handles
      ctx.strokeStyle = isSel ? '#4d8cf4' : '#303744';
      ctx.lineWidth = isSel ? 1.5 : 1;
      ctx.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);

      if (isSel && w > 26) {
        ctx.fillStyle = '#eceef2';
        ctx.fillRect(x0 + Math.min(w - 6, clip.fadeInSec * pxPerSec), y0 + 2, 6, 6);
        ctx.fillRect(x0 + w - 6 - Math.min(w - 6, clip.fadeOutSec * pxPerSec), y0 + 2, 6, 6);
      }
    }

    // 4) Selection highlight overlay
    if (selection) {
      const xA = Math.min(selection.start, selection.end) * pxPerSec;
      const xB = Math.max(selection.start, selection.end) * pxPerSec;
      ctx.fillStyle = 'rgba(77, 140, 244, 0.17)';
      ctx.fillRect(xA, RULER_H, Math.max(1, xB - xA), canvasHeight - RULER_H);
      ctx.strokeStyle = 'rgba(77, 140, 244, 0.7)';
      ctx.lineWidth = 1;
      ctx.strokeRect(xA + 0.5, RULER_H + 0.5, Math.max(1, xB - xA), canvasHeight - RULER_H - 1);
    }

    // 5) Playhead cursor
    const pxPlay = playheadSec * pxPerSec;
    ctx.strokeStyle = '#eceef2';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pxPlay + 0.5, 0);
    ctx.lineTo(pxPlay + 0.5, canvasHeight);
    ctx.stroke();

    ctx.fillStyle = '#4d8cf4';
    ctx.beginPath();
    ctx.moveTo(pxPlay - 6, 0);
    ctx.lineTo(pxPlay + 6, 0);
    ctx.lineTo(pxPlay + 6, 9);
    ctx.lineTo(pxPlay, 15);
    ctx.lineTo(pxPlay - 6, 9);
    ctx.closePath();
    ctx.fill();
  }, [subView, tracks, clips, selectedClipId, pxPerSec, playheadSec, selection, canvasWidth, canvasHeight, totalDuration]);

  // ---- Canvas Mouse Interactions (Drag, Trim, Fade, Split, Scrub, Region Select) ----
  const getCanvasCoords = (ev: MouseEvent | React.MouseEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = Math.max(0, ev.clientX - rect.left);
    const y = Math.max(0, ev.clientY - rect.top);
    const sec = x / pxPerSec;
    const trackIdx = Math.floor((y - RULER_H) / TRACK_H);
    return { x, y, sec, trackIdx };
  };

  const handleCanvasMouseDown = (ev: React.MouseEvent) => {
    if (!canvasRef.current) return;
    ev.preventDefault();
    const { x, y, sec, trackIdx } = getCanvasCoords(ev);

    // Clicked in Ruler -> move playhead (or Shift+drag region)
    if (y <= RULER_H) {
      if (ev.shiftKey) {
        dragStateRef.current = {
          kind: 'region',
          startX: x, startY: y, anchorSec: sec,
          origStartSec: 0, origOffsetSec: 0, origDurSec: 0, origTrackId: '', origFadeIn: 0, origFadeOut: 0, snapshotSaved: false,
        };
        setSelection({ start: sec, end: sec });
      } else {
        setPlayheadSec(sec);
        dragStateRef.current = {
          kind: 'playhead',
          startX: x, startY: y, anchorSec: sec,
          origStartSec: 0, origOffsetSec: 0, origDurSec: 0, origTrackId: '', origFadeIn: 0, origFadeOut: 0, snapshotSaved: false,
        };
      }
      return;
    }

    // Region Select tool OR Shift-drag anywhere in track area
    if (tool === 'region' || ev.shiftKey) {
      setPlayheadSec(sec);
      setSelection({ start: sec, end: sec });
      dragStateRef.current = {
        kind: 'region',
        startX: x, startY: y, anchorSec: sec,
        origStartSec: 0, origOffsetSec: 0, origDurSec: 0, origTrackId: '', origFadeIn: 0, origFadeOut: 0, snapshotSaved: false,
      };
      return;
    }

    // Hit-test clip under cursor
    const tr = tracks[trackIdx];
    const hitClip = tr
      ? clips.find((c) => c.trackId === tr.id && sec >= c.startSec && sec <= c.startSec + c.durationSec)
      : undefined;

    if (!hitClip) {
      setSelectedClipId(null);
      setSelection(null);
      setPlayheadSec(sec);
      return;
    }

    // Razor tool -> instant split!
    if (tool === 'razor') {
      splitClipAt(hitClip.id, sec);
      return;
    }

    setSelectedClipId(hitClip.id);
    const clipX0 = hitClip.startSec * pxPerSec;
    const clipX1 = (hitClip.startSec + hitClip.durationSec) * pxPerSec;
    const clipY0 = RULER_H + trackIdx * TRACK_H + 4;

    // Fade-in / Fade-out corner handle hit-test
    const fadeInX = clipX0 + hitClip.fadeInSec * pxPerSec;
    const fadeOutX = clipX1 - hitClip.fadeOutSec * pxPerSec;
    let kind: 'move' | 'trimL' | 'trimR' | 'fadeIn' | 'fadeOut' = 'move';
    if (y - clipY0 < 14 && Math.abs(x - fadeInX) < 10) kind = 'fadeIn';
    else if (y - clipY0 < 14 && Math.abs(x - fadeOutX) < 10) kind = 'fadeOut';
    else if (Math.abs(x - clipX0) < 9) kind = 'trimL';
    else if (Math.abs(x - clipX1) < 9) kind = 'trimR';

    dragStateRef.current = {
      kind,
      clipId: hitClip.id,
      startX: x,
      startY: y,
      anchorSec: sec,
      origStartSec: hitClip.startSec,
      origOffsetSec: hitClip.offsetSec,
      origDurSec: hitClip.durationSec,
      origTrackId: hitClip.trackId,
      origFadeIn: hitClip.fadeInSec,
      origFadeOut: hitClip.fadeOutSec,
      snapshotSaved: false,
    };
  };

  useEffect(() => {
    const onMove = (ev: MouseEvent) => {
      const st = dragStateRef.current;
      if (!st || !canvasRef.current) return;
      const { sec, trackIdx } = getCanvasCoords(ev);

      if (st.kind === 'playhead') {
        setPlayheadSec(Math.max(0, sec));
        return;
      }
      if (st.kind === 'region') {
        setSelection({ start: st.anchorSec, end: Math.max(0, sec) });
        return;
      }

      if (!st.snapshotSaved) {
        st.snapshotSaved = true;
        pushUndo();
      }

      const dSec = sec - st.anchorSec;
      setClips((prev) =>
        prev.map((c) => {
          if (c.id !== st.clipId) return c;
          const srcDur = c.left.length / c.sampleRate;
          if (st.kind === 'move') {
            const nextTrack = tracks[Math.max(0, Math.min(tracks.length - 1, trackIdx))]?.id || st.origTrackId;
            return { ...c, startSec: Math.max(0, st.origStartSec + dSec), trackId: nextTrack };
          }
          if (st.kind === 'trimL') {
            const maxDelta = st.origDurSec - 0.08;
            const minDelta = -st.origOffsetSec;
            const clamped = Math.max(minDelta, Math.min(maxDelta, dSec));
            return {
              ...c,
              startSec: Math.max(0, st.origStartSec + clamped),
              offsetSec: st.origOffsetSec + clamped,
              durationSec: st.origDurSec - clamped,
            };
          }
          if (st.kind === 'trimR') {
            const maxDur = srcDur - st.origOffsetSec;
            return {
              ...c,
              durationSec: Math.max(0.08, Math.min(maxDur, st.origDurSec + dSec)),
            };
          }
          if (st.kind === 'fadeIn') {
            return {
              ...c,
              fadeInSec: Math.max(0, Math.min(c.durationSec * 0.6, st.origFadeIn + dSec)),
            };
          }
          if (st.kind === 'fadeOut') {
            return {
              ...c,
              fadeOutSec: Math.max(0, Math.min(c.durationSec * 0.6, st.origFadeOut - dSec)),
            };
          }
          return c;
        })
      );
    };

    const onUp = () => {
      if (dragStateRef.current?.kind === 'region') {
        setSelection((cur) => (cur && Math.abs(cur.end - cur.start) < 0.03 ? null : cur));
      }
      dragStateRef.current = null;
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [tracks, pxPerSec, pushUndo, setClips]);

  const getEditorMixPcmForToolbox = () => {
    if (clips.length === 0) return null;
    const mix = renderTimelineMixdown(tracks, clips, 48000, 0, contentDuration);
    return {
      pcmBuffer: interleaveStereoFloat32(mix.left, mix.right),
      sampleRate: mix.sampleRate,
      channels: 2 as const,
    };
  };

  const expMeta = getFormatMeta(expFormat);

  return (
    <div className="editor-root">
      {/* Top Sub-Header: DAW vs Video/Format Toolbox + Live Studio Recorder Bar */}
      <div className="editor-header-bar">
        <div className="toolbar-group">
          <div className="segmented">
            <button className={subView === 'daw' ? 'active' : ''} onClick={() => setSubView('daw')}>
              <Sliders size={12} style={{ marginRight: 5 }} />
              {isEn ? 'Multi-Track Audio Editor (DAW)' : 'Çok Kanallı Ses Editörü (DAW)'}
            </button>
            <button className={subView === 'toolbox' ? 'active' : ''} onClick={() => setSubView('toolbox')}>
              <Wrench size={12} style={{ marginRight: 5 }} />
              {isEn ? 'Video & Format Toolbox (MP4 / Convert)' : 'Video & Format Araç Kutusu (MP4 / Dönüştür)'}
            </button>
          </div>

          {subView === 'daw' && (
            <>
              <button className="btn btn-xs" onClick={handleImportDialog}>
                <Upload size={12} />
                <span>{isEn ? 'Import Audio / Video' : '+ Ses / Video Ekle'}</span>
              </button>
              <button className="btn btn-xs" onClick={addTrack}>
                <Plus size={12} />
                <span>{isEn ? 'Track' : 'Kanal'}</span>
              </button>
            </>
          )}
        </div>

        {/* Live Recording Format & Dual Rec Bar */}
        <div className="toolbar-group">
          <SmartTooltip tipKey="editor.recFormat">
            <select
              className="studio-select"
              value={recFormat}
              disabled={recording}
              onChange={(e) => setRecFormat(e.target.value as AudioExportFormat)}
              style={{ fontSize: 11.5 }}
            >
              {AUDIO_EXPORT_FORMATS.map((f) => (
                <option key={f.id} value={f.id}>
                  REC: {f.label}
                </option>
              ))}
            </select>
          </SmartTooltip>

          <SmartTooltip tipKey="editor.dualRec">
            <button
              className={`btn btn-xs ${recDual ? 'btn-active' : ''}`}
              disabled={recording}
              onClick={() => setRecDual(!recDual)}
            >
              <Layers size={12} />
              <span>{isEn ? 'Dual (Raw+FX)' : 'Çift Kayıt (Ham+FX)'}</span>
            </button>
          </SmartTooltip>

          <button
            className={`btn btn-xs ${recAutoSave ? 'btn-active' : ''}`}
            disabled={recording}
            onClick={() => setRecAutoSave(!recAutoSave)}
            title={isEn ? 'Auto-save recording to folder when stopped' : 'Durdurunca seçili formatta otomatik kaydet'}
          >
            <span>{isEn ? 'Auto-Save' : 'Oto Kaydet'}</span>
          </button>

          <button
            className={`btn btn-xs ${recording ? 'btn-rec-live' : 'btn-danger'}`}
            onClick={onToggleRecord}
          >
            {recording ? <Square size={11} fill="currentColor" /> : <Circle size={11} fill="currentColor" />}
            <span>
              {recording ? formatShortDuration(recordingSec) : isEn ? 'Record' : 'Kayıt Al'}
            </span>
          </button>

          {recordingsDir && (
            <button
              className="btn btn-xs"
              onClick={() => window.telmic?.openPathInFolder(recordingsDir)}
              title={recordingsDir}
            >
              <FolderOpen size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Busy / Notice Strip */}
      {(busyMsg || statusNotice) && (
        <div className="editor-status-strip">
          {busyMsg ? (
            <span style={{ color: '#9ac0fa', fontWeight: 600 }}>⏳ {busyMsg}</span>
          ) : (
            <>
              <span style={{ color: '#d0d6e0' }}>{statusNotice?.text}</span>
              <div style={{ display: 'flex', gap: 6 }}>
                {statusNotice?.path && (
                  <button className="btn btn-xs" onClick={() => window.telmic?.openPathInFolder(statusNotice.path!)}>
                    <FolderOpen size={12} />
                    <span>{isEn ? 'Open Folder' : 'Klasörde Göster'}</span>
                  </button>
                )}
                <button className="btn btn-xs" onClick={() => setStatusNotice(null)}>×</button>
              </div>
            </>
          )}
        </div>
      )}

      {/* SUBVIEW A: VIDEO & FORMAT TOOLBOX */}
      {subView === 'toolbox' ? (
        <div className="editor-scroll-body">
          <AvToolboxPanel
            hasEditorMix={clips.length > 0}
            editorMixDurationSec={contentDuration}
            getEditorMixPcm={getEditorMixPcmForToolbox}
            onImportDecodedToEditor={(fp) => importMediaFilePath(fp)}
          />
        </div>
      ) : (
        /* SUBVIEW B: PRO MULTI-TRACK DAW EDITOR */
        <div className="daw-container">
          {/* DAW Transport & Tools Toolbar */}
          <div className="daw-transport-bar">
            <div className="toolbar-group">
              <button className="btn btn-xs" onClick={() => { stopPlayback(); setPlayheadSec(0); }} title="Rewind">
                <RotateCcw size={12} />
              </button>
              <button className="btn btn-xs btn-primary" onClick={togglePlay} disabled={clips.length === 0}>
                {isPlaying ? <Pause size={12} /> : <Play size={12} />}
                <span>{isPlaying ? (isEn ? 'Pause' : 'Duraklat') : (isEn ? 'Play' : 'Oynat')}</span>
              </button>
              <button className="btn btn-xs" onClick={stopPlayback} disabled={!isPlaying}>
                <Square size={11} />
              </button>
              <button
                className={`btn btn-xs ${loopEnabled ? 'btn-active' : ''}`}
                onClick={() => setLoopEnabled(!loopEnabled)}
                title={isEn ? 'Loop Playback / Selection' : 'Döngüde Oynat'}
              >
                <Repeat size={12} />
              </button>

              <span className="daw-timecode">
                {formatTimecode(playheadSec)} / {formatTimecode(contentDuration)}
              </span>
            </div>

            <div className="toolbar-group">
              <div className="segmented">
                <button className={tool === 'select' ? 'active' : ''} onClick={() => setTool('select')} title="V">
                  <MousePointer size={11} style={{ marginRight: 4 }} />
                  {isEn ? 'Select' : 'Seç / Taşı'}
                </button>
                <button className={tool === 'razor' ? 'active' : ''} onClick={() => setTool('razor')} title="C">
                  <Scissors size={11} style={{ marginRight: 4 }} />
                  {isEn ? 'Split' : 'Jilet'}
                </button>
                <button className={tool === 'region' ? 'active' : ''} onClick={() => setTool('region')} title="R">
                  <TextSelect size={11} style={{ marginRight: 4 }} />
                  {isEn ? 'Region' : 'Bölge Seç'}
                </button>
              </div>

              <button className="btn btn-xs" onClick={handleSplitAtPlayhead} disabled={clips.length === 0} title="Split at playhead (S)">
                <Scissors size={12} />
                <span>{isEn ? 'Split (S)' : 'Böl (S)'}</span>
              </button>
              <button className="btn btn-xs" onClick={handleDuplicateSelected} disabled={!selectedClip} title="Ctrl+D">
                <Copy size={12} />
              </button>
              <button className="btn btn-xs btn-danger" onClick={handleDeleteSelected} disabled={!selectedClip} title="Delete">
                <Trash2 size={12} />
              </button>
              <button className="btn btn-xs" onClick={handleUndo} disabled={undoStack.length === 0} title="Ctrl+Z">
                <Undo2 size={12} />
              </button>
              <button className="btn btn-xs" onClick={handleRedo} disabled={redoStack.length === 0} title="Ctrl+Y">
                <Redo2 size={12} />
              </button>
            </div>

            <div className="toolbar-group">
              <button className="btn btn-xs" onClick={() => setPxPerSec((p) => Math.max(12, p * 0.72))} title="Zoom Out">
                <ZoomOut size={12} />
              </button>
              <button className="btn btn-xs" onClick={() => setPxPerSec((p) => Math.min(480, p * 1.38))} title="Zoom In">
                <ZoomIn size={12} />
              </button>
              <button
                className="btn btn-xs"
                onClick={() => {
                  const w = timelineScrollRef.current?.clientWidth || 820;
                  setPxPerSec(Math.max(14, Math.min(260, (w - 60) / Math.max(2, contentDuration))));
                }}
              >
                {isEn ? 'Fit' : 'Sığdır'}
              </button>

              <button
                className="btn btn-xs"
                disabled={clips.length === 0}
                onClick={() => setSubView('toolbox')}
                title={isEn ? 'Attach current timeline audio mix to an MP4 video' : 'Bu zaman çizelgesindeki miksi bir MP4 videoya ekle'}
              >
                <Film size={12} />
                <span>{isEn ? 'To MP4' : 'MP4\'e Ekle'}</span>
              </button>

              <button
                className="btn btn-xs btn-primary"
                disabled={clips.length === 0}
                onClick={() => setExportOpen(true)}
              >
                <Download size={12} />
                <span>{isEn ? 'Export Audio' : 'Dışa Aktar'}</span>
              </button>
            </div>
          </div>

          {/* Multi-Track Workspace (Track Headers + Scrollable Waveform/Spectrogram Canvas) */}
          <div className="daw-timeline-wrap">
            {/* Left Track Sidebar */}
            <div className="daw-track-headers">
              <div className="daw-corner-cell">
                <span>{tracks.length} {isEn ? 'TRACKS' : 'KANAL'}</span>
                {selection && (
                  <button className="btn btn-xs" style={{ padding: '1px 5px', fontSize: 10 }} onClick={() => setSelection(null)}>
                    {isEn ? 'Clear Sel' : 'Seçimi Sil'}
                  </button>
                )}
              </div>
              {tracks.map((tr) => (
                <div key={tr.id} className="daw-track-header" style={{ height: TRACK_H, borderLeft: `3px solid ${tr.accent}` }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                    <input
                      className="track-name-input"
                      value={tr.name}
                      onChange={(e) =>
                        setTracks((prev) => prev.map((x) => (x.id === tr.id ? { ...x, name: e.target.value } : x)))
                      }
                    />
                    <div style={{ display: 'flex', gap: 3 }}>
                      <button
                        className={`mini-chip ${tr.muted ? 'red' : ''}`}
                        onClick={() =>
                          setTracks((prev) => prev.map((x) => (x.id === tr.id ? { ...x, muted: !x.muted } : x)))
                        }
                      >
                        M
                      </button>
                      <button
                        className={`mini-chip ${tr.solo ? 'amber' : ''}`}
                        onClick={() =>
                          setTracks((prev) => prev.map((x) => (x.id === tr.id ? { ...x, solo: !x.solo } : x)))
                        }
                      >
                        S
                      </button>
                      <button
                        className={`mini-chip ${tr.viewMode === 'spectrogram' ? 'blue' : ''}`}
                        onClick={() =>
                          setTracks((prev) =>
                            prev.map((x) =>
                              x.id === tr.id
                                ? { ...x, viewMode: x.viewMode === 'waveform' ? 'spectrogram' : 'waveform' }
                                : x
                            )
                          )
                        }
                        title={isEn ? 'Toggle Waveform / FFT Spectrogram' : 'Dalga Formu / FFT Spektrogram Geçişi'}
                      >
                        {tr.viewMode === 'spectrogram' ? 'SPEC' : 'WF'}
                      </button>
                      {tracks.length > 1 && (
                        <button className="mini-chip" onClick={() => removeTrack(tr.id)} title="Remove Track">
                          ×
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="track-slider-row">
                    <Volume2 size={11} color="#8b93a2" />
                    <input
                      type="range"
                      className="h-slider"
                      min={-36}
                      max={12}
                      step={0.5}
                      value={tr.volumeDb}
                      onChange={(e) =>
                        setTracks((prev) =>
                          prev.map((x) => (x.id === tr.id ? { ...x, volumeDb: Number(e.target.value) } : x))
                        )
                      }
                    />
                    <span className="track-val">{tr.volumeDb > 0 ? `+${tr.volumeDb}` : tr.volumeDb}dB</span>
                  </div>

                  <div className="track-slider-row">
                    <span style={{ fontSize: 9.5, color: '#697180', width: 12 }}>P</span>
                    <input
                      type="range"
                      className="h-slider"
                      min={-1}
                      max={1}
                      step={0.05}
                      value={tr.pan}
                      onChange={(e) =>
                        setTracks((prev) =>
                          prev.map((x) => (x.id === tr.id ? { ...x, pan: Number(e.target.value) } : x))
                        )
                      }
                    />
                    <span className="track-val">
                      {Math.abs(tr.pan) < 0.04 ? 'C' : tr.pan < 0 ? `L${Math.round(-tr.pan * 100)}` : `R${Math.round(tr.pan * 100)}`}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Right Interactive Multi-Track Canvas */}
            <div
              ref={timelineScrollRef}
              className="daw-canvas-scroll"
              onWheel={(e) => {
                if (e.ctrlKey) {
                  e.preventDefault();
                  setPxPerSec((p) => Math.max(12, Math.min(480, p * (e.deltaY < 0 ? 1.2 : 0.84))));
                }
              }}
            >
              <canvas
                ref={canvasRef}
                style={{
                  width: canvasWidth,
                  height: canvasHeight,
                  display: 'block',
                  cursor: tool === 'razor' ? 'crosshair' : tool === 'region' ? 'text' : 'default',
                }}
                onMouseDown={handleCanvasMouseDown}
              />

              {clips.length === 0 && (
                <div className="daw-empty-overlay">
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: '#eceef2' }}>
                    {isEn ? 'Multi-Track Studio Timeline Ready' : 'Çok Kanallı Stüdyo Zaman Çizelgesi Hazır'}
                  </div>
                  <div style={{ fontSize: 12, color: '#8b93a2', maxWidth: 480, textAlign: 'center', lineHeight: 1.5 }}>
                    {isEn
                      ? 'Hit Record above to capture directly onto Track 1 (with optional Dual Raw+Processed), or import any WAV, MP3, FLAC, M4A, OGG, OPUS, or MP4 video file.'
                      : 'Yukarıdan "Kayıt Al" ile doğrudan bu zaman çizelgesine kayıt al (istersen Çift Kayıt: Ham+FX), veya herhangi bir WAV, MP3, FLAC, M4A, OGG, OPUS ya da MP4 video dosyasını içeri aktar.'}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn btn-primary" onClick={handleImportDialog}>
                      <Upload size={13} />
                      <span>{isEn ? 'Import Audio / Video' : 'Ses / Video Dosyası Aç'}</span>
                    </button>
                    <button className="btn btn-danger" onClick={onToggleRecord}>
                      <Circle size={12} fill="currentColor" />
                      <span>{isEn ? 'Start Live Recording' : 'Canlı Kayıt Başlat'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Pro Studio Offline Processing & Mastering Dock */}
          <div className="daw-fx-dock">
            <div className="daw-fx-tabs">
              <div className="segmented">
                <button className={fxTab === 'clean' ? 'active' : ''} onClick={() => setFxTab('clean')}>
                  <Sparkles size={11} style={{ marginRight: 5 }} />
                  {isEn ? 'AI Cleanup & Mastering' : 'AI Temizlik & Mastering'}
                </button>
                <button className={fxTab === 'edit' ? 'active' : ''} onClick={() => setFxTab('edit')}>
                  <Scissors size={11} style={{ marginRight: 5 }} />
                  {isEn ? 'Clip Inspector & Trim/Fade' : 'Klip Ayarı & Kesme / Zarf'}
                </button>
                <button className={fxTab === 'creative' ? 'active' : ''} onClick={() => setFxTab('creative')}>
                  <Wand2 size={11} style={{ marginRight: 5 }} />
                  {isEn ? 'Pitch, Speed & Pro FX' : 'Hız, Perde & Stüdyo FX'}
                </button>
              </div>

              <div style={{ fontSize: 11, color: '#8b93a2', display: 'flex', gap: 10, alignItems: 'center' }}>
                {selectedClip ? (
                  <>
                    <strong style={{ color: '#eceef2' }}>{selectedClip.name}</strong>
                    <span>{formatShortDuration(selectedClip.durationSec)}</span>
                    {selectedClipStats && (
                      <span>
                        Peak {selectedClipStats.peakDb.toFixed(1)} dB • RMS {selectedClipStats.rmsDb.toFixed(1)} dB
                      </span>
                    )}
                    {selection && (
                      <span style={{ color: '#74aaf8', fontWeight: 600 }}>
                        {isEn ? 'Region' : 'Bölge'}: {formatTimecode(Math.min(selection.start, selection.end))} – {formatTimecode(Math.max(selection.start, selection.end))}
                      </span>
                    )}
                  </>
                ) : (
                  <span>
                    {isEn
                      ? 'Tip: Click a clip (or drag a region) to apply studio effects. Shortcuts: Space=Play, S=Split, Ctrl+Z=Undo'
                      : 'İpucu: Efekt uygulamak için bir klibe tıkla (veya Bölge Seç). Kısayollar: Space=Oynat, S=Böl, Ctrl+Z=Geri Al'}
                  </span>
                )}
              </div>
            </div>

            {fxTab === 'clean' && (
              <div className="daw-fx-body">
                <div className="fx-group">
                  <SmartTooltip tipKey="editor.aiClean">
                    <button
                      className="btn btn-active"
                      disabled={clips.length === 0 || Boolean(busyMsg)}
                      onClick={() =>
                        runTransform(
                          isEn ? 'DeepFilterNet3 48kHz AI Denoise' : 'DeepFilterNet3 48kHz AI Temizleme',
                          async (l, r) => runOfflineDeepFilterNet3(l, r, 100, 0.018)
                        )
                      }
                    >
                      <Sparkles size={13} />
                      <span>{isEn ? 'DeepFilterNet3 AI Clean' : 'DeepFilterNet3 AI Temizle'}</span>
                    </button>
                  </SmartTooltip>

                  <SmartTooltip tipKey="editor.applyLiveDsp">
                    <button
                      className="btn"
                      disabled={clips.length === 0 || Boolean(busyMsg)}
                      onClick={() =>
                        runTransform(
                          isEn ? 'Applying Live Studio DSP Rack' : 'Canlı Stüdyo DSP Zinciri Uygulanıyor',
                          async (l, r, sr) => applyLiveDspChainOffline(l, r, sr, liveDspConfig)
                        )
                      }
                    >
                      <Sliders size={13} />
                      <span>{isEn ? 'Apply Live DSP Rack' : 'Canlı DSP Zincirini Uygula'}</span>
                    </button>
                  </SmartTooltip>

                  <button
                    className="btn"
                    disabled={clips.length === 0 || Boolean(busyMsg)}
                    onClick={() => handleFfmpegClipFx('loudnorm', 'YouTube -14 LUFS Normalize', { targetLufs: -14 })}
                  >
                    YouTube -14 LUFS
                  </button>
                  <button
                    className="btn"
                    disabled={clips.length === 0 || Boolean(busyMsg)}
                    onClick={() => handleFfmpegClipFx('loudnorm', 'Podcast -16 LUFS Normalize', { targetLufs: -16 })}
                  >
                    Podcast -16 LUFS
                  </button>
                  <button
                    className="btn"
                    disabled={clips.length === 0 || Boolean(busyMsg)}
                    onClick={() =>
                      runTransform(isEn ? 'Peak Normalize -1 dB' : 'Peak -1 dB Normalize', (l, r) =>
                        normalizePeakStereo(l, r, -1.0)
                      )
                    }
                  >
                    Peak -1 dB
                  </button>
                </div>

                {/* Smart Auto Silence Remover */}
                <div className="fx-group silence-box">
                  <span style={{ fontSize: 11, fontWeight: 600, color: '#c7cdd8' }}>
                    {isEn ? 'Auto Silence Cut:' : 'Akıllı Sessizlik Kesici:'}
                  </span>
                  <label className="inline-mini">
                    <span>{silThreshDb} dB</span>
                    <input type="range" className="h-slider" style={{ width: 70 }} min={-55} max={-18} value={silThreshDb} onChange={(e) => setSilThreshDb(Number(e.target.value))} />
                  </label>
                  <label className="inline-mini">
                    <span>{silMinMs} ms</span>
                    <input type="range" className="h-slider" style={{ width: 70 }} min={150} max={1200} step={50} value={silMinMs} onChange={(e) => setSilMinMs(Number(e.target.value))} />
                  </label>
                  <label className="inline-mini">
                    <span>Pad {silPadMs}ms</span>
                    <input type="range" className="h-slider" style={{ width: 55 }} min={20} max={200} step={10} value={silPadMs} onChange={(e) => setSilPadMs(Number(e.target.value))} />
                  </label>
                  <SmartTooltip tipKey="editor.silenceCut">
                    <button
                      className="btn btn-xs btn-primary"
                      disabled={clips.length === 0 || Boolean(busyMsg)}
                      onClick={() =>
                        runTransform(isEn ? 'Removing dead silences' : 'Sessiz boşluklar kesiliyor', (l, r, sr) => {
                          const res = autoRemoveSilenceStereo(l, r, sr, silThreshDb, silMinMs, silPadMs);
                          return {
                            left: res.left,
                            right: res.right,
                            note: isEn
                              ? `Removed ${res.removedSec.toFixed(1)}s of silence (${res.cuts} jump-cuts)`
                              : `${res.removedSec.toFixed(1)} sn sessiz boşluk temizlendi (${res.cuts} kesim)`,
                          };
                        })
                      }
                    >
                      {isEn ? 'Cut Silences' : 'Sessizlikleri Kes'}
                    </button>
                  </SmartTooltip>
                </div>
              </div>
            )}

            {fxTab === 'edit' && (
              <div className="daw-fx-body">
                {selectedClip && (
                  <div className="fx-group">
                    <label className="inline-mini">
                      <span>{isEn ? 'Clip Gain' : 'Klip Kazancı'}: {selectedClip.gainDb > 0 ? '+' : ''}{selectedClip.gainDb.toFixed(1)} dB</span>
                      <input
                        type="range"
                        className="h-slider"
                        style={{ width: 95 }}
                        min={-24}
                        max={24}
                        step={0.5}
                        value={selectedClip.gainDb}
                        onChange={(e) =>
                          setClips((prev) =>
                            prev.map((x) => (x.id === selectedClip.id ? { ...x, gainDb: Number(e.target.value) } : x))
                          )
                        }
                      />
                    </label>
                    <label className="inline-mini">
                      <span>Fade In: {Math.round(selectedClip.fadeInSec * 1000)} ms</span>
                      <input
                        type="range"
                        className="h-slider"
                        style={{ width: 85 }}
                        min={0}
                        max={Math.min(5, selectedClip.durationSec * 0.5)}
                        step={0.02}
                        value={selectedClip.fadeInSec}
                        onChange={(e) =>
                          setClips((prev) =>
                            prev.map((x) => (x.id === selectedClip.id ? { ...x, fadeInSec: Number(e.target.value) } : x))
                          )
                        }
                      />
                    </label>
                    <label className="inline-mini">
                      <span>Fade Out: {Math.round(selectedClip.fadeOutSec * 1000)} ms</span>
                      <input
                        type="range"
                        className="h-slider"
                        style={{ width: 85 }}
                        min={0}
                        max={Math.min(5, selectedClip.durationSec * 0.5)}
                        step={0.02}
                        value={selectedClip.fadeOutSec}
                        onChange={(e) =>
                          setClips((prev) =>
                            prev.map((x) => (x.id === selectedClip.id ? { ...x, fadeOutSec: Number(e.target.value) } : x))
                          )
                        }
                      />
                    </label>
                  </div>
                )}

                <div className="fx-group">
                  <button className="btn btn-xs" disabled={!selection || clips.length === 0} onClick={handleTrimToSelection}>
                    {isEn ? 'Trim to Selection' : 'Seçili Bölgeye Kırp'}
                  </button>
                  <button className="btn btn-xs" disabled={!selection || clips.length === 0} onClick={handleCutRegionClose}>
                    {isEn ? 'Cut & Close Gap' : 'Bölgeyi Kes & Birleştir'}
                  </button>
                  <button className="btn btn-xs" disabled={clips.length === 0} onClick={handleSilenceRegion}>
                    {isEn ? 'Silence Region' : 'Sessizleştir'}
                  </button>
                  <button
                    className="btn btn-xs"
                    disabled={clips.length === 0}
                    onClick={() =>
                      runTransform('Fade In (1.5s)', (l, r, sr) => applyFadesStereo(l, r, Math.min(l.length, sr * 1.5), 0))
                    }
                  >
                    {isEn ? 'Bake Fade-In' : 'Yumuşak Giriş'}
                  </button>
                  <button
                    className="btn btn-xs"
                    disabled={clips.length === 0}
                    onClick={() =>
                      runTransform('Fade Out (1.5s)', (l, r, sr) => applyFadesStereo(l, r, 0, Math.min(l.length, sr * 1.5)))
                    }
                  >
                    {isEn ? 'Bake Fade-Out' : 'Yumuşak Çıkış'}
                  </button>
                  <button
                    className="btn btn-xs"
                    disabled={clips.length === 0}
                    onClick={() => runTransform(isEn ? 'Reverse' : 'Ters Çevir', (l, r) => reverseStereo(l, r))}
                  >
                    {isEn ? 'Reverse' : 'Ters Çevir'}
                  </button>
                  <button
                    className="btn btn-xs"
                    disabled={clips.length === 0}
                    onClick={() => runTransform(isEn ? 'Invert Phase' : 'Faz Çevir', (l, r) => invertPhaseStereo(l, r))}
                  >
                    {isEn ? 'Invert Phase' : 'Faz Çevir'}
                  </button>
                  <button
                    className="btn btn-xs"
                    disabled={clips.length === 0}
                    onClick={() => runTransform(isEn ? 'Convert to Mono' : 'Mono Birleştir', (l, r) => monoSumStereo(l, r))}
                  >
                    {isEn ? 'Mono Sum' : 'Mono Yap'}
                  </button>
                </div>
              </div>
            )}

            {fxTab === 'creative' && (
              <div className="daw-fx-body">
                <div className="fx-group silence-box">
                  <label className="inline-mini">
                    <span>{isEn ? 'Speed' : 'Hız'}: {fxTempo.toFixed(2)}x</span>
                    <input type="range" className="h-slider" style={{ width: 85 }} min={0.5} max={2.0} step={0.05} value={fxTempo} onChange={(e) => setFxTempo(Number(e.target.value))} />
                  </label>
                  <label className="inline-mini">
                    <span>{isEn ? 'Pitch' : 'Perde'}: {fxPitch > 0 ? `+${fxPitch}` : fxPitch} st</span>
                    <input type="range" className="h-slider" style={{ width: 85 }} min={-12} max={12} step={0.5} value={fxPitch} onChange={(e) => setFxPitch(Number(e.target.value))} />
                  </label>
                  <button
                    className="btn btn-xs btn-primary"
                    disabled={clips.length === 0 || Boolean(busyMsg) || (fxTempo === 1 && fxPitch === 0)}
                    onClick={() =>
                      handleFfmpegClipFx(
                        'pitchTempo',
                        isEn ? `Rubberband Speed ${fxTempo}x / Pitch ${fxPitch}st` : `Stüdyo Hız ${fxTempo}x / Perde ${fxPitch}st`,
                        { tempoRatio: fxTempo, pitchSemitones: fxPitch }
                      )
                    }
                  >
                    {isEn ? 'Apply Speed/Pitch' : 'Hız/Perde Uygula'}
                  </button>
                </div>

                <div className="fx-group">
                  <button className="btn btn-xs" disabled={clips.length === 0 || Boolean(busyMsg)} onClick={() => handleFfmpegClipFx('bassWarmth', isEn ? 'Warm Broadcast EQ' : 'Sıcak Yayın EQ')}>
                    {isEn ? 'Warm Broadcast EQ' : 'Sıcak Yayın EQ'}
                  </button>
                  <button className="btn btn-xs" disabled={clips.length === 0 || Boolean(busyMsg)} onClick={() => handleFfmpegClipFx('studioEcho', isEn ? 'Studio Echo' : 'Stüdyo Yankı')}>
                    {isEn ? 'Studio Echo' : 'Stüdyo Yankı'}
                  </button>
                  <button className="btn btn-xs" disabled={clips.length === 0 || Boolean(busyMsg)} onClick={() => handleFfmpegClipFx('radioFx', isEn ? 'Radio Comms FX' : 'Telsiz / Radyo FX')}>
                    {isEn ? 'Radio Comms' : 'Telsiz / Radyo'}
                  </button>
                  <button className="btn btn-xs" disabled={clips.length === 0 || Boolean(busyMsg)} onClick={() => handleFfmpegClipFx('telephoneFx', isEn ? 'Telephone FX' : 'Telefon Hattı FX')}>
                    {isEn ? 'Telephone' : 'Telefon Hattı'}
                  </button>
                  <button className="btn btn-xs" disabled={clips.length === 0 || Boolean(busyMsg)} onClick={() => handleFfmpegClipFx('vocalIsolate', isEn ? 'Vocal Isolate (Center)' : 'Vokal Ayır (Merkez)')}>
                    {isEn ? 'Vocal Isolate' : 'Vokal Ayır'}
                  </button>
                  <button className="btn btn-xs" disabled={clips.length === 0 || Boolean(busyMsg)} onClick={() => handleFfmpegClipFx('vocalRemove', isEn ? 'Karaoke (Remove Vocal)' : 'Karaoke (Vokal Sil)')}>
                    {isEn ? 'Karaoke (No Vocal)' : 'Karaoke (Vokal Sil)'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* EXPORT MIXDOWN MODAL */}
      {exportOpen && (
        <div className="modal-backdrop" onClick={() => setExportOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 15 }}>{isEn ? 'Export Studio Audio Mixdown' : 'Stüdyo Ses Miksini Dışa Aktar'}</strong>
              <button className="btn btn-xs" onClick={() => setExportOpen(false)}>×</button>
            </div>

            <div className="toolbox-form-grid" style={{ marginTop: 10 }}>
              <label className="mini-field" style={{ gridColumn: '1 / -1' }}>
                <span>{isEn ? 'Output Format (11 Studio Formats)' : 'Çıkış Formatı (11 Stüdyo Formatı)'}</span>
                <select className="studio-select" value={expFormat} onChange={(e) => setExpFormat(e.target.value as AudioExportFormat)}>
                  {AUDIO_EXPORT_FORMATS.map((f) => (
                    <option key={f.id} value={f.id}>{f.label}</option>
                  ))}
                </select>
              </label>

              <label className="mini-field">
                <span>{isEn ? 'Sample Rate' : 'Örnekleme Hızı'}</span>
                <select className="studio-select" value={expSampleRate} onChange={(e) => setExpSampleRate(Number(e.target.value))}>
                  <option value={44100}>44.1 kHz</option>
                  <option value={48000}>48 kHz (Stüdyo)</option>
                  <option value={96000}>96 kHz (Hi-Res)</option>
                </select>
              </label>

              <label className="mini-field">
                <span>{isEn ? 'Channels' : 'Kanal'}</span>
                <select className="studio-select" value={expChannels} onChange={(e) => setExpChannels(Number(e.target.value) as 1 | 2)}>
                  <option value={2}>Stereo (2ch)</option>
                  <option value={1}>Mono (1ch)</option>
                </select>
              </label>

              {expMeta.supportsBitrate && (
                <label className="mini-field">
                  <span>Bitrate</span>
                  <select className="studio-select" value={expBitrate} onChange={(e) => setExpBitrate(Number(e.target.value))}>
                    <option value={128}>128 kbps</option>
                    <option value={192}>192 kbps</option>
                    <option value={256}>256 kbps</option>
                    <option value={320}>320 kbps</option>
                  </select>
                </label>
              )}

              <label className="mini-field">
                <span>{isEn ? 'Loudness Master' : 'Loudness Mastering'}</span>
                <select className="studio-select" value={expNormalize} onChange={(e) => setExpNormalize(e.target.value)}>
                  <option value="none">{isEn ? 'None (Raw Mix)' : 'Kapalı (Ham Miks)'}</option>
                  <option value="-14">YouTube / Spotify (-14 LUFS)</option>
                  <option value="-16">Podcast (-16 LUFS)</option>
                </select>
              </label>
            </div>

            {selection && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 12, color: '#c7cdd8', cursor: 'pointer' }}>
                <input type="checkbox" checked={expOnlySelection} onChange={(e) => setExpOnlySelection(e.target.checked)} />
                <span>{isEn ? 'Export selected region only' : 'Yalnızca seçili zaman bölgesini dışa aktar'}</span>
              </label>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
              <button className="btn" onClick={() => setExportOpen(false)}>
                {isEn ? 'Cancel' : 'Vazgeç'}
              </button>
              <button className="btn btn-primary" onClick={handleExportMixdown} disabled={Boolean(busyMsg)}>
                <Download size={13} />
                <span>{isEn ? `Export .${expMeta.ext.toUpperCase()}` : `.${expMeta.ext.toUpperCase()} Olarak Kaydet`}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
