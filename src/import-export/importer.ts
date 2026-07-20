// Import service (spec §9.13, §12.4): JSON parse only, schema validation,
// sanitization, new internal IDs, prototype-pollution protection.
import { IMPORT_MAX_FILE_SIZE } from '@core/constants';
import { AppError, ErrorCodes } from '@core/errors';
import type { ExtensionState, HeaderRule, Profile } from '@core/types';
import { nowIso, uuid } from '@core/uuid';
import { createModification, createRule, defaultCondition } from '@rules/factories';
import { isSensitiveHeader, validateRule } from '@rules/validator';
import { originsForCondition } from '@permissions/origin-builder';
import { exportFileSchema, type ExportFile } from './schema';

export interface ImportPreview {
  file: ExportFile;
  profileCount: number;
  ruleCount: number;
  containsSecrets: boolean;
  warnings: string[];
  requiredOrigins: string[];
}

export interface ImportCommitOptions {
  mode: 'merge' | 'replace';
  importDisabled: boolean;
  includeSecrets: boolean;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** JSON.parse with prototype-pollution guard; никогда не использует eval. */
export function safeJsonParse(input: string): unknown {
  if (input.length > IMPORT_MAX_FILE_SIZE) {
    throw new AppError(ErrorCodes.ERR_IMPORT_TOO_LARGE, 'Import file is larger than 2 MB.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    throw new AppError(ErrorCodes.ERR_IMPORT_INVALID, 'The file is not valid JSON.');
  }
  assertNoForbiddenKeys(parsed);
  return parsed;
}

function assertNoForbiddenKeys(value: unknown): void {
  if (Array.isArray(value)) {
    value.forEach(assertNoForbiddenKeys);
    return;
  }
  if (typeof value === 'object' && value !== null) {
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(key)) {
        throw new AppError(
          ErrorCodes.ERR_IMPORT_INVALID,
          'The file contains forbidden object keys.',
        );
      }
      assertNoForbiddenKeys((value as Record<string, unknown>)[key]);
    }
  }
}

export function previewImport(json: string): ImportPreview {
  const raw = safeJsonParse(json);
  const parsed = exportFileSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new AppError(
      ErrorCodes.ERR_IMPORT_INVALID,
      `The file does not match the ModHeader format${first ? `: ${first.path.join('.')} — ${first.message}` : '.'}`,
    );
  }
  const file = parsed.data;
  const warnings: string[] = [];
  let containsSecrets = false;
  const requiredOrigins = new Set<string>();

  for (const profile of file.profiles) {
    for (const rule of profile.rules) {
      for (const mod of rule.modifications) {
        if ((mod.sensitive ?? isSensitiveHeader(mod.header)) && mod.value) {
          containsSecrets = true;
        }
      }
      const materialized = materializeRule('preview', rule, {
        includeSecrets: true,
        importDisabled: false,
      });
      for (const origin of originsForCondition(materialized.condition)) requiredOrigins.add(origin);
      const issues = validateRule({ ...materialized, tabBinding: undefined, scope: 'persistent' });
      for (const issue of issues) {
        if (issue.severity === 'error') {
          warnings.push(`Rule "${rule.name}": ${issue.message}`);
        }
      }
    }
  }
  if (file.containsSecrets || containsSecrets) {
    warnings.push(
      'The file contains sensitive header values. They are skipped unless you explicitly include them.',
    );
  }

  return {
    file,
    profileCount: file.profiles.length,
    ruleCount: file.profiles.reduce((n, p) => n + p.rules.length, 0),
    containsSecrets: containsSecrets || file.containsSecrets,
    warnings,
    requiredOrigins: [...requiredOrigins],
  };
}

export function applyImport(
  state: ExtensionState,
  file: ExportFile,
  options: ImportCommitOptions,
): ExtensionState {
  const ts = nowIso();
  const newProfiles: Profile[] = [];
  const newRules: HeaderRule[] = [];
  const hasWarningsDisable = options.importDisabled;

  let sortOrder = options.mode === 'replace' ? 0 : state.profiles.length;
  for (const exported of file.profiles) {
    // Never trust imported IDs (spec §12.4): generate new internal IDs.
    const profile: Profile = {
      id: uuid(),
      name: plainText(exported.name),
      description: exported.description ? plainText(exported.description) : undefined,
      color: exported.color,
      enabled: hasWarningsDisable ? false : exported.enabled,
      priority: exported.priority,
      sortOrder: sortOrder++,
      createdAt: ts,
      updatedAt: ts,
    };
    newProfiles.push(profile);
    for (const rule of exported.rules) {
      newRules.push(materializeRule(profile.id, rule, options));
    }
  }

  const base =
    options.mode === 'replace'
      ? { ...state, profiles: newProfiles, rules: newRules }
      : {
          ...state,
          profiles: [...state.profiles, ...newProfiles],
          rules: [...state.rules, ...newRules],
        };
  return { ...base, updatedAt: ts };
}

function materializeRule(
  profileId: string,
  exported: ExportFile['profiles'][number]['rules'][number],
  options: { includeSecrets: boolean; importDisabled: boolean },
): HeaderRule {
  // Imported current-tab rules cannot be re-bound; downgrade to session scope.
  const scope = exported.scope === 'current_tab' ? 'browser_session' : exported.scope;
  return createRule(profileId, {
    name: plainText(exported.name),
    description: exported.description ? plainText(exported.description) : undefined,
    enabled: options.importDisabled ? false : exported.enabled,
    priority: exported.priority,
    scope,
    actionKind: exported.actionKind,
    redirectUrl: exported.redirectUrl,
    source: 'import',
    condition: defaultCondition(exported.condition),
    modifications: exported.modifications.map((mod) => {
      const sensitive = mod.sensitive ?? isSensitiveHeader(mod.header);
      const dropValue = sensitive && !options.includeSecrets;
      return createModification({
        target: mod.target,
        operation: mod.operation,
        header: plainText(mod.header),
        value: mod.operation === 'remove' ? undefined : dropValue ? '' : (mod.value ?? ''),
        sensitive,
        valueStorage: mod.valueStorage ?? (sensitive ? 'session' : 'local'),
      });
    }),
  });
}

/** HTML is rendered as plain text; strip control chars defensively (spec §9.13). */
function plainText(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
}
