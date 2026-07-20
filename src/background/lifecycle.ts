// Lifecycle handling (spec §11.5): idempotent init on install/startup,
// tab cleanup for current-tab rules, badge refresh.
import type { BackgroundContext } from './context';
import { recompileAndApply } from './context';
import { updateBadge } from './badge';

const BROWSER_SESSION_MARKER = 'modheader:browser-session-initialized';

export async function markBrowserSessionInitialized(): Promise<void> {
  await chrome.storage.session.set({ [BROWSER_SESSION_MARKER]: true });
}

/**
 * Runs once per real browser session, including when the worker's first wake-up
 * happens without a reliable onStartup event.
 */
export async function initializeBrowserSession(ctx: BackgroundContext): Promise<void> {
  const stored = await chrome.storage.session.get(BROWSER_SESSION_MARKER);
  if (stored[BROWSER_SESSION_MARKER] === true) return;
  await discardEphemeralRules(ctx);
  await markBrowserSessionInitialized();
}

export async function onInstalled(
  ctx: BackgroundContext,
  details: chrome.runtime.InstalledDetails,
): Promise<void> {
  // loadState performs migrations and creates the default profile on first run.
  const state = await ctx.repository.loadState();

  if (details.reason === 'update') {
    // DNR session rules are cleared by an extension update. Their logical rules
    // must not be rebuilt from local storage afterwards (spec §9.8).
    await discardEphemeralRules(ctx);
  }

  await recompileAndApply(ctx);

  if (details.reason === 'install' && !state.settings.onboardingCompleted) {
    await chrome.tabs.create({ url: chrome.runtime.getURL('options.html#/welcome') });
  }
}

export async function onStartup(ctx: BackgroundContext): Promise<void> {
  // Session rules are gone after restart by design (spec §9.8); discard their
  // logical definitions before reconciling persistent dynamic rules.
  await discardEphemeralRules(ctx);
  await recompileAndApply(ctx);
}

export async function onTabRemoved(ctx: BackgroundContext, tabId: number): Promise<void> {
  const state = await ctx.repository.loadState();
  const affected = state.rules.filter(
    (r) => r.scope === 'current_tab' && r.tabBinding?.tabId === tabId,
  );
  if (affected.length === 0) return;
  const secrets = await ctx.repository.loadSecrets();
  const values = { ...secrets.values };
  for (const rule of affected) {
    for (const key of Object.keys(values)) {
      if (key.startsWith(`${rule.id}:`)) delete values[key];
    }
  }
  await ctx.repository.saveSecrets({ values });
  await ctx.repository.mutateState((current) => {
    const registry = { ...current.dnrIdRegistry };
    for (const rule of affected) delete registry[rule.id];
    return {
      ...current,
      rules: current.rules.filter((r) => !affected.some((a) => a.id === r.id)),
      dnrIdRegistry: registry,
    };
  });
  await recompileAndApply(ctx);
}

export async function refreshBadge(ctx: BackgroundContext): Promise<void> {
  const state = await ctx.repository.loadState();
  await updateBadge(state);
}

async function discardEphemeralRules(ctx: BackgroundContext): Promise<void> {
  const state = await ctx.repository.loadState();
  const ephemeral = state.rules.filter((rule) => rule.scope !== 'persistent');
  if (ephemeral.length === 0) return;

  const ephemeralIds = new Set(ephemeral.map((rule) => rule.id));
  const secrets = await ctx.repository.loadSecrets();
  const values = { ...secrets.values };
  for (const key of Object.keys(values)) {
    if (ephemeral.some((rule) => key.startsWith(`${rule.id}:`))) delete values[key];
  }
  await ctx.repository.saveSecrets({ values });

  await ctx.repository.mutateState((current) => {
    const registry = { ...current.dnrIdRegistry };
    for (const id of ephemeralIds) delete registry[id];
    return {
      ...current,
      rules: current.rules.filter((rule) => !ephemeralIds.has(rule.id)),
      dnrIdRegistry: registry,
    };
  });
}
