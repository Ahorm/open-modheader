import { useCallback, useEffect, useState } from 'react';
import type { TabContext } from '@core/messages';
import type { ExtensionState, HeaderRule } from '@core/types';
import { ruleBelongsToSite } from '@rules/matcher';
import { useApp } from '@shared/app-context';
import { requestOrigins, send } from '@shared/client';
import { Toggle } from '@shared/components/Toggle';
import { InlineRuleEditor, type QuickRuleKind } from './InlineRuleEditor';

interface EditingEntry {
  ruleId: string;
  modificationId?: string;
}

export function PopupApp() {
  const { state, t, error } = useApp();
  const [tab, setTab] = useState<TabContext | null>(null);
  const [quickAddKind, setQuickAddKind] = useState<QuickRuleKind | null>(null);
  const [editingEntry, setEditingEntry] = useState<EditingEntry | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const refreshTab = useCallback(async () => {
    try {
      setTab(await send<'TAB_CONTEXT_GET', TabContext>('TAB_CONTEXT_GET', {}));
    } catch {
      setTab(null);
    }
  }, []);

  useEffect(() => {
    void refreshTab();
  }, [refreshTab]);

  if (error)
    return (
      <div className="popup">
        <div className="banner error">{error}</div>
      </div>
    );
  if (!state)
    return (
      <div className="popup">
        <div className="popup-body muted">{t('common.loading')}</div>
      </div>
    );

  const paused = state.mode === 'paused';
  const run = (fn: () => Promise<unknown>) => () => {
    setActionError(null);
    void fn()
      .then(() => refreshTab())
      .catch((e: Error) => setActionError(e.message));
  };

  return (
    <div className="popup">
      <header className="popup-header">
        <img src="icons/icon-32.png" alt="" className="logo" />
        <h1>{t('app.name')}</h1>
        {paused && <span className="badge warn">{t('popup.paused')}</span>}
        <span className="spacer" />
        <Toggle
          checked={!paused}
          onChange={(on) => run(() => send(on ? 'EXTENSION_RESUME' : 'EXTENSION_PAUSE', {}))()}
          label={paused ? t('options.resume') : t('options.pause')}
          showState
          stateOn={t('common.on')}
          stateOff={t('common.off')}
        />
      </header>

      <div className="popup-body">
        {actionError && <div className="banner error">{actionError}</div>}
        <SiteSection tab={tab} onGranted={refreshTab} />
        <SiteRulesTable
          state={state}
          tab={tab}
          newKind={quickAddKind}
          editing={editingEntry}
          onError={setActionError}
          onAdd={(kind) => {
            setEditingEntry(null);
            setQuickAddKind(kind);
          }}
          onEdit={(entry) => {
            setQuickAddKind(null);
            setEditingEntry(entry);
          }}
          onCancel={() => {
            setQuickAddKind(null);
            setEditingEntry(null);
          }}
          onDone={() => {
            setQuickAddKind(null);
            setEditingEntry(null);
            void refreshTab();
          }}
        />
      </div>

      <footer className="popup-footer">
        <div className="row">
          <button className="btn" onClick={() => chrome.runtime.openOptionsPage()}>
            {t('popup.openManager')}
          </button>
          <span className="spacer" />
          <button
            className="btn"
            onClick={() => {
              void chrome.tabs.create({ url: chrome.runtime.getURL('options.html#/settings') });
            }}
          >
            {t('common.settings')}
          </button>
        </div>
      </footer>
    </div>
  );
}

function SiteSection({
  tab,
  onGranted,
}: {
  tab: TabContext | null;
  onGranted: () => Promise<void>;
}) {
  const { t } = useApp();
  if (!tab) return null;
  if (!tab.supported) {
    return <div className="banner info">{t('popup.unsupportedPage')}</div>;
  }
  const origin = tab.url ? new URL(tab.url) : null;
  const originPattern = origin
    ? `${origin.protocol}//${origin.hostname}${origin.port ? `:${origin.port}` : ''}/*`
    : null;
  return (
    <section className="card">
      <h2 className="section-title">{t('popup.siteAccess')}</h2>
      <div className="row">
        <span className="mono">{tab.hostname}</span>
        <span className="spacer" />
        {tab.hasPermission ? (
          <span className="badge ready">{t('popup.allowed')}</span>
        ) : (
          <span className="badge warn">{t('popup.notAllowed')}</span>
        )}
      </div>
      {!tab.hasPermission && originPattern && (
        <div className="row" style={{ marginTop: 8 }}>
          <button
            className="btn primary small"
            onClick={() => {
              void requestOrigins([originPattern]).then(() => onGranted());
            }}
          >
            {t('popup.grantAccess')}
          </button>
          <span className="muted mono" style={{ fontSize: 11 }}>
            {originPattern}
          </span>
        </div>
      )}
    </section>
  );
}

interface SiteRuleEntry {
  rule: HeaderRule;
  modification?: HeaderRule['modifications'][number];
}

function SiteRulesTable({
  state,
  tab,
  newKind,
  editing,
  onError,
  onAdd,
  onEdit,
  onCancel,
  onDone,
}: {
  state: ExtensionState;
  tab: TabContext | null;
  newKind: QuickRuleKind | null;
  editing: EditingEntry | null;
  onError: (message: string | null) => void;
  onAdd: (kind: QuickRuleKind) => void;
  onEdit: (entry: EditingEntry) => void;
  onCancel: () => void;
  onDone: () => void;
}) {
  const { t } = useApp();
  if (!tab?.supported) return null;
  const siteRules = state.rules.filter((rule) => tab.url && ruleBelongsToSite(rule, tab.url));
  const categories: Array<{
    kind: QuickRuleKind;
    title: Parameters<typeof t>[0];
    empty: Parameters<typeof t>[0];
    entries: SiteRuleEntry[];
  }> = [
    {
      kind: 'request_headers',
      title: 'popup.requestHeaders',
      empty: 'popup.zeroRequestHeaders',
      entries: siteRules.flatMap((rule) =>
        (rule.actionKind ?? 'modify_headers') === 'modify_headers'
          ? rule.modifications
              .filter((modification) => modification.target === 'request')
              .map((modification) => ({ rule, modification }))
          : [],
      ),
    },
    {
      kind: 'response_headers',
      title: 'popup.responseHeaders',
      empty: 'popup.zeroResponseHeaders',
      entries: siteRules.flatMap((rule) =>
        (rule.actionKind ?? 'modify_headers') === 'modify_headers'
          ? rule.modifications
              .filter((modification) => modification.target === 'response')
              .map((modification) => ({ rule, modification }))
          : [],
      ),
    },
    {
      kind: 'block',
      title: 'popup.blockRequests',
      empty: 'popup.zeroBlockedRequests',
      entries: siteRules.filter((rule) => rule.actionKind === 'block').map((rule) => ({ rule })),
    },
    {
      kind: 'redirect',
      title: 'popup.redirectRequests',
      empty: 'popup.zeroRedirectRequests',
      entries: siteRules.filter((rule) => rule.actionKind === 'redirect').map((rule) => ({ rule })),
    },
  ];

  const toggleRule = (rule: HeaderRule, enabled: boolean) => {
    onError(null);
    void (async () => {
      await send('RULE_UPDATE', { rule: { ...rule, enabled } });
    })().catch((error: Error) => onError(error.message));
  };

  if (siteRules.length === 0 && newKind === null) {
    return (
      <section className="card site-rules-empty-state">
        <h2 className="section-title">{t('popup.rulesForSite')}</h2>
        <p>{t('popup.noRules')}</p>
        <div className="site-rules-empty-actions">
          {categories.map((category) => (
            <button
              className="btn small"
              key={category.kind}
              onClick={() => onAdd(category.kind)}
            >
              + {t(category.title)}
            </button>
          ))}
        </div>
      </section>
    );
  }

  return (
    <div className="site-rule-categories">
      {categories.map((category) => (
        <section className="card site-rule-category" key={category.kind}>
          <h2 className="section-title">
            {t(category.title)} – {category.entries.length}
          </h2>
          {category.entries.length > 0 || newKind === category.kind ? (
            <>
              <div className="site-rule-table-header" aria-hidden>
                <span />
                <span>{t('common.actions')}</span>
                <span>{t('common.name')}</span>
                <span>{t('common.value')}</span>
                <span>{t('editor.applyTo')}</span>
                <span>{t('popup.note')}</span>
                <span />
              </div>
              {category.entries.map((entry, index) => {
                const { rule } = entry;
                const isEditing =
                  editing?.ruleId === rule.id && editing.modificationId === entry.modification?.id;
                if (isEditing && tab) {
                  return (
                    <InlineRuleEditor
                      key={`edit:${rule.id}:${entry.modification?.id ?? ''}`}
                      kind={category.kind}
                      tab={tab}
                      profiles={state.profiles}
                      rule={rule}
                      modification={entry.modification}
                      onDone={onDone}
                      onCancel={onCancel}
                    />
                  );
                }
                const effectivelyEnabled = rule.enabled;
                const cells = entryCells(entry, t);
                return (
                  <div
                    className="site-rule-table-row"
                    key={`${rule.id}:${entry.modification?.id ?? index}`}
                  >
                    <Toggle
                      checked={effectivelyEnabled}
                      label={`${rule.name}: ${effectivelyEnabled ? t('common.enabled') : t('common.disabled')}`}
                      onChange={(enabled) => toggleRule(rule, enabled)}
                    />
                    <button
                      className="site-rule-table-edit"
                      aria-label={`${t('common.edit')}: ${rule.name}`}
                      onClick={() =>
                        onEdit({ ruleId: rule.id, modificationId: entry.modification?.id })
                      }
                    >
                      {cells.map((cell, cellIndex) => (
                        <span
                          className={cellIndex === 5 ? 'site-rule-menu' : ''}
                          key={cellIndex}
                          title={cell}
                        >
                          {cell || '–'}
                        </span>
                      ))}
                    </button>
                  </div>
                );
              })}
            </>
          ) : (
            <div className="site-rule-empty">{t(category.empty)}</div>
          )}
          {newKind === category.kind && tab && (
            <InlineRuleEditor
              key={`new:${category.kind}`}
              kind={category.kind}
              tab={tab}
              profiles={state.profiles}
              onDone={onDone}
              onCancel={onCancel}
            />
          )}
          <button
            className="btn small site-rule-add"
            disabled={newKind === category.kind}
            onClick={() => onAdd(category.kind)}
          >
            {t('common.add')}
          </button>
        </section>
      ))}
    </div>
  );
}

function entryCells(entry: SiteRuleEntry, t: ReturnType<typeof useApp>['t']): string[] {
  const { rule, modification } = entry;
  let action = t('popup.blockRequests');
  let name = rule.name;
  let value = '';
  if (rule.actionKind === 'redirect') {
    action = t('popup.redirectRequests');
    value = rule.redirectUrl ?? '';
  } else if (modification) {
    action = t(`quickadd.${modification.operation}` as Parameters<typeof t>[0]);
    name = modification.header;
    value =
      modification.operation === 'remove'
        ? ''
        : modification.sensitive
          ? '••••••'
          : (modification.value ?? '');
  }
  const applyTo = t(`urlmode.${rule.condition.urlMatchMode}` as Parameters<typeof t>[0]);
  return [
    action,
    name,
    value,
    applyTo,
    rule.description ?? '',
    '⋮',
  ];
}
