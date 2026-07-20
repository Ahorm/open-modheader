// Rule compiler per spec §11.9: logical model -> DNR dynamic/session rules.
import { MAX_ENABLED_LOGICAL_RULES, MAX_REGEX_RULES, QUOTA_WARNING_RATIO } from '@core/constants';
import type {
  CompilationResult,
  CompilerWarning,
  DnrHeaderInfo,
  DnrRule,
  DnrRuleCondition,
  ExtensionState,
  HeaderRule,
  Profile,
  RuleStatus,
  SessionSecretStore,
} from '@core/types';
import { areOriginsCovered, originsForCondition } from '@permissions/origin-builder';
import { detectConflicts } from './conflict-detector';
import type { DnrIdRegistry } from './dnr-id-registry';
import { effectivePriority, tieBreak } from './priority';
import { hasBlockingErrors, normalizeHeaderName, validateRule } from './validator';

export interface RegexSupportCheck {
  (regex: string): { supported: boolean; reason?: string };
}

export interface CompilerInput {
  state: ExtensionState;
  secrets: SessionSecretStore;
  grantedOrigins: string[];
  registry: DnrIdRegistry;
  /** Sync predicate; the service worker pre-resolves chrome.declarativeNetRequest.isRegexSupported. */
  regexSupport?: RegexSupportCheck;
  /** Live tab ids; current-tab rules bound to a missing tab are skipped. */
  existingTabIds?: ReadonlySet<number>;
  now?: () => string;
}

export function secretKey(ruleId: string, modificationId: string): string {
  return `${ruleId}:${modificationId}`;
}

export function compile(input: CompilerInput): CompilationResult {
  const { state, secrets, grantedOrigins, registry } = input;
  const now = input.now ?? (() => new Date().toISOString());
  const statuses: Record<string, RuleStatus> = {};
  const warnings: CompilerWarning[] = [];
  const dynamicRules: DnrRule[] = [];
  const sessionRules: DnrRule[] = [];

  const profileById = new Map<string, Profile>(state.profiles.map((p) => [p.id, p]));

  // Pause: no runtime rules at all, logical config untouched (spec §9.1).
  const paused = state.mode === 'paused';

  const candidates: Array<{ rule: HeaderRule; profile: Profile }> = [];
  for (const rule of state.rules) {
    const profile = profileById.get(rule.profileId);
    if (!profile) {
      statuses[rule.id] = status('invalid', [
        msg('PROFILE_MISSING', 'error', 'Rule belongs to a deleted profile.'),
      ]);
      continue;
    }
    if (!rule.enabled || paused) {
      statuses[rule.id] = status('disabled', []);
      continue;
    }
    candidates.push({ rule, profile });
  }

  // Deterministic ordering: priority desc, then stable tie-breaker.
  candidates.sort((a, b) => {
    const pa = effectivePriority(a.profile, a.rule);
    const pb = effectivePriority(b.profile, b.rule);
    if (pa !== pb) return pb - pa;
    return tieBreak(a.rule, b.rule);
  });

  // Duplicate effective priorities -> warning (spec §9.11).
  const byPriority = new Map<number, string[]>();
  for (const { rule, profile } of candidates) {
    const p = effectivePriority(profile, rule);
    byPriority.set(p, [...(byPriority.get(p) ?? []), rule.id]);
  }
  for (const [p, ids] of byPriority) {
    if (ids.length > 1) {
      warnings.push({
        code: 'PRIORITY_TIE',
        severity: 'warning',
        message: `Rules share the same effective priority ${p}; a stable tie-breaker is applied.`,
        ruleIds: ids,
      });
    }
  }

  let regexCount = 0;
  let compiledCount = 0;
  const compiledLogical: Array<{ rule: HeaderRule; profile: Profile }> = [];

  for (const { rule, profile } of candidates) {
    const issues = validateRule(rule);
    if (hasBlockingErrors(issues)) {
      statuses[rule.id] = status('invalid', issues);
      continue;
    }

    // Resolve sensitive/session values.
    const resolved = resolveModifications(rule, secrets);
    if (!resolved.ok) {
      statuses[rule.id] = status('compile_error', [
        msg(
          'ERR_SECRET_MISSING',
          'error',
          'A session-only value is no longer available. Re-enter the value.',
        ),
      ]);
      continue;
    }

    // Permission check.
    const requiredOrigins = originsForCondition(rule.condition);
    if (requiredOrigins.length > 0 && !areOriginsCovered(grantedOrigins, requiredOrigins)) {
      statuses[rule.id] = status('permission_required', [
        msg(
          'ERR_PERMISSION_REQUIRED',
          'error',
          `This rule is saved but cannot run until ModHeader receives access to ${requiredOrigins.join(', ')}.`,
        ),
      ]);
      continue;
    }

    // Current-tab rule bound to a closed tab.
    if (rule.scope === 'current_tab') {
      const tabId = rule.tabBinding?.tabId;
      if (tabId === undefined || (input.existingTabIds && !input.existingTabIds.has(tabId))) {
        statuses[rule.id] = status('disabled', [
          msg('ERR_TAB_NOT_FOUND', 'warning', 'The bound tab is closed. The rule is inactive.'),
        ]);
        continue;
      }
    }

    // Regex support via Chrome API wrapper (spec §11.10).
    if (rule.condition.urlMatchMode === 'regex' && input.regexSupport) {
      const check = input.regexSupport(rule.condition.urlValue);
      if (!check.supported) {
        statuses[rule.id] = status('invalid', [
          msg(
            'ERR_DNR_REGEX_UNSUPPORTED',
            'error',
            `Chrome cannot compile this regular expression${check.reason ? ` (${check.reason})` : ''}. Simplify it or use a URL filter.`,
          ),
        ]);
        continue;
      }
    }

    // Quotas (spec §11.11).
    if (compiledCount >= MAX_ENABLED_LOGICAL_RULES) {
      statuses[rule.id] = status('compile_error', [
        msg(
          'ERR_DNR_QUOTA',
          'error',
          "Chrome's dynamic rule limit has been reached. Disable or merge rules before enabling this profile.",
        ),
      ]);
      continue;
    }
    if (rule.condition.urlMatchMode === 'regex' && regexCount >= MAX_REGEX_RULES) {
      statuses[rule.id] = status('compile_error', [
        msg('ERR_DNR_QUOTA', 'error', 'The regular-expression rule limit has been reached.'),
      ]);
      continue;
    }

    const condition = buildDnrCondition(rule);
    const action = buildDnrAction(rule, resolved.mods);
    const [dnrId] = registry.allocate(rule.id, 1);
    const dnrRule: DnrRule = {
      id: dnrId as number,
      priority: effectivePriority(profile, rule),
      action,
      condition,
    };

    if (rule.scope === 'persistent') dynamicRules.push(dnrRule);
    else sessionRules.push(dnrRule);

    compiledCount++;
    if (rule.condition.urlMatchMode === 'regex') regexCount++;
    compiledLogical.push({ rule, profile });

    const nonBlocking = issues.filter((i) => i.severity !== 'error');
    statuses[rule.id] = { state: 'ready', messages: nonBlocking, lastCompiledAt: now() };
  }

  // Conflicts (spec §9.11): mark but keep rules applied.
  const conflicts = detectConflicts(
    compiledLogical.map(({ rule, profile }) => ({
      rule,
      priority: effectivePriority(profile, rule),
    })),
  );
  for (const conflict of conflicts) {
    warnings.push({
      code: 'ERR_CONFLICT',
      severity: 'warning',
      message: conflict.message,
      ruleIds: conflict.ruleIds,
    });
    for (const id of conflict.ruleIds) {
      const s = statuses[id];
      if (s && s.state === 'ready') {
        statuses[id] = {
          ...s,
          state: 'conflict',
          messages: [
            ...s.messages,
            msg('ERR_CONFLICT', 'warning', conflict.message, conflict.ruleIds),
          ],
        };
      }
    }
  }

  // Quota usage warning at 80% (spec §11.11).
  if (compiledCount >= MAX_ENABLED_LOGICAL_RULES * QUOTA_WARNING_RATIO) {
    warnings.push({
      code: 'QUOTA_NEAR_LIMIT',
      severity: 'warning',
      message: `You are using ${compiledCount} of ${MAX_ENABLED_LOGICAL_RULES} available rules.`,
      ruleIds: [],
    });
  }

  return { dynamicRules, sessionRules, statuses, warnings };
}

function resolveModifications(
  rule: HeaderRule,
  secrets: SessionSecretStore,
): { ok: true; mods: ResolvedMod[] } | { ok: false } {
  const mods: ResolvedMod[] = [];
  for (const mod of rule.modifications) {
    let value = mod.value;
    if (mod.operation !== 'remove' && mod.valueStorage === 'session') {
      value = secrets.values[secretKey(rule.id, mod.id)];
      if (value === undefined) return { ok: false };
    }
    mods.push({
      target: mod.target,
      operation: mod.operation,
      header: normalizeHeaderName(mod.header),
      value,
    });
  }
  return { ok: true, mods };
}

interface ResolvedMod {
  target: 'request' | 'response';
  operation: 'set' | 'append' | 'remove';
  header: string;
  value?: string;
}

function buildDnrAction(rule: HeaderRule, mods: ResolvedMod[]): DnrRule['action'] {
  const actionKind = rule.actionKind ?? 'modify_headers';
  if (actionKind === 'block') return { type: 'block' };
  if (actionKind === 'redirect') {
    return { type: 'redirect', redirect: { url: rule.redirectUrl as string } };
  }
  const requestHeaders: DnrHeaderInfo[] = [];
  const responseHeaders: DnrHeaderInfo[] = [];
  for (const mod of mods) {
    const info: DnrHeaderInfo = { header: mod.header, operation: mod.operation };
    if (mod.operation !== 'remove') info.value = mod.value;
    (mod.target === 'request' ? requestHeaders : responseHeaders).push(info);
  }
  const action: DnrRule['action'] = { type: 'modifyHeaders' };
  if (requestHeaders.length > 0) action.requestHeaders = requestHeaders;
  if (responseHeaders.length > 0) action.responseHeaders = responseHeaders;
  return action;
}

/**
 * Anchored URL filters per spec §9.7.1: `||example.com/` and `|https://app.example.com/`
 * so the pattern never matches a domain inside a query string.
 */
export function buildDnrCondition(rule: HeaderRule): DnrRuleCondition {
  const c = rule.condition;
  const condition: DnrRuleCondition = {};

  switch (c.urlMatchMode) {
    case 'current_origin': {
      const url = new URL(c.urlValue.trim());
      condition.urlFilter = `|${url.protocol}//${url.hostname}${url.port ? `:${url.port}` : ''}/`;
      break;
    }
    case 'exact_prefix': {
      const url = new URL(c.urlValue.trim());
      condition.urlFilter = `|${url.protocol}//${url.hostname}${url.port ? `:${url.port}` : ''}${url.pathname}`;
      break;
    }
    case 'domain_subdomains': {
      condition.urlFilter = `||${c.urlValue.trim().toLowerCase().replace(/^\.+/, '')}/`;
      break;
    }
    case 'url_filter':
      condition.urlFilter = c.urlValue.trim();
      break;
    case 'regex':
      condition.regexFilter = c.urlValue.trim();
      break;
    case 'all_granted':
      // No URL restriction: DNR applies only where host access is granted.
      break;
  }

  if (c.excludedRequestDomains.length > 0)
    condition.excludedRequestDomains = c.excludedRequestDomains.map((d) => d.toLowerCase());
  if (c.initiatorDomains.length > 0)
    condition.initiatorDomains = c.initiatorDomains.map((d) => d.toLowerCase());
  if (c.excludedInitiatorDomains.length > 0)
    condition.excludedInitiatorDomains = c.excludedInitiatorDomains.map((d) => d.toLowerCase());

  // Omit lists when "all" are selected to keep DNR rules small.
  const allMethods = c.requestMethods.length >= 9;
  if (!allMethods) condition.requestMethods = c.requestMethods.map((m) => m.toLowerCase());
  // Unlike requestMethods, omitting resourceTypes excludes main-frame
  // navigations in Chrome. Keep the explicit full list when "all" is selected.
  if (c.resourceTypes.length > 0) condition.resourceTypes = [...c.resourceTypes];

  if (c.domainType === 'firstParty') condition.domainType = 'firstParty';
  if (c.domainType === 'thirdParty') condition.domainType = 'thirdParty';

  if (rule.scope === 'current_tab' && rule.tabBinding) {
    condition.tabIds = [rule.tabBinding.tabId];
  }

  return condition;
}

function status(state: RuleStatus['state'], messages: RuleStatus['messages']): RuleStatus {
  return { state, messages };
}

function msg(
  code: string,
  severity: 'info' | 'warning' | 'error',
  message: string,
  relatedRuleIds?: string[],
): RuleStatus['messages'][number] {
  return relatedRuleIds ? { code, severity, message, relatedRuleIds } : { code, severity, message };
}
