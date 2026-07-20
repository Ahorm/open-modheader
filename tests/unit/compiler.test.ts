import { describe, expect, it } from 'vitest';
import { buildDnrCondition, compile, secretKey } from '@rules/compiler';
import { createDnrIdRegistry } from '@rules/dnr-id-registry';
import { createModification } from '@rules/factories';
import { makeProfile, makeRule, stateWith } from '../fixtures/state';

const GRANTED = ['https://*.example.com/*', 'https://app.example.com/*'];

function compileState(
  state: ReturnType<typeof stateWith>,
  extra: Partial<Parameters<typeof compile>[0]> = {},
) {
  return compile({
    state,
    secrets: { values: {} },
    grantedOrigins: GRANTED,
    registry: createDnrIdRegistry(state.dnrIdRegistry),
    ...extra,
  });
}

describe('compile', () => {
  it('produces a dynamic rule for a persistent enabled rule', () => {
    const profile = makeProfile({ priority: 50 });
    const rule = makeRule(profile.id, { priority: 42 });
    const result = compileState(stateWith(profile, [rule]));

    expect(result.dynamicRules).toHaveLength(1);
    expect(result.sessionRules).toHaveLength(0);
    const dnr = result.dynamicRules[0]!;
    expect(dnr.priority).toBe(42);
    expect(dnr.id).toBeGreaterThanOrEqual(10_000);
    expect(dnr.action.type).toBe('modifyHeaders');
    expect(dnr.action.type === 'modifyHeaders' ? dnr.action.requestHeaders : undefined).toEqual([
      { header: 'x-test', operation: 'set', value: '1' },
    ]);
    expect(dnr.condition.urlFilter).toBe('||example.com/');
    expect(result.statuses[rule.id]?.state).toBe('ready');
  });

  it('compiles a block action without header modifications', () => {
    const profile = makeProfile();
    const rule = makeRule(profile.id, { actionKind: 'block', modifications: [] });
    const result = compileState(stateWith(profile, [rule]));

    expect(result.dynamicRules[0]?.action).toEqual({ type: 'block' });
    expect(result.statuses[rule.id]?.state).toBe('ready');
  });

  it('compiles a redirect action with its destination URL', () => {
    const profile = makeProfile();
    const rule = makeRule(profile.id, {
      actionKind: 'redirect',
      redirectUrl: 'https://target.example.com/path',
      modifications: [],
    });
    const result = compileState(stateWith(profile, [rule]));

    expect(result.dynamicRules[0]?.action).toEqual({
      type: 'redirect',
      redirect: { url: 'https://target.example.com/path' },
    });
    expect(result.statuses[rule.id]?.state).toBe('ready');
  });

  it('splits persistent and session scopes', () => {
    const profile = makeProfile();
    const persistent = makeRule(profile.id);
    const session = makeRule(profile.id, { scope: 'browser_session' });
    const result = compileState(stateWith(profile, [persistent, session]));
    expect(result.dynamicRules).toHaveLength(1);
    expect(result.sessionRules).toHaveLength(1);
  });

  it('adds tabIds for current-tab rules', () => {
    const profile = makeProfile();
    const rule = makeRule(profile.id, {
      scope: 'current_tab',
      tabBinding: { tabId: 7, originAtCreation: 'https://example.com' },
    });
    const result = compileState(stateWith(profile, [rule]), { existingTabIds: new Set([7]) });
    expect(result.sessionRules[0]?.condition.tabIds).toEqual([7]);
  });

  it('skips current-tab rules whose tab is closed', () => {
    const profile = makeProfile();
    const rule = makeRule(profile.id, {
      scope: 'current_tab',
      tabBinding: { tabId: 7, originAtCreation: 'https://example.com' },
    });
    const result = compileState(stateWith(profile, [rule]), { existingTabIds: new Set([9]) });
    expect(result.sessionRules).toHaveLength(0);
    expect(result.statuses[rule.id]?.state).toBe('disabled');
  });

  it('marks rules without permission as permission_required', () => {
    const profile = makeProfile();
    const rule = makeRule(profile.id, {
      condition: makeRule(profile.id).condition,
    });
    rule.condition.urlValue = 'other.org';
    const result = compileState(stateWith(profile, [rule]));
    expect(result.dynamicRules).toHaveLength(0);
    expect(result.statuses[rule.id]?.state).toBe('permission_required');
  });

  it('resolves session secrets and fails cleanly when missing', () => {
    const profile = makeProfile();
    const mod = createModification({
      target: 'request',
      operation: 'set',
      header: 'Authorization',
      value: undefined,
      sensitive: true,
      valueStorage: 'session',
    });
    const rule = makeRule(profile.id, { modifications: [mod] });

    const missing = compileState(stateWith(profile, [rule]));
    expect(missing.statuses[rule.id]?.state).toBe('compile_error');
    expect(missing.dynamicRules).toHaveLength(0);

    const withSecret = compile({
      state: stateWith(profile, [rule]),
      secrets: { values: { [secretKey(rule.id, mod.id)]: 'Bearer token123' } },
      grantedOrigins: GRANTED,
      registry: createDnrIdRegistry(),
    });
    expect(withSecret.statuses[rule.id]?.state).toBe('ready');
    const action = withSecret.dynamicRules[0]?.action;
    expect(action?.type === 'modifyHeaders' ? action.requestHeaders?.[0]?.value : undefined).toBe(
      'Bearer token123',
    );
  });

  it('produces nothing when paused but keeps logical rules', () => {
    const profile = makeProfile();
    const rule = makeRule(profile.id);
    const state = { ...stateWith(profile, [rule]), mode: 'paused' as const };
    const result = compileState(state);
    expect(result.dynamicRules).toHaveLength(0);
    expect(result.sessionRules).toHaveLength(0);
    expect(result.statuses[rule.id]?.state).toBe('disabled');
  });

  it('ignores the legacy profile enabled flag', () => {
    const profile = makeProfile({ enabled: false });
    const rule = makeRule(profile.id);
    const result = compileState(stateWith(profile, [rule]));
    expect(result.statuses[rule.id]?.state).toBe('ready');
  });

  it('rejects unsupported regex via the support callback', () => {
    const profile = makeProfile();
    const rule = makeRule(profile.id);
    rule.condition.urlMatchMode = 'regex';
    rule.condition.urlValue = '(unsupported';
    const result = compileState(stateWith(profile, [rule]), {
      regexSupport: () => ({ supported: false, reason: 'syntaxError' }),
    });
    expect(result.statuses[rule.id]?.state).toBe('invalid');
    expect(result.dynamicRules).toHaveLength(0);
  });

  it('reports priority ties as warnings', () => {
    const profile = makeProfile();
    const a = makeRule(profile.id, { priority: 5 });
    const b = makeRule(profile.id, { priority: 5 });
    const result = compileState(stateWith(profile, [a, b]));
    expect(result.warnings.some((w) => w.code === 'PRIORITY_TIE')).toBe(true);
  });

  it('flags invalid rules without dropping others', () => {
    const profile = makeProfile();
    const bad = makeRule(profile.id, {
      modifications: [createModification({ header: 'X Bad name', operation: 'set', value: '1' })],
    });
    const good = makeRule(profile.id);
    const result = compileState(stateWith(profile, [bad, good]));
    expect(result.statuses[bad.id]?.state).toBe('invalid');
    expect(result.statuses[good.id]?.state).toBe('ready');
    expect(result.dynamicRules).toHaveLength(1);
  });
});

describe('buildDnrCondition (url anchoring, spec §9.7.1)', () => {
  const profile = makeProfile();

  it('anchors domain filters so query strings never match', () => {
    const rule = makeRule(profile.id);
    expect(buildDnrCondition(rule).urlFilter).toBe('||example.com/');
  });

  it('anchors origin filters with scheme', () => {
    const rule = makeRule(profile.id);
    rule.condition.urlMatchMode = 'current_origin';
    rule.condition.urlValue = 'https://app.example.com';
    expect(buildDnrCondition(rule).urlFilter).toBe('|https://app.example.com/');
  });

  it('keeps ports for origin filters', () => {
    const rule = makeRule(profile.id);
    rule.condition.urlMatchMode = 'current_origin';
    rule.condition.urlValue = 'http://localhost:3000';
    expect(buildDnrCondition(rule).urlFilter).toBe('|http://localhost:3000/');
  });

  it('builds exact prefix filters', () => {
    const rule = makeRule(profile.id);
    rule.condition.urlMatchMode = 'exact_prefix';
    rule.condition.urlValue = 'https://app.example.com/api/v2';
    expect(buildDnrCondition(rule).urlFilter).toBe('|https://app.example.com/api/v2');
  });

  it('lowercases methods and passes resource types when not all selected', () => {
    const rule = makeRule(profile.id);
    rule.condition.requestMethods = ['get', 'post'];
    rule.condition.resourceTypes = ['main_frame', 'xmlhttprequest'];
    const condition = buildDnrCondition(rule);
    expect(condition.requestMethods).toEqual(['get', 'post']);
    expect(condition.resourceTypes).toEqual(['main_frame', 'xmlhttprequest']);
  });

  it('omits method/type lists when everything is selected', () => {
    const rule = makeRule(profile.id);
    const condition = buildDnrCondition(rule);
    expect(condition.requestMethods).toBeUndefined();
    expect(condition.resourceTypes).toEqual(rule.condition.resourceTypes);
  });
});
