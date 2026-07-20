// Conflict detection per spec §9.11: overlapping scope + same header + incompatible ops.
import type { HeaderRule } from '@core/types';
import { normalizeHeaderName } from './validator';

export interface RuleConflict {
  ruleIds: string[];
  header: string;
  message: string;
}

interface Candidate {
  rule: HeaderRule;
  priority: number;
}

export function detectConflicts(candidates: Candidate[]): RuleConflict[] {
  const conflicts: RuleConflict[] = [];
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const a = candidates[i]!;
      const b = candidates[j]!;
      if (!scopesMayOverlap(a.rule, b.rule)) continue;
      for (const header of sharedConflictingHeaders(a.rule, b.rule)) {
        const winner = a.priority > b.priority ? a : b.priority > a.priority ? b : null;
        const message = winner
          ? `Rules "${a.rule.name}" and "${b.rule.name}" both modify "${header}" on an overlapping scope. "${winner.rule.name}" wins (priority ${winner.priority}).`
          : `Rules "${a.rule.name}" and "${b.rule.name}" both modify "${header}" on an overlapping scope with equal priority; the result is ambiguous.`;
        conflicts.push({ ruleIds: [a.rule.id, b.rule.id], header, message });
      }
    }
  }
  return conflicts;
}

function sharedConflictingHeaders(a: HeaderRule, b: HeaderRule): string[] {
  const headers: string[] = [];
  for (const ma of a.modifications) {
    for (const mb of b.modifications) {
      if (ma.target !== mb.target) continue;
      const ha = normalizeHeaderName(ma.header);
      if (ha !== normalizeHeaderName(mb.header)) continue;
      if (isIncompatible(ma.operation, ma.value, mb.operation, mb.value) && !headers.includes(ha)) {
        headers.push(ha);
      }
    }
  }
  return headers;
}

function isIncompatible(
  opA: string,
  valueA: string | undefined,
  opB: string,
  valueB: string | undefined,
): boolean {
  // Set vs Set with different values, Remove vs Set/Append, Set vs Append.
  if (opA === 'set' && opB === 'set') return valueA !== valueB;
  if (opA === 'remove' || opB === 'remove') return !(opA === 'remove' && opB === 'remove');
  if ((opA === 'set' && opB === 'append') || (opA === 'append' && opB === 'set')) return true;
  return false; // append+append is cumulative, not a conflict
}

/** Conservative overlap estimate on URL scope, methods, resource types and tab binding. */
export function scopesMayOverlap(a: HeaderRule, b: HeaderRule): boolean {
  if (!listsIntersect(a.condition.requestMethods, b.condition.requestMethods)) return false;
  if (!listsIntersect(a.condition.resourceTypes, b.condition.resourceTypes)) return false;
  if (
    a.scope === 'current_tab' &&
    b.scope === 'current_tab' &&
    a.tabBinding &&
    b.tabBinding &&
    a.tabBinding.tabId !== b.tabBinding.tabId
  ) {
    return false;
  }
  const domA = scopeDomain(a);
  const domB = scopeDomain(b);
  if (domA && domB) {
    return domA === domB || domA.endsWith(`.${domB}`) || domB.endsWith(`.${domA}`);
  }
  // Unknown scopes (custom filter/regex/all-granted) are assumed to overlap.
  return true;
}

function scopeDomain(rule: HeaderRule): string | null {
  const c = rule.condition;
  switch (c.urlMatchMode) {
    case 'current_origin':
    case 'exact_prefix':
      try {
        return new URL(c.urlValue.trim()).hostname.toLowerCase();
      } catch {
        return null;
      }
    case 'domain_subdomains':
      return c.urlValue.trim().toLowerCase().replace(/^\.+/, '') || null;
    default:
      return null;
  }
}

function listsIntersect(a: string[], b: string[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  const set = new Set(a);
  return b.some((x) => set.has(x));
}
