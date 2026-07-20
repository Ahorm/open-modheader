import { describe, expect, it } from 'vitest';
import { getRuleResource } from '../../src/options/rule-resource';
import { createRule } from '../../src/rules/factories';

function ruleFor(mode: ReturnType<typeof createRule>['condition']['urlMatchMode'], value: string) {
  const rule = createRule('profile-id');
  rule.condition.urlMatchMode = mode;
  rule.condition.urlValue = value;
  return rule;
}

describe('rule resource navigation', () => {
  it('groups URL targets by hostname', () => {
    expect(getRuleResource(ruleFor('current_origin', 'https://app.example.com/path'))).toEqual({
      key: 'host:app.example.com',
      label: 'app.example.com',
    });
    expect(getRuleResource(ruleFor('exact_prefix', 'https://app.example.com/api'))).toEqual({
      key: 'host:app.example.com',
      label: 'app.example.com',
    });
  });

  it('recognizes domain rules and declarative domain filters', () => {
    expect(getRuleResource(ruleFor('domain_subdomains', 'example.com')).label).toBe('example.com');
    expect(getRuleResource(ruleFor('url_filter', '||cdn.example.com/'))).toEqual({
      key: 'host:cdn.example.com',
      label: 'cdn.example.com',
    });
  });

  it('uses the localized label for global rules', () => {
    expect(getRuleResource(ruleFor('all_granted', ''), 'Все сайты')).toEqual({
      key: 'all-granted',
      label: 'Все сайты',
    });
  });
});
