// Permission service (spec §9.9): check and request optional host permissions.
// Requests must happen only after an explicit user gesture (enforced by callers in UI).

export interface PermissionService {
  getGrantedOrigins(): Promise<string[]>;
  contains(origins: string[]): Promise<boolean>;
  request(origins: string[]): Promise<boolean>;
  removeAll(): Promise<void>;
}

export function createPermissionService(): PermissionService {
  return {
    async getGrantedOrigins() {
      const all = await chrome.permissions.getAll();
      return all.origins ?? [];
    },
    async contains(origins) {
      if (origins.length === 0) return true;
      return chrome.permissions.contains({ origins });
    },
    async request(origins) {
      if (origins.length === 0) return true;
      return chrome.permissions.request({ origins });
    },
    async removeAll() {
      const all = await chrome.permissions.getAll();
      const origins = all.origins ?? [];
      if (origins.length > 0) {
        await chrome.permissions.remove({ origins });
      }
    },
  };
}
