// Storage repository: the single source of truth is chrome.storage.local (spec §11.6–§11.7).
import { AppError, ErrorCodes } from '@core/errors';
import type { ExtensionState, SessionSecretStore } from '@core/types';
import { nowIso } from '@core/uuid';
import { BACKUP_KEY, SECRETS_KEY, STATE_KEY, type KeyValueStore } from './local-store';
import { runMigrations } from './migrations';

export interface Repository {
  loadState(): Promise<ExtensionState>;
  saveState(state: ExtensionState): Promise<ExtensionState>;
  mutateState(fn: (state: ExtensionState) => ExtensionState): Promise<ExtensionState>;
  loadSecrets(): Promise<SessionSecretStore>;
  saveSecrets(secrets: SessionSecretStore): Promise<void>;
  resetAll(): Promise<ExtensionState>;
}

export function createRepository(local: KeyValueStore, session: KeyValueStore): Repository {
  // Serialize writes so concurrent messages cannot interleave read-modify-write.
  let writeChain: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = writeChain.then(fn, fn);
    writeChain = next.catch(() => undefined);
    return next;
  };

  async function loadStateInternal(): Promise<ExtensionState> {
    let raw: unknown;
    try {
      raw = await local.get(STATE_KEY);
    } catch (e) {
      throw new AppError(ErrorCodes.ERR_STORAGE_READ, 'Failed to read extension state.', e);
    }
    const outcome = runMigrations(raw);
    if (outcome.backupNeeded && raw !== undefined) {
      await local.set(BACKUP_KEY, { savedAt: nowIso(), data: raw });
    }
    if (outcome.migrated || raw === undefined) {
      await persist(outcome.state);
    }
    return outcome.state;
  }

  async function persist(state: ExtensionState): Promise<void> {
    try {
      await local.set(STATE_KEY, state);
    } catch (e) {
      throw new AppError(ErrorCodes.ERR_STORAGE_WRITE, 'Failed to write extension state.', e);
    }
  }

  return {
    loadState: () => enqueue(loadStateInternal),
    saveState: (state) =>
      enqueue(async () => {
        const next = { ...state, updatedAt: nowIso() };
        await persist(next);
        return next;
      }),
    mutateState: (fn) =>
      enqueue(async () => {
        const current = await loadStateInternal();
        const next = { ...fn(current), updatedAt: nowIso() };
        await persist(next);
        return next;
      }),
    async loadSecrets() {
      const secrets = await session.get<SessionSecretStore>(SECRETS_KEY);
      return secrets ?? { values: {} };
    },
    async saveSecrets(secrets) {
      await session.set(SECRETS_KEY, secrets);
    },
    resetAll: () =>
      enqueue(async () => {
        await local.clear();
        await session.clear();
        return loadStateInternal();
      }),
  };
}
