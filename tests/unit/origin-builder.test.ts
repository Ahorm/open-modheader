import { describe, expect, it } from 'vitest';
import {
  areOriginsCovered,
  isOriginCovered,
  originForPageUrl,
  originsForCondition,
  registrableDomain,
} from '@permissions/origin-builder';
import { defaultCondition } from '@rules/factories';

describe('originsForCondition (spec §9.9)', () => {
  it('builds a minimal origin for current_origin', () => {
    const c = defaultCondition({ urlMatchMode: 'current_origin', urlValue: 'https://app.example.com' });
    expect(originsForCondition(c)).toEqual(['https://app.example.com/*']);
  });

  it('keeps ports', () => {
    const c = defaultCondition({ urlMatchMode: 'current_origin', urlValue: 'http://localhost:3000' });
    expect(originsForCondition(c)).toEqual(['http://localhost:3000/*']);
  });

  it('builds wildcard origins per scheme for domain_subdomains', () => {
    const c = defaultCondition({
      urlMatchMode: 'domain_subdomains',
      urlValue: 'example.com',
      schemes: ['https', 'http'],
    });
    expect(originsForCondition(c)).toEqual(['https://*.example.com/*', 'http://*.example.com/*']);
  });

  it('requests http origin only when http scheme selected', () => {
    const c = defaultCondition({ urlMatchMode: 'domain_subdomains', urlValue: 'example.com', schemes: ['https'] });
    expect(originsForCondition(c)).toEqual(['https://*.example.com/*']);
  });

  it('requires no upfront origins for filter/regex/all-granted modes', () => {
    for (const mode of ['url_filter', 'regex', 'all_granted'] as const) {
      expect(originsForCondition(defaultCondition({ urlMatchMode: mode, urlValue: 'x' }))).toEqual([]);
    }
  });
});

describe('origin coverage', () => {
  it('matches exact patterns', () => {
    expect(isOriginCovered(['https://app.example.com/*'], 'https://app.example.com/*')).toBe(true);
  });
  it('wildcard host covers subdomains and apex', () => {
    expect(isOriginCovered(['https://*.example.com/*'], 'https://app.example.com/*')).toBe(true);
    expect(isOriginCovered(['https://*.example.com/*'], 'https://example.com/*')).toBe(true);
    expect(isOriginCovered(['https://*.example.com/*'], 'https://evil.com/*')).toBe(false);
  });
  it('broad grants cover everything for the scheme', () => {
    expect(isOriginCovered(['https://*/*'], 'https://any.site/*')).toBe(true);
    expect(isOriginCovered(['https://*/*'], 'http://any.site/*')).toBe(false);
  });
  it('scheme must match', () => {
    expect(isOriginCovered(['http://*.example.com/*'], 'https://app.example.com/*')).toBe(false);
  });
  it('areOriginsCovered requires all', () => {
    expect(
      areOriginsCovered(['https://*.example.com/*'], ['https://a.example.com/*', 'https://b.example.com/*']),
    ).toBe(true);
    expect(areOriginsCovered(['https://*.example.com/*'], ['https://a.example.com/*', 'https://x.org/*'])).toBe(false);
  });
});

describe('page url helpers', () => {
  it('builds origin pattern for a page', () => {
    expect(originForPageUrl('https://app.example.com/path?q=1', false)).toEqual(['https://app.example.com/*']);
    expect(originForPageUrl('https://app.example.com/path', true)).toEqual(['https://*.example.com/*']);
  });
  it('registrableDomain naive fallback', () => {
    expect(registrableDomain('a.b.example.com')).toBe('example.com');
    expect(registrableDomain('example.com')).toBe('example.com');
    expect(registrableDomain('localhost')).toBe('localhost');
  });
});
