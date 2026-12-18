import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n/I18nContext';
import { HelpCircle } from 'lucide-react';

interface SmartTooltipProps {
  tipKey?: string;
  children: React.ReactElement;
  delayMs?: number;
}

export const SmartTooltip: React.FC<SmartTooltipProps> = ({
  tipKey,
  children,
  delayMs = 260,
}) => {
  const { t, tooltipsEnabled, setActiveTipKey, shiftHeld } = useI18n();
  const [visible, setVisible] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const timerRef = useRef<number | null>(null);
  const anchorRef = useRef<HTMLElement | null>(null);

  const entry = tipKey ? t.tips[tipKey] : undefined;

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  if (!entry || !tipKey) {
    return children;
  }

  const computePos = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const cardW = 330;
    const cardH = shiftHeld ? 240 : 175;
    let left = r.left + r.width / 2 - cardW / 2;
    left = Math.max(12, Math.min(window.innerWidth - cardW - 12, left));
    let top = r.top - cardH - 10;
    if (top < 12) {
      top = r.bottom + 10;
    }
    if (top + cardH > window.innerHeight - 40) {
      top = Math.max(12, window.innerHeight - cardH - 44);
    }
    setPos({ left, top });
  };

  const handleEnter = (e: React.MouseEvent<HTMLElement>) => {
    anchorRef.current = e.currentTarget;
    setActiveTipKey(tipKey);
    if (tooltipsEnabled) {
      computePos(e.currentTarget);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        if (anchorRef.current) computePos(anchorRef.current);
        setVisible(true);
      }, delayMs);
    }
  };

  const handleLeave = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setVisible(false);
    setActiveTipKey(null);
  };

  return (
    <>
      <span
        style={{ display: 'inline-flex', alignItems: 'center' }}
        onMouseEnter={handleEnter}
        onMouseLeave={handleLeave}
      >
        {children}
      </span>
      {visible &&
        tooltipsEnabled &&
        createPortal(
          <div
            className="smart-tooltip-portal"
            style={{ left: pos.left, top: pos.top }}
          >
            <div className="tip-title">{entry.title}</div>
            <div className="tip-summary">{entry.summary}</div>
            <div className="tip-when">
              <strong>{t.guideBar.whenLabel}:</strong> {entry.whenToUse}
            </div>
            {shiftHeld && (
              <div className="tip-tech">
                <strong>{t.guideBar.techLabel}:</strong> {entry.techDetail}
              </div>
            )}
            <div className="tip-footer">
              <span>{shiftHeld ? t.guideBar.techLabel : t.guideBar.shiftHint}</span>
              <span>Shift</span>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

export const StudioGuideBar: React.FC = () => {
  const { t, guideBarEnabled, activeTip, shiftHeld } = useI18n();
  if (!guideBarEnabled) return null;

  return (
    <div className="guide-bar">
      <HelpCircle size={13} color="#697180" style={{ flexShrink: 0 }} />
      {activeTip ? (
        <>
          <span className="guide-bar-title">{activeTip.title}:</span>
          <span className="guide-bar-text">
            {shiftHeld ? `${t.guideBar.techLabel}: ${activeTip.techDetail}` : `${activeTip.summary} — ${activeTip.whenToUse}`}
          </span>
        </>
      ) : (
        <span className="guide-bar-text">{t.guideBar.idle}</span>
      )}
    </div>
  );
};
