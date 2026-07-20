import { describe, expect, it } from 'vitest';
import { createRepository } from '@storage/repository';
import { memoryStore, STATE_KEY, BACKUP_KEY } from '@storage/local-store';
import { makeState } from '../fixtures/state';

describe('repository', () => {
  it('initializes state on first load', async () => {
    const local = memoryStore();
    const repo = createRepository(local, memoryStore());
    const state = await repo.loadState();
    expect(state.profiles).toHaveLength(1);
    expect(await local.get(STATE_KEY)).toBeDefined();
  });

  it('mutateState persists changes atomically', async () => {
    const repo = createRepository(memoryStore(), memoryStore());
    await repo.loadState();
    const next = await repo.mutateState((s) => ({ ...s, mode: 'paused' }));
    expect(next.mode).toBe('paused');
    expect((await repo.loadState()).mode).toBe('paused');
  });

  it('serializes concurrent mutations', async () => {
    const repo = createRepository(memoryStore(), memoryStore());
    await repo.loadState();
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        repo.mutateState((s) => ({
          ...s,
          profiles: [...s.profiles, { ...s.profiles[0]!, id: `p${i}`, name: `P${i}` }],
        })),
      ),
    );
    const state = await repo.loadState();
    expect(state.profiles).toHaveLength(11);
  });

  it('backs up corrupted state before replacing', async () => {
    const local = memoryStore();
    await local.set(STATE_KEY, { schemaVersion: 999, junk: true });
    const repo = createRepository(local, memoryStore());
    const state = await repo.loadState();
    expect(state.schemaVersion).toBe(makeState().schemaVersion);
    expect(await local.get(BACKUP_KEY)).toBeDefined();
  });

  it('stores and clears session secrets', async () => {
    const repo = createRepository(memoryStore(), memoryStore());
    await repo.saveSecrets({ values: { 'r:m': 'secret' } });
    expect((await repo.loadSecrets()).values['r:m']).toBe('secret');
    await repo.resetAll();
    expect((await repo.loadSecrets()).values).toEqual({});
  });
});
