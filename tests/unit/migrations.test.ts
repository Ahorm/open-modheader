import { describe, expect, it } from 'vitest';
import { runMigrations } from '@storage/migrations';
import { SCHEMA_VERSION } from '@core/constants';
import { makeState } from '../fixtures/state';

describe('storage migrations (spec §19)', () => {
  it('creates initial state when storage is empty', () => {
    const outcome = runMigrations(undefined);
    expect(outcome.state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(outcome.state.profiles).toHaveLength(1);
    expect(outcome.backupNeeded).toBe(false);
  });

  it('passes through a current-version state unchanged', () => {
    const state = makeState();
    const outcome = runMigrations(state);
    expect(outcome.state).toEqual(state);
    expect(outcome.migrated).toBe(false);
  });

  it('migrates v1 state without losing existing rules', () => {
    const current = makeState();
    const v1State: Record<string, unknown> = { ...current };
    delete v1State.userTemplates;
    delete v1State.folders;
    const outcome = runMigrations({ ...v1State, schemaVersion: 1 });
    expect(outcome.state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(outcome.state.rules).toEqual(current.rules);
    expect(outcome.state.userTemplates).toEqual([]);
    expect(outcome.state.folders).toEqual([]);
    expect(outcome.migrated).toBe(true);
    expect(outcome.backupNeeded).toBe(false);
  });

  it('migrates v2 state by adding an empty folder list', () => {
    const current = makeState();
    const v2State: Record<string, unknown> = { ...current };
    delete v2State.folders;
    const outcome = runMigrations({ ...v2State, schemaVersion: 2 });
    expect(outcome.state.schemaVersion).toBe(3);
    expect(outcome.state.rules).toEqual(current.rules);
    expect(outcome.state.folders).toEqual([]);
    expect(outcome.migrated).toBe(true);
    expect(outcome.backupNeeded).toBe(false);
  });

  it('is idempotent', () => {
    const first = runMigrations(makeState());
    const second = runMigrations(first.state);
    expect(second.state).toEqual(first.state);
  });

  it('backs up and resets on unknown newer schema', () => {
    const future = { ...makeState(), schemaVersion: SCHEMA_VERSION + 5 };
    const outcome = runMigrations(future);
    expect(outcome.backupNeeded).toBe(true);
    expect(outcome.state.schemaVersion).toBe(SCHEMA_VERSION);
  });

  it('backs up and resets on corrupted data', () => {
    const outcome = runMigrations({ garbage: true });
    expect(outcome.backupNeeded).toBe(true);
    expect(outcome.state.schemaVersion).toBe(SCHEMA_VERSION);
  });
});
