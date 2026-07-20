import { CHROME_WEBSTORE_HOSTS } from '@core/constants';

/** Whether ModHeader can operate on this page (spec §10.2). */
export function isSupportedPageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (CHROME_WEBSTORE_HOSTS.includes(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}
