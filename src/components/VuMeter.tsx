import React, { useEffect, useRef } from 'react';

interface VuMeterProps {
  db: number;
  orientation?: 'vertical' | 'horizontal';
  height?: number;
  width?: number;
  segments?: number;
}

export const VuMeter: React.FC<VuMeterProps> = ({
  db,
  orientation = 'vertical',
  height = 132,
  width = 10,
  segments = 20,
}) => {
  const peakRef = useRef(-96);
  const holdTimeRef = useRef(0);

  const now = performance.now();
  if (db > peakRef.current) {
    peakRef.current = db;
    holdTimeRef.current = now;
  } else if (now - holdTimeRef.current > 850) {
    peakRef.current = Math.max(db, peakRef.current - 1.5);
  }

  useEffect(() => {
    if (db <= -95) peakRef.current = -96;
  }, [db]);

  const minDb = -60;
  const maxDb = 0;
  const norm = Math.max(0, Math.min(1, (db - minDb) / (maxDb - minDb)));
  const peakNorm = Math.max(0, Math.min(1, (peakRef.current - minDb) / (maxDb - minDb)));
  const activeCount = Math.round(norm * segments);
  const peakIdx = Math.min(segments - 1, Math.floor(peakNorm * segments));

  const segColor = (ratio: number) =>
    ratio > 0.88 ? '#d94a56' : ratio > 0.72 ? '#d49a3a' : '#38b27b';

  if (orientation === 'horizontal') {
    return (
      <div
        style={{
          display: 'flex',
          gap: 2,
          height,
          width: width === 10 ? '100%' : width,
          background: '#101216',
          padding: 2,
          borderRadius: 4,
          border: '1px solid #252932',
        }}
      >
        {Array.from({ length: segments }).map((_, i) => {
          const ratio = i / segments;
          const lit = i < activeCount;
          const isPeak = peakNorm > 0.02 && i === peakIdx;
          const col = segColor(ratio);
          return (
            <div
              key={i}
              style={{
                flex: 1,
                borderRadius: 1.5,
                background: lit || isPeak ? col : '#1d2027',
                opacity: lit ? 0.95 : isPeak ? 0.85 : 0.6,
              }}
            />
          );
        })}
      </div>
    );
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column-reverse',
        gap: 2,
        height,
        width,
        background: '#101216',
        padding: 2,
        borderRadius: 4,
        border: '1px solid #252932',
      }}
    >
      {Array.from({ length: segments }).map((_, i) => {
        const ratio = i / segments;
        const lit = i < activeCount;
        const isPeak = peakNorm > 0.02 && i === peakIdx;
        const col = segColor(ratio);
        return (
          <div
            key={i}
            style={{
              flex: 1,
              width: '100%',
              borderRadius: 1,
              background: lit || isPeak ? col : '#1d2027',
              opacity: lit ? 0.95 : isPeak ? 0.85 : 0.55,
            }}
          />
        );
      })}
    </div>
  );
};

export const GainReductionBar: React.FC<{ grDb: number; maxDb?: number; label?: string }> = ({
  grDb,
  maxDb = 18,
  label = 'GR',
}) => {
  const pct = Math.max(0, Math.min(100, (grDb / maxDb) * 100));
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 105 }}>
      <span style={{ fontSize: 10, color: '#697180', fontWeight: 600 }}>{label}</span>
      <div
        style={{
          flex: 1,
          height: 6,
          background: '#101216',
          borderRadius: 3,
          overflow: 'hidden',
          border: '1px solid #252932',
          display: 'flex',
          justifyContent: 'flex-end',
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: '100%',
            background: '#d49a3a',
            transition: 'width 40ms linear',
          }}
        />
      </div>
      <span
        style={{
          fontSize: 10,
          fontVariantNumeric: 'tabular-nums',
          color: grDb > 0.2 ? '#d49a3a' : '#697180',
          width: 40,
          textAlign: 'right',
        }}
      >
        -{grDb.toFixed(1)}dB
      </span>
    </div>
  );
};
