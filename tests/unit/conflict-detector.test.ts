import { describe, expect, it } from 'vitest';
import { detectConflicts, scopesMayOverlap } from '@rules/conflict-detector';
import { createModification } from '@rules/factories';
import { makeProfile, makeRule } from '../fixtures/state';

const profile = makeProfile();

function setRule(header: string, value: string, priority = 1) {
  return {
    rule: makeRule(profile.id, {
      modifications: [createModification({ operation: 'set', header, value })],
      priority,
    }),
    priority: 50000 + priority,
  };
}

describe('detectConflicts (spec §9.11)', () => {
  it('detects Set/Set with different values', () => {
    const conflicts = detectConflicts([setRule('X-Env', 'staging', 1), setRule('X-Env', 'production', 2)]);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.header).toBe('x-env');
    expect(conflicts[0]?.message).toContain('wins');
  });

  it('is case-insensitive on header names', () => {
    const conflicts = detectConflicts([setRule('x-env', 'a'), setRule('X-ENV', 'b', 2)]);
    expect(conflicts).toHaveLength(1);
  });

  it('ignores Set/Set with identical values', () => {
    expect(detectConflicts([setRule('X-Env', 'same', 1), setRule('X-Env', 'same', 2)])).toHaveLength(0);
  });

  it('detects Remove vs Append on the same header', () => {
    const remove = {
      rule: makeRule(profile.id, {
        modifications: [createModification({ operation: 'remove', header: 'Cookie', value: undefined })],
      }),
      priority: 50001,
    };
    const append = {
      rule: makeRule(profile.id, {
        modifications: [createModification({ operation: 'append', header: 'Cookie', value: 'test=1' })],
      }),
      priority: 50002,
    };
    expect(detectConflicts([remove, append])).toHaveLength(1);
  });

  it('reports ambiguity on equal priorities', () => {
    const conflicts = detectConflicts([setRule('X-Env', 'a', 1), setRule('X-Env', 'b', 1)]);
    expect(conflicts[0]?.message).toContain('ambiguous');
  });

  it('ignores different headers and different targets', () => {
    const req = setRule('X-Env', 'a');
    const res = {
      rule: makeRule(profile.id, {
        modifications: [createModification({ target: 'response', operation: 'set', header: 'X-Env', value: 'b' })],
      }),
      priority: 50002,
    };
    expect(detectConflicts([req, res])).toHaveLength(0);
  });

  it('ignores rules on non-overlapping domains', () => {
    const a = setRule('X-Env', 'a');
    const b = setRule('X-Env', 'b', 2);
    b.rule.condition.urlValue = 'other.org';
    expect(detectConflicts([a, b])).toHaveLength(0);
  });
});

describe('scopesMayOverlap', () => {
  it('detects subdomain overlap', () => {
    const a = makeRule(profile.id);
    const b = makeRule(profile.id);
    b.condition.urlMatchMode = 'current_origin';
    b.condition.urlValue = 'https://app.example.com';
    expect(scopesMayOverlap(a, b)).toBe(true);
  });

  it('respects disjoint methods', () => {
    const a = makeRule(profile.id);
    const b = makeRule(profile.id);
    a.condition.requestMethods = ['get'];
    b.condition.requestMethods = ['post'];
    expect(scopesMayOverlap(a, b)).toBe(false);
  });

  it('different bound tabs never overlap', () => {
    const a = makeRule(profile.id, {
      scope: 'current_tab',
      tabBinding: { tabId: 1, originAtCreation: 'https://example.com' },
    });
    const b = makeRule(profile.id, {
      scope: 'current_tab',
      tabBinding: { tabId: 2, originAtCreation: 'https://example.com' },
    });
    expect(scopesMayOverlap(a, b)).toBe(false);
  });
});
