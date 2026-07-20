// Factories for default entities.
import { HTTP_METHODS, PROFILE_COLORS, RESOURCE_TYPES, SCHEMA_VERSION } from '@core/constants';
import type {
  ExtensionSettings,
  ExtensionState,
  HeaderModification,
  HeaderRule,
  Profile,
  RuleCondition,
  RuleFolder,
  UserTemplate,
} from '@core/types';
import { nowIso, uuid } from '@core/uuid';
import { isSensitiveHeader } from './validator';

export function defaultSettings(): ExtensionSettings {
  return {
    theme: 'system',
    defaultScope: 'persistent',
    defaultUrlMatchMode: 'current_origin',
    confirmPersistentSecrets: true,
    autoReloadAfterSave: false,
    badgeMode: 'rules',
    locale: 'en',
    onboardingCompleted: false,
  };
}

export function createProfile(name: string, overrides: Partial<Profile> = {}): Profile {
  const ts = nowIso();
  return {
    id: uuid(),
    name,
    color: PROFILE_COLORS[0],
    enabled: true,
    priority: 50,
    sortOrder: 0,
    createdAt: ts,
    updatedAt: ts,
    ...overrides,
  };
}

export function defaultCondition(overrides: Partial<RuleCondition> = {}): RuleCondition {
  return {
    urlMatchMode: 'current_origin',
    urlValue: '',
    schemes: ['https'],
    includeSubdomains: false,
    excludedRequestDomains: [],
    initiatorDomains: [],
    excludedInitiatorDomains: [],
    requestMethods: [...HTTP_METHODS],
    resourceTypes: [...RESOURCE_TYPES],
    domainType: 'all',
    ...overrides,
  };
}

export function createModification(
  overrides: Partial<HeaderModification> = {},
): HeaderModification {
  const header = overrides.header ?? '';
  const sensitive = overrides.sensitive ?? isSensitiveHeader(header);
  return {
    id: uuid(),
    target: 'request',
    operation: 'set',
    header,
    value: '',
    valueStorage: sensitive ? 'session' : 'local',
    ...overrides,
    sensitive,
  };
}

export function createRule(profileId: string, overrides: Partial<HeaderRule> = {}): HeaderRule {
  const ts = nowIso();
  return {
    id: uuid(),
    profileId,
    name: 'New rule',
    enabled: false,
    priority: 1,
    scope: 'persistent',
    condition: defaultCondition(),
    actionKind: 'modify_headers',
    modifications: [],
    source: 'user',
    status: { state: 'disabled', messages: [] },
    createdAt: ts,
    updatedAt: ts,
    ...overrides,
  };
}

export function createUserTemplate(rule: HeaderRule, overrides: Partial<UserTemplate> = {}): UserTemplate {
  const ts = nowIso();
  return {
    id: uuid(),
    name: rule.name,
    description: rule.description,
    rule: structuredClone(rule),
    createdAt: ts,
    updatedAt: ts,
    ...overrides,
  };
}

export function instantiateUserTemplate(template: UserTemplate, profileId: string): HeaderRule {
  const ts = nowIso();
  return {
    ...structuredClone(template.rule),
    id: uuid(),
    profileId,
    name: template.name,
    description: template.description,
    enabled: false,
    tabBinding: undefined,
    modifications: template.rule.modifications.map((modification) => ({
      ...structuredClone(modification),
      id: uuid(),
    })),
    source: 'user',
    status: { state: 'disabled', messages: [] },
    createdAt: ts,
    updatedAt: ts,
  };
}

export function createFolder(name: string): RuleFolder {
  const ts = nowIso();
  return { id: uuid(), name, createdAt: ts, updatedAt: ts };
}

export function initialState(): ExtensionState {
  const ts = nowIso();
  const profile = createProfile('Default');
  return {
    schemaVersion: SCHEMA_VERSION,
    mode: 'enabled',
    settings: defaultSettings(),
    profiles: [profile],
    rules: [],
    userTemplates: [],
    folders: [],
    dnrIdRegistry: {},
    createdAt: ts,
    updatedAt: ts,
  };
}
