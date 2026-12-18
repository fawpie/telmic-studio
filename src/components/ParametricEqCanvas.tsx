import React, { useEffect, useRef, useState } from 'react';
import { EqFilterType, ParametricBand, ParametricEqConfig } from '../types/audio';
import {
  computeBiquadCoeffs,
  dbToY,
  evalBiquadMagnitudeDb,
  evalCombinedEqDb,
  freqToX,
  xToFreq,
  yToDb,
} from '../audio/biquadMath';
import { studioAudioEngine } from '../audio/audioEngine';
import { useI18n } from '../i18n/I18nContext';
import { createDefaultBands } from '../audio/presets';

const GRID_FREQS = [30, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 16000];
const GRID_DBS = [-18, -12, -6, 0, 6, 12, 18];

interface ParametricEqCanvasProps {
  config: ParametricEqConfig;
  compact?: boolean;
  onChange: (next: ParametricEqConfig) => void;
}

export const ParametricEqCanvas: React.FC<ParametricEqCanvasProps> = ({
  config,
  compact = false,
  onChange,
}) => {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [selectedId, setSelectedId] = useState<string>(config.bands[0]?.id ?? 'b1');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const configRef = useRef(config);
  configRef.current = config;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const selectedBand = config.bands.find((b) => b.id === selectedId) || config.bands[0];

  const updateBand = (id: string, patch: Partial<ParametricBand>) => {
    const cur = configRef.current;
    onChangeRef.current({
      ...cur,
      bands: cur.bands.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    });
  };

  // Window-level mouse tracking while dragging an EQ node so it NEVER drops or triggers HTML drag
  useEffect(() => {
    if (!draggingId) return;

    const handleMove = (e: MouseEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
      const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
      const freq = Math.round(xToFreq(x, rect.width));
      const gain = Number(Math.max(-24, Math.min(24, yToDb(y, rect.height, 24))).toFixed(1));
      updateBand(draggingId, { frequency: freq, gain });
    };

    const handleUp = () => {
      setDraggingId(null);
    };

    window.addEventListener('mousemove', handleMove, { passive: false });
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [draggingId]);

  // 60fps spectrum + EQ curve renderer
  useEffect(() => {
    let rafId = 0;
    const preBins = new Uint8Array(1024);
    const postBins = new Uint8Array(1024);

    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(260, Math.floor(rect.width));
        const h = Math.max(150, Math.floor(rect.height));

        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          ctx.fillStyle = '#101216';
          ctx.fillRect(0, 0, w, h);

          ctx.lineWidth = 1;
          ctx.font = '10px Segoe UI, Inter, system-ui, sans-serif';
          for (const f of GRID_FREQS) {
            const x = freqToX(f, w);
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();

            ctx.fillStyle = '#606875';
            const lbl = f >= 1000 ? `${f / 1000}k` : String(f);
            ctx.fillText(lbl, x + 3, h - 5);
          }

          for (const db of GRID_DBS) {
            const y = dbToY(db, h, 24);
            ctx.strokeStyle = db === 0 ? 'rgba(255, 255, 255, 0.16)' : 'rgba(255, 255, 255, 0.045)';
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();

            ctx.fillStyle = db === 0 ? '#8c94a3' : '#505764';
            ctx.fillText(`${db > 0 ? '+' : ''}${db}`, 4, y - 3);
          }

          const sr = studioAudioEngine.getSampleRate();
          const nyquist = sr / 2;

          const drawRta = (bins: Uint8Array, fillStyle: string, strokeStyle: string) => {
            ctx.beginPath();
            ctx.moveTo(0, h);
            const steps = 160;
            for (let i = 0; i <= steps; i++) {
              const x = (i / steps) * w;
              const freq = xToFreq(x, w);
              const binIdx = Math.min(bins.length - 1, Math.max(1, Math.round((freq / nyquist) * bins.length)));
              const val = bins[binIdx] / 255;
              const y = h - val * h * 0.92;
              ctx.lineTo(x, y);
            }
            ctx.lineTo(w, h);
            ctx.closePath();
            ctx.fillStyle = fillStyle;
            ctx.fill();
            ctx.strokeStyle = strokeStyle;
            ctx.lineWidth = 1;
            ctx.stroke();
          };

          if (studioAudioEngine.getPreEqSpectrum(preBins)) {
            drawRta(preBins, 'rgba(154, 161, 174, 0.05)', 'rgba(154, 161, 174, 0.14)');
          }
          if (studioAudioEngine.getPostEqSpectrum(postBins)) {
            drawRta(postBins, 'rgba(77, 140, 244, 0.12)', 'rgba(77, 140, 244, 0.38)');
          }

          if (selectedBand && selectedBand.enabled && config.enabled) {
            const coeffs = computeBiquadCoeffs(
              selectedBand.type,
              selectedBand.frequency,
              selectedBand.gain,
              selectedBand.q,
              sr
            );
            ctx.beginPath();
            const zeroY = dbToY(0, h, 24);
            ctx.moveTo(0, zeroY);
            for (let x = 0; x <= w; x += 3) {
              const f = xToFreq(x, w);
              const db = evalBiquadMagnitudeDb(coeffs, f, sr);
              ctx.lineTo(x, dbToY(Math.max(-24, Math.min(24, db)), h, 24));
            }
            ctx.lineTo(w, zeroY);
            ctx.closePath();
            ctx.fillStyle = 'rgba(77, 140, 244, 0.12)';
            ctx.fill();
          }

          ctx.beginPath();
          const zeroY = dbToY(0, h, 24);
          for (let x = 0; x <= w; x += 2) {
            const f = xToFreq(x, w);
            const db = config.enabled
              ? evalCombinedEqDb(config.bands, config.preGainDb, f, sr)
              : 0;
            const y = dbToY(Math.max(-24, Math.min(24, db)), h, 24);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = config.enabled ? '#e2e7f0' : '#4b5262';
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.lineTo(w, zeroY);
          ctx.lineTo(0, zeroY);
          ctx.closePath();
          ctx.fillStyle = config.enabled ? 'rgba(226, 231, 240, 0.05)' : 'transparent';
          ctx.fill();

          config.bands.forEach((b, idx) => {
            const x = freqToX(b.frequency, w);
            const gainVal =
              b.type === 'highpass' || b.type === 'lowpass' || b.type === 'notch' || b.type === 'bandpass'
                ? 0
                : b.gain;
            const y = dbToY(gainVal, h, 24);
            const isSel = b.id === selectedId;
            const isHov = b.id === hoveredId || b.id === draggingId;

            if (isSel || isHov) {
              ctx.beginPath();
              ctx.arc(x, y, 13, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(77, 140, 244, 0.22)';
              ctx.fill();
            }

            ctx.beginPath();
            ctx.arc(x, y, isSel || isHov ? 8.5 : 6.5, 0, Math.PI * 2);
            ctx.fillStyle = isSel ? '#4d8cf4' : b.enabled ? '#2c323e' : '#1b1e24';
            ctx.fill();
            ctx.strokeStyle = isSel || isHov ? '#eceef2' : b.enabled ? '#8d96a6' : '#3a404d';
            ctx.lineWidth = isSel || isHov ? 1.8 : 1.2;
            ctx.stroke();

            ctx.fillStyle = isSel ? '#ffffff' : b.enabled ? '#e2e6ee' : '#697180';
            ctx.font = '600 9px Segoe UI, Inter, system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(idx + 1), x, y + 0.5);
          });

          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [config, selectedId, selectedBand, hoveredId, draggingId]);

  const findNearestBand = (x: number, y: number, w: number, h: number, radius = 26): ParametricBand | null => {
    let best: ParametricBand | null = null;
    let bestDist = radius;
    for (const b of config.bands) {
      const bx = freqToX(b.frequency, w);
      const by = dbToY(
        b.type === 'highpass' || b.type === 'lowpass' || b.type === 'notch' || b.type === 'bandpass' ? 0 : b.gain,
        h,
        24
      );
      const d = Math.hypot(x - bx, y - by);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || !canvasRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = canvasRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const hit = findNearestBand(x, y, rect.width, rect.height, 26);
    if (hit) {
      setSelectedId(hit.id);
      setDraggingId(hit.id);
      if (!hit.enabled) updateBand(hit.id, { enabled: true });
    } else if (selectedBand) {
      // Clicking empty canvas moves currently selected band smoothly to cursor & drags it!
      const freq = Math.round(xToFreq(x, rect.width));
      const gain = Number(Math.max(-24, Math.min(24, yToDb(y, rect.height, 24))).toFixed(1));
      updateBand(selectedBand.id, { enabled: true, frequency: freq, gain });
      setDraggingId(selectedBand.id);
    }
  };

  const handleMouseMoveHover = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (draggingId || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const hit = findNearestBand(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height, 24);
    setHoveredId(hit ? hit.id : null);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (!selectedBand) return;
    e.preventDefault();
    e.stopPropagation();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const nextQ = Number(Math.max(0.2, Math.min(16, selectedBand.q * factor)).toFixed(2));
    updateBand(selectedBand.id, { q: nextQ });
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!selectedBand) return;
    updateBand(selectedBand.id, { gain: 0, q: 1.0 });
  };

  const addBand = () => {
    if (config.bands.length >= 16) return;
    const id = `b${Date.now()}`;
    const newBand: ParametricBand = {
      id,
      enabled: true,
      type: 'peaking',
      frequency: 1000,
      gain: 0,
      q: 1.2,
    };
    onChange({ ...config, bands: [...config.bands, newBand] });
    setSelectedId(id);
  };

  const flattenEq = () => {
    onChange({
      ...config,
      preGainDb: 0,
      bands: createDefaultBands().map((b) => ({
        ...b,
        gain: 0,
        enabled: b.type !== 'lowpass',
      })),
    });
  };

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
    >
      <div
        style={{
          position: 'relative',
          borderRadius: 10,
          overflow: 'hidden',
          border: '1px solid rgba(148,163,184,0.18)',
        }}
      >
        <canvas
          ref={canvasRef}
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
          style={{
            width: '100%',
            height: compact ? 185 : 245,
            display: 'block',
            touchAction: 'none',
            cursor: draggingId ? 'grabbing' : hoveredId ? 'grab' : 'crosshair',
          }}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMoveHover}
          onMouseLeave={() => setHoveredId(null)}
          onWheel={handleWheel}
          onDoubleClick={handleDoubleClick}
        />
        <div
          style={{
            position: 'absolute',
            top: 6,
            right: 8,
            fontSize: 10,
            color: '#94a3b8',
            background: 'rgba(10,13,20,0.78)',
            padding: '2px 7px',
            borderRadius: 6,
            pointerEvents: 'none',
          }}
        >
          {t.dsp.eq.dragHelp}
        </div>
      </div>

      {!compact && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div className="eq-band-chips">
              {config.bands.map((b, idx) => (
                <button
                  key={b.id}
                  className={`eq-chip ${b.id === selectedId ? 'selected' : ''} ${!b.enabled ? 'disabled' : ''}`}
                  onClick={() => setSelectedId(b.id)}
                >
                  <span>B{idx + 1}</span>
                  <span style={{ color: '#697180' }}>
                    {b.frequency >= 1000 ? `${(b.frequency / 1000).toFixed(1)}k` : `${b.frequency}`}
                  </span>
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn btn-xs" onClick={addBand} disabled={config.bands.length >= 16}>
                {t.dsp.eq.addBand}
              </button>
              <button className="btn btn-xs" onClick={flattenEq}>
                {t.dsp.eq.resetFlat}
              </button>
            </div>
          </div>

          {selectedBand && (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 12,
                background: '#0d111a',
                border: '1px solid rgba(148,163,184,0.14)',
                borderRadius: 9,
                padding: '8px 12px',
              }}
            >
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700 }}>
                <input
                  type="checkbox"
                  checked={selectedBand.enabled}
                  onChange={(e) => updateBand(selectedBand.id, { enabled: e.target.checked })}
                />
                {t.dsp.eq.active}
              </label>

              <select
                className="studio-select"
                value={selectedBand.type}
                onChange={(e) => updateBand(selectedBand.id, { type: e.target.value as EqFilterType })}
              >
                {(['peaking', 'lowshelf', 'highshelf', 'highpass', 'lowpass', 'notch', 'bandpass'] as EqFilterType[]).map(
                  (ft) => (
                    <option key={ft} value={ft}>
                      {t.dsp.eq.filterTypes[ft]}
                    </option>
                  )
                )}
              </select>

              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#94a3b8' }}>
                {t.dsp.eq.freq}:
                <input
                  type="range"
                  className="h-slider"
                  style={{ width: 110 }}
                  min={Math.log10(20)}
                  max={Math.log10(20000)}
                  step={0.005}
                  value={Math.log10(Math.max(20, selectedBand.frequency))}
                  onChange={(e) =>
                    updateBand(selectedBand.id, { frequency: Math.round(Math.pow(10, Number(e.target.value))) })
                  }
                />
                <span style={{ color: '#e2e8f0', minWidth: 54, fontVariantNumeric: 'tabular-nums' }}>
                  {selectedBand.frequency >= 1000
                    ? `${(selectedBand.frequency / 1000).toFixed(2)} kHz`
                    : `${selectedBand.frequency} Hz`}
                </span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#94a3b8' }}>
                {t.dsp.eq.gain}:
                <input
                  type="range"
                  className="h-slider"
                  style={{ width: 95 }}
                  min={-24}
                  max={24}
                  step={0.1}
                  value={selectedBand.gain}
                  onChange={(e) => updateBand(selectedBand.id, { gain: Number(e.target.value) })}
                />
                <span style={{ color: '#eceef2', minWidth: 46, fontVariantNumeric: 'tabular-nums' }}>
                  {selectedBand.gain > 0 ? '+' : ''}{selectedBand.gain.toFixed(1)} dB
                </span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#94a3b8' }}>
                {t.dsp.eq.q}:
                <input
                  type="range"
                  className="h-slider"
                  style={{ width: 80 }}
                  min={0.2}
                  max={14}
                  step={0.05}
                  value={selectedBand.q}
                  onChange={(e) => updateBand(selectedBand.id, { q: Number(e.target.value) })}
                />
                <span style={{ color: '#e2e8f0', minWidth: 34 }}>{selectedBand.q.toFixed(2)}</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#94a3b8', marginLeft: 'auto' }}>
                {t.dsp.eq.preGain}:
                <input
                  type="range"
                  className="h-slider"
                  style={{ width: 70 }}
                  min={-12}
                  max={12}
                  step={0.5}
                  value={config.preGainDb}
                  onChange={(e) => onChange({ ...config, preGainDb: Number(e.target.value) })}
                />
                <span style={{ color: '#eceef2', minWidth: 42 }}>
                  {config.preGainDb > 0 ? '+' : ''}{config.preGainDb.toFixed(1)} dB
                </span>
              </label>
            </div>
          )}
        </>
      )}
    </div>
  );
};
