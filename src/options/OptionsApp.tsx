import { useState } from 'react';
import { useApp } from '@shared/app-context';
import { send } from '@shared/client';
import { Toggle } from '@shared/components/Toggle';
import { navigate, useRoute } from './router';
import { RuleListPage } from './routes/RuleListPage';
import { RuleEditorPage } from './routes/RuleEditorPage';
import { TemplatesPage } from './routes/TemplatesPage';
import { ImportExportPage } from './routes/ImportExportPage';
import { SettingsPage } from './routes/SettingsPage';
import { PrivacyPage } from './routes/PrivacyPage';
import { OnboardingPage } from './routes/OnboardingPage';
import { getRuleResource } from './rule-resource';

export function OptionsApp() {
  const { state, t, error } = useApp();
  const route = useRoute();
  const [search, setSearch] = useState('');

  if (error)
    return (
      <div className="banner error" style={{ margin: 20 }}>
        {error}
      </div>
    );
  if (!state)
    return (
      <div className="muted" style={{ margin: 20 }}>
        {t('common.loading')}
      </div>
    );

  if (route.page === 'welcome') return <OnboardingPage />;

  const paused = state.mode === 'paused';
  const resources = Array.from(
    new Map(
      state.rules.map((rule) => {
        const resource = getRuleResource(rule, t('urlmode.all_granted'));
        return [resource.key, resource] as const;
      }),
    ).values(),
  ).sort((a, b) => a.label.localeCompare(b.label));

  return (
    <div className="options-layout">
      <header className="topbar">
        <h1>
          <img src="icons/icon-32.png" alt="" className="logo" />
          {t('app.name')}
        </h1>
        <span className="spacer" />
        {paused && <span className="badge warn">{t('options.paused')}</span>}
        <Toggle
          checked={!paused}
          onChange={(on) => void send(on ? 'EXTENSION_RESUME' : 'EXTENSION_PAUSE', {})}
          label={paused ? t('options.resume') : t('options.pause')}
          showState
          stateOn={t('common.on')}
          stateOff={t('common.off')}
        />
        <button className="btn primary" onClick={() => navigate('/rule/new')}>
          {t('options.addRule')}
        </button>
      </header>

      <nav className="sidebar" aria-label="Navigation">
        <button
          className={`nav-item ${route.page === 'rules' ? 'active' : ''}`}
          onClick={() => navigate('/')}
        >
          {t('options.allRules')}
        </button>
        {route.page === 'rules' && (
          <div className="nav-children" aria-label={t('options.allRules')}>
            {resources.map((resource) => (
              <button
                key={resource.key}
                className={`nav-item child ${route.resource === resource.key ? 'active' : ''}`}
                title={resource.label}
                onClick={() => navigate(`/resource/${encodeURIComponent(resource.key)}`)}
              >
                {resource.label}
              </button>
            ))}
          </div>
        )}
        <div className="nav-section" />
        <button
          className={`nav-item ${route.page === 'templates' || route.page === 'template-editor' ? 'active' : ''}`}
          onClick={() => navigate('/templates')}
        >
          {t('options.templates')}
        </button>
        <button
          className={`nav-item ${route.page === 'settings' ? 'active' : ''}`}
          onClick={() => navigate('/settings')}
        >
          {t('common.settings')}
        </button>
        <button
          className={`nav-item ${route.page === 'privacy' ? 'active' : ''}`}
          onClick={() => navigate('/privacy')}
        >
          {t('options.privacy')}
        </button>
      </nav>

      <main className="main">
        {route.page === 'rules' && (
          <RuleListPage
            resource={route.resource}
            search={search}
            onSearchChange={setSearch}
          />
        )}
        {route.page === 'rule-editor' && (
          <RuleEditorPage key={`rule:${route.ruleId}`} ruleId={route.ruleId} />
        )}
        {route.page === 'template-editor' && (
          <RuleEditorPage
            key={`template:${route.templateId}`}
            templateId={route.templateId}
          />
        )}
        {route.page === 'templates' && <TemplatesPage />}
        {route.page === 'import-export' && <ImportExportPage />}
        {route.page === 'settings' && <SettingsPage />}
        {route.page === 'privacy' && <PrivacyPage />}
      </main>
    </div>
  );
}
