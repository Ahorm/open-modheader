// Built-in presets per spec §9.12. Each preset creates a normal editable rule.
import type { HeaderRule } from '@core/types';
import { createModification, createRule, defaultCondition } from './factories';

export interface Preset {
  id: string;
  nameKey: string;
  descriptionKey: string;
  warningKey?: string;
  build(profileId: string): HeaderRule;
}

export const PRESETS: Preset[] = [
  {
    id: 'disable-cache',
    nameKey: 'preset.disableCache.name',
    descriptionKey: 'preset.disableCache.description',
    build: (profileId) =>
      createRule(profileId, {
        name: 'Disable cache',
        source: 'preset',
        modifications: [
          createModification({ target: 'request', operation: 'set', header: 'Cache-Control', value: 'no-cache' }),
          createModification({ target: 'request', operation: 'set', header: 'Pragma', value: 'no-cache' }),
        ],
      }),
  },
  {
    id: 'set-language',
    nameKey: 'preset.setLanguage.name',
    descriptionKey: 'preset.setLanguage.description',
    build: (profileId) =>
      createRule(profileId, {
        name: 'Set language',
        source: 'preset',
        modifications: [
          createModification({ target: 'request', operation: 'set', header: 'Accept-Language', value: 'en-US,en;q=0.9' }),
        ],
      }),
  },
  {
    id: 'feature-flag',
    nameKey: 'preset.featureFlag.name',
    descriptionKey: 'preset.featureFlag.description',
    build: (profileId) =>
      createRule(profileId, {
        name: 'Feature flag',
        source: 'preset',
        modifications: [
          createModification({ target: 'request', operation: 'set', header: 'X-Feature-Flag', value: 'enabled' }),
        ],
      }),
  },
  {
    id: 'test-authorization',
    nameKey: 'preset.testAuthorization.name',
    descriptionKey: 'preset.testAuthorization.description',
    build: (profileId) =>
      createRule(profileId, {
        name: 'Test authorization',
        source: 'preset',
        scope: 'browser_session', // session-only by default (spec §9.12)
        modifications: [
          createModification({ target: 'request', operation: 'set', header: 'Authorization', value: '' }),
        ],
      }),
  },
  {
    id: 'remove-cookies',
    nameKey: 'preset.removeCookies.name',
    descriptionKey: 'preset.removeCookies.description',
    build: (profileId) =>
      createRule(profileId, {
        name: 'Remove cookies',
        source: 'preset',
        modifications: [
          createModification({ target: 'request', operation: 'remove', header: 'Cookie', value: undefined }),
        ],
      }),
  },
  {
    id: 'local-cors-test',
    nameKey: 'preset.localCors.name',
    descriptionKey: 'preset.localCors.description',
    warningKey: 'preset.localCors.warning',
    build: (profileId) =>
      createRule(profileId, {
        name: 'Local CORS test',
        source: 'preset',
        condition: defaultCondition({
          urlMatchMode: 'current_origin',
          urlValue: 'http://localhost:3000',
          schemes: ['http', 'https'],
        }),
        modifications: [
          createModification({ target: 'response', operation: 'set', header: 'Access-Control-Allow-Origin', value: '*' }),
          createModification({ target: 'response', operation: 'set', header: 'Access-Control-Allow-Headers', value: '*' }),
        ],
      }),
  },
];
