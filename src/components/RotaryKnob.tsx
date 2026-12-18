import React, { useEffect, useRef, useState } from 'react';
import { SmartTooltip } from './SmartTooltip';

interface RotaryKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  unit?: string;
  color?: string;
  size?: number;
  decimals?: number;
  tipKey?: string;
  disabled?: boolean;
  onChange: (val: number) => void;
}

export const RotaryKnob: React.FC<RotaryKnobProps> = ({
  label,
  value,
  min,
  max,
  step = 0.1,
  defaultValue,
  unit = '',
  size = 50,
  decimals = 1,
  tipKey,
  disabled = false,
  onChange,
}) => {
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ startY: number; startX: number; startVal: number } | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const clampSnap = (v: number) => {
    const clamped = Math.max(min, Math.min(max, v));
    const snapped = Math.round(clamped / step) * step;
    return Number(snapped.toFixed(4));
  };

  useEffect(() => {
    if (!dragging) return;

    const handleMove = (e: MouseEvent) => {
      if (!dragRef.current) return;
      e.preventDefault();
      const dy = dragRef.current.startY - e.clientY;
      const dx = e.clientX - dragRef.current.startX;
      const deltaPx = dy + dx * 0.35;
      const sensitivity = e.shiftKey ? 0.0014 : 0.0058;
      const next = clampSnap(dragRef.current.startVal + deltaPx * (max - min) * sensitivity);
      onChangeRef.current(next);
    };

    const handleUp = () => {
      dragRef.current = null;
      setDragging(false);
    };

    window.addEventListener('mousemove', handleMove, { passive: false });
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [dragging, min, max, step]);

  const norm = Math.max(0, Math.min(1, (value - min) / Math.max(1e-6, max - min)));
  const startAngle = -135;
  const endAngle = 135;
  const angle = startAngle + norm * (endAngle - startAngle);

  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.38;

  const polar = (deg: number, radius: number) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return { x: cx + radius * Math.cos(rad), y: cy + radius * Math.sin(rad) };
  };

  const describeArc = (fromDeg: number, toDeg: number) => {
    const start = polar(fromDeg, r);
    const end = polar(toDeg, r);
    const largeArc = Math.abs(toDeg - fromDeg) > 180 ? 1 : 0;
    return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 1 ${end.x} ${end.y}`;
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = { startY: e.clientY, startX: e.clientX, startVal: value };
    setDragging(true);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    const dir = e.deltaY < 0 ? 1 : -1;
    const delta = (e.shiftKey ? step : Math.max(step, (max - min) / 36)) * dir;
    onChange(clampSnap(value + delta));
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled || defaultValue === undefined) return;
    onChange(defaultValue);
  };

  const pointerTip = polar(angle, r - 5);
  const formatted = `${decimals === 0 ? Math.round(value) : value.toFixed(decimals)}${unit ? ' ' + unit : ''}`;
  const arcColor = dragging ? '#6ba0f8' : '#4d8cf4';

  const content = (
    <div
      className={`knob-wrap ${dragging ? 'knob-active' : ''}`}
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      onMouseDown={handleMouseDown}
      onWheel={handleWheel}
      onDoubleClick={handleDoubleClick}
      style={{
        opacity: disabled ? 0.45 : 1,
        touchAction: 'none',
        cursor: disabled ? 'default' : dragging ? 'grabbing' : 'ns-resize',
      }}
    >
      <svg width={size} height={size} style={{ pointerEvents: 'none' }}>
        <path
          d={describeArc(startAngle, endAngle)}
          fill="none"
          stroke="#252932"
          strokeWidth={3.5}
          strokeLinecap="round"
        />
        {norm > 0.005 && (
          <path
            d={describeArc(startAngle, angle)}
            fill="none"
            stroke={arcColor}
            strokeWidth={3.5}
            strokeLinecap="round"
          />
        )}
        <circle
          cx={cx}
          cy={cy}
          r={r - 4}
          fill="#1b1e24"
          stroke={dragging ? '#4d8cf4' : '#323844'}
          strokeWidth={1.5}
        />
        <line
          x1={cx}
          y1={cy}
          x2={pointerTip.x}
          y2={pointerTip.y}
          stroke="#e2e6ee"
          strokeWidth={2}
          strokeLinecap="round"
        />
      </svg>
      <div className="knob-label">{label}</div>
      <div className="knob-value" style={{ borderColor: dragging ? '#4d8cf4' : undefined }}>
        {formatted}
      </div>
    </div>
  );

  return tipKey ? <SmartTooltip tipKey={tipKey}>{content}</SmartTooltip> : content;
};
