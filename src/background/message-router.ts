// Message router (spec §11.12): every payload is validated before handling.
import { z } from 'zod';
import { AppError, ErrorCodes, sanitizeError } from '@core/errors';
import type {
  ExtensionMessage,
  ExtensionResponse,
  RuleTestResult,
  RuleRequestTestResult,
  TabContext,
} from '@core/messages';
import type { ExtensionState, HeaderRule, UserTemplate } from '@core/types';
import { HTTP_METHODS, RESOURCE_TYPES } from '@core/constants';
import { uuid, nowIso } from '@core/uuid';
import { compile, secretKey } from '@rules/compiler';
import { createDnrIdRegistry } from '@rules/dnr-id-registry';
import { createFolder, createProfile } from '@rules/factories';
import { ruleBelongsToSite, ruleMatches } from '@rules/matcher';
import { nextRulePriority } from '@rules/priority';
import { originsForCondition } from '@permissions/origin-builder';
import { applyImport, previewImport } from '@import-export/importer';
import { buildExport, serializeExport } from '@import-export/exporter';
import { exportFileSchema } from '@import-export/schema';
import { updateBadge } from './badge';
import { recompileAndApply, type BackgroundContext } from './context';
import { markBrowserSessionInitialized } from './lifecycle';
import { isSupportedPageUrl } from './url-support';

const headerModificationSchema = z.object({
  id: z.string().min(1).max(64),
  target: z.enum(['request', 'response']),
  operation: z.enum(['set', 'append', 'remove']),
  header: z.string().max(4096),
  value: z.string().max(16384).optional(),
  sensitive: z.boolean(),
  valueStorage: z.enum(['local', 'session']),
});

const ruleConditionSchema = z.object({
  urlMatchMode: z.enum([
    'current_origin',
    'domain_subdomains',
    'exact_prefix',
    'url_filter',
    'regex',
    'all_granted',
  ]),
  urlValue: z.string().max(4096),
  schemes: z.array(z.enum(['http', 'https'])),
  includeSubdomains: z.boolean(),
  excludedRequestDomains: z.array(z.string().max(253)).max(100),
  initiatorDomains: z.array(z.string().max(253)).max(100),
  excludedInitiatorDomains: z.array(z.string().max(253)).max(100),
  requestMethods: z.array(z.string().max(16)).max(HTTP_METHODS.length),
  resourceTypes: z.array(z.string().max(32)).max(RESOURCE_TYPES.length),
  domainType: z.enum(['all', 'firstParty', 'thirdParty']),
});

const statusMessageSchema = z.object({
  code: z.string().max(64),
  severity: z.enum(['info', 'warning', 'error']),
  message: z.string().max(2000),
  relatedRuleIds: z.array(z.string().max(64)).optional(),
});

const ruleStatusSchema = z.object({
  state: z.enum([
    'ready',
    'disabled',
    'permission_required',
    'invalid',
    'conflict',
    'compile_error',
  ]),
  messages: z.array(statusMessageSchema).max(50),
  lastCompiledAt: z.string().optional(),
});

const headerRuleSchema = z.object({
  id: z.string().min(1).max(64),
  profileId: z.string().min(1).max(64),
  folderId: z.string().max(64).optional(),
  name: z.string().max(200),
  description: z.string().max(1000).optional(),
  enabled: z.boolean(),
  priority: z.number().int(),
  scope: z.enum(['persistent', 'browser_session', 'current_tab']),
  tabBinding: z
    .object({
      tabId: z.number().int(),
      windowId: z.number().int().optional(),
      originAtCreation: z.string().max(2048),
    })
    .optional(),
  condition: ruleConditionSchema,
  actionKind: z.enum(['modify_headers', 'block', 'redirect']).default('modify_headers'),
  redirectUrl: z.string().max(4096).optional(),
  testRequest: z
    .object({
      method: z.string().min(1).max(16),
      body: z.string().max(1024 * 1024).optional(),
    })
    .optional(),
  modifications: z.array(headerModificationSchema).max(50),
  source: z.enum(['user', 'import', 'preset']),
  status: ruleStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});

const userTemplateSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
  rule: headerRuleSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});

const payloadSchemas = {
  STATE_GET: z.object({}).strip(),
  SETTINGS_UPDATE: z.object({
    settings: z
      .object({
        theme: z.enum(['system', 'light', 'dark']).optional(),
        defaultScope: z.enum(['persistent', 'browser_session', 'current_tab']).optional(),
        defaultUrlMatchMode: z
          .enum([
            'current_origin',
            'domain_subdomains',
            'exact_prefix',
            'url_filter',
            'regex',
            'all_granted',
          ])
          .optional(),
        confirmPersistentSecrets: z.boolean().optional(),
        autoReloadAfterSave: z.boolean().optional(),
        badgeMode: z.enum(['rules', 'off']).optional(),
        locale: z.enum(['en', 'ru']).optional(),
        onboardingCompleted: z.boolean().optional(),
      })
      .strip(),
  }),
  PROFILE_CREATE: z.object({
    profile: z
      .object({
        name: z.string().min(1).max(200),
        description: z.string().max(1000).optional(),
        color: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        priority: z.number().int().min(1).max(100).optional(),
        enabled: z.boolean().optional(),
      })
      .strip(),
  }),
  PROFILE_UPDATE: z.object({
    profileId: z.string().min(1).max(64),
    patch: z
      .object({
        name: z.string().min(1).max(200).optional(),
        description: z.string().max(1000).optional(),
        color: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        priority: z.number().int().min(1).max(100).optional(),
        enabled: z.boolean().optional(),
        sortOrder: z.number().int().optional(),
      })
      .strip(),
  }),
  PROFILE_DELETE: z.object({ profileId: z.string().min(1).max(64) }),
  PROFILE_REORDER: z.object({ orderedIds: z.array(z.string().max(64)).max(1000) }),
  RULE_CREATE: z.object({
    rule: headerRuleSchema,
    secretValues: z.record(z.string().max(16384)).optional(),
  }),
  RULE_UPDATE: z.object({
    rule: headerRuleSchema,
    secretValues: z.record(z.string().max(16384)).optional(),
  }),
  RULE_DELETE: z.object({ ruleId: z.string().min(1).max(64) }),
  TEMPLATE_CREATE: z.object({ template: userTemplateSchema }),
  TEMPLATE_UPDATE: z.object({ template: userTemplateSchema }),
  TEMPLATE_DELETE: z.object({ templateId: z.string().min(1).max(64) }),
  RULE_TEST: z.object({
    ruleId: z.string().max(64).optional(),
    candidateRule: headerRuleSchema.optional(),
    testUrl: z.string().max(4096),
    method: z.string().max(16),
    resourceType: z.string().max(32),
    initiatorUrl: z.string().max(4096).optional(),
    tabId: z.number().int().optional(),
  }),
  RULE_REQUEST_TEST: z.object({
    ruleId: z.string().min(1).max(64).optional(),
    candidateRule: headerRuleSchema.optional(),
    url: z.string().max(4096),
    method: z.string().min(1).max(16).optional(),
    body: z.string().max(1024 * 1024).optional(),
    secretValues: z.record(z.string().max(16384)).optional(),
  }),
  RULES_RECOMPILE: z.object({}).strip(),
  EXTENSION_PAUSE: z.object({}).strip(),
  EXTENSION_RESUME: z.object({}).strip(),
  PERMISSION_CHECK: z.object({ origins: z.array(z.string().max(2048)).max(100) }),
  PERMISSION_REQUEST: z.object({ origins: z.array(z.string().max(2048)).max(100) }),
  IMPORT_PREVIEW: z.object({ json: z.string() }),
  IMPORT_COMMIT: z.object({
    token: z.string().min(1).max(128),
    mode: z.enum(['merge', 'replace']),
    importDisabled: z.boolean(),
    includeSecrets: z.boolean(),
  }),
  EXPORT_CREATE: z.object({
    profileIds: z.union([z.literal('all'), z.array(z.string().max(64)).max(1000)]),
    includeDisabled: z.boolean(),
    includeSensitiveValues: z.boolean(),
    pretty: z.boolean(),
  }),
  TAB_CONTEXT_GET: z.object({}).strip(),
  SECRET_SET: z.object({ key: z.string().min(1).max(200), value: z.string().max(16384) }),
  FOLDER_CREATE: z.object({ name: z.string().min(1).max(200) }),
  RESET_ALL: z.object({ revokePermissions: z.boolean() }),
} as const;

type HandlerMap = {
  [K in keyof typeof payloadSchemas]: (
    ctx: BackgroundContext,
    payload: z.infer<(typeof payloadSchemas)[K]>,
  ) => Promise<unknown>;
};

const IMPORT_PREVIEW_PREFIX = 'modheader:import-preview:';

/** Strip session-stored secret values out of the logical rule before persisting. */
function stripSessionValues(rule: HeaderRule): HeaderRule {
  return {
    ...rule,
    modifications: rule.modifications.map((mod) =>
      mod.valueStorage === 'session' ? { ...mod, value: undefined } : mod,
    ),
  };
}

function stripTemplateSessionValues(template: UserTemplate): UserTemplate {
  return { ...template, rule: stripSessionValues(template.rule) };
}

const handlers: HandlerMap = {
  async STATE_GET(ctx) {
    const state = await ctx.repository.loadState();
    return { state };
  },

  async SETTINGS_UPDATE(ctx, payload) {
    const state = await ctx.repository.mutateState((current) => ({
      ...current,
      settings: { ...current.settings, ...payload.settings },
    }));
    await updateBadge(state);
    return { state };
  },

  async PROFILE_CREATE(ctx, payload) {
    let created: string | null = null;
    const state = await ctx.repository.mutateState((current) => {
      const profile = createProfile(payload.profile.name, {
        description: payload.profile.description,
        color: payload.profile.color ?? undefined,
        priority: payload.profile.priority ?? 50,
        enabled: payload.profile.enabled ?? true,
        sortOrder: current.profiles.length,
      });
      created = profile.id;
      return { ...current, profiles: [...current.profiles, profile] };
    });
    return { state, profileId: created };
  },

  async PROFILE_UPDATE(ctx, payload) {
    await ctx.repository.mutateState((current) => ({
      ...current,
      profiles: current.profiles.map((p) =>
        p.id === payload.profileId ? { ...p, ...payload.patch, updatedAt: nowIso() } : p,
      ),
    }));
    const { state, compilation } = await recompileAndApply(ctx);
    return { state, statuses: compilation.statuses, warnings: compilation.warnings };
  },

  async PROFILE_DELETE(ctx, payload) {
    const secrets = await ctx.repository.loadSecrets();
    let removedRuleIds: string[] = [];
    await ctx.repository.mutateState((current) => {
      removedRuleIds = current.rules
        .filter((r) => r.profileId === payload.profileId)
        .map((r) => r.id);
      const registry = { ...current.dnrIdRegistry };
      for (const id of removedRuleIds) delete registry[id];
      return {
        ...current,
        profiles: current.profiles.filter((p) => p.id !== payload.profileId),
        rules: current.rules.filter((r) => r.profileId !== payload.profileId),
        dnrIdRegistry: registry,
      };
    });
    // Remove orphaned session secrets (spec §12.6).
    const values = { ...secrets.values };
    for (const key of Object.keys(values)) {
      if (removedRuleIds.some((id) => key.startsWith(`${id}:`))) delete values[key];
    }
    await ctx.repository.saveSecrets({ values });
    const { state, compilation } = await recompileAndApply(ctx);
    return { state, statuses: compilation.statuses, warnings: compilation.warnings };
  },

  async PROFILE_REORDER(ctx, payload) {
    const state = await ctx.repository.mutateState((current) => ({
      ...current,
      profiles: current.profiles.map((p) => {
        const index = payload.orderedIds.indexOf(p.id);
        return index >= 0 ? { ...p, sortOrder: index } : p;
      }),
    }));
    return { state };
  },

  async RULE_CREATE(ctx, payload) {
    await storeSecretValues(ctx, payload.rule, payload.secretValues);
    await ctx.repository.mutateState((current) => {
      const siblings = current.rules.filter((r) => r.profileId === payload.rule.profileId);
      const priority =
        payload.rule.priority > 0 && !siblings.some((r) => r.priority === payload.rule.priority)
          ? payload.rule.priority
          : nextRulePriority(siblings);
      const rule = stripSessionValues({ ...payload.rule, priority, updatedAt: nowIso() });
      return { ...current, rules: [...current.rules, rule] };
    });
    const { state, compilation } = await recompileAndApply(ctx);
    return { state, statuses: compilation.statuses, warnings: compilation.warnings };
  },

  async RULE_UPDATE(ctx, payload) {
    await storeSecretValues(ctx, payload.rule, payload.secretValues);
    await ctx.repository.mutateState((current) => ({
      ...current,
      rules: current.rules.map((r) =>
        r.id === payload.rule.id ? stripSessionValues({ ...payload.rule, updatedAt: nowIso() }) : r,
      ),
    }));
    const { state, compilation } = await recompileAndApply(ctx);
    return { state, statuses: compilation.statuses, warnings: compilation.warnings };
  },

  async RULE_DELETE(ctx, payload) {
    const secrets = await ctx.repository.loadSecrets();
    await ctx.repository.mutateState((current) => {
      const registry = { ...current.dnrIdRegistry };
      delete registry[payload.ruleId];
      return {
        ...current,
        rules: current.rules.filter((r) => r.id !== payload.ruleId),
        dnrIdRegistry: registry,
      };
    });
    const values = { ...secrets.values };
    for (const key of Object.keys(values)) {
      if (key.startsWith(`${payload.ruleId}:`)) delete values[key];
    }
    await ctx.repository.saveSecrets({ values });
    const { state, compilation } = await recompileAndApply(ctx);
    return { state, statuses: compilation.statuses, warnings: compilation.warnings };
  },

  async TEMPLATE_CREATE(ctx, payload) {
    const template = stripTemplateSessionValues({ ...payload.template, updatedAt: nowIso() });
    const state = await ctx.repository.mutateState((current) => ({
      ...current,
      userTemplates: [...current.userTemplates, template],
    }));
    return { state };
  },

  async TEMPLATE_UPDATE(ctx, payload) {
    const template = stripTemplateSessionValues({ ...payload.template, updatedAt: nowIso() });
    const state = await ctx.repository.mutateState((current) => ({
      ...current,
      userTemplates: current.userTemplates.map((item) =>
        item.id === template.id ? template : item,
      ),
    }));
    return { state };
  },

  async TEMPLATE_DELETE(ctx, payload) {
    const state = await ctx.repository.mutateState((current) => ({
      ...current,
      userTemplates: current.userTemplates.filter((item) => item.id !== payload.templateId),
    }));
    return { state };
  },

  async RULE_TEST(ctx, payload): Promise<RuleTestResult> {
    const state = await ctx.repository.loadState();
    const secrets = await ctx.repository.loadSecrets();
    const grantedOrigins = await ctx.permissions.getGrantedOrigins();

    const rules: HeaderRule[] = payload.candidateRule
      ? [
          ...state.rules.filter((r) => r.id !== payload.candidateRule?.id),
          payload.candidateRule as HeaderRule,
        ]
      : state.rules;
    const request = {
      url: payload.testUrl,
      method: payload.method,
      resourceType: payload.resourceType,
      initiatorUrl: payload.initiatorUrl,
      tabId: payload.tabId,
    };

    const matchedRuleIds = rules
      .filter((r) => (payload.candidateRule ? true : r.enabled))
      .filter((r) => (payload.ruleId ? r.id === payload.ruleId : true))
      .filter((r) => (payload.candidateRule ? r.id === payload.candidateRule.id : true))
      .filter((r) => ruleMatches(r, request))
      .map((r) => r.id);

    // Compile a preview against a throwaway registry (no persistence).
    const previewState: ExtensionState = {
      ...state,
      rules: rules.map((r) => (matchedRuleIds.includes(r.id) ? { ...r, enabled: true } : r)),
    };
    const compilation = compile({
      state: previewState,
      secrets,
      grantedOrigins,
      registry: createDnrIdRegistry(),
    });

    const missing = new Set<string>();
    for (const id of matchedRuleIds) {
      const rule = rules.find((r) => r.id === id);
      if (!rule) continue;
      const required = originsForCondition(rule.condition);
      for (const origin of required) {
        if (!grantedOrigins.length || !(await ctx.permissions.contains([origin])))
          missing.add(origin);
      }
    }

    const compiledPreview = [...compilation.dynamicRules, ...compilation.sessionRules];
    return {
      matched: matchedRuleIds.length > 0,
      matchedRuleIds,
      compiledPreview,
      warnings: compilation.warnings,
      missingPermissionOrigins: [...missing],
    };
  },

  async RULE_REQUEST_TEST(ctx, payload): Promise<RuleRequestTestResult> {
    const state = await ctx.repository.loadState();
    const rule =
      payload.candidateRule ?? state.rules.find((candidate) => candidate.id === payload.ruleId);
    if (!rule) {
      throw new AppError(ErrorCodes.ERR_VALIDATION, 'Rule not found.');
    }
    let requestedUrl: URL;
    try {
      requestedUrl = new URL(payload.url);
    } catch {
      throw new AppError(ErrorCodes.ERR_UNSUPPORTED_URL, 'Enter a valid http(s) test URL.');
    }
    if (requestedUrl.protocol !== 'http:' && requestedUrl.protocol !== 'https:') {
      throw new AppError(ErrorCodes.ERR_UNSUPPORTED_URL, 'Enter a valid http(s) test URL.');
    }
    const method = (payload.method ?? testMethodForRule(rule)).toUpperCase();
    if (rule.actionKind === 'block') {
      return {
        outcome: 'blocked',
        method,
        requestedUrl: requestedUrl.href,
        responseUrl: '',
        status: 0,
        statusText: 'Blocked by rule',
        ok: true,
        contentType: '',
        requestHeaders: {},
        responseHeaders: {},
        body: '',
        truncated: false,
      };
    }

    let requestUrl = requestedUrl;
    if (rule.actionKind === 'redirect') {
      try {
        requestUrl = new URL(rule.redirectUrl ?? '');
      } catch {
        throw new AppError(ErrorCodes.ERR_VALIDATION, 'Enter a valid redirect URL.');
      }
    }
    const origin = `${requestUrl.protocol}//${requestUrl.hostname}${requestUrl.port ? `:${requestUrl.port}` : ''}/*`;
    if (!(await ctx.permissions.contains([origin]))) {
      throw new AppError(
        ErrorCodes.ERR_PERMISSION_REQUIRED,
        'Grant access to this site before testing the request.',
      );
    }

    const secrets = await ctx.repository.loadSecrets();
    const requestHeaders = new Headers();
    for (const modification of rule.modifications) {
      if (modification.target !== 'request') continue;
      const value =
        payload.secretValues?.[modification.id] ??
        (modification.valueStorage === 'session'
          ? secrets.values[secretKey(rule.id, modification.id)]
          : modification.value);
      if (modification.operation === 'remove') requestHeaders.delete(modification.header);
      else if (modification.operation === 'append')
        requestHeaders.append(modification.header, value ?? '');
      else requestHeaders.set(modification.header, value ?? '');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await fetch(requestUrl.href, {
        method,
        headers: requestHeaders,
        body: method === 'GET' || method === 'HEAD' ? undefined : payload.body,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'follow',
        signal: controller.signal,
      });
      const body = await readLimitedBody(response, 64 * 1024);
      const responseHeaders = new Headers(response.headers);
      for (const modification of rule.modifications) {
        if (modification.target !== 'response') continue;
        if (modification.operation === 'remove') responseHeaders.delete(modification.header);
        else if (modification.operation === 'append')
          responseHeaders.append(modification.header, modification.value ?? '');
        else responseHeaders.set(modification.header, modification.value ?? '');
      }
      return {
        outcome: rule.actionKind === 'redirect' ? 'redirected' : 'response',
        method,
        requestedUrl: requestedUrl.href,
        responseUrl: response.url,
        status: response.status,
        statusText: response.statusText,
        ok: response.ok,
        contentType: response.headers.get('content-type') ?? '',
        requestHeaders: Object.fromEntries(requestHeaders.entries()),
        responseHeaders: Object.fromEntries(responseHeaders.entries()),
        body: body.text,
        truncated: body.truncated,
      };
    } finally {
      clearTimeout(timeout);
    }
  },

  async RULES_RECOMPILE(ctx) {
    const { state, compilation } = await recompileAndApply(ctx);
    return { state, statuses: compilation.statuses, warnings: compilation.warnings };
  },

  async EXTENSION_PAUSE(ctx) {
    await ctx.repository.mutateState((current) => ({ ...current, mode: 'paused' }));
    const { state, compilation } = await recompileAndApply(ctx);
    return { state, statuses: compilation.statuses, warnings: compilation.warnings };
  },

  async EXTENSION_RESUME(ctx) {
    await ctx.repository.mutateState((current) => ({ ...current, mode: 'enabled' }));
    const { state, compilation } = await recompileAndApply(ctx);
    return { state, statuses: compilation.statuses, warnings: compilation.warnings };
  },

  async PERMISSION_CHECK(ctx, payload) {
    const granted = await ctx.permissions.contains(payload.origins);
    return { granted };
  },

  async PERMISSION_REQUEST(ctx, payload) {
    // Note: Chrome requires a user gesture; UI pages normally call
    // chrome.permissions.request directly and then send RULES_RECOMPILE.
    const granted = await ctx.permissions.request(payload.origins);
    if (granted) await recompileAndApply(ctx);
    return { granted };
  },

  async IMPORT_PREVIEW(ctx, payload) {
    const preview = previewImport(payload.json);
    const token = uuid();
    await ctx.repository.saveSecrets(await ctx.repository.loadSecrets()); // ensure session store exists
    await sessionSet(`${IMPORT_PREVIEW_PREFIX}${token}`, preview.file);
    return {
      profiles: preview.profileCount,
      rules: preview.ruleCount,
      containsSecrets: preview.containsSecrets,
      warnings: preview.warnings,
      requiredOrigins: preview.requiredOrigins,
      token,
    };
  },

  async IMPORT_COMMIT(ctx, payload) {
    const stored = await sessionGet(`${IMPORT_PREVIEW_PREFIX}${payload.token}`);
    if (!stored) {
      throw new AppError(
        ErrorCodes.ERR_IMPORT_INVALID,
        'Import preview expired. Load the file again.',
      );
    }
    const file = exportFileSchema.parse(stored);
    await ctx.repository.mutateState((current) =>
      applyImport(current, file, {
        mode: payload.mode,
        importDisabled: payload.importDisabled,
        includeSecrets: payload.includeSecrets,
      }),
    );
    await sessionRemove(`${IMPORT_PREVIEW_PREFIX}${payload.token}`);
    const { state, compilation } = await recompileAndApply(ctx);
    return { state, statuses: compilation.statuses, warnings: compilation.warnings };
  },

  async EXPORT_CREATE(ctx, payload) {
    const state = await ctx.repository.loadState();
    const file = buildExport(state, payload);
    return { json: serializeExport(file, payload.pretty), containsSecrets: file.containsSecrets };
  },

  async TAB_CONTEXT_GET(ctx): Promise<TabContext> {
    const state = await ctx.repository.loadState();
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const url = tab?.url ?? null;
    const supported = url !== null && isSupportedPageUrl(url);
    let hostname: string | null = null;
    let scheme: string | null = null;
    let hasPermission = false;
    const matchingRuleIds: string[] = [];
    if (supported && url) {
      const parsed = new URL(url);
      hostname = parsed.hostname;
      scheme = parsed.protocol.replace(':', '');
      hasPermission = await ctx.permissions.contains([
        `${parsed.protocol}//${parsed.hostname}${parsed.port ? `:${parsed.port}` : ''}/*`,
      ]);
      for (const rule of state.rules) {
        if (ruleBelongsToSite(rule, url)) matchingRuleIds.push(rule.id);
      }
    }
    return {
      tabId: tab?.id ?? null,
      url,
      hostname,
      scheme,
      supported,
      hasPermission,
      matchingRuleIds,
    };
  },

  async SECRET_SET(ctx, payload) {
    const secrets = await ctx.repository.loadSecrets();
    await ctx.repository.saveSecrets({
      values: { ...secrets.values, [payload.key]: payload.value },
    });
    return { ok: true };
  },

  async FOLDER_CREATE(ctx, payload) {
    const folder = createFolder(payload.name);
    const state = await ctx.repository.mutateState((current) => ({
      ...current,
      folders: [...current.folders, folder],
    }));
    return { state, folderId: folder.id };
  },

  async RESET_ALL(ctx, payload) {
    if (payload.revokePermissions) {
      await ctx.permissions.removeAll();
    }
    await ctx.repository.resetAll();
    await markBrowserSessionInitialized();
    const { state, compilation } = await recompileAndApply(ctx);
    return { state, statuses: compilation.statuses, warnings: compilation.warnings };
  },
};

async function storeSecretValues(
  ctx: BackgroundContext,
  rule: HeaderRule,
  secretValues: Record<string, string> | undefined,
): Promise<void> {
  if (!secretValues) return;
  const secrets = await ctx.repository.loadSecrets();
  const values = { ...secrets.values };
  for (const mod of rule.modifications) {
    const provided = secretValues[mod.id];
    if (mod.valueStorage === 'session' && provided !== undefined) {
      values[secretKey(rule.id, mod.id)] = provided;
    }
  }
  await ctx.repository.saveSecrets({ values });
}

async function readLimitedBody(
  response: Response,
  limit: number,
): Promise<{ text: string; truncated: boolean }> {
  if (!response.body) return { text: '', truncated: false };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  let truncated = false;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const remaining = limit - size;
    if (value.byteLength > remaining) {
      text += decoder.decode(value.slice(0, Math.max(remaining, 0)), { stream: true });
      truncated = true;
      await reader.cancel();
      break;
    }
    size += value.byteLength;
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  return { text, truncated };
}

function testMethodForRule(rule: HeaderRule): string {
  if (rule.testRequest?.method) return rule.testRequest.method.toLowerCase();
  return (
    rule.condition.requestMethods.find((method) =>
      ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'].includes(method),
    ) ?? 'get'
  );
}

async function sessionSet(key: string, value: unknown): Promise<void> {
  await chrome.storage.session.set({ [key]: value });
}
async function sessionGet(key: string): Promise<unknown> {
  const result = await chrome.storage.session.get(key);
  return result[key];
}
async function sessionRemove(key: string): Promise<void> {
  await chrome.storage.session.remove(key);
}

const messageSchema = z.object({
  version: z.literal(1),
  requestId: z.string().min(1).max(128),
  type: z.string().min(1).max(64),
  payload: z.unknown(),
});

export async function routeMessage(
  ctx: BackgroundContext,
  raw: unknown,
): Promise<ExtensionResponse> {
  let requestId = '';
  try {
    const envelope = messageSchema.parse(raw);
    requestId = envelope.requestId;
    const type = envelope.type as keyof typeof payloadSchemas;
    const schema = payloadSchemas[type];
    if (!schema) {
      throw new AppError(ErrorCodes.ERR_VALIDATION, `Unknown message type: ${envelope.type}`);
    }
    const payload = schema.parse(envelope.payload ?? {});
    const handler = handlers[type] as (
      ctx: BackgroundContext,
      payload: unknown,
    ) => Promise<unknown>;
    const data = await handler(ctx, payload);
    return { requestId, ok: true, data };
  } catch (error) {
    return { requestId, ok: false, error: sanitizeError(error) };
  }
}

export type { ExtensionMessage };
