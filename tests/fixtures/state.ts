import type { ExtensionState, HeaderRule, Profile } from '@core/types';
import { createModification, createProfile, createRule, initialState } from '@rules/factories';
import { defaultCondition } from '@rules/factories';

export function makeState(overrides: Partial<ExtensionState> = {}): ExtensionState {
  return { ...initialState(), ...overrides };
}

export function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return createProfile('Test profile', overrides);
}

export function makeRule(profileId: string, overrides: Partial<HeaderRule> = {}): HeaderRule {
  return createRule(profileId, {
    name: 'Test rule',
    enabled: true,
    condition: defaultCondition({
      urlMatchMode: 'domain_subdomains',
      urlValue: 'example.com',
      schemes: ['https'],
    }),
    modifications: [
      createModification({ target: 'request', operation: 'set', header: 'X-Test', value: '1' }),
    ],
    ...overrides,
  });
}

export function stateWith(profile: Profile, rules: HeaderRule[]): ExtensionState {
  return makeState({ profiles: [profile], rules });
}
