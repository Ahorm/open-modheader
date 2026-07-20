// Atomic DNR reconciliation (spec §11.9): one updateDynamicRules / updateSessionRules
// call per transaction; on failure the previous browser state stays untouched.
import type { DnrRule } from '@core/types';

export interface DnrService {
  getDynamicRuleIds(): Promise<number[]>;
  getSessionRuleIds(): Promise<number[]>;
  reconcileDynamic(rules: DnrRule[]): Promise<void>;
  reconcileSession(rules: DnrRule[]): Promise<void>;
  isRegexSupported(regex: string): Promise<{ supported: boolean; reason?: string }>;
}

export function createDnrService(): DnrService {
  const dnr = chrome.declarativeNetRequest;
  return {
    async getDynamicRuleIds() {
      const rules = await dnr.getDynamicRules();
      return rules.map((r) => r.id);
    },
    async getSessionRuleIds() {
      const rules = await dnr.getSessionRules();
      return rules.map((r) => r.id);
    },
    async reconcileDynamic(rules) {
      const existing = await dnr.getDynamicRules();
      await dnr.updateDynamicRules({
        removeRuleIds: existing.map((r) => r.id),
        addRules: rules as unknown as chrome.declarativeNetRequest.Rule[],
      });
    },
    async reconcileSession(rules) {
      const existing = await dnr.getSessionRules();
      await dnr.updateSessionRules({
        removeRuleIds: existing.map((r) => r.id),
        addRules: rules as unknown as chrome.declarativeNetRequest.Rule[],
      });
    },
    async isRegexSupported(regex) {
      try {
        const result = await dnr.isRegexSupported({ regex });
        return { supported: result.isSupported, reason: result.reason };
      } catch {
        return { supported: false, reason: 'internal' };
      }
    },
  };
}
