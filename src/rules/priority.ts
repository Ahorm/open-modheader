// Priority policy: rules have a single user-visible priority.
import { PRIORITY_MAX, PRIORITY_MIN } from '@core/constants';
import type { HeaderRule, Profile } from '@core/types';

export function clampPriority(value: number): number {
  if (!Number.isFinite(value)) return PRIORITY_MIN;
  return Math.min(PRIORITY_MAX, Math.max(PRIORITY_MIN, Math.round(value)));
}

export function effectivePriority(_profile: Profile, rule: HeaderRule): number {
  return clampPriority(rule.priority);
}

/** Next unique rule priority within a profile; falls back to max when saturated. */
export function nextRulePriority(existing: HeaderRule[]): number {
  const used = new Set(existing.map((r) => r.priority));
  for (let p = PRIORITY_MIN; p <= PRIORITY_MAX; p++) {
    if (!used.has(p)) return p;
  }
  return PRIORITY_MAX;
}

/** Stable deterministic tie-breaker: compare rule UUIDs lexicographically. */
export function tieBreak(a: HeaderRule, b: HeaderRule): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
