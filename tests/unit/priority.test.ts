import { describe, expect, it } from 'vitest';
import { clampPriority, effectivePriority, nextRulePriority, tieBreak } from '@rules/priority';
import { makeProfile, makeRule } from '../fixtures/state';

describe('priority policy (spec §9.11)', () => {
  it('uses only the rule priority', () => {
    const profile = makeProfile({ priority: 50 });
    const rule = makeRule(profile.id, { priority: 42 });
    expect(effectivePriority(profile, rule)).toBe(42);
  });

  it('clamps out-of-range priorities', () => {
    expect(clampPriority(0)).toBe(1);
    expect(clampPriority(101)).toBe(100);
    expect(clampPriority(NaN)).toBe(1);
    expect(clampPriority(55.6)).toBe(56);
  });

  it('assigns the lowest free rule priority', () => {
    const profile = makeProfile();
    const rules = [1, 2, 4].map((p) => makeRule(profile.id, { priority: p }));
    expect(nextRulePriority(rules)).toBe(3);
    expect(nextRulePriority([])).toBe(1);
  });

  it('tie-breaks deterministically by id', () => {
    const profile = makeProfile();
    const a = makeRule(profile.id);
    const b = makeRule(profile.id);
    expect(tieBreak(a, b)).toBe(-tieBreak(b, a));
    expect(tieBreak(a, a)).toBe(0);
  });
});
