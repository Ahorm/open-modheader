// Deterministic DNR ID allocation per spec §11.9.
// Mapping: logical rule UUID -> array of DNR integer IDs, persisted in storage.local.
import { DNR_ID_START } from '@core/constants';

export interface DnrIdRegistry {
  /** Returns stable IDs for the rule, allocating new ones when `count` grows. */
  allocate(ruleId: string, count: number): number[];
  release(ruleId: string): void;
  snapshot(): Record<string, number[]>;
  allIds(): number[];
}

export function createDnrIdRegistry(initial?: Record<string, number[]>): DnrIdRegistry {
  const map = new Map<string, number[]>();
  const used = new Set<number>();

  if (initial) {
    for (const [ruleId, ids] of Object.entries(initial)) {
      const valid = ids.filter((id) => Number.isInteger(id) && id > 0 && !used.has(id));
      if (valid.length > 0) {
        map.set(ruleId, valid);
        valid.forEach((id) => used.add(id));
      }
    }
  }

  let cursor = DNR_ID_START;
  const nextId = (): number => {
    while (used.has(cursor)) cursor++;
    used.add(cursor);
    return cursor++;
  };

  return {
    allocate(ruleId, count) {
      const existing = map.get(ruleId) ?? [];
      if (existing.length >= count) {
        // Never reuse released IDs within the same transaction; trim extras.
        const kept = existing.slice(0, count);
        map.set(ruleId, kept);
        return kept;
      }
      const ids = [...existing];
      while (ids.length < count) ids.push(nextId());
      map.set(ruleId, ids);
      return ids;
    },
    release(ruleId) {
      map.delete(ruleId);
      // IDs intentionally stay in `used` — no reuse inside one transaction.
    },
    snapshot() {
      return Object.fromEntries([...map.entries()].map(([k, v]) => [k, [...v]]));
    },
    allIds() {
      return [...map.values()].flat();
    },
  };
}
