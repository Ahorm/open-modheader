import { describe, expect, it } from 'vitest';
import {
  hasBlockingErrors,
  isSensitiveHeader,
  isValidDomain,
  validateHeaderName,
  validateHeaderValue,
  validateModification,
  validateRule,
} from '@rules/validator';
import { createModification } from '@rules/factories';
import { makeProfile, makeRule } from '../fixtures/state';

describe('validateHeaderName', () => {
  it('accepts valid token names', () => {
    expect(validateHeaderName('X-Environment')).toHaveLength(0);
    expect(validateHeaderName('Cache-Control')).toHaveLength(0);
    expect(validateHeaderName("x-custom_header.v2~`|'")).toHaveLength(0);
  });

  it('rejects empty names', () => {
    expect(validateHeaderName('')[0]?.code).toBe('HEADER_NAME_REQUIRED');
    expect(validateHeaderName('   ')[0]?.code).toBe('HEADER_NAME_REQUIRED');
  });

  it('rejects CR/LF injection', () => {
    expect(validateHeaderName('X-Test\r\nEvil: 1').some((i) => i.code === 'HEADER_NAME_CRLF')).toBe(
      true,
    );
    expect(validateHeaderName('X-Test\n').some((i) => i.code === 'HEADER_NAME_CRLF')).toBe(true);
  });

  it('rejects spaces and non-token characters', () => {
    expect(validateHeaderName('X Test').some((i) => i.code === 'HEADER_NAME_SPACE')).toBe(true);
    expect(validateHeaderName('X:Test').some((i) => i.code === 'HEADER_NAME_INVALID')).toBe(true);
    expect(validateHeaderName('заголовок').some((i) => i.code === 'HEADER_NAME_INVALID')).toBe(
      true,
    );
  });

  it('rejects names longer than 256 chars', () => {
    expect(validateHeaderName('a'.repeat(257)).some((i) => i.code === 'HEADER_NAME_TOO_LONG')).toBe(
      true,
    );
  });
});

describe('validateHeaderValue', () => {
  it('requires value for set/append but not remove', () => {
    expect(validateHeaderValue(undefined, 'set')[0]?.code).toBe('HEADER_VALUE_REQUIRED');
    expect(validateHeaderValue(undefined, 'append')[0]?.code).toBe('HEADER_VALUE_REQUIRED');
    expect(validateHeaderValue(undefined, 'remove')).toHaveLength(0);
  });

  it('rejects CR/LF in values', () => {
    expect(validateHeaderValue('a\rb', 'set').some((i) => i.code === 'HEADER_VALUE_CRLF')).toBe(
      true,
    );
    expect(validateHeaderValue('a\nb', 'set').some((i) => i.code === 'HEADER_VALUE_CRLF')).toBe(
      true,
    );
  });

  it('rejects values longer than 8192 chars', () => {
    expect(
      validateHeaderValue('a'.repeat(8193), 'set').some((i) => i.code === 'HEADER_VALUE_TOO_LONG'),
    ).toBe(true);
  });
});

describe('sensitive header detection', () => {
  it('detects the spec list case-insensitively', () => {
    for (const h of [
      'Authorization',
      'COOKIE',
      'x-api-key',
      'Set-Cookie',
      'Proxy-Authorization',
      'api-key',
      'X-Auth-Token',
      'x-access-token',
    ]) {
      expect(isSensitiveHeader(h)).toBe(true);
    }
    expect(isSensitiveHeader('X-Environment')).toBe(false);
  });
});

describe('append allowlist', () => {
  it('allows append for allowlisted request headers', () => {
    const mod = createModification({
      operation: 'append',
      target: 'request',
      header: 'Accept-Language',
      value: 'de',
    });
    expect(validateModification(mod).some((i) => i.code === 'APPEND_UNSUPPORTED')).toBe(false);
  });

  it('blocks append for non-allowlisted request headers', () => {
    const mod = createModification({
      operation: 'append',
      target: 'request',
      header: 'X-Custom',
      value: 'x',
    });
    expect(validateModification(mod).some((i) => i.code === 'APPEND_UNSUPPORTED')).toBe(true);
  });

  it('does not restrict append on response headers', () => {
    const mod = createModification({
      operation: 'append',
      target: 'response',
      header: 'X-Custom',
      value: 'x',
    });
    expect(validateModification(mod).some((i) => i.code === 'APPEND_UNSUPPORTED')).toBe(false);
  });
});

describe('validateRule', () => {
  const profile = makeProfile();

  it('accepts a valid rule', () => {
    const rule = makeRule(profile.id);
    expect(hasBlockingErrors(validateRule(rule))).toBe(false);
  });

  it('requires at least one modification', () => {
    const rule = makeRule(profile.id, { modifications: [] });
    expect(validateRule(rule).some((i) => i.code === 'RULE_NO_MODIFICATIONS')).toBe(true);
  });

  it('allows block rules without header modifications', () => {
    const rule = makeRule(profile.id, { actionKind: 'block', modifications: [] });
    expect(hasBlockingErrors(validateRule(rule))).toBe(false);
  });

  it('validates redirect destinations', () => {
    const valid = makeRule(profile.id, {
      actionKind: 'redirect',
      redirectUrl: 'https://target.example.com/',
      modifications: [],
    });
    expect(hasBlockingErrors(validateRule(valid))).toBe(false);

    const invalid = { ...valid, redirectUrl: 'javascript:alert(1)' };
    expect(validateRule(invalid).some((i) => i.code === 'REDIRECT_URL_INVALID')).toBe(true);
  });

  it('validates priority range', () => {
    expect(
      validateRule(makeRule(profile.id, { priority: 0 })).some(
        (i) => i.code === 'RULE_PRIORITY_RANGE',
      ),
    ).toBe(true);
    expect(
      validateRule(makeRule(profile.id, { priority: 101 })).some(
        (i) => i.code === 'RULE_PRIORITY_RANGE',
      ),
    ).toBe(true);
  });

  it('validates url per mode', () => {
    const bad = makeRule(profile.id);
    bad.condition.urlMatchMode = 'current_origin';
    bad.condition.urlValue = 'not-a-url';
    expect(validateRule(bad).some((i) => i.code === 'URL_INVALID')).toBe(true);

    const badDomain = makeRule(profile.id);
    badDomain.condition.urlMatchMode = 'domain_subdomains';
    badDomain.condition.urlValue = 'http://example.com';
    expect(validateRule(badDomain).some((i) => i.code === 'DOMAIN_INVALID')).toBe(true);
  });

  it('requires tab binding for current-tab rules', () => {
    const rule = makeRule(profile.id, { scope: 'current_tab' });
    expect(validateRule(rule).some((i) => i.code === 'TAB_BINDING_REQUIRED')).toBe(true);
  });

  it('warns on broad scope', () => {
    const rule = makeRule(profile.id);
    rule.condition.urlMatchMode = 'all_granted';
    rule.condition.urlValue = '';
    const issues = validateRule(rule);
    expect(issues.some((i) => i.code === 'BROAD_SCOPE' && i.severity === 'warning')).toBe(true);
    expect(hasBlockingErrors(issues)).toBe(false);
  });
});

describe('isValidDomain', () => {
  it('accepts normal domains and localhost', () => {
    expect(isValidDomain('example.com')).toBe(true);
    expect(isValidDomain('sub.example.co.uk')).toBe(true);
    expect(isValidDomain('localhost')).toBe(true);
    expect(isValidDomain('xn--d1acufc.xn--p1ai')).toBe(true);
  });
  it('rejects invalid domains', () => {
    expect(isValidDomain('')).toBe(false);
    expect(isValidDomain('http://example.com')).toBe(false);
    expect(isValidDomain('exa mple.com')).toBe(false);
    expect(isValidDomain('nodots')).toBe(false);
  });
});
