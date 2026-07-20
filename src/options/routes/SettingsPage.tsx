import { useEffect, useState } from 'react';
import { APP_VERSION } from '@core/constants';
import type { ExtensionSettings, RuleScope, ThemeMode, UrlMatchMode } from '@core/types';
import { useApp } from '@shared/app-context';
import { send } from '@shared/client';

export function SettingsPage() {
  const { state, t } = useApp();
  const [origins, setOrigins] = useState<string[] | null>(null);
  const [message, setMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  useEffect(() => {
    void chrome.permissions.getAll().then((all) => setOrigins(all.origins ?? []));
  }, []);

  if (!state) return null;
  const s = state.settings;

  const update = (settings: Partial<ExtensionSettings>) => {
    setMessage(null);
    void send('SETTINGS_UPDATE', { settings }).catch((e: Error) =>
      setMessage({ kind: 'error', text: e.message }),
    );
  };

  return (
    <div style={{ maxWidth: 640 }}>
      <h2>{t('settings.title')}</h2>
      {message && <div className={`banner ${message.kind}`}>{message.text}</div>}

      <section className="card" style={{ marginBottom: 14 }}>
        <div className="grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' }}>
          <label className="field">
            <span>{t('settings.theme')}</span>
            <select className="select" value={s.theme} onChange={(e) => update({ theme: e.target.value as ThemeMode })}>
              <option value="system">{t('settings.theme.system')}</option>
              <option value="light">{t('settings.theme.light')}</option>
              <option value="dark">{t('settings.theme.dark')}</option>
            </select>
          </label>
          <label className="field">
            <span>{t('settings.language')}</span>
            <select
              className="select"
              value={s.locale}
              onChange={(e) => update({ locale: e.target.value as 'en' | 'ru' })}
            >
              <option value="en">English</option>
              <option value="ru">Русский</option>
            </select>
          </label>
          <label className="field">
            <span>{t('settings.defaultScope')}</span>
            <select
              className="select"
              value={s.defaultScope}
              onChange={(e) => update({ defaultScope: e.target.value as RuleScope })}
            >
              <option value="persistent">{t('scope.persistent')}</option>
              <option value="browser_session">{t('scope.browser_session')}</option>
              <option value="current_tab">{t('scope.current_tab')}</option>
            </select>
          </label>
          <label className="field">
            <span>{t('settings.defaultUrlMode')}</span>
            <select
              className="select"
              value={s.defaultUrlMatchMode}
              onChange={(e) => update({ defaultUrlMatchMode: e.target.value as UrlMatchMode })}
            >
              {(['current_origin', 'domain_subdomains', 'exact_prefix', 'url_filter', 'regex', 'all_granted'] as UrlMatchMode[]).map(
                (m) => (
                  <option key={m} value={m}>
                    {t(`urlmode.${m}` as Parameters<typeof t>[0])}
                  </option>
                ),
              )}
            </select>
          </label>
          <label className="field">
            <span>{t('settings.badgeMode')}</span>
            <select
              className="select"
              value={s.badgeMode}
              onChange={(e) => update({ badgeMode: e.target.value as 'rules' | 'off' })}
            >
              <option value="rules">{t('settings.badge.rules')}</option>
              <option value="off">{t('settings.badge.off')}</option>
            </select>
          </label>
        </div>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={s.confirmPersistentSecrets}
            onChange={(e) => update({ confirmPersistentSecrets: e.target.checked })}
          />
          {t('settings.confirmSecrets')}
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={s.autoReloadAfterSave}
            onChange={(e) => update({ autoReloadAfterSave: e.target.checked })}
          />
          {t('settings.autoReload')}
        </label>
      </section>

      <section className="card" style={{ marginBottom: 14 }}>
        <h3 style={{ marginTop: 0 }}>{t('settings.grantedAccess')}</h3>
        {origins === null ? (
          <span className="muted">{t('common.loading')}</span>
        ) : origins.length === 0 ? (
          <span className="muted">{t('settings.noOrigins')}</span>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {origins.map((o) => (
              <li key={o} className="mono" style={{ fontSize: 12 }}>
                {o}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <ResetButton />
          <span className="spacer" />
          <span className="muted">
            {t('settings.version')}: {APP_VERSION}
          </span>
        </div>
      </section>
    </div>
  );
}

function ResetButton() {
  const { t } = useApp();
  const [confirming, setConfirming] = useState(false);
  const [revoke, setRevoke] = useState(false);

  if (!confirming) {
    return (
      <button className="btn danger" onClick={() => setConfirming(true)}>
        {t('settings.reset')}
      </button>
    );
  }
  return (
    <div className="card" style={{ borderColor: 'var(--error)' }}>
      <div>{t('settings.resetConfirm')}</div>
      <label className="checkbox-row">
        <input type="checkbox" checked={revoke} onChange={(e) => setRevoke(e.target.checked)} />
        {t('settings.resetRevoke')}
      </label>
      <div className="row" style={{ marginTop: 6 }}>
        <button className="btn" onClick={() => setConfirming(false)}>
          {t('common.cancel')}
        </button>
        <button
          className="btn danger"
          onClick={() => {
            void send('RESET_ALL', { revokePermissions: revoke }).then(() => setConfirming(false));
          }}
        >
          {t('common.confirm')}
        </button>
      </div>
    </div>
  );
}
