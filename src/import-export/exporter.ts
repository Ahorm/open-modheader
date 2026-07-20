// Export service (spec §9.13, §12.6): sensitive values excluded by default.
import { APP_VERSION, EXPORT_FORMAT, EXPORT_FORMAT_VERSION } from '@core/constants';
import type { ExtensionState, HeaderRule, Profile } from '@core/types';
import type { ExportFile } from './schema';

export interface ExportOptions {
  profileIds: 'all' | string[];
  includeDisabled: boolean;
  includeSensitiveValues: boolean;
  pretty: boolean;
  now?: () => string;
}

export function buildExport(state: ExtensionState, options: ExportOptions): ExportFile {
  const selected: Profile[] =
    options.profileIds === 'all'
      ? state.profiles
      : state.profiles.filter((p) => (options.profileIds as string[]).includes(p.id));

  let containsSecrets = false;

  const profiles = selected.map((profile) => {
    const rules = state.rules
      .filter((r) => r.profileId === profile.id)
      .filter((r) => options.includeDisabled || r.enabled)
      .map((rule) => exportRule(rule, options, () => (containsSecrets = true)));
    return {
      id: profile.id,
      name: profile.name,
      description: profile.description,
      color: profile.color,
      enabled: profile.enabled,
      priority: profile.priority,
      rules,
    };
  });

  return {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    exportedAt: (options.now ?? (() => new Date().toISOString()))(),
    appVersion: APP_VERSION,
    containsSecrets,
    profiles,
  };
}

export function serializeExport(file: ExportFile, pretty: boolean): string {
  return JSON.stringify(file, null, pretty ? 2 : undefined);
}

export const EXPORT_FILE_NAME = 'modheader-export.json';

function exportRule(
  rule: HeaderRule,
  options: ExportOptions,
  markSecret: () => void,
): ExportFile['profiles'][number]['rules'][number] {
  return {
    id: rule.id,
    name: rule.name,
    description: rule.description,
    enabled: rule.enabled,
    priority: rule.priority,
    scope: rule.scope,
    actionKind: rule.actionKind ?? 'modify_headers',
    redirectUrl: rule.redirectUrl,
    condition: {
      ...rule.condition,
    } as ExportFile['profiles'][number]['rules'][number]['condition'],
    modifications: rule.modifications.map((mod) => {
      const includeValue =
        mod.operation !== 'remove' && (!mod.sensitive || options.includeSensitiveValues);
      if (mod.sensitive && options.includeSensitiveValues && mod.value) markSecret();
      return {
        id: mod.id,
        target: mod.target,
        operation: mod.operation,
        header: mod.header,
        // Session-stored values never exist in the exported model at all.
        value: includeValue && mod.valueStorage === 'local' ? (mod.value ?? '') : undefined,
        sensitive: mod.sensitive,
        valueStorage: mod.valueStorage,
      };
    }),
  };
}
