// Sequential, idempotent storage migrations (spec §19).
import { SCHEMA_VERSION } from '@core/constants';
import { initialState } from '@rules/factories';
import type { ExtensionState } from '@core/types';

export interface Migration {
  from: number;
  to: number;
  migrate(input: unknown): unknown;
}

export const MIGRATIONS: Migration[] = [
  {
    from: 1,
    to: 2,
    migrate(input) {
      return { ...(input as object), schemaVersion: 2, userTemplates: [] };
    },
  },
  {
    from: 2,
    to: 3,
    migrate(input) {
      return { ...(input as object), schemaVersion: 3, folders: [] };
    },
  },
];

export interface MigrationOutcome {
  state: ExtensionState;
  migrated: boolean;
  backupNeeded: boolean;
}

export function runMigrations(raw: unknown): MigrationOutcome {
  if (raw === undefined || raw === null) {
    return { state: initialState(), migrated: false, backupNeeded: false };
  }
  const version = readVersion(raw);
  if (version === null || version > SCHEMA_VERSION) {
    // Unknown/newer schema: keep a backup and start clean rather than corrupt data.
    return { state: initialState(), migrated: true, backupNeeded: true };
  }
  let current: unknown = raw;
  let migrated = false;
  for (const migration of MIGRATIONS) {
    if (readVersion(current) === migration.from) {
      current = migration.migrate(current);
      migrated = true;
    }
  }
  if (readVersion(current) !== SCHEMA_VERSION) {
    return { state: initialState(), migrated: true, backupNeeded: true };
  }
  return { state: current as ExtensionState, migrated, backupNeeded: false };
}

function readVersion(value: unknown): number | null {
  if (
    typeof value === 'object' &&
    value !== null &&
    'schemaVersion' in value &&
    typeof (value as { schemaVersion: unknown }).schemaVersion === 'number'
  ) {
    return (value as { schemaVersion: number }).schemaVersion;
  }
  return null;
}
