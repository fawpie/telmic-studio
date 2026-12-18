import React, { useState } from 'react';
import {
  AudioTelemetry,
  DspChainConfig,
  DspModuleId,
  DspPreset,
  ViewMode,
} from '../types/audio';
import { useI18n } from '../i18n/I18nContext';
import { ParametricEqCanvas } from './ParametricEqCanvas';
import { GraphicEq31 } from './GraphicEq31';
import { RotaryKnob } from './RotaryKnob';
import { GainReductionBar } from './VuMeter';
import { SmartTooltip } from './SmartTooltip';
import { createDefaultDspConfig } from '../audio/presets';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  GripVertical,
  Power,
  RotateCcw,
  Save,
} from 'lucide-react';

interface DspRackProps {
  config: DspChainConfig;
  viewMode: ViewMode;
  setViewMode: (m: ViewMode) => void;
  presets: DspPreset[];
  activePresetId: string;
  onSelectPreset: (id: string) => void;
  onSaveCustomPreset: () => void;
  abSlot: 'A' | 'B';
  onToggleAb: () => void;
  onToggleMasterBypass: () => void;
  telemetry: AudioTelemetry;
  onChange: (next: DspChainConfig) => void;
}

export const DspRack: React.FC<DspRackProps> = ({
  config,
  viewMode,
  setViewMode,
  presets,
  activePresetId,
  onSelectPreset,
  onSaveCustomPreset,
  abSlot,
  onToggleAb,
  onToggleMasterBypass,
  telemetry,
  onChange,
}) => {
  const { lang, t } = useI18n();
  const [collapsed, setCollapsed] = useState<Partial<Record<DspModuleId, boolean>>>({
    graphicEq: true,
    agc: true,
    pitchFormant: true,
    reverbDelay: true,
  });
  const [dragId, setDragId] = useState<DspModuleId | null>(null);
  const [dragOverId, setDragOverId] = useState<DspModuleId | null>(null);

  const toggleCollapse = (id: DspModuleId) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const resetModule = (id: DspModuleId) => {
    const def = createDefaultDspConfig();
    onChange({ ...config, [id]: def[id] });
  };

  const moveModule = (id: DspModuleId, delta: -1 | 1) => {
    const idx = config.order.indexOf(id);
    if (idx < 0) return;
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= config.order.length) return;
    const nextOrder = [...config.order];
    const [item] = nextOrder.splice(idx, 1);
    nextOrder.splice(nextIdx, 0, item);
    onChange({ ...config, order: nextOrder });
  };

  const handleDrop = (targetId: DspModuleId) => {
    if (!dragId || dragId === targetId) {
      setDragId(null);
      setDragOverId(null);
      return;
    }
    const nextOrder = config.order.filter((x) => x !== dragId);
    const idx = nextOrder.indexOf(targetId);
    nextOrder.splice(idx, 0, dragId);
    onChange({ ...config, order: nextOrder });
    setDragId(null);
    setDragOverId(null);
  };

  const warmthBand = config.parametricEq.bands[1];
  const clarityBand = config.parametricEq.bands[5];

  const updateEasyWarmth = (db: number) => {
    const bands = config.parametricEq.bands.map((b, i) =>
      i === 1 ? { ...b, enabled: true, gain: db } : b
    );
    onChange({ ...config, parametricEq: { ...config.parametricEq, enabled: true, bands } });
  };

  const updateEasyClarity = (db: number) => {
    const bands = config.parametricEq.bands.map((b, i) =>
      i === 5 ? { ...b, enabled: true, gain: db } : b
    );
    onChange({ ...config, parametricEq: { ...config.parametricEq, enabled: true, bands } });
  };

  const applyAiNoiseMode = (mode: 'natural' | 'clickKiller' | 'maxClean') => {
    const engine = config.aiNoise.engine ?? 'deepfilternet';
    if (mode === 'natural') {
      onChange({
        ...config,
        aiNoise: { enabled: true, engine, strength: 98, voicePreserve: 72, vadSensitivity: 45, highPassHz: 75, deClickStrength: 0, deClickSensitivity: 55 },
      });
    } else if (mode === 'clickKiller') {
      onChange({
        ...config,
        aiNoise: { enabled: true, engine, strength: 100, voicePreserve: 62, vadSensitivity: 58, highPassHz: 85, deClickStrength: 65, deClickSensitivity: 62 },
      });
    } else {
      onChange({
        ...config,
        aiNoise: { enabled: true, engine, strength: 100, voicePreserve: 42, vadSensitivity: 72, highPassHz: 95, deClickStrength: 85, deClickSensitivity: 72 },
      });
    }
  };

  const renderModuleBody = (id: DspModuleId) => {
    switch (id) {
      case 'aiNoise': {
        const curEngine = config.aiNoise.engine ?? 'deepfilternet';
        const isDfLoading = curEngine === 'deepfilternet' && !telemetry.dfReady;
        const engineBadgeText =
          telemetry.aiEngineActive === 'deepfilternet'
            ? `DeepFilterNet3 AI (${Math.round(telemetry.rnnoiseVad * 100)}%)`
            : isDfLoading
              ? (lang === 'en' ? 'DeepFilterNet3 Loading...' : 'DeepFilterNet3 Yükleniyor...')
              : telemetry.aiEngineActive === 'rnnoise'
                ? `RNNoise AI (${Math.round(telemetry.rnnoiseVad * 100)}%)`
                : t.dsp.rnnoiseBadgeFallback;

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <SmartTooltip tipKey="param.aiNoise.engine">
                  <div className="segmented">
                    <button
                      className={curEngine === 'deepfilternet' ? 'active' : ''}
                      onClick={() => onChange({ ...config, aiNoise: { ...config.aiNoise, engine: 'deepfilternet' } })}
                    >
                      {lang === 'en' ? 'DeepFilterNet3 (Studio)' : 'DeepFilterNet3 (Stüdyo)'}
                    </button>
                    <button
                      className={curEngine === 'rnnoise' ? 'active' : ''}
                      onClick={() => onChange({ ...config, aiNoise: { ...config.aiNoise, engine: 'rnnoise' } })}
                    >
                      {lang === 'en' ? 'RNNoise (Low Latency)' : 'RNNoise (Düşük Gecikme)'}
                    </button>
                  </div>
                </SmartTooltip>

                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button className="btn btn-xs" onClick={() => applyAiNoiseMode('natural')}>
                    {lang === 'en' ? 'Natural Voice' : 'Doğal Ses'}
                  </button>
                  <button className="btn btn-xs" onClick={() => applyAiNoiseMode('clickKiller')}>
                    {lang === 'en' ? 'Mouse & Keyboard' : 'Fare & Klavye'}
                  </button>
                  <button className="btn btn-xs" onClick={() => applyAiNoiseMode('maxClean')}>
                    {lang === 'en' ? 'Max Clean' : 'Maks. Temizlik'}
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="status-pill" style={{ cursor: 'default' }}>
                  <span className={`led ${telemetry.clickSuppressedDb > 0.5 ? 'amber' : ''}`} />
                  <span>De-Click: {telemetry.clicksBlockedCount}</span>
                </span>
                <span className="status-pill" style={{ cursor: 'default' }}>
                  <span
                    className={`led ${
                      telemetry.aiEngineActive === 'deepfilternet' || telemetry.aiEngineActive === 'rnnoise'
                        ? 'green'
                        : isDfLoading
                          ? 'amber'
                          : ''
                    }`}
                  />
                  <span>{engineBadgeText}</span>
                </span>
              </div>
            </div>

            <div className="knob-row">
              <RotaryKnob
                label={t.dsp.params.strength}
                value={config.aiNoise.strength}
                min={0}
                max={100}
                step={1}
                defaultValue={92}
                unit="%"
                decimals={0}
                tipKey="param.aiNoise.strength"
                onChange={(strength) => onChange({ ...config, aiNoise: { ...config.aiNoise, strength } })}
              />
              <RotaryKnob
                label={t.dsp.params.voicePreserve}
                value={config.aiNoise.voicePreserve ?? 80}
                min={0}
                max={100}
                step={1}
                defaultValue={80}
                unit="%"
                decimals={0}
                tipKey="param.aiNoise.voicePreserve"
                onChange={(voicePreserve) => onChange({ ...config, aiNoise: { ...config.aiNoise, voicePreserve } })}
              />
              <RotaryKnob
                label={t.dsp.params.deClickStrength}
                value={config.aiNoise.deClickStrength ?? 68}
                min={0}
                max={100}
                step={1}
                defaultValue={68}
                unit="%"
                decimals={0}
                tipKey="param.aiNoise.deClick"
                onChange={(deClickStrength) => onChange({ ...config, aiNoise: { ...config.aiNoise, deClickStrength } })}
              />
              <RotaryKnob
                label={t.dsp.params.deClickSensitivity}
                value={config.aiNoise.deClickSensitivity ?? 55}
                min={0}
                max={100}
                step={1}
                defaultValue={55}
                unit="%"
                decimals={0}
                tipKey="param.aiNoise.deClickSens"
                onChange={(deClickSensitivity) => onChange({ ...config, aiNoise: { ...config.aiNoise, deClickSensitivity } })}
              />
              <RotaryKnob
                label={t.dsp.params.highPassHz}
                value={config.aiNoise.highPassHz}
                min={20}
                max={200}
                step={1}
                defaultValue={75}
                unit="Hz"
                decimals={0}
                tipKey="param.aiNoise.hpf"
                onChange={(highPassHz) => onChange({ ...config, aiNoise: { ...config.aiNoise, highPassHz } })}
              />
              {curEngine === 'rnnoise' && (
                <RotaryKnob
                  label={t.dsp.params.vadSensitivity}
                  value={config.aiNoise.vadSensitivity}
                  min={0}
                  max={100}
                  step={1}
                  defaultValue={45}
                  unit="%"
                  decimals={0}
                  tipKey="param.aiNoise.vad"
                  onChange={(vadSensitivity) => onChange({ ...config, aiNoise: { ...config.aiNoise, vadSensitivity } })}
                />
              )}
            </div>
          </div>
        );
      }

      case 'noiseGate':
        return (
          <div className="knob-row">
            <RotaryKnob
              label={t.dsp.params.threshold}
              value={config.noiseGate.thresholdDb}
              min={-80}
              max={-10}
              step={0.5}
              defaultValue={-46}
              unit="dB"
              tipKey="param.gate.threshold"
              onChange={(thresholdDb) => onChange({ ...config, noiseGate: { ...config.noiseGate, thresholdDb } })}
            />
            <RotaryKnob
              label={t.dsp.params.attack}
              value={config.noiseGate.attackMs}
              min={0.5}
              max={50}
              step={0.5}
              defaultValue={3}
              unit="ms"
              tipKey="param.gate.attack"
              onChange={(attackMs) => onChange({ ...config, noiseGate: { ...config.noiseGate, attackMs } })}
            />
            <RotaryKnob
              label={t.dsp.params.hold}
              value={config.noiseGate.holdMs}
              min={10}
              max={500}
              step={5}
              defaultValue={90}
              unit="ms"
              decimals={0}
              tipKey="param.gate.hold"
              onChange={(holdMs) => onChange({ ...config, noiseGate: { ...config.noiseGate, holdMs } })}
            />
            <RotaryKnob
              label={t.dsp.params.release}
              value={config.noiseGate.releaseMs}
              min={20}
              max={1000}
              step={10}
              defaultValue={160}
              unit="ms"
              decimals={0}
              tipKey="param.gate.release"
              onChange={(releaseMs) => onChange({ ...config, noiseGate: { ...config.noiseGate, releaseMs } })}
            />
            <RotaryKnob
              label={t.dsp.params.rangeFloor}
              value={config.noiseGate.rangeDb}
              min={-80}
              max={0}
              step={1}
              defaultValue={-42}
              unit="dB"
              decimals={0}
              tipKey="param.gate.range"
              onChange={(rangeDb) => onChange({ ...config, noiseGate: { ...config.noiseGate, rangeDb } })}
            />
            <RotaryKnob
              label={t.dsp.params.hysteresis}
              value={config.noiseGate.hysteresisDb}
              min={0}
              max={12}
              step={0.5}
              defaultValue={4}
              unit="dB"
              onChange={(hysteresisDb) => onChange({ ...config, noiseGate: { ...config.noiseGate, hysteresisDb } })}
            />
          </div>
        );

      case 'parametricEq':
        return (
          <ParametricEqCanvas
            config={config.parametricEq}
            onChange={(parametricEq) => onChange({ ...config, parametricEq })}
          />
        );

      case 'graphicEq':
        return (
          <GraphicEq31
            config={config.graphicEq}
            onChange={(graphicEq) => onChange({ ...config, graphicEq })}
          />
        );

      case 'deEsser':
        return (
          <div className="knob-row">
            <RotaryKnob
              label={t.dsp.params.frequency}
              value={config.deEsser.frequencyHz}
              min={3500}
              max={10500}
              step={100}
              defaultValue={6800}
              unit="Hz"
              decimals={0}
              onChange={(frequencyHz) => onChange({ ...config, deEsser: { ...config.deEsser, frequencyHz } })}
            />
            <RotaryKnob
              label={t.dsp.params.bandwidth}
              value={config.deEsser.bandwidthQ}
              min={0.7}
              max={5.0}
              step={0.1}
              defaultValue={2.0}
              onChange={(bandwidthQ) => onChange({ ...config, deEsser: { ...config.deEsser, bandwidthQ } })}
            />
            <RotaryKnob
              label={t.dsp.params.threshold}
              value={config.deEsser.thresholdDb}
              min={-50}
              max={0}
              step={0.5}
              defaultValue={-26}
              unit="dB"
              onChange={(thresholdDb) => onChange({ ...config, deEsser: { ...config.deEsser, thresholdDb } })}
            />
            <RotaryKnob
              label={t.dsp.params.maxReduction}
              value={config.deEsser.maxReductionDb}
              min={0}
              max={24}
              step={0.5}
              defaultValue={8}
              unit="dB"
              onChange={(maxReductionDb) => onChange({ ...config, deEsser: { ...config.deEsser, maxReductionDb } })}
            />
            <button
              className={`btn btn-xs ${config.deEsser.listenSibilance ? 'btn-active' : ''}`}
              onClick={() =>
                onChange({
                  ...config,
                  deEsser: { ...config.deEsser, listenSibilance: !config.deEsser.listenSibilance },
                })
              }
            >
              {t.dsp.params.listenSibilance}
            </button>
          </div>
        );

      case 'compressor':
        return (
          <div className="knob-row">
            <RotaryKnob
              label={t.dsp.params.threshold}
              value={config.compressor.thresholdDb}
              min={-50}
              max={0}
              step={0.5}
              defaultValue={-20}
              unit="dB"
              tipKey="param.comp.threshold"
              onChange={(thresholdDb) => onChange({ ...config, compressor: { ...config.compressor, thresholdDb } })}
            />
            <RotaryKnob
              label={t.dsp.params.ratio}
              value={config.compressor.ratio}
              min={1}
              max={20}
              step={0.1}
              defaultValue={3.2}
              unit=":1"
              tipKey="param.comp.ratio"
              onChange={(ratio) => onChange({ ...config, compressor: { ...config.compressor, ratio } })}
            />
            <RotaryKnob
              label={t.dsp.params.knee}
              value={config.compressor.kneeDb}
              min={0}
              max={24}
              step={0.5}
              defaultValue={6}
              unit="dB"
              onChange={(kneeDb) => onChange({ ...config, compressor: { ...config.compressor, kneeDb } })}
            />
            <RotaryKnob
              label={t.dsp.params.attack}
              value={config.compressor.attackMs}
              min={0.5}
              max={100}
              step={0.5}
              defaultValue={8}
              unit="ms"
              onChange={(attackMs) => onChange({ ...config, compressor: { ...config.compressor, attackMs } })}
            />
            <RotaryKnob
              label={t.dsp.params.release}
              value={config.compressor.releaseMs}
              min={10}
              max={1000}
              step={5}
              defaultValue={120}
              unit="ms"
              decimals={0}
              onChange={(releaseMs) => onChange({ ...config, compressor: { ...config.compressor, releaseMs } })}
            />
            <RotaryKnob
              label={t.dsp.params.makeup}
              value={config.compressor.makeupGainDb}
              min={-6}
              max={24}
              step={0.5}
              defaultValue={3}
              unit="dB"
              tipKey="param.comp.makeup"
              onChange={(makeupGainDb) => onChange({ ...config, compressor: { ...config.compressor, makeupGainDb } })}
            />
          </div>
        );

      case 'agc':
        return (
          <div className="knob-row">
            <RotaryKnob
              label={t.dsp.params.targetLufs}
              value={config.agc.targetLufs}
              min={-24}
              max={-8}
              step={0.5}
              defaultValue={-16}
              unit="LUFS"
              onChange={(targetLufs) => onChange({ ...config, agc: { ...config.agc, targetLufs } })}
            />
            <RotaryKnob
              label={t.dsp.params.maxBoost}
              value={config.agc.maxBoostDb}
              min={0}
              max={24}
              step={0.5}
              defaultValue={10}
              unit="dB"
              onChange={(maxBoostDb) => onChange({ ...config, agc: { ...config.agc, maxBoostDb } })}
            />
            <RotaryKnob
              label={t.dsp.params.speed}
              value={config.agc.speed}
              min={0.1}
              max={1.0}
              step={0.05}
              defaultValue={0.35}
              onChange={(speed) => onChange({ ...config, agc: { ...config.agc, speed } })}
            />
            <div style={{ marginLeft: 'auto', fontSize: 11.5, color: '#9aa1ae', fontWeight: 600 }}>
              AGC: {telemetry.agcGainDb >= 0 ? '+' : ''}{telemetry.agcGainDb.toFixed(1)} dB
            </div>
          </div>
        );

      case 'pitchFormant':
        return (
          <div className="knob-row">
            <RotaryKnob
              label={t.dsp.params.pitch}
              value={config.pitchFormant.pitchSemitones}
              min={-12}
              max={12}
              step={0.5}
              defaultValue={0}
              unit="st"
              onChange={(pitchSemitones) =>
                onChange({ ...config, pitchFormant: { ...config.pitchFormant, pitchSemitones } })
              }
            />
            <RotaryKnob
              label={t.dsp.params.formant}
              value={config.pitchFormant.formantShift}
              min={-100}
              max={100}
              step={1}
              defaultValue={0}
              decimals={0}
              onChange={(formantShift) =>
                onChange({ ...config, pitchFormant: { ...config.pitchFormant, formantShift } })
              }
            />
            <RotaryKnob
              label={t.dsp.params.mix}
              value={config.pitchFormant.mix}
              min={0}
              max={100}
              step={1}
              defaultValue={100}
              unit="%"
              decimals={0}
              onChange={(mix) => onChange({ ...config, pitchFormant: { ...config.pitchFormant, mix } })}
            />
          </div>
        );

      case 'reverbDelay':
        return (
          <div className="knob-row">
            <RotaryKnob
              label={t.dsp.params.reverbMix}
              value={config.reverbDelay.reverbMix}
              min={0}
              max={100}
              step={1}
              defaultValue={18}
              unit="%"
              decimals={0}
              onChange={(reverbMix) => onChange({ ...config, reverbDelay: { ...config.reverbDelay, reverbMix } })}
            />
            <RotaryKnob
              label={t.dsp.params.roomSize}
              value={config.reverbDelay.roomSize}
              min={0.1}
              max={0.95}
              step={0.02}
              defaultValue={0.55}
              decimals={2}
              onChange={(roomSize) => onChange({ ...config, reverbDelay: { ...config.reverbDelay, roomSize } })}
            />
            <RotaryKnob
              label={t.dsp.params.damping}
              value={config.reverbDelay.damping}
              min={0}
              max={0.95}
              step={0.02}
              defaultValue={0.45}
              decimals={2}
              onChange={(damping) => onChange({ ...config, reverbDelay: { ...config.reverbDelay, damping } })}
            />
            <RotaryKnob
              label={t.dsp.params.delayMix}
              value={config.reverbDelay.delayMix}
              min={0}
              max={100}
              step={1}
              defaultValue={0}
              unit="%"
              decimals={0}
              onChange={(delayMix) => onChange({ ...config, reverbDelay: { ...config.reverbDelay, delayMix } })}
            />
            <RotaryKnob
              label={t.dsp.params.delayTime}
              value={config.reverbDelay.delayTimeMs}
              min={20}
              max={800}
              step={10}
              defaultValue={220}
              unit="ms"
              decimals={0}
              onChange={(delayTimeMs) => onChange({ ...config, reverbDelay: { ...config.reverbDelay, delayTimeMs } })}
            />
            <RotaryKnob
              label={t.dsp.params.delayFeedback}
              value={config.reverbDelay.delayFeedback}
              min={0}
              max={0.85}
              step={0.02}
              defaultValue={0.3}
              decimals={2}
              onChange={(delayFeedback) => onChange({ ...config, reverbDelay: { ...config.reverbDelay, delayFeedback } })}
            />
          </div>
        );

      case 'stereoPan':
        return (
          <div className="knob-row">
            <RotaryKnob
              label={t.dsp.params.pan}
              value={config.stereoPan.pan}
              min={-1}
              max={1}
              step={0.05}
              defaultValue={0}
              decimals={2}
              onChange={(pan) => onChange({ ...config, stereoPan: { ...config.stereoPan, pan } })}
            />
            <RotaryKnob
              label={t.dsp.params.width}
              value={config.stereoPan.width}
              min={0}
              max={200}
              step={2}
              defaultValue={100}
              unit="%"
              decimals={0}
              onChange={(width) => onChange({ ...config, stereoPan: { ...config.stereoPan, width } })}
            />
            <button
              className={`btn btn-xs ${config.stereoPan.monoSum ? 'btn-active' : ''}`}
              onClick={() =>
                onChange({ ...config, stereoPan: { ...config.stereoPan, monoSum: !config.stereoPan.monoSum } })
              }
            >
              {t.dsp.params.monoSum}
            </button>
          </div>
        );

      case 'limiter':
        return (
          <div className="knob-row">
            <RotaryKnob
              label={t.dsp.params.ceiling}
              value={config.limiter.ceilingDb}
              min={-12}
              max={-0.1}
              step={0.1}
              defaultValue={-1.0}
              unit="dB"
              onChange={(ceilingDb) => onChange({ ...config, limiter: { ...config.limiter, ceilingDb } })}
            />
            <RotaryKnob
              label={t.dsp.params.release}
              value={config.limiter.releaseMs}
              min={10}
              max={500}
              step={5}
              defaultValue={80}
              unit="ms"
              decimals={0}
              onChange={(releaseMs) => onChange({ ...config, limiter: { ...config.limiter, releaseMs } })}
            />
            <RotaryKnob
              label={t.dsp.params.lookahead}
              value={config.limiter.lookaheadMs}
              min={0}
              max={5}
              step={0.5}
              defaultValue={2}
              unit="ms"
              onChange={(lookaheadMs) => onChange({ ...config, limiter: { ...config.limiter, lookaheadMs } })}
            />
          </div>
        );
    }
  };

  return (
    <main className="dsp-pane">
      {/* Clean Dedicated DSP Control Bar */}
      <div className="studio-toolbar">
        <div className="toolbar-group">
          <SmartTooltip tipKey="mode.switch">
            <div className="segmented">
              <button className={viewMode === 'easy' ? 'active' : ''} onClick={() => setViewMode('easy')}>
                {t.topBar.easyMode}
              </button>
              <button className={viewMode === 'pro' ? 'active' : ''} onClick={() => setViewMode('pro')}>
                {t.topBar.proMode}
              </button>
            </div>
          </SmartTooltip>

          <SmartTooltip tipKey="preset.select">
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <select
                className="studio-select"
                value={activePresetId}
                onChange={(e) => onSelectPreset(e.target.value)}
                style={{ minWidth: 185 }}
              >
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {lang === 'en' ? p.nameEn : p.nameTr}
                  </option>
                ))}
              </select>
              <button className="btn btn-xs" onClick={onSaveCustomPreset} title={t.topBar.savePreset}>
                <Save size={12} />
              </button>
            </div>
          </SmartTooltip>
        </div>

        <div className="toolbar-group">
          <button
            className={`btn btn-xs ${abSlot === 'B' ? 'btn-active' : ''}`}
            onClick={onToggleAb}
            title={t.topBar.abCompare}
          >
            {t.topBar.abCompare}: {abSlot}
          </button>

          <SmartTooltip tipKey="master.bypass">
            <button
              className={`btn btn-xs ${config.masterBypass ? 'btn-warn' : 'btn-active'}`}
              onClick={onToggleMasterBypass}
            >
              <Power size={12} />
              <span>
                {t.topBar.masterBypass}: {config.masterBypass ? t.topBar.bypassed : t.topBar.active}
              </span>
            </button>
          </SmartTooltip>
        </div>
      </div>

      {/* Live Telemetry Strip */}
      <div className="telemetry-bar">
        <div className="tele-box">
          <span className="tele-label">INPUT PEAK</span>
          <span className="tele-val" style={{ color: '#9aa1ae' }}>
            {telemetry.inputPeakDb > -90 ? `${telemetry.inputPeakDb.toFixed(1)} dB` : '-∞ dB'}
          </span>
        </div>
        <div className="tele-box">
          <span className="tele-label">OUTPUT PEAK</span>
          <span className="tele-val" style={{ color: telemetry.outputPeakDb > -1.5 ? '#d94a56' : '#eceef2' }}>
            {telemetry.outputPeakDb > -90 ? `${telemetry.outputPeakDb.toFixed(1)} dB` : '-∞ dB'}
          </span>
        </div>
        <div className="tele-box">
          <span className="tele-label">LOUDNESS</span>
          <span className="tele-val">
            {telemetry.momentaryLufs > -68 ? `${telemetry.momentaryLufs.toFixed(1)} LUFS` : '-- LUFS'}
          </span>
        </div>
        <div className="tele-box">
          <span className="tele-label">GAIN REDUCTION</span>
          <span className="tele-val" style={{ color: telemetry.compGrDb + telemetry.limiterGrDb > 0.3 ? '#d49a3a' : '#9aa1ae' }}>
            -{(telemetry.compGrDb + telemetry.limiterGrDb).toFixed(1)} dB
          </span>
        </div>
        <div className="tele-box">
          <span className="tele-label">PHONE BUFFER</span>
          <span className="tele-val" style={{ color: '#9aa1ae' }}>
            {telemetry.jitterMs > 0 ? `${telemetry.jitterMs.toFixed(1)} ms` : 'IDLE'}
          </span>
        </div>
      </div>

      {/* EASY MODE */}
      {viewMode === 'easy' ? (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flexShrink: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#eceef2' }}>{t.dsp.easyTitle}</div>
            <div style={{ fontSize: 11.5, color: '#697180' }}>{t.dsp.easySubtitle}</div>
          </div>

          <div className="dsp-module-card enabled" style={{ padding: 10 }}>
            <ParametricEqCanvas
              config={config.parametricEq}
              compact
              onChange={(parametricEq) => onChange({ ...config, parametricEq })}
            />
          </div>

          <div className="easy-grid">
            <SmartTooltip tipKey="mod.aiNoise">
              <div className="easy-card" style={{ width: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>{t.dsp.easyCards.noiseClean}</strong>
                  <button
                    className={`btn btn-xs ${config.aiNoise.enabled ? 'btn-active' : ''}`}
                    onClick={() =>
                      onChange({
                        ...config,
                        aiNoise: { ...config.aiNoise, enabled: !config.aiNoise.enabled },
                        noiseGate: { ...config.noiseGate, enabled: !config.aiNoise.enabled },
                      })
                    }
                  >
                    {config.aiNoise.enabled ? t.topBar.active : 'OFF'}
                  </button>
                </div>
                <label style={{ fontSize: 11, color: '#9aa1ae' }}>
                  {t.dsp.params.strength}: <strong style={{ color: '#eceef2' }}>{config.aiNoise.strength}%</strong>
                  <input
                    type="range"
                    className="h-slider"
                    min={0}
                    max={100}
                    value={config.aiNoise.strength}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      onChange({
                        ...config,
                        aiNoise: { ...config.aiNoise, enabled: v > 0 || (config.aiNoise.deClickStrength ?? 0) > 0, strength: v, vadSensitivity: Math.round(v * 0.65) },
                        noiseGate: { ...config.noiseGate, enabled: v > 20, thresholdDb: -58 + (v / 100) * 10 },
                      });
                    }}
                  />
                </label>
                <label style={{ fontSize: 11, color: '#9aa1ae' }}>
                  {t.dsp.params.deClickStrength}: <strong style={{ color: '#eceef2' }}>{config.aiNoise.deClickStrength ?? 0}%</strong>
                  <input
                    type="range"
                    className="h-slider"
                    min={0}
                    max={100}
                    value={config.aiNoise.deClickStrength ?? 0}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      onChange({
                        ...config,
                        aiNoise: {
                          ...config.aiNoise,
                          enabled: v > 0 || config.aiNoise.strength > 0,
                          deClickStrength: v,
                          deClickSensitivity: Math.min(85, Math.round(35 + v * 0.45)),
                        },
                      });
                    }}
                  />
                </label>
              </div>
            </SmartTooltip>

            <SmartTooltip tipKey="mod.parametricEq">
              <div className="easy-card" style={{ width: '100%' }}>
                <strong>{t.dsp.easyCards.voiceTone}</strong>
                <input
                  type="range"
                  className="h-slider"
                  min={-8}
                  max={10}
                  step={0.5}
                  value={warmthBand?.gain ?? 0}
                  onChange={(e) => updateEasyWarmth(Number(e.target.value))}
                />
                <div style={{ fontSize: 11.5, color: '#9aa1ae', fontWeight: 600 }}>
                  {(warmthBand?.gain ?? 0) > 0 ? '+' : ''}{(warmthBand?.gain ?? 0).toFixed(1)} dB
                </div>
              </div>
            </SmartTooltip>

            <SmartTooltip tipKey="mod.parametricEq">
              <div className="easy-card" style={{ width: '100%' }}>
                <strong>{t.dsp.easyCards.clarityPresence}</strong>
                <input
                  type="range"
                  className="h-slider"
                  min={-8}
                  max={10}
                  step={0.5}
                  value={clarityBand?.gain ?? 0}
                  onChange={(e) => updateEasyClarity(Number(e.target.value))}
                />
                <div style={{ fontSize: 11.5, color: '#9aa1ae', fontWeight: 600 }}>
                  {(clarityBand?.gain ?? 0) > 0 ? '+' : ''}{(clarityBand?.gain ?? 0).toFixed(1)} dB
                </div>
              </div>
            </SmartTooltip>

            <SmartTooltip tipKey="mod.compressor">
              <div className="easy-card" style={{ width: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>{t.dsp.easyCards.volumeControl}</strong>
                  <GainReductionBar grDb={telemetry.compGrDb} />
                </div>
                <input
                  type="range"
                  className="h-slider"
                  min={1}
                  max={8}
                  step={0.2}
                  value={config.compressor.ratio}
                  onChange={(e) => {
                    const r = Number(e.target.value);
                    onChange({
                      ...config,
                      compressor: {
                        ...config.compressor,
                        enabled: r > 1.1,
                        ratio: r,
                        thresholdDb: -14 - r * 1.8,
                        makeupGainDb: Math.max(0, (r - 1) * 1.1),
                      },
                    });
                  }}
                />
                <div style={{ fontSize: 11.5, color: '#9aa1ae', fontWeight: 600 }}>
                  Ratio {config.compressor.ratio.toFixed(1)}:1
                </div>
              </div>
            </SmartTooltip>

            <SmartTooltip tipKey="mod.deEsser">
              <div className="easy-card" style={{ width: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>{t.dsp.easyCards.sibilance}</strong>
                  <button
                    className={`btn btn-xs ${config.deEsser.enabled ? 'btn-active' : ''}`}
                    onClick={() =>
                      onChange({ ...config, deEsser: { ...config.deEsser, enabled: !config.deEsser.enabled } })
                    }
                  >
                    {config.deEsser.enabled ? t.topBar.active : 'OFF'}
                  </button>
                </div>
                <input
                  type="range"
                  className="h-slider"
                  min={0}
                  max={18}
                  step={0.5}
                  value={config.deEsser.maxReductionDb}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      deEsser: {
                        ...config.deEsser,
                        enabled: Number(e.target.value) > 0,
                        maxReductionDb: Number(e.target.value),
                      },
                    })
                  }
                />
                <div style={{ fontSize: 11.5, color: '#9aa1ae', fontWeight: 600 }}>
                  -{config.deEsser.maxReductionDb.toFixed(1)} dB
                </div>
              </div>
            </SmartTooltip>

            <SmartTooltip tipKey="mod.reverbDelay">
              <div className="easy-card" style={{ width: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>{t.dsp.easyCards.funFx}</strong>
                  <button
                    className={`btn btn-xs ${config.reverbDelay.enabled || config.pitchFormant.enabled ? 'btn-active' : ''}`}
                    onClick={() => {
                      const next = !(config.reverbDelay.enabled || config.pitchFormant.enabled);
                      onChange({
                        ...config,
                        reverbDelay: { ...config.reverbDelay, enabled: next },
                        pitchFormant: { ...config.pitchFormant, enabled: next },
                      });
                    }}
                  >
                    {config.reverbDelay.enabled || config.pitchFormant.enabled ? t.topBar.active : 'OFF'}
                  </button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 11, color: '#9aa1ae' }}>
                    Reverb: {config.reverbDelay.reverbMix}%
                    <input
                      type="range"
                      className="h-slider"
                      min={0}
                      max={65}
                      value={config.reverbDelay.reverbMix}
                      onChange={(e) =>
                        onChange({
                          ...config,
                          reverbDelay: {
                            ...config.reverbDelay,
                            enabled: Number(e.target.value) > 0,
                            reverbMix: Number(e.target.value),
                          },
                        })
                      }
                    />
                  </label>
                  <label style={{ fontSize: 11, color: '#9aa1ae' }}>
                    Pitch: {config.pitchFormant.pitchSemitones > 0 ? '+' : ''}{config.pitchFormant.pitchSemitones} st
                    <input
                      type="range"
                      className="h-slider"
                      min={-12}
                      max={12}
                      step={1}
                      value={config.pitchFormant.pitchSemitones}
                      onChange={(e) =>
                        onChange({
                          ...config,
                          pitchFormant: {
                            ...config.pitchFormant,
                            enabled: Number(e.target.value) !== 0,
                            pitchSemitones: Number(e.target.value),
                          },
                        })
                      }
                    />
                  </label>
                </div>
              </div>
            </SmartTooltip>
          </div>
        </>
      ) : (
        /* PRO MODE — CLEAN MONOCHROME STUDIO RACK */
        <>
          <div className="section-header" style={{ flexShrink: 0 }}>
            <span>{t.dsp.rackTitle}</span>
            <span style={{ fontSize: 10.5, color: '#697180', textTransform: 'none', letterSpacing: 0 }}>
              {t.dsp.dragHint}
            </span>
          </div>

          {config.order.map((id, idx) => {
            const modCfg = config[id];
            const isEnabled = modCfg.enabled;
            const isCollapsed = Boolean(collapsed[id]);

            return (
              <div
                key={id}
                onDragOver={(e) => {
                  if (!dragId) return;
                  e.preventDefault();
                  if (dragId !== id) setDragOverId(id);
                }}
                onDragLeave={() => {
                  if (dragOverId === id) setDragOverId(null);
                }}
                onDrop={(e) => {
                  if (!dragId) return;
                  e.preventDefault();
                  handleDrop(id);
                }}
                className={`dsp-module-card ${isEnabled ? 'enabled' : ''} ${dragId === id ? 'dragging' : ''} ${
                  dragOverId === id ? 'drag-over' : ''
                }`}
              >
                <div className="dsp-module-head">
                  <div className="dsp-module-title" onClick={() => toggleCollapse(id)}>
                    <span
                      className="drag-handle"
                      draggable
                      onClick={(e) => e.stopPropagation()}
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', id);
                        setDragId(id);
                      }}
                      onDragEnd={() => {
                        setDragId(null);
                        setDragOverId(null);
                      }}
                      title={t.dsp.dragHint}
                    >
                      <GripVertical size={14} />
                    </span>
                    {isCollapsed ? <ChevronRight size={13} color="#697180" /> : <ChevronDown size={13} color="#697180" />}
                    <span
                      style={{
                        fontSize: 10,
                        color: '#697180',
                        fontVariantNumeric: 'tabular-nums',
                        minWidth: 18,
                      }}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <SmartTooltip tipKey={`mod.${id}`}>
                      <span>{t.dsp.modules[id]}</span>
                    </SmartTooltip>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {id === 'noiseGate' && isEnabled && (
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 600,
                          padding: '2px 7px',
                          borderRadius: 4,
                          background: '#101216',
                          border: '1px solid #252932',
                          color: telemetry.gateOpen ? '#38b27b' : '#697180',
                        }}
                      >
                        {telemetry.gateOpen ? t.dsp.gateOpen : t.dsp.gateClosed}
                      </span>
                    )}
                    {id === 'deEsser' && isEnabled && <GainReductionBar grDb={telemetry.deEsserGrDb} />}
                    {id === 'compressor' && isEnabled && <GainReductionBar grDb={telemetry.compGrDb} />}
                    {id === 'limiter' && isEnabled && <GainReductionBar grDb={telemetry.limiterGrDb} />}

                    <button className="btn btn-xs" disabled={idx === 0} onClick={() => moveModule(id, -1)}>
                      <ArrowUp size={11} />
                    </button>
                    <button className="btn btn-xs" disabled={idx === config.order.length - 1} onClick={() => moveModule(id, 1)}>
                      <ArrowDown size={11} />
                    </button>
                    <button className="btn btn-xs" onClick={() => resetModule(id)} title={t.dsp.resetModule}>
                      <RotateCcw size={11} />
                    </button>
                    <button
                      className={`btn btn-xs ${isEnabled ? 'btn-active' : ''}`}
                      onClick={() =>
                        onChange({
                          ...config,
                          [id]: { ...modCfg, enabled: !isEnabled },
                        })
                      }
                    >
                      <Power size={11} />
                      <span>{isEnabled ? t.topBar.active : 'OFF'}</span>
                    </button>
                  </div>
                </div>

                {!isCollapsed && (
                  <div className="dsp-module-body" style={{ opacity: isEnabled ? 1 : 0.45 }}>
                    {renderModuleBody(id)}
                  </div>
                )}
              </div>
            );
          })}
        </>
      )}
    </main>
  );
};
