import { useState } from 'react';
import type { TabContext } from '@core/messages';
import type {
  HeaderModification,
  HeaderOperation,
  HeaderRule,
  Profile,
  RuleCondition,
  RuleScope,
  UrlMatchMode,
} from '@core/types';
import { originsForCondition, registrableDomain } from '@permissions/origin-builder';
import { createModification, createRule, defaultCondition } from '@rules/factories';
import {
  isSensitiveHeader,
  validateHeaderName,
  validateHeaderValue,
  validateRule,
} from '@rules/validator';
import { useApp } from '@shared/app-context';
import { requestOrigins, send } from '@shared/client';

export type QuickRuleKind = 'request_headers' | 'response_headers' | 'block' | 'redirect';

type ApplyMode = UrlMatchMode;

interface Props {
  kind: QuickRuleKind;
  tab: TabContext;
  profiles: Profile[];
  rule?: HeaderRule;
  modification?: HeaderModification;
  onDone: () => void;
  onCancel: () => void;
}

export function InlineRuleEditor({
  kind,
  tab,
  profiles,
  rule,
  modification,
  onDone,
  onCancel,
}: Props) {
  const { t } = useApp();
  const isHeaders = kind === 'request_headers' || kind === 'response_headers';
  const [operation, setOperation] = useState<HeaderOperation>(modification?.operation ?? 'set');
  const [name, setName] = useState(
    isHeaders ? (modification?.header ?? '') : (rule?.name ?? defaultName(kind, tab.hostname)),
  );
  const [value, setValue] = useState(
    kind === 'redirect' ? (rule?.redirectUrl ?? '') : (modification?.value ?? ''),
  );
  const [note, setNote] = useState(rule?.description ?? '');
  const scope: RuleScope = rule?.scope ?? 'persistent';
  const [applyMode, setApplyMode] = useState<ApplyMode>(
    rule?.condition.urlMatchMode ?? 'current_origin',
  );
  const [urlValue, setUrlValue] = useState(rule?.condition.urlValue ?? '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!tab.url) return null;
  const pageUrl = new URL(tab.url);
  const profile = [...profiles].sort((a, b) => a.sortOrder - b.sortOrder)[0];

  const conditionForSave = (): RuleCondition => {
    const base = rule?.condition ?? defaultCondition();
    if (applyMode === 'domain_subdomains') {
      return {
        ...base,
        urlMatchMode: 'domain_subdomains',
        urlValue: registrableDomain(pageUrl.hostname),
        schemes: [pageUrl.protocol === 'http:' ? 'http' : 'https'],
        includeSubdomains: true,
      };
    }
    if (applyMode === 'current_origin') {
      return {
        ...base,
        urlMatchMode: 'current_origin' as const,
        urlValue: pageUrl.origin,
        schemes: [pageUrl.protocol === 'http:' ? ('http' as const) : ('https' as const)],
        includeSubdomains: false,
      };
    }
    return {
      ...base,
      urlMatchMode: applyMode,
      urlValue: applyMode === 'all_granted' ? '' : urlValue.trim(),
      schemes: [pageUrl.protocol === 'http:' ? ('http' as const) : ('https' as const)],
      includeSubdomains: false,
    };
  };

  const changeApplyMode = (mode: ApplyMode) => {
    setApplyMode(mode);
    if (mode === 'exact_prefix' && !urlValue.trim()) setUrlValue(pageUrl.href);
    if (mode === 'url_filter' && !urlValue.trim()) setUrlValue(`||${pageUrl.hostname}/`);
    if (mode === 'regex' && !urlValue.trim()) {
      setUrlValue(`^${escapeRegex(pageUrl.origin)}/`);
    }
  };

  const save = async () => {
    setErrorMsg(null);
    if (isHeaders) {
      const issues = [...validateHeaderName(name), ...validateHeaderValue(value, operation)];
      const blocking = issues.find((issue) => issue.severity === 'error');
      if (blocking) {
        setErrorMsg(blocking.message);
        return;
      }
    } else if (!name.trim()) {
      setErrorMsg(t('quickedit.nameRequired'));
      return;
    }
    if (kind === 'redirect' && !isHttpUrl(value)) {
      setErrorMsg(t('quickadd.redirectInvalid'));
      return;
    }
    if (!rule && !profile) return;

    setSaving(true);
    try {
      const condition = conditionForSave();
      const sensitive = isHeaders && isSensitiveHeader(name);
      const effectiveScope = sensitive && scope === 'persistent' ? 'current_tab' : scope;
      const modificationInput: Partial<HeaderModification> | null = isHeaders
        ? {
            target: kind === 'response_headers' ? 'response' : 'request',
            operation,
            header: name.trim(),
            value: operation === 'remove' || sensitive ? undefined : value,
            sensitive,
            valueStorage: sensitive ? 'session' : 'local',
          }
        : null;
      const nextModification = modificationInput
        ? createModification(
            modification ? { ...modificationInput, id: modification.id } : modificationInput,
          )
        : null;
      const tabBinding =
        effectiveScope === 'current_tab' && tab.tabId !== null
          ? { tabId: tab.tabId, originAtCreation: pageUrl.origin }
          : undefined;
      const nextRule = rule
        ? {
            ...rule,
            name: isHeaders ? rule.name : name.trim(),
            description: note.trim() || undefined,
            scope: effectiveScope,
            tabBinding,
            condition,
            actionKind:
              kind === 'block'
                ? ('block' as const)
                : kind === 'redirect'
                  ? ('redirect' as const)
                  : ('modify_headers' as const),
            redirectUrl: kind === 'redirect' ? value.trim() : undefined,
            modifications: nextModification
              ? rule.modifications.map((item) =>
                  item.id === modification?.id ? nextModification : item,
                )
              : [],
          }
        : createRule(profile!.id, {
            name: isHeaders ? `${name.trim()} for ${pageUrl.hostname}` : name.trim(),
            description: note.trim() || undefined,
            enabled: true,
            scope: effectiveScope,
            tabBinding,
            condition,
            actionKind:
              kind === 'block' ? 'block' : kind === 'redirect' ? 'redirect' : 'modify_headers',
            redirectUrl: kind === 'redirect' ? value.trim() : undefined,
            modifications: nextModification ? [nextModification] : [],
          });

      const blockingRuleIssue = validateRule(nextRule).find((issue) => issue.severity === 'error');
      if (blockingRuleIssue) {
        setErrorMsg(blockingRuleIssue.message);
        return;
      }

      const requiredOrigins = originsForCondition(condition);
      if (requiredOrigins.length > 0) await requestOrigins(requiredOrigins);
      const secretValues =
        sensitive && nextModification && operation !== 'remove' && value !== ''
          ? { [nextModification.id]: value }
          : undefined;
      if (rule) await send('RULE_UPDATE', { rule: nextRule, secretValues });
      else await send('RULE_CREATE', { rule: nextRule, secretValues });
      onDone();
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!rule) {
      onCancel();
      return;
    }
    setSaving(true);
    try {
      if (modification && rule.modifications.length > 1) {
        await send('RULE_UPDATE', {
          rule: {
            ...rule,
            modifications: rule.modifications.filter((item) => item.id !== modification.id),
          },
        });
      } else {
        if (!window.confirm(t('quickedit.deleteRuleConfirm', { name: rule.name }))) return;
        await send('RULE_DELETE', { ruleId: rule.id });
      }
      onDone();
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="inline-rule-editor"
      role="group"
      aria-label={rule ? t('quickedit.title') : t('quickadd.title')}
    >
      {errorMsg && <div className="banner error inline-rule-error">{errorMsg}</div>}
      <span className="inline-rule-toggle-placeholder" />
      <select
        className="select inline-rule-operation"
        aria-label={t('common.actions')}
        value={isHeaders ? operation : kind}
        disabled={!isHeaders}
        onChange={(event) => setOperation(event.target.value as HeaderOperation)}
      >
        {isHeaders ? (
          <>
            <option value="set">{t('quickadd.set')}</option>
            <option value="append">{t('quickadd.append')}</option>
            <option value="remove">{t('quickadd.remove')}</option>
          </>
        ) : (
          <option value={kind}>
            {kind === 'block' ? t('popup.blockRequests') : t('popup.redirectRequests')}
          </option>
        )}
      </select>
      <input
        className="input inline-rule-name"
        aria-label={isHeaders ? t('quickadd.headerName') : t('common.name')}
        placeholder={isHeaders ? 'X-Environment' : t('common.name')}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <input
        className="input inline-rule-value"
        aria-label={kind === 'redirect' ? t('quickadd.redirectUrl') : t('quickadd.headerValue')}
        placeholder={kind === 'redirect' ? 'https://example.com/' : t('quickadd.headerValue')}
        value={value}
        disabled={kind === 'block' || (isHeaders && operation === 'remove')}
        onChange={(event) => setValue(event.target.value)}
      />
      <select
        className="select inline-rule-apply"
        aria-label={t('editor.applyTo')}
        value={applyMode}
        onChange={(event) => changeApplyMode(event.target.value as ApplyMode)}
      >
        <option value="current_origin">{t('urlmode.current_origin')}</option>
        <option value="domain_subdomains">{t('urlmode.domain_subdomains')}</option>
        <option value="exact_prefix">{t('urlmode.exact_prefix')}</option>
        <option value="url_filter">{t('urlmode.url_filter')}</option>
        <option value="regex">{t('urlmode.regex')}</option>
        <option value="all_granted">{t('urlmode.all_granted')}</option>
      </select>
      {['exact_prefix', 'url_filter', 'regex'].includes(applyMode) && (
        <input
          className="input inline-rule-url-value mono"
          aria-label={t('editor.urlValue')}
          placeholder={applyModePlaceholder(applyMode)}
          value={urlValue}
          onChange={(event) => setUrlValue(event.target.value)}
        />
      )}
      <input
        className="input inline-rule-note"
        aria-label={t('popup.note')}
        placeholder={t('popup.note')}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <div className="inline-rule-actions">
        <button
          className="btn small primary"
          onClick={() => void save()}
          disabled={saving}
          aria-label={t('common.save')}
        >
          ✓
        </button>
        <button
          className="btn small"
          onClick={onCancel}
          disabled={saving}
          aria-label={t('common.cancel')}
        >
          ×
        </button>
        {rule && (
          <button
            className="btn small danger"
            onClick={() => void remove()}
            disabled={saving}
            aria-label={t('common.delete')}
          >
            ⌫
          </button>
        )}
      </div>
    </div>
  );
}

function defaultName(kind: QuickRuleKind, hostname: string | null): string {
  if (kind === 'block') return `Block requests for ${hostname ?? 'this site'}`;
  if (kind === 'redirect') return `Redirect ${hostname ?? 'this site'}`;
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

function applyModePlaceholder(mode: ApplyMode): string {
  if (mode === 'url_filter') return '||example.com/api/';
  if (mode === 'regex') return '^https://.*\\.example\\.com/';
  return 'https://example.com/api/';
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
