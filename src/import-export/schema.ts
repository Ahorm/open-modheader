// Runtime schema for the native export format (spec §9.13, §12.4).
import { z } from 'zod';
import {
  HEADER_NAME_MAX_LENGTH,
  HEADER_VALUE_MAX_LENGTH,
  HTTP_METHODS,
  IMPORT_MAX_PROFILES,
  IMPORT_MAX_RULES,
  RESOURCE_TYPES,
} from '@core/constants';

const noCrlf = (max: number) =>
  z
    .string()
    .max(max)
    .refine((s) => !/[\r\n]/.test(s), { message: 'CR/LF characters are not allowed' });

export const exportedModificationSchema = z
  .object({
    id: z.string().max(64).optional(),
    target: z.enum(['request', 'response']),
    operation: z.enum(['set', 'append', 'remove']),
    header: noCrlf(HEADER_NAME_MAX_LENGTH),
    value: noCrlf(HEADER_VALUE_MAX_LENGTH).optional(),
    sensitive: z.boolean().optional(),
    valueStorage: z.enum(['local', 'session']).optional(),
  })
  .strip();

export const exportedConditionSchema = z
  .object({
    urlMatchMode: z.enum([
      'current_origin',
      'domain_subdomains',
      'exact_prefix',
      'url_filter',
      'regex',
      'all_granted',
    ]),
    urlValue: noCrlf(2048).default(''),
    schemes: z.array(z.enum(['http', 'https'])).default(['https']),
    includeSubdomains: z.boolean().default(false),
    excludedRequestDomains: z.array(noCrlf(253)).max(100).default([]),
    initiatorDomains: z.array(noCrlf(253)).max(100).default([]),
    excludedInitiatorDomains: z.array(noCrlf(253)).max(100).default([]),
    requestMethods: z.array(z.enum(HTTP_METHODS)).default([...HTTP_METHODS]),
    resourceTypes: z.array(z.enum(RESOURCE_TYPES)).default([...RESOURCE_TYPES]),
    domainType: z.enum(['all', 'firstParty', 'thirdParty']).default('all'),
  })
  .strip();

export const exportedRuleSchema = z
  .object({
    id: z.string().max(64).optional(),
    name: noCrlf(200),
    description: noCrlf(1000).optional(),
    enabled: z.boolean().default(false),
    priority: z.number().int().min(1).max(100).default(1),
    scope: z.enum(['persistent', 'browser_session', 'current_tab']).default('persistent'),
    actionKind: z.enum(['modify_headers', 'block', 'redirect']).default('modify_headers'),
    redirectUrl: noCrlf(4096).optional(),
    condition: exportedConditionSchema,
    modifications: z.array(exportedModificationSchema).max(50).default([]),
  })
  .strip();

export const exportedProfileSchema = z
  .object({
    id: z.string().max(64).optional(),
    name: noCrlf(200),
    description: noCrlf(1000).optional(),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .default('#3f51c1'),
    enabled: z.boolean().default(false),
    priority: z.number().int().min(1).max(100).default(50),
    rules: z.array(exportedRuleSchema).default([]),
  })
  .strip();

export const exportFileSchema = z
  .object({
    format: z.literal('modheader'),
    formatVersion: z.literal(1),
    exportedAt: z.string().optional(),
    appVersion: z.string().max(50).optional(),
    containsSecrets: z.boolean().default(false),
    profiles: z.array(exportedProfileSchema).max(IMPORT_MAX_PROFILES),
  })
  .strip()
  .refine((file) => file.profiles.reduce((n, p) => n + p.rules.length, 0) <= IMPORT_MAX_RULES, {
    message: `Import may contain at most ${IMPORT_MAX_RULES} rules`,
  });

export type ExportFile = z.infer<typeof exportFileSchema>;
export type ExportedProfile = z.infer<typeof exportedProfileSchema>;
export type ExportedRule = z.infer<typeof exportedRuleSchema>;
