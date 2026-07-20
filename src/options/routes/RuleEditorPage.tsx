import { useEffect, useMemo, useState } from 'react';
import { HTTP_METHODS, RESOURCE_TYPES } from '@core/constants';
import type { RuleRequestTestResult } from '@core/messages';
import type {
  DomainType,
  HeaderModification,
  HeaderRule,
  RuleScope,
  Scheme,
  UrlMatchMode,
  UserTemplate,
} from '@core/types';
import { createModification, createRule, createUserTemplate } from '@rules/factories';
import { parseCopiedRequest } from '@rules/request-importer';
import { PRESETS } from '@rules/presets';
import { isSensitiveHeader, validateRule, type ValidationIssue } from '@rules/validator';
import type { MessageKey } from '@i18n/index';
import { originsForCondition } from '@permissions/origin-builder';
import { useApp } from '@shared/app-context';
import { containsOrigins, requestOrigins, send } from '@shared/client';
import { navigate } from '../router';

const URL_MODES: UrlMatchMode[] = [
  'current_origin',
  'domain_subdomains',
  'exact_prefix',
  'url_filter',
  'regex',
  'all_granted',
];

const TEMPLATE_IGNORED_ISSUES = new Set([
  'URL_INVALID',
  'DOMAIN_INVALID',
  'URL_FILTER_REQUIRED',
  'URL_FILTER_CRLF',
  'REGEX_REQUIRED',
  'REGEX_TOO_LONG',
  'URL_MODE_INVALID',
  'SCHEMES_REQUIRED',
  'DOMAIN_LIST_INVALID',
  'TAB_BINDING_REQUIRED',
  'BROAD_SCOPE',
]);

type EditorRuleType = 'request_headers' | 'response_headers' | 'block' | 'redirect';

export function RuleEditorPage({
  ruleId,
  templateId,
}: {
  ruleId?: string | 'new';
  templateId?: string | 'new';
}) {
  const { state, t, setTestWarning } = useApp();
  const [draft, setDraft] = useState<HeaderRule | null>(null);
  const [secretInputs, setSecretInputs] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [saveError, setSaveError] = useState<string | null>(null);
  const [permissionGranted, setPermissionGranted] = useState<boolean | null>(null);
  const [testLoading, setTestLoading] = useState(false);
  const [testBody, setTestBody] = useState('');
  const [testError, setTestError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<RuleRequestTestResult | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const isTemplate = templateId !== undefined;

  useEffect(() => {
    if (!state) return;
    if (draft) return;
    if (isTemplate && templateId !== 'new') {
      const existing = state.userTemplates.find((template) => template.id === templateId);
      if (existing) {
        setDraft(structuredClone(existing.rule));
        setTestBody(existing.rule.testRequest?.body ?? '');
      }
    } else if (ruleId === 'new' || templateId === 'new') {
      const profile = [...state.profiles].sort((a, b) => a.sortOrder - b.sortOrder)[0];
      if (profile) {
        setDraft(
          createRule(profile.id, {
            scope: state.settings.defaultScope,
            condition: {
              ...createRule(profile.id).condition,
              urlMatchMode: isTemplate ? 'all_granted' : state.settings.defaultUrlMatchMode,
            },
            modifications: [createModification()],
          }),
        );
      }
    } else {
      const existing = state.rules.find((r) => r.id === ruleId);
      if (existing) {
        setDraft(structuredClone(existing));
        setTestBody(existing.testRequest?.body ?? '');
      }
    }
  }, [state, ruleId, templateId, draft, isTemplate]);

  const issues: ValidationIssue[] = useMemo(() => {
    if (!draft) return [];
    const ruleIssues = validateRule(draft);
    return isTemplate
      ? ruleIssues.filter((issue) => !TEMPLATE_IGNORED_ISSUES.has(issue.code))
      : ruleIssues;
  }, [draft, isTemplate]);
  const blocking = issues.filter((i) => i.severity === 'error');
  const requiredOrigins = useMemo(
    () => (draft && !isTemplate ? originsForCondition(draft.condition) : []),
    [draft, isTemplate],
  );

  useEffect(() => {
    let cancelled = false;
    if (requiredOrigins.length === 0) {
      setPermissionGranted(true);
      return;
    }
    void containsOrigins(requiredOrigins).then((granted) => {
      if (!cancelled) setPermissionGranted(granted);
    });
    return () => {
      cancelled = true;
    };
  }, [requiredOrigins]);

  if (!state || !draft) return <div className="muted">{t('common.loading')}</div>;

  const patch = (p: Partial<HeaderRule>) => {
    setDraft({ ...draft, ...p });
    setTestError(null);
    setTestResult(null);
  };
  const patchCondition = (p: Partial<HeaderRule['condition']>) => {
    const nextMethod = p.requestMethods?.[0];
    setDraft({
      ...draft,
      condition: { ...draft.condition, ...p },
      testRequest:
        draft.testRequest && nextMethod
          ? { ...draft.testRequest, method: nextMethod.toUpperCase() }
          : draft.testRequest,
    });
    setTestError(null);
    setTestResult(null);
  };
  const importCopiedRequest = () => {
    try {
      const imported = parseCopiedRequest(importText);
      const parsedUrl = new URL(imported.url);
      const requestMethod = imported.method.toLowerCase();
      const supportedMethod =
        HTTP_METHODS.find((method) => method === requestMethod) ?? 'other';
      const importedSecrets: Record<string, string> = {};
      const modifications = imported.headers.map(({ name, value }) => {
        const modification = createModification({ header: name, value });
        if (modification.valueStorage === 'session') importedSecrets[modification.id] = value;
        return modification;
      });
      setDraft({
        ...draft,
        name: isTemplate ? `${imported.method} request` : `${imported.method} ${parsedUrl.hostname}`,
        actionKind: 'modify_headers',
        condition: isTemplate
          ? { ...draft.condition, requestMethods: [supportedMethod] }
          : {
              ...draft.condition,
              urlMatchMode: 'exact_prefix',
              urlValue: imported.url,
              schemes: [parsedUrl.protocol === 'http:' ? 'http' : 'https'],
              requestMethods: [supportedMethod],
            },
        modifications,
        source: 'import',
        testRequest: { method: imported.method, body: imported.body },
      });
      setSecretInputs(importedSecrets);
      setTestBody(imported.body ?? '');
      setImportError(null);
      setImportOpen(false);
      setTestError(null);
      setTestResult(null);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : t('requestImport.invalid'));
    }
  };
  const loadTemplateRule = (templateRule: HeaderRule) => {
    const loaded = structuredClone(templateRule);
    setDraft({
      ...loaded,
      id: draft.id,
      profileId: draft.profileId,
      folderId: draft.folderId,
      enabled: draft.enabled,
      status: draft.status,
      createdAt: draft.createdAt,
      updatedAt: draft.updatedAt,
      modifications: loaded.modifications.map((modification) =>
        createModification({ ...modification, id: crypto.randomUUID() }),
      ),
    });
    setTestBody(loaded.testRequest?.body ?? '');
    setSecretInputs({});
    setTemplatePickerOpen(false);
    setTestError(null);
    setTestResult(null);
  };
  const changeRuleType = (type: EditorRuleType) => {
    if (type === 'block' || type === 'redirect') {
      patch({ actionKind: type });
      return;
    }
    const target = type === 'response_headers' ? 'response' : 'request';
    patch({
      actionKind: 'modify_headers',
      modifications:
        draft.modifications.length > 0
          ? draft.modifications.map((modification) => ({ ...modification, target }))
          : [createModification({ target })],
    });
  };

  const hasSensitivePersistent = draft.modifications.some(
    (m) => m.sensitive && m.valueStorage === 'local' && draft.scope === 'persistent',
  );

  const save = async (enable: boolean) => {
    setSaveError(null);
    if (
      hasSensitivePersistent &&
      state.settings.confirmPersistentSecrets &&
      !window.confirm(t('editor.sensitiveNotice'))
    ) {
      return;
    }
    try {
      if (isTemplate) {
        const existing = state.userTemplates.find((template) => template.id === templateId);
        const template: UserTemplate = createUserTemplate(
          draft,
          existing ? { id: existing.id, createdAt: existing.createdAt } : {},
        );
        await send(existing ? 'TEMPLATE_UPDATE' : 'TEMPLATE_CREATE', { template });
        navigate('/templates');
        return;
      }
      let rule: HeaderRule = { ...draft, enabled: enable };
      if (rule.scope === 'current_tab' && !rule.tabBinding) {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (tab?.id !== undefined && tab.url) {
          rule = {
            ...rule,
            tabBinding: { tabId: tab.id, originAtCreation: new URL(tab.url).origin },
          };
        }
      }
      const secretValues: Record<string, string> = {};
      for (const mod of rule.modifications) {
        if (mod.valueStorage === 'session' && secretInputs[mod.id] !== undefined) {
          secretValues[mod.id] = secretInputs[mod.id]!;
        }
      }
      if (enable && requiredOrigins.length > 0 && permissionGranted === false) {
        await requestOrigins(requiredOrigins); // user gesture: the Save click
      }
      const payload = {
        rule,
        secretValues: Object.keys(secretValues).length ? secretValues : undefined,
      };
      if (ruleId === 'new') await send('RULE_CREATE', payload);
      else await send('RULE_UPDATE', payload);
      navigate('/');
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Error');
    }
  };

  const runRequestTest = async () => {
    setTestError(null);
    setTestResult(null);
    const url = testUrlForRule(draft);
    if (!url) {
      const message = t('ruleTest.enterUrl');
      setTestError(message);
      if (ruleId && ruleId !== 'new') setTestWarning(ruleId, message);
      return;
    }
    setTestLoading(true);
    try {
      const method = testMethodForRule(draft);
      const result = await send<'RULE_REQUEST_TEST', RuleRequestTestResult>('RULE_REQUEST_TEST', {
        ruleId: ruleId && ruleId !== 'new' ? ruleId : undefined,
        candidateRule: draft,
        url,
        method,
        body: method === 'GET' || method === 'HEAD' ? undefined : testBody,
        secretValues: Object.keys(secretInputs).length ? secretInputs : undefined,
      });
      setTestResult(result);
      if (ruleId && ruleId !== 'new') {
        setTestWarning(
          ruleId,
          result.ok ? null : `HTTP ${result.status} ${result.statusText}`.trim(),
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : t('common.error');
      setTestError(message);
      if (ruleId && ruleId !== 'new') setTestWarning(ruleId, message);
    } finally {
      setTestLoading(false);
    }
  };

  return (
    <div className="editor">
      <div className="row editor-title-row">
        <h2 className="editor-title" style={{ fontSize: 16 }}>
          {isTemplate
            ? templateId === 'new'
              ? t('template.title.new')
              : t('template.title.edit')
            : ruleId === 'new'
              ? t('editor.title.new')
              : t('editor.title.edit')}
        </h2>
        <span className="spacer" />
        {(!isTemplate && ruleId === 'new') || (isTemplate && templateId === 'new') ? (
          <button
            className="btn"
            onClick={() => {
              setImportText('');
              setImportError(null);
              setImportOpen(true);
            }}
          >
            {t('requestImport.button')}
          </button>
        ) : null}
        {!isTemplate && ruleId === 'new' && (
          <button className="btn" onClick={() => setTemplatePickerOpen(true)}>
            {t('template.load')}
          </button>
        )}
      </div>
      {saveError && <div className="banner error editor-error">{saveError}</div>}

      {/* Section A: basic info */}
      <section className="card editor-basic">
        <h2>{t('editor.basic')}</h2>
        <div className="grid-2">
          <label className="field">
            <span>{t('quickedit.actionType')}</span>
            <select
              className="select"
              value={editorRuleType(draft)}
              onChange={(e) => changeRuleType(e.target.value as EditorRuleType)}
            >
              <option value="request_headers">{t('popup.requestHeaders')}</option>
              <option value="response_headers">{t('popup.responseHeaders')}</option>
              <option value="block">{t('popup.blockRequests')}</option>
              <option value="redirect">{t('popup.redirectRequests')}</option>
            </select>
          </label>
          <label className="field">
            <span>{t('common.name')}</span>
            <input
              className="input"
              value={draft.name}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </label>
          {!isTemplate && (
            <label className="field">
              <span>{t('folders.column')}</span>
              <select
                className="select"
                value={draft.folderId ?? ''}
                onChange={(e) => patch({ folderId: e.target.value || undefined })}
              >
                <option value="">{t('folders.none')}</option>
                {state.folders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {folder.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!isTemplate && (
            <label className="field">
              <span>{t('editor.urlMode')}</span>
              <select
                className="select"
                value={draft.condition.urlMatchMode}
                onChange={(e) => patchCondition({ urlMatchMode: e.target.value as UrlMatchMode })}
              >
                {URL_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {t(`urlmode.${mode}` as Parameters<typeof t>[0])}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!isTemplate && draft.condition.urlMatchMode !== 'all_granted' && (
            <label className="field">
              <span>{t('editor.urlValue')}</span>
              <input
                className="input mono"
                value={draft.condition.urlValue}
                placeholder={
                  draft.condition.urlMatchMode === 'domain_subdomains'
                    ? 'example.com'
                    : draft.condition.urlMatchMode === 'url_filter'
                      ? '||example.com/api/'
                      : draft.condition.urlMatchMode === 'regex'
                        ? '^https://.*\\.example\\.com/'
                        : 'https://app.example.com'
                }
                onChange={(e) => patchCondition({ urlValue: e.target.value })}
              />
            </label>
          )}
          {(draft.actionKind ?? 'modify_headers') === 'redirect' && (
            <label className="field">
              <span>{t('quickadd.redirectUrl')}</span>
              <input
                className="input mono"
                value={draft.redirectUrl ?? ''}
                placeholder="https://example.com/"
                onChange={(e) => patch({ redirectUrl: e.target.value })}
              />
            </label>
          )}
        </div>
      </section>

      <details className="card editor-advanced">
        <summary>{t('editor.advanced')}</summary>
        <div className="editor-advanced-content">
            <label className="field">
              <span>{t('common.description')}</span>
              <input
                className="input"
                value={draft.description ?? ''}
                onChange={(e) => patch({ description: e.target.value || undefined })}
              />
            </label>
            <label className="field">
              <span>{t('common.priority')} (1–100)</span>
              <input
                className="input"
                type="number"
                min={1}
                max={100}
                value={draft.priority}
                onChange={(e) => patch({ priority: Number(e.target.value) })}
              />
            </label>
            {!isTemplate && (
              <div className="row field" role="group" aria-label={t('editor.schemes')}>
                <span className="muted">{t('editor.schemes')}:</span>
                {(['https', 'http'] as Scheme[]).map((scheme) => (
                  <label key={scheme} className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={draft.condition.schemes.includes(scheme)}
                      onChange={(e) =>
                        patchCondition({
                          schemes: e.target.checked
                            ? [...draft.condition.schemes, scheme]
                            : draft.condition.schemes.filter((s) => s !== scheme),
                        })
                      }
                    />
                    {scheme}
                  </label>
                ))}
              </div>
            )}
          {!isTemplate && (
            <>
              <label className="field">
              <span>{t('editor.excludeDomains')}</span>
              <input
                className="input mono"
                value={draft.condition.excludedRequestDomains.join(', ')}
                onChange={(e) =>
                  patchCondition({ excludedRequestDomains: splitDomains(e.target.value) })
                }
              />
              </label>
              <label className="field">
              <span>{t('editor.initiatorDomains')}</span>
              <input
                className="input mono"
                value={draft.condition.initiatorDomains.join(', ')}
                onChange={(e) =>
                  patchCondition({ initiatorDomains: splitDomains(e.target.value) })
                }
              />
              </label>
              <label className="field">
              <span>{t('editor.excludedInitiatorDomains')}</span>
              <input
                className="input mono"
                value={draft.condition.excludedInitiatorDomains.join(', ')}
                onChange={(e) =>
                  patchCondition({ excludedInitiatorDomains: splitDomains(e.target.value) })
                }
              />
              </label>
              <div className="row" style={{ marginTop: 8 }}>
              <span className="muted">{t('editor.permissionStatus')}:</span>
              {requiredOrigins.length === 0 || permissionGranted ? (
                <span className="badge ready">{t('editor.permissionGranted')}</span>
              ) : (
                <>
                  <span className="badge warn">{t('editor.permissionMissing')}</span>
                  <span className="mono muted" style={{ fontSize: 11 }}>
                    {requiredOrigins.join(', ')}
                  </span>
                  <button
                    className="btn small primary"
                    onClick={() =>
                      void requestOrigins(requiredOrigins).then((g) => setPermissionGranted(g))
                    }
                  >
                    {t('popup.grantAccess')}
                  </button>
                </>
              )}
              </div>
            </>
          )}
        </div>
      </details>

      {/* Section C: request matching */}
      <details className="card editor-matching">
        <summary>{t('editor.matching')}</summary>
        <div className="editor-matching-content">
        <CheckboxGroup
          label={t('editor.methods')}
          items={[...HTTP_METHODS]}
          selected={draft.condition.requestMethods}
          onChange={(requestMethods) => patchCondition({ requestMethods })}
          selectAllLabel={t('editor.selectAll')}
        />
        <CheckboxGroup
          label={t('editor.resourceTypes')}
          items={[...RESOURCE_TYPES]}
          selected={draft.condition.resourceTypes}
          onChange={(resourceTypes) => patchCondition({ resourceTypes })}
          selectAllLabel={t('editor.selectAll')}
        />
        <label className="field" style={{ maxWidth: 260 }}>
          <span>{t('editor.domainType')}</span>
          <select
            className="select"
            value={draft.condition.domainType}
            onChange={(e) => patchCondition({ domainType: e.target.value as DomainType })}
          >
            <option value="all">{t('editor.domainType.all')}</option>
            <option value="firstParty">{t('editor.domainType.firstParty')}</option>
            <option value="thirdParty">{t('editor.domainType.thirdParty')}</option>
          </select>
        </label>
        </div>
      </details>

      {/* Section D: header modifications */}
      {(draft.actionKind ?? 'modify_headers') === 'modify_headers' && (
        <section className="card">
          <h2>{t('editor.modifications')}</h2>
          {draft.modifications.some((m) => m.sensitive) && (
            <div className="banner warning">{t('editor.sensitiveNotice')}</div>
          )}
          {draft.modifications.some(
            (m) => m.target === 'response' && m.header.toLowerCase().startsWith('access-control-'),
          ) && <div className="banner warning">{t('editor.corsWarning')}</div>}
          <table className="mod-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Operation</th>
                <th>{t('quickadd.headerName')}</th>
                <th>{t('common.value')}</th>
                <th aria-label="actions" />
              </tr>
            </thead>
            <tbody>
              {draft.modifications.map((mod) => (
                <ModRow
                  key={mod.id}
                  mod={mod}
                  secretInput={secretInputs[mod.id] ?? ''}
                  revealed={revealed.has(mod.id)}
                  onReveal={() =>
                    setRevealed((prev) => {
                      const next = new Set(prev);
                      if (next.has(mod.id)) next.delete(mod.id);
                      else next.add(mod.id);
                      return next;
                    })
                  }
                  onSecretInput={(v) => setSecretInputs((prev) => ({ ...prev, [mod.id]: v }))}
                  onChange={(next) =>
                    patch({
                      modifications: draft.modifications.map((m) => (m.id === mod.id ? next : m)),
                    })
                  }
                  onRuleTypeChange={changeRuleType}
                  onRemove={() =>
                    patch({ modifications: draft.modifications.filter((m) => m.id !== mod.id) })
                  }
                />
              ))}
            </tbody>
          </table>
          <button
            className="btn"
            onClick={() => patch({ modifications: [...draft.modifications, createModification()] })}
          >
            {t('editor.addModification')}
          </button>
        </section>
      )}

      {/* Section E: lifetime */}
      <section className="card">
        <h2>{t('editor.lifetime')}</h2>
        <div role="radiogroup" aria-label={t('editor.lifetime')}>
          {(['persistent', 'browser_session', 'current_tab'] as RuleScope[]).map((scope) => (
            <label key={scope} className="checkbox-row">
              <input
                type="radio"
                name="scope"
                checked={draft.scope === scope}
                onChange={() => patch({ scope, tabBinding: undefined })}
              />
              {t(`scope.${scope}` as Parameters<typeof t>[0])}
            </label>
          ))}
        </div>
        {draft.scope === 'current_tab' && (
          <div className="banner info">{t('editor.currentTabNotice')}</div>
        )}
      </section>

      {issues.length > 0 && (
        <section className="card">
          {issues.map((issueItem, i) => (
            <div
              key={i}
              className={`banner ${issueItem.severity === 'error' ? 'error' : 'warning'}`}
            >
              {issueItem.message}
            </div>
          ))}
        </section>
      )}

      {!isTemplate && (testError || testResult) && (
        <section className="card editor-request-test-result">
          <h2>{t('editor.test')}</h2>
          {testError && <div className="banner error">{testError}</div>}
          {testResult && (
            <>
              <div className="row">
                <span className="badge">{testResult.method}</span>
                <span className={`badge ${testResult.ok ? 'ready' : 'err'}`}>
                  {testResult.outcome === 'blocked'
                    ? testResult.statusText
                    : `HTTP ${testResult.status} ${testResult.statusText}`}
                </span>
                <span className="mono muted">{testResult.responseUrl}</span>
                {testResult.contentType && <span className="badge">{testResult.contentType}</span>}
              </div>
              {testResult.outcome !== 'blocked' && (
                <div className="request-test-headers">
                  <details>
                    <summary>{t('popup.requestHeaders')}</summary>
                    <pre>{JSON.stringify(testResult.requestHeaders, null, 2)}</pre>
                  </details>
                  <details>
                    <summary>{t('popup.responseHeaders')}</summary>
                    <pre>{JSON.stringify(testResult.responseHeaders, null, 2)}</pre>
                  </details>
                </div>
              )}
              <pre>{testResult.body || '—'}</pre>
              {testResult.truncated && <div className="muted">{t('ruleTest.truncated')}</div>}
            </>
          )}
        </section>
      )}

      {!isTemplate && !['GET', 'HEAD'].includes(testMethodForRule(draft)) && (
        <section className="card editor-test-payload">
          <h2>{t('ruleTest.body')}</h2>
          <textarea
            className="input mono"
            rows={5}
            aria-label={t('ruleTest.body')}
            value={testBody}
            onChange={(event) => {
              const body = event.target.value;
              setTestBody(body);
              patch({
                testRequest: {
                  method: testMethodForRule(draft),
                  body,
                },
              });
            }}
          />
        </section>
      )}

      <div className="editor-footer">
        <button className="btn" onClick={() => navigate(isTemplate ? '/templates' : '/')}>
          {t('common.cancel')}
        </button>
        {!isTemplate && (
          <button className="btn" onClick={() => void runRequestTest()} disabled={testLoading}>
            {testLoading ? t('common.loading') : t('editor.test')}
          </button>
        )}
        <span className="spacer" />
        {isTemplate ? (
          <button
            className="btn primary"
            onClick={() => void save(false)}
            disabled={blocking.length > 0}
          >
            {t('template.save')}
          </button>
        ) : (
          <button
            className="btn primary"
            onClick={() => void save(true)}
            disabled={blocking.length > 0}
          >
            {t('common.save')}
          </button>
        )}
      </div>

      {importOpen && (
        <div className="modal-backdrop" role="dialog" aria-label={t('requestImport.title')}>
          <div className="card request-import-dialog">
            <h2>{t('requestImport.title')}</h2>
            <p className="muted">{t('requestImport.description')}</p>
            {importError && <div className="banner error">{importError}</div>}
            <textarea
              className="input mono"
              rows={12}
              autoFocus
              value={importText}
              placeholder={t('requestImport.placeholder')}
              onChange={(event) => setImportText(event.target.value)}
            />
            <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => setImportOpen(false)}>
                {t('common.cancel')}
              </button>
              <button
                className="btn primary"
                disabled={!importText.trim()}
                onClick={importCopiedRequest}
              >
                {t('requestImport.apply')}
              </button>
            </div>
          </div>
        </div>
      )}
      {templatePickerOpen && (
        <div className="modal-backdrop" role="dialog" aria-label={t('template.load')}>
          <div className="card request-import-dialog template-picker-dialog">
            <h2>{t('template.load')}</h2>
            {state.userTemplates.length > 0 && (
              <>
                <h3>{t('template.yours')}</h3>
                {state.userTemplates.map((template) => (
                  <button
                    className="template-picker-item"
                    key={template.id}
                    onClick={() => loadTemplateRule(template.rule)}
                  >
                    <strong>{template.name}</strong>
                    {template.description && <span>{template.description}</span>}
                  </button>
                ))}
              </>
            )}
            <h3>{t('template.builtIn')}</h3>
            {PRESETS.map((preset) => (
              <button
                className="template-picker-item"
                key={preset.id}
                onClick={() => loadTemplateRule(preset.build(draft.profileId))}
              >
                <strong>{t(preset.nameKey as MessageKey)}</strong>
                <span>{t(preset.descriptionKey as MessageKey)}</span>
              </button>
            ))}
            <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => setTemplatePickerOpen(false)}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ModRow({
  mod,
  secretInput,
  revealed,
  onReveal,
  onSecretInput,
  onChange,
  onRuleTypeChange,
  onRemove,
}: {
  mod: HeaderModification;
  secretInput: string;
  revealed: boolean;
  onReveal: () => void;
  onSecretInput: (value: string) => void;
  onChange: (mod: HeaderModification) => void;
  onRuleTypeChange: (type: EditorRuleType) => void;
  onRemove: () => void;
}) {
  const { t } = useApp();
  const useSession = mod.valueStorage === 'session';
  const valueShown = useSession ? secretInput : (mod.value ?? '');
  return (
    <tr>
      <td>
        <select
          className="select"
          value={mod.target === 'response' ? 'response_headers' : 'request_headers'}
          aria-label="target"
          onChange={(e) => {
            const type = e.target.value as EditorRuleType;
            if (type === 'block' || type === 'redirect') onRuleTypeChange(type);
            else
              onChange({
                ...mod,
                target: type === 'response_headers' ? 'response' : 'request',
              });
          }}
        >
          <option value="request_headers">{t('popup.requestHeaders')}</option>
          <option value="response_headers">{t('popup.responseHeaders')}</option>
          <option value="block">{t('popup.blockRequests')}</option>
          <option value="redirect">{t('popup.redirectRequests')}</option>
        </select>
      </td>
      <td>
        <select
          className="select"
          value={mod.operation}
          aria-label="operation"
          onChange={(e) =>
            onChange({ ...mod, operation: e.target.value as HeaderModification['operation'] })
          }
        >
          <option value="set">{t('quickadd.set')}</option>
          <option value="append">{t('quickadd.append')}</option>
          <option value="remove">{t('quickadd.remove')}</option>
        </select>
      </td>
      <td>
        <input
          className="input mono"
          value={mod.header}
          aria-label={t('quickadd.headerName')}
          onChange={(e) => {
            const header = e.target.value;
            const sensitive = isSensitiveHeader(header);
            onChange({
              ...mod,
              header,
              sensitive,
              valueStorage: sensitive
                ? 'session'
                : mod.valueStorage === 'session' && !sensitive
                  ? 'local'
                  : mod.valueStorage,
            });
          }}
        />
      </td>
      <td>
        {mod.operation === 'remove' ? (
          <span className="muted">—</span>
        ) : (
          <div className="row">
            <input
              className="input mono"
              type={mod.sensitive && !revealed ? 'password' : 'text'}
              value={valueShown}
              aria-label={t('common.value')}
              onChange={(e) =>
                useSession
                  ? onSecretInput(e.target.value)
                  : onChange({ ...mod, value: e.target.value })
              }
            />
            {mod.sensitive && (
              <button
                className="btn small"
                onClick={onReveal}
                aria-label={revealed ? t('editor.hideValue') : t('editor.showValue')}
              >
                {revealed ? '🙈' : '👁'}
              </button>
            )}
          </div>
        )}
      </td>
      <td>
        <button className="btn small danger" onClick={onRemove} aria-label={t('common.delete')}>
          ✕
        </button>
      </td>
    </tr>
  );
}

function CheckboxGroup({
  label,
  items,
  selected,
  onChange,
  selectAllLabel,
}: {
  label: string;
  items: string[];
  selected: string[];
  onChange: (items: string[]) => void;
  selectAllLabel: string;
}) {
  const allSelected = selected.length === items.length;
  return (
    <fieldset style={{ border: 'none', padding: 0, margin: '0 0 10px' }}>
      <legend className="muted" style={{ fontWeight: 600, fontSize: 12, padding: 0 }}>
        {label}{' '}
        <button
          type="button"
          className="btn small"
          onClick={() => onChange(allSelected ? [] : [...items])}
        >
          {selectAllLabel}
        </button>
      </legend>
      <div className="checkbox-grid">
        {items.map((item) => (
          <label key={item} className="checkbox-row">
            <input
              type="checkbox"
              checked={selected.includes(item)}
              onChange={(e) =>
                onChange(
                  e.target.checked ? [...selected, item] : selected.filter((x) => x !== item),
                )
              }
            />
            <span className="mono" style={{ fontSize: 12 }}>
              {item}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function splitDomains(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function testUrlForRule(rule: HeaderRule): string {
  const value = rule.condition.urlValue.trim();
  if (
    rule.condition.urlMatchMode === 'current_origin' ||
    rule.condition.urlMatchMode === 'exact_prefix'
  ) {
    return isHttpUrl(value) ? value : '';
  }
  if (rule.condition.urlMatchMode === 'domain_subdomains' && value) {
    return `${rule.condition.schemes[0] ?? 'https'}://${value}/`;
  }
  if (rule.condition.urlMatchMode === 'url_filter') {
    const match = value.match(/^\|\|([^/^|*]+)(\/[^|*]*)?/);
    if (match?.[1]) {
      return `${rule.condition.schemes[0] ?? 'https'}://${match[1]}${match[2] ?? '/'}`;
    }
  }
  return '';
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function testMethodForRule(rule: HeaderRule): string {
  if (rule.testRequest?.method) return rule.testRequest.method.toUpperCase();
  return (
    rule.condition.requestMethods.find((method) =>
      ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'].includes(method),
    ) ?? 'get'
  ).toUpperCase();
}

function editorRuleType(rule: HeaderRule): EditorRuleType {
  if (rule.actionKind === 'block' || rule.actionKind === 'redirect') return rule.actionKind;
  return rule.modifications[0]?.target === 'response' ? 'response_headers' : 'request_headers';
}
