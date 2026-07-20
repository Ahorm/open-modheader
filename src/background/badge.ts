// Badge logic (spec §9.14): count of active logical rules potentially applicable
// to the current tab. Computed locally from the rule model, never from request logs.
import type { ExtensionState } from '@core/types';
import { ruleMatches } from '@rules/matcher';
import { isSupportedPageUrl } from './url-support';

export function badgeTextForTab(
  state: ExtensionState,
  tabUrl: string | null,
  tabId: number | null,
): string {
  if (state.settings.badgeMode === 'off') return '';
  if (state.mode === 'paused') return 'OFF';
  if (!tabUrl || !isSupportedPageUrl(tabUrl)) return '';

  let count = 0;
  let permissionIssue = false;
  for (const rule of state.rules) {
    if (!rule.enabled) continue;
    if (!ruleMatches(rule, { url: tabUrl, tabId: tabId ?? undefined })) continue;
    if (rule.status.state === 'permission_required') {
      permissionIssue = true;
      continue;
    }
    count++;
  }
  if (permissionIssue && count === 0) return '!';
  if (count === 0) return '';
  return count > 99 ? '99+' : String(count);
}

export async function updateBadge(state: ExtensionState): Promise<void> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const text = badgeTextForTab(state, tab?.url ?? null, tab?.id ?? null);
    await chrome.action.setBadgeText({ text });
    await chrome.action.setBadgeBackgroundColor({
      color: state.mode === 'paused' ? '#6b7280' : '#3f51c1',
    });
  } catch {
    // Badge is cosmetic; never fail an operation because of it.
  }
}
