import { useMemo, useState } from 'react';
import type { HeaderRule, RuleFolder, RuleStatusState } from '@core/types';
import type { RuleRequestTestResult } from '@core/messages';
import { useApp } from '@shared/app-context';
import { send } from '@shared/client';
import { Toggle } from '@shared/components/Toggle';
import { navigate } from '../router';
import { uuid, nowIso } from '@core/uuid';
import { getRuleResource } from '../rule-resource';

type Filter = 'all' | 'request' | 'response' | 'block' | 'redirect';

const FILTERS: Filter[] = ['all', 'request', 'response', 'block', 'redirect'];
const STATUS_FILTERS: RuleStatusState[] = [
  'ready',
  'disabled',
  'permission_required',
  'invalid',
  'conflict',
  'compile_error',
];
type StatusFilter = '' | RuleStatusState | 'test_warning';

interface RuleTestState {
  open: boolean;
  loading: boolean;
  error: string | null;
  result: RuleRequestTestResult | null;
}

export function RuleListPage({
  resource,
  search,
  onSearchChange,
}: {
  resource?: string;
  search: string;
  onSearchChange: (value: string) => void;
}) {
  const { state, t, testWarnings, setTestWarning } = useApp();
  const [filter, setFilter] = useState<Filter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('');
  const [folderFilter, setFolderFilter] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);
  const [tests, setTests] = useState<Record<string, RuleTestState>>({});
  const [bulkTesting, setBulkTesting] = useState(false);
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [folderError, setFolderError] = useState<string | null>(null);
  const [assignFolderOpen, setAssignFolderOpen] = useState(false);
  const [assignFolderId, setAssignFolderId] = useState('');

  const rules = useMemo(() => {
    if (!state) return [];
    let list = state.rules;
    if (resource) list = list.filter((rule) => getRuleResource(rule).key === resource);
    if (folderFilter) list = list.filter((rule) => rule.folderId === folderFilter);
    if (filter === 'request' || filter === 'response') {
      list = list.filter(
        (r) =>
          (r.actionKind ?? 'modify_headers') === 'modify_headers' &&
          r.modifications.some((m) => m.target === filter),
      );
    }
    if (filter === 'block' || filter === 'redirect') {
      list = list.filter((r) => r.actionKind === filter);
    }
    if (statusFilter === 'test_warning') {
      list = list.filter((rule) => Boolean(testWarnings[rule.id]));
    } else if (statusFilter) {
      list = list.filter((rule) => rule.status.state === statusFilter);
    }
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          r.modifications.some((m) => m.header.toLowerCase().includes(q)) ||
          r.condition.urlValue.toLowerCase().includes(q),
      );
    }
    return list;
  }, [state, filter, statusFilter, folderFilter, resource, search, testWarnings]);

  if (!state) return null;

  const selectedVisibleRules = rules.filter((rule) => selected.has(rule.id));
  const selectedVisibleCount = selectedVisibleRules.length;
  const allVisibleSelected = rules.length > 0 && selectedVisibleCount === rules.length;
  const someVisibleSelected = selectedVisibleCount > 0 && !allVisibleSelected;
  const hasOpenTestDetails = Object.values(tests).some((test) => test.open);

  const act = (fn: () => Promise<unknown>) => {
    setActionError(null);
    void fn().catch((e: Error) => setActionError(e.message));
  };

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setSelected((current) => {
      const next = new Set(current);
      if (allVisibleSelected) rules.forEach((rule) => next.delete(rule.id));
      else rules.forEach((rule) => next.add(rule.id));
      return next;
    });
  };

  const resetFilters = () => {
    onSearchChange('');
    setStatusFilter('');
    setFilter('all');
    setFolderFilter(null);
    if (resource) navigate('/');
  };

  const hideAllTestDetails = () => {
    setTests((current) =>
      Object.fromEntries(
        Object.entries(current).map(([ruleId, test]) => [ruleId, { ...test, open: false }]),
      ),
    );
  };

  const batch = (patch: { enabled?: boolean } | 'delete') =>
    act(async () => {
      for (const { id } of selectedVisibleRules) {
        const rule = state.rules.find((r) => r.id === id);
        if (!rule) continue;
        if (patch === 'delete') await send('RULE_DELETE', { ruleId: id });
        else await send('RULE_UPDATE', { rule: { ...rule, ...patch } });
      }
      setSelected((current) => {
        const next = new Set(current);
        selectedVisibleRules.forEach((rule) => next.delete(rule.id));
        return next;
      });
    });

  const patchTest = (ruleId: string, patch: Partial<RuleTestState>) => {
    setTests((current) => ({
      ...current,
      [ruleId]: {
        open: false,
        loading: false,
        error: null,
        result: null,
        ...current[ruleId],
        ...patch,
      },
    }));
  };

  const runRequestTest = async (rule: HeaderRule): Promise<void> => {
    patchTest(rule.id, { open: true, loading: false, error: null, result: null });
    const url = testUrlForRule(rule);
    if (!url) {
      const message = t('ruleTest.enterUrl');
      setTestWarning(rule.id, message);
      patchTest(rule.id, { error: message });
      return;
    }
    patchTest(rule.id, { loading: true });
    try {
      const result = await send<'RULE_REQUEST_TEST', RuleRequestTestResult>('RULE_REQUEST_TEST', {
        ruleId: rule.id,
        url,
        method: rule.testRequest?.method,
        body: rule.testRequest?.body,
      });
      setTestWarning(
        rule.id,
        result.ok ? null : `HTTP ${result.status} ${result.statusText}`.trim(),
      );
      patchTest(rule.id, { loading: false, result });
    } catch (error) {
      const message = error instanceof Error ? error.message : t('common.error');
      setTestWarning(rule.id, message);
      patchTest(rule.id, { loading: false, error: message });
    }
  };

  // Sends the request test for every checked rule one by one, waiting for each
  // response before starting the next.
  const runSelectedTests = async () => {
    const list = selectedVisibleRules;
    setBulkTesting(true);
    try {
      for (const rule of list) {
        await runRequestTest(rule);
      }
    } finally {
      setBulkTesting(false);
    }
  };

  const saveFolder = () => {
    const name = folderName.trim();
    if (!name) {
      setFolderError(t('folders.nameRequired'));
      return;
    }
    act(async () => {
      await send('FOLDER_CREATE', { name });
      setFolderModalOpen(false);
      setFolderName('');
      setFolderError(null);
    });
  };

  const assignSelectedToFolder = () => {
    if (!assignFolderId) return;
    const rulesToAssign = selectedVisibleRules;
    act(async () => {
      for (const rule of rulesToAssign) {
        await send('RULE_UPDATE', { rule: { ...rule, folderId: assignFolderId } });
      }
      setSelected((current) => {
        const next = new Set(current);
        rulesToAssign.forEach((rule) => next.delete(rule.id));
        return next;
      });
      setAssignFolderOpen(false);
      setAssignFolderId('');
    });
  };

  return (
    <div className="rules-page with-toolbar">
      {actionError && <div className="banner error">{actionError}</div>}

      <div className="rule-toolbar">
        <div className="row rule-list-controls">
          <input
            type="search"
            className="input search"
            placeholder={t('common.search')}
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            aria-label={t('common.search')}
          />
          <select
            className="select status-filter"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
            aria-label={t('options.statusFilter')}
          >
            <option value="">{t('options.statusAll')}</option>
            {STATUS_FILTERS.map((status) => (
              <option key={status} value={status}>
                {t(`status.${status}` as Parameters<typeof t>[0])}
              </option>
            ))}
            <option value="test_warning">{t('common.warning')}</option>
          </select>
          <button
            className="btn reset-filters"
            onClick={resetFilters}
            aria-label={t('options.resetFilters')}
            title={t('options.resetFilters')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 4h16l-6.2 7.1v6.2l-3.6 2v-8.2L4 4Z" />
              <path d="m16.5 15.5 4 4m0-4-4 4" />
            </svg>
          </button>
          {hasOpenTestDetails && (
            <button className="btn hide-test-details" onClick={hideAllTestDetails}>
              {t('ruleTest.hideDetails')}
            </button>
          )}
        </div>
        <div className="row rule-filter-actions">
          {FILTERS.map((f) => (
            <button
              key={f}
              className={`btn small ${!folderFilter && filter === f ? 'primary' : ''}`}
              onClick={() => {
                // A single filter is active at a time: picking a type clears the folder.
                setFilter(f);
                setFolderFilter(null);
              }}
            >
              {t(`options.filter.${f}` as Parameters<typeof t>[0])}
            </button>
          ))}
          {state.folders.map((folder) => (
            <button
              key={folder.id}
              className={`btn small ${folderFilter === folder.id ? 'primary' : ''}`}
              onClick={() => {
                setFilter('all');
                setFolderFilter((current) => (current === folder.id ? null : folder.id));
              }}
            >
              {folder.name}
            </button>
          ))}
          <button
            className="btn small"
            aria-label={t('folders.new')}
            title={t('folders.new')}
            onClick={() => {
              setFolderName('');
              setFolderError(null);
              setFolderModalOpen(true);
            }}
          >
            +
          </button>
          <span className="spacer" />
          <button
            className="btn small"
            disabled={selectedVisibleCount === 0 || bulkTesting}
            onClick={() => void runSelectedTests()}
          >
            {bulkTesting ? t('common.loading') : t('editor.test')}
          </button>
          <button
            className="btn small"
            disabled={selectedVisibleCount === 0}
            onClick={() => {
              setAssignFolderId('');
              setAssignFolderOpen(true);
            }}
          >
            {t('folders.addSelected')}
          </button>
          <button
            className="btn small"
            disabled={selectedVisibleCount === 0}
            onClick={() => batch({ enabled: true })}
          >
            {t('common.enabled')}
          </button>
          <button
            className="btn small"
            disabled={selectedVisibleCount === 0}
            onClick={() => batch({ enabled: false })}
          >
            {t('common.disabled')}
          </button>
          <button
            className="btn small danger"
            disabled={selectedVisibleCount === 0}
            onClick={() =>
              window.confirm(`${t('common.delete')}: ${selectedVisibleCount}?`) && batch('delete')
            }
          >
            {t('common.delete')}
          </button>
        </div>
      </div>

      {rules.length === 0 ? (
        <div className="card muted">{t('options.noRulesYet')}</div>
      ) : (
        <table className="rule-table">
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  ref={(element) => {
                    if (element) element.indeterminate = someVisibleSelected;
                  }}
                  onChange={toggleSelectAllVisible}
                  aria-label={t('options.selectVisible')}
                />
              </th>
              <th aria-label="enabled" />
              <th>{t('common.name')}</th>
              <th>Req/Res</th>
              <th>{t('editor.modifications')}</th>
              <th>{t('editor.applyTo')}</th>
              <th>{t('folders.column')}</th>
              <th>{t('editor.lifetime')}</th>
              <th>{t('common.priority')}</th>
              <th>Status</th>
              <th aria-label="actions" />
            </tr>
          </thead>
          <tbody>
            {rules.map((rule) => (
              <RuleRow
                key={rule.id}
                rule={rule}
                folders={state.folders}
                selected={selected.has(rule.id)}
                onSelect={() => toggleSelect(rule.id)}
                onError={setActionError}
                test={tests[rule.id]}
                onRunTest={() => void runRequestTest(rule)}
                onCloseTest={() => patchTest(rule.id, { open: false })}
              />
            ))}
          </tbody>
        </table>
      )}

      {folderModalOpen && (
        <div
          role="dialog"
          aria-label={t('folders.new')}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 50,
          }}
        >
          <div className="card" style={{ width: 360 }}>
            <h3 style={{ marginTop: 0 }}>{t('folders.new')}</h3>
            {folderError && <div className="banner error">{folderError}</div>}
            <label className="field">
              <span>{t('common.name')}</span>
              <input
                className="input"
                autoFocus
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') saveFolder();
                  if (e.key === 'Escape') setFolderModalOpen(false);
                }}
              />
            </label>
            <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn" onClick={() => setFolderModalOpen(false)}>
                {t('common.cancel')}
              </button>
              <button className="btn primary" onClick={saveFolder}>
                {t('common.save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {assignFolderOpen && (
        <div
          role="dialog"
          aria-label={t('folders.addSelected')}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 50,
          }}
        >
          <div className="card" style={{ width: 360 }}>
            <h3 style={{ marginTop: 0 }}>{t('folders.addSelected')}</h3>
            <label className="field">
              <span>{t('folders.choose')}</span>
              <select
                className="select"
                autoFocus
                value={assignFolderId}
                onChange={(event) => setAssignFolderId(event.target.value)}
              >
                <option value="" disabled>
                  {t('folders.choose')}
                </option>
                {state.folders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {folder.name}
                  </option>
                ))}
              </select>
            </label>
            {state.folders.length === 0 && (
              <div className="muted" style={{ marginTop: 8 }}>
                {t('folders.empty')}
              </div>
            )}
            <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn" onClick={() => setAssignFolderOpen(false)}>
                {t('common.cancel')}
              </button>
              <button
                className="btn primary"
                disabled={!assignFolderId}
                onClick={assignSelectedToFolder}
              >
                {t('common.save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function RuleRow({
  rule,
  folders,
  selected,
  onSelect,
  onError,
  test,
  onRunTest,
  onCloseTest,
}: {
  rule: HeaderRule;
  folders: RuleFolder[];
  selected: boolean;
  onSelect: () => void;
  onError: (msg: string | null) => void;
  test: RuleTestState | undefined;
  onRunTest: () => void;
  onCloseTest: () => void;
}) {
  const { t, testWarnings } = useApp();
  const act = (fn: () => Promise<unknown>) => {
    onError(null);
    void fn().catch((e: Error) => onError(e.message));
  };
  const actionKind = rule.actionKind ?? 'modify_headers';
  const testWarning = testWarnings[rule.id];
  const folderName = folders.find((folder) => folder.id === rule.folderId)?.name;
  const summary =
    actionKind === 'block'
      ? t('popup.blockRequests')
      : actionKind === 'redirect'
        ? `→ ${rule.redirectUrl ?? ''}`
        : rule.modifications
            .map((m) =>
              m.operation === 'remove'
                ? `remove ${m.header}`
                : `${m.operation} ${m.header}${m.sensitive ? '=••••' : `=${(m.value ?? '').slice(0, 16)}`}`,
            )
            .join('; ');
  const targets =
    actionKind === 'modify_headers'
      ? [...new Set(rule.modifications.map((m) => m.target))]
          .map((x) => (x === 'request' ? 'req' : 'res'))
          .join('+')
      : actionKind;
  const statusClass =
    testWarning
      ? 'err'
      : rule.status.state === 'ready'
      ? 'ready'
      : ['invalid', 'compile_error'].includes(rule.status.state)
        ? 'err'
        : rule.status.state === 'disabled'
          ? ''
          : 'warn';

  return (
    <>
    <tr>
      <td>
        <input
          type="checkbox"
          checked={selected}
          onChange={onSelect}
          aria-label={`select ${rule.name}`}
        />
      </td>
      <td>
        <Toggle
          checked={rule.enabled}
          label={`${rule.name}: ${rule.enabled ? t('common.enabled') : t('common.disabled')}`}
          onChange={(enabled) => act(() => send('RULE_UPDATE', { rule: { ...rule, enabled } }))}
        />
      </td>
      <td>
        <a
          href={`#/rule/${rule.id}`}
          style={{ color: 'inherit', fontWeight: 600, textDecoration: 'none' }}
        >
          {rule.name}
        </a>
      </td>
      <td className="muted">{targets}</td>
      <td
        className="mono"
        style={{
          fontSize: 12,
          maxWidth: 240,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
        title={summary}
      >
        {summary}
      </td>
      <td className="mono" style={{ fontSize: 12 }}>
        {rule.condition.urlMatchMode === 'all_granted'
          ? t('urlmode.all_granted')
          : rule.condition.urlValue ||
            t(`urlmode.${rule.condition.urlMatchMode}` as Parameters<typeof t>[0])}
      </td>
      <td className="muted" style={{ fontSize: 12 }}>
        {folderName ?? '—'}
      </td>
      <td className="muted" style={{ fontSize: 12 }}>
        {t(`scope.${rule.scope}` as Parameters<typeof t>[0])}
      </td>
      <td>{rule.priority}</td>
      <td>
        <span
          className={`badge ${statusClass}`}
          title={[testWarning, ...rule.status.messages.map((m) => m.message)]
            .filter(Boolean)
            .join('\n')}
        >
          {testWarning
            ? t('common.warning')
            : t(`status.${rule.status.state}` as Parameters<typeof t>[0])}
        </span>
      </td>
      <td>
        <div className="row">
          <button
            className="btn small"
            onClick={onRunTest}
            disabled={test?.loading}
            aria-label={`${t('editor.test')} ${rule.name}`}
          >
            {test?.loading ? t('common.loading') : t('editor.test')}
          </button>
          <button
            className="btn small"
            onClick={() => navigate(`/rule/${rule.id}`)}
            aria-label={`${t('common.edit')} ${rule.name}`}
          >
            {t('common.edit')}
          </button>
          <button
            className="btn small"
            aria-label={`${t('common.duplicate')} ${rule.name}`}
            onClick={() =>
              act(() => {
                const ts = nowIso();
                const copy: HeaderRule = {
                  ...rule,
                  id: uuid(),
                  name: `${rule.name} (copy)`,
                  enabled: false,
                  modifications: rule.modifications.map((m) => ({ ...m, id: uuid() })),
                  status: { state: 'disabled', messages: [] },
                  createdAt: ts,
                  updatedAt: ts,
                };
                return send('RULE_CREATE', { rule: copy });
              })
            }
          >
            {t('common.duplicate')}
          </button>
          <button
            className="btn small danger"
            aria-label={`${t('common.delete')} ${rule.name}`}
            onClick={() => {
              if (window.confirm(t('options.deleteRuleConfirm', { name: rule.name }))) {
                act(() => send('RULE_DELETE', { ruleId: rule.id }));
              }
            }}
          >
            {t('common.delete')}
          </button>
        </div>
      </td>
    </tr>
    {test?.open && (
      <tr className="rule-test-row">
        <td colSpan={11}>
          <div className="rule-test-panel">
            <div className="row">
              <strong>{t('editor.test')}</strong>
              <span className="spacer" />
              <button className="btn small" onClick={onCloseTest}>
                {t('common.close')}
              </button>
            </div>
            {test.loading && <div className="muted">{t('common.loading')}</div>}
            {test.error && <div className="banner error">{test.error}</div>}
            {test.result && (
              <div className="rule-test-result">
                <div className="row">
                  <span className="badge">{test.result.method}</span>
                  <span className={`badge ${test.result.ok ? 'ready' : 'err'}`}>
                    {test.result.outcome === 'blocked'
                      ? test.result.statusText
                      : `HTTP ${test.result.status} ${test.result.statusText}`}
                  </span>
                  <span className="mono muted">{test.result.responseUrl}</span>
                  {test.result.contentType && (
                    <span className="badge">{test.result.contentType}</span>
                  )}
                </div>
                {test.result.outcome !== 'blocked' && (
                  <div className="request-test-headers">
                    <details>
                      <summary>{t('popup.requestHeaders')}</summary>
                      <pre>{JSON.stringify(test.result.requestHeaders, null, 2)}</pre>
                    </details>
                    <details>
                      <summary>{t('popup.responseHeaders')}</summary>
                      <pre>{JSON.stringify(test.result.responseHeaders, null, 2)}</pre>
                    </details>
                  </div>
                )}
                <pre>{test.result.body || '—'}</pre>
                {test.result.truncated && <div className="muted">{t('ruleTest.truncated')}</div>}
              </div>
            )}
          </div>
        </td>
      </tr>
    )}
    </>
  );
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
