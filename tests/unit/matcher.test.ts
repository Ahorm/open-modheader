import { describe, expect, it } from 'vitest';
import { conditionMatches, ruleBelongsToSite, ruleMatches, urlFilterMatches } from '@rules/matcher';
import { makeProfile, makeRule } from '../fixtures/state';

describe('urlFilterMatches', () => {
  it('matches domain-anchored filters on domain and subdomains', () => {
    expect(urlFilterMatches('||example.com/', 'https://example.com/page')).toBe(true);
    expect(urlFilterMatches('||example.com/', 'https://app.example.com/page')).toBe(true);
    expect(urlFilterMatches('||example.com/', 'http://example.com/')).toBe(true);
  });

  it('does not match the domain inside a query string (spec §9.7.1)', () => {
    expect(urlFilterMatches('||example.com/', 'https://evil.org/?next=https://example.com/')).toBe(
      false,
    );
    expect(urlFilterMatches('||example.com/', 'https://notexample.com/')).toBe(false);
  });

  it('matches start-anchored origin filters', () => {
    expect(urlFilterMatches('|https://app.example.com/', 'https://app.example.com/api')).toBe(true);
    expect(urlFilterMatches('|https://app.example.com/', 'https://other.example.com/')).toBe(false);
    expect(urlFilterMatches('|https://app.example.com/', 'http://app.example.com/')).toBe(false);
  });

  it('supports wildcards', () => {
    expect(urlFilterMatches('||example.com/api/*/users', 'https://example.com/api/v2/users')).toBe(
      true,
    );
    expect(urlFilterMatches('*/health', 'https://x.dev/api/health')).toBe(true);
  });
});

describe('conditionMatches / ruleMatches', () => {
  const profile = makeProfile();

  it('matches by url, method and resource type', () => {
    const rule = makeRule(profile.id);
    rule.condition.requestMethods = ['get'];
    rule.condition.resourceTypes = ['xmlhttprequest'];
    expect(
      ruleMatches(rule, {
        url: 'https://example.com/x',
        method: 'GET',
        resourceType: 'xmlhttprequest',
      }),
    ).toBe(true);
    expect(
      ruleMatches(rule, {
        url: 'https://example.com/x',
        method: 'POST',
        resourceType: 'xmlhttprequest',
      }),
    ).toBe(false);
    expect(
      ruleMatches(rule, { url: 'https://example.com/x', method: 'GET', resourceType: 'image' }),
    ).toBe(false);
  });

  it('honours tab binding', () => {
    const rule = makeRule(profile.id, {
      scope: 'current_tab',
      tabBinding: { tabId: 5, originAtCreation: 'https://example.com' },
    });
    expect(ruleMatches(rule, { url: 'https://example.com/', tabId: 5 })).toBe(true);
    expect(ruleMatches(rule, { url: 'https://example.com/', tabId: 6 })).toBe(false);
    expect(ruleMatches(rule, { url: 'https://example.com/' })).toBe(false);
  });

  it('applies excluded request domains', () => {
    const rule = makeRule(profile.id);
    rule.condition.excludedRequestDomains = ['internal.example.com'];
    expect(ruleMatches(rule, { url: 'https://internal.example.com/x' })).toBe(false);
    expect(ruleMatches(rule, { url: 'https://public.example.com/x' })).toBe(true);
  });

  it('matches regex filters safely', () => {
    const rule = makeRule(profile.id);
    rule.condition.urlMatchMode = 'regex';
    rule.condition.urlValue = '^https://.*\\.example\\.com/api/';
    expect(ruleMatches(rule, { url: 'https://app.example.com/api/users' })).toBe(true);
    expect(ruleMatches(rule, { url: 'https://app.example.com/other' })).toBe(false);
  });

  it('rejects non-http urls', () => {
    expect(conditionMatches({}, { url: 'chrome://settings' })).toBe(false);
    expect(conditionMatches({}, { url: 'not a url' })).toBe(false);
  });

  it('handles first/third-party domainType', () => {
    const rule = makeRule(profile.id);
    rule.condition.domainType = 'thirdParty';
    expect(
      ruleMatches(rule, { url: 'https://example.com/x', initiatorUrl: 'https://example.com/page' }),
    ).toBe(false);
    expect(
      ruleMatches(rule, { url: 'https://example.com/x', initiatorUrl: 'https://other.org/page' }),
    ).toBe(true);
  });
});

describe('ruleBelongsToSite', () => {
  const profile = makeProfile();

  it('associates a rule by hostname even outside an exact path', () => {
    const rule = makeRule(profile.id);
    rule.condition.urlMatchMode = 'exact_prefix';
    rule.condition.urlValue = 'https://app.example.com/api/';
    expect(ruleBelongsToSite(rule, 'https://app.example.com/dashboard')).toBe(true);
    expect(ruleBelongsToSite(rule, 'https://other.example.com/api/')).toBe(false);
  });

  it('ignores stale tab bindings and request-only constraints for popup display', () => {
    const rule = makeRule(profile.id, {
      scope: 'current_tab',
      tabBinding: { tabId: 5, originAtCreation: 'https://example.com' },
    });
    rule.condition.initiatorDomains = ['other.example.com'];
    expect(ruleBelongsToSite(rule, 'https://example.com/')).toBe(true);
  });

  it('handles legacy domain values containing a scheme or trailing slash', () => {
    const rule = makeRule(profile.id);
    rule.condition.urlMatchMode = 'domain_subdomains';
    rule.condition.urlValue = 'https://pdfhighlighter.io/';
    expect(ruleBelongsToSite(rule, 'https://app.pdfhighlighter.io/')).toBe(true);
  });
});
