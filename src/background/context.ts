// Composition root for the background service worker.
import type { CompilationResult, ExtensionState } from '@core/types';
import { compile, type RegexSupportCheck } from '@rules/compiler';
import { createDnrIdRegistry } from '@rules/dnr-id-registry';
import type { PermissionService } from '@permissions/permission-service';
import type { Repository } from '@storage/repository';
import type { DnrService } from './dnr-service';
import { updateBadge } from './badge';

export interface BackgroundContext {
  repository: Repository;
  permissions: PermissionService;
  dnr: DnrService;
}

export interface ApplyResult {
  state: ExtensionState;
  compilation: CompilationResult;
}

/**
 * Full pipeline (spec §11.9): load model -> compile -> atomically reconcile DNR ->
 * persist sanitized statuses and the ID registry. Idempotent and safe to re-run.
 */
export async function recompileAndApply(ctx: BackgroundContext): Promise<ApplyResult> {
  const state = await ctx.repository.loadState();
  const secrets = await ctx.repository.loadSecrets();
  const grantedOrigins = await ctx.permissions.getGrantedOrigins();

  // Pre-resolve regex support (async Chrome API -> sync compiler callback).
  const regexResults = new Map<string, { supported: boolean; reason?: string }>();
  for (const rule of state.rules) {
    if (rule.condition.urlMatchMode === 'regex' && rule.enabled) {
      const value = rule.condition.urlValue.trim();
      if (!regexResults.has(value)) {
        regexResults.set(value, await ctx.dnr.isRegexSupported(value));
      }
    }
  }
  const regexSupport: RegexSupportCheck = (regex) =>
    regexResults.get(regex.trim()) ?? { supported: true };

  const tabs = await chrome.tabs.query({});
  const existingTabIds = new Set<number>(tabs.map((t) => t.id).filter((id): id is number => id !== undefined));

  const registry = createDnrIdRegistry(state.dnrIdRegistry);
  const compilation = compile({
    state,
    secrets,
    grantedOrigins,
    registry,
    regexSupport,
    existingTabIds,
  });

  try {
    await ctx.dnr.reconcileDynamic(compilation.dynamicRules);
    await ctx.dnr.reconcileSession(compilation.sessionRules);
  } catch (e) {
    // Keep logical model intact; report compile error statuses (spec §11.9, §26.16).
    const message = 'Chrome rejected the compiled rules. The previous state was kept.';
    for (const rule of state.rules) {
      const status = compilation.statuses[rule.id];
      if (status && (status.state === 'ready' || status.state === 'conflict')) {
        compilation.statuses[rule.id] = {
          state: 'compile_error',
          messages: [{ code: 'ERR_DNR_COMPILE', severity: 'error', message }],
        };
      }
    }
    compilation.warnings.push({
      code: 'ERR_DNR_COMPILE',
      severity: 'warning',
      message,
      ruleIds: [],
    });
    if (__DEV__) console.error('DNR reconcile failed', e);
  }

  const nextState = await ctx.repository.mutateState((current) => ({
    ...current,
    dnrIdRegistry: registry.snapshot(),
    rules: current.rules.map((rule) => {
      const status = compilation.statuses[rule.id];
      return status ? { ...rule, status } : rule;
    }),
  }));

  await updateBadge(nextState);
  return { state: nextState, compilation };
}

declare global {
  // Injected by Vite `define`.
  const __DEV__: boolean;
}
