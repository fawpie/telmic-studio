import React, { useEffect, useRef } from 'react';
import { GRAPHIC_EQ_FREQS, GraphicEqConfig } from '../types/audio';
import { useI18n } from '../i18n/I18nContext';

interface GraphicEq31Props {
  config: GraphicEqConfig;
  onChange: (next: GraphicEqConfig) => void;
}

export const GraphicEq31: React.FC<GraphicEq31Props> = ({ config, onChange }) => {
  const { t } = useI18n();
  const paintingRef = useRef(false);

  useEffect(() => {
    const stop = () => {
      paintingRef.current = false;
    };
    window.addEventListener('mouseup', stop);
    return () => window.removeEventListener('mouseup', stop);
  }, []);

  const setBandFromEvent = (idx: number, e: React.MouseEvent<HTMLDivElement>) => {
    const track = e.currentTarget.querySelector('.geq-track') as HTMLElement | null;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const norm = 1 - Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const db = Number(((norm * 2 - 1) * 18).toFixed(1));
    const next = [...config.gains];
    next[idx] = db;
    onChange({ ...config, gains: next });
  };

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', gap: 8, touchAction: 'none' }}
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 11, color: '#94a3b8' }}>{t.dsp.eq.graphicHint}</span>
        <button
          className="btn btn-xs"
          onClick={() => onChange({ ...config, gains: new Array(31).fill(0) })}
        >
          {t.dsp.eq.resetFlat}
        </button>
      </div>

      <div className="geq-grid">
        {GRAPHIC_EQ_FREQS.map((freq, idx) => {
          const g = config.gains[idx] || 0;
          const pct = Math.min(50, (Math.abs(g) / 18) * 50);
          const lbl = freq >= 1000 ? `${freq / 1000}k` : String(freq);
          return (
            <div
              key={freq}
              className="geq-col"
              draggable={false}
              onDragStart={(e) => e.preventDefault()}
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                paintingRef.current = true;
                setBandFromEvent(idx, e);
              }}
              onMouseMove={(e) => {
                if (paintingRef.current) {
                  e.preventDefault();
                  setBandFromEvent(idx, e);
                }
              }}
              onDoubleClick={() => {
                const next = [...config.gains];
                next[idx] = 0;
                onChange({ ...config, gains: next });
              }}
            >
              <span className="geq-val">{g === 0 ? '0' : `${g > 0 ? '+' : ''}${Math.round(g)}`}</span>
              <div className="geq-track">
                <div className="geq-zero-line" />
                {Math.abs(g) > 0.1 && (
                  <div
                    className="geq-fill"
                    style={{
                      top: g > 0 ? `${50 - pct}%` : '50%',
                      height: `${pct}%`,
                      background: g > 0 ? '#4d8cf4' : '#7b8596',
                    }}
                  />
                )}
              </div>
              <span className="geq-label">{lbl}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
