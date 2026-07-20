// Thin async wrapper over chrome.storage areas, injectable for tests.

export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  clear(): Promise<void>;
}

export function chromeAreaStore(area: chrome.storage.StorageArea): KeyValueStore {
  return {
    async get<T>(key: string): Promise<T | undefined> {
      const result = await area.get(key);
      return result[key] as T | undefined;
    },
    async set(key: string, value: unknown): Promise<void> {
      await area.set({ [key]: value });
    },
    async remove(key: string): Promise<void> {
      await area.remove(key);
    },
    async clear(): Promise<void> {
      await area.clear();
    },
  };
}

export function memoryStore(): KeyValueStore {
  const map = new Map<string, unknown>();
  return {
    async get<T>(key: string): Promise<T | undefined> {
      return map.get(key) as T | undefined;
    },
    async set(key, value) {
      // structuredClone imitates chrome.storage JSON semantics.
      map.set(key, JSON.parse(JSON.stringify(value)));
    },
    async remove(key) {
      map.delete(key);
    },
    async clear() {
      map.clear();
    },
  };
}

export const STATE_KEY = 'modheader:state';
export const BACKUP_KEY = 'modheader:migration-backup';
export const SECRETS_KEY = 'modheader:session-secrets';
export const TAB_BINDINGS_KEY = 'modheader:tab-bindings';
