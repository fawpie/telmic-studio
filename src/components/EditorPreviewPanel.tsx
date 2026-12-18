import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import { Check, Scissors } from 'lucide-react';

export const EditorPreviewPanel: React.FC = () => {
  const { t } = useI18n();

  return (
    <div className="page-container">
      <div className="studio-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Scissors size={18} color="#9aa1ae" />
            <div>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{t.editorPreview.title}</h2>
              <p style={{ margin: '2px 0 0', color: '#9aa1ae', fontSize: 12 }}>
                {t.editorPreview.subtitle}
              </p>
            </div>
          </div>
          <span
            style={{
              fontSize: 10.5,
              fontWeight: 600,
              padding: '4px 9px',
              borderRadius: 5,
              background: '#101216',
              border: '1px solid #252932',
              color: '#9aa1ae',
            }}
          >
            {t.editorPreview.badge}
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 8 }}>
          {t.editorPreview.features.map((feat) => (
            <div
              key={feat}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                background: '#101216',
                border: '1px solid #252932',
                borderRadius: 6,
                padding: '9px 11px',
                lineHeight: 1.45,
                color: '#c7cdd8',
                fontSize: 12,
              }}
            >
              <Check size={14} color="#697180" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{feat}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
