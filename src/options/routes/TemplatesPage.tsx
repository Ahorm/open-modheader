import { PRESETS } from '@rules/presets';
import { useApp } from '@shared/app-context';
import type { MessageKey } from '@i18n/index';
import { navigate } from '../router';
import { useState } from 'react';
import { send } from '@shared/client';
import type { ExtensionState } from '@core/types';
import { instantiateUserTemplate } from '@rules/factories';

export function TemplatesPage() {
  const { state, t } = useApp();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  if (!state) return null;
  const profile = [...state.profiles].sort((a, b) => a.sortOrder - b.sortOrder)[0];

  return (
    <div style={{ maxWidth: 700 }}>
      <div className="row" style={{ marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>{t('options.templates')}</h2>
        <span className="spacer" />
        <button className="btn primary" onClick={() => navigate('/templates/new')}>
          {t('template.create')}
        </button>
      </div>
      {errorMsg && <div className="banner error">{errorMsg}</div>}
      <h3 className="section-title">{t('template.yours')}</h3>
      {state.userTemplates.length === 0 ? (
        <div className="card muted" style={{ marginBottom: 18 }}>
          {t('template.empty')}
        </div>
      ) : (
        state.userTemplates.map((template) => (
          <div className="card" key={template.id} style={{ marginBottom: 10 }}>
            <div className="row">
              <div style={{ flex: 1 }}>
                <strong>{template.name}</strong>
                {template.description && <div className="muted">{template.description}</div>}
              </div>
              <button className="btn" onClick={() => navigate(`/templates/${template.id}`)}>
                {t('common.edit')}
              </button>
              <button
                className="btn danger"
                onClick={() => {
                  if (!window.confirm(t('template.deleteConfirm', { name: template.name }))) return;
                  setErrorMsg(null);
                  void send('TEMPLATE_DELETE', { templateId: template.id }).catch((e: Error) =>
                    setErrorMsg(e.message),
                  );
                }}
              >
                {t('common.delete')}
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  if (!profile) return;
                  setErrorMsg(null);
                  const rule = instantiateUserTemplate(template, profile.id);
                  void send<'RULE_CREATE', { state: ExtensionState }>('RULE_CREATE', { rule })
                    .then(() => navigate(`/rule/${rule.id}`))
                    .catch((e: Error) => setErrorMsg(e.message));
                }}
              >
                {t('preset.use')}
              </button>
            </div>
          </div>
        ))
      )}
      <h3 className="section-title">{t('template.builtIn')}</h3>
      {PRESETS.map((preset) => (
        <div className="card" key={preset.id} style={{ marginBottom: 10 }}>
          <div className="row">
            <div style={{ flex: 1 }}>
              <strong>{t(preset.nameKey as MessageKey)}</strong>
              <div className="muted">{t(preset.descriptionKey as MessageKey)}</div>
              {preset.warningKey && (
                <div className="banner warning">{t(preset.warningKey as MessageKey)}</div>
              )}
            </div>
            <button
              className="btn primary"
              onClick={() => {
                if (!profile) return;
                setErrorMsg(null);
                // Presets are created disabled for review (spec §9.12).
                const rule = { ...preset.build(profile.id), enabled: false };
                void send<'RULE_CREATE', { state: ExtensionState }>('RULE_CREATE', { rule })
                  .then(() => navigate(`/rule/${rule.id}`))
                  .catch((e: Error) => setErrorMsg(e.message));
              }}
            >
              {t('preset.use')}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
