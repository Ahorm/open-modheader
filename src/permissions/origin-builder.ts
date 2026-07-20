// Builds minimal origin match patterns for a rule (spec §9.9).
import type { RuleCondition, Scheme } from '@core/types';

export function originsForCondition(condition: RuleCondition): string[] {
  const schemes: Scheme[] = condition.schemes.length > 0 ? condition.schemes : ['https'];
  switch (condition.urlMatchMode) {
    case 'current_origin':
    case 'exact_prefix': {
      const url = tryParse(condition.urlValue);
      if (!url) return [];
      return [`${url.protocol}//${url.hostname}${portSuffix(url)}/*`];
    }
    case 'domain_subdomains': {
      const domain = condition.urlValue.trim().toLowerCase().replace(/^\.+/, '');
      if (!domain) return [];
      return schemes.map((s) => `${s}://*.${domain}/*`);
    }
    case 'url_filter':
    case 'regex':
    case 'all_granted':
      // Applies wherever the user has already granted host access;
      // no additional origin is required up front.
      return [];
    default:
      return [];
  }
}

/** Origin pattern for "add rule for this site" from a concrete page URL. */
export function originForPageUrl(pageUrl: string, includeSubdomains: boolean): string[] {
  const url = tryParse(pageUrl);
  if (!url) return [];
  if (!includeSubdomains) return [`${url.protocol}//${url.hostname}${portSuffix(url)}/*`];
  const base = registrableDomain(url.hostname);
  return [`${url.protocol}//*.${base}/*`];
}

/** Naive registrable-domain guess (no PSL in MVP): last two labels. */
export function registrableDomain(hostname: string): string {
  const parts = hostname.split('.').filter(Boolean);
  if (parts.length <= 2) return hostname;
  return parts.slice(-2).join('.');
}

/**
 * Pure match-pattern coverage check: does the granted set cover `required`?
 * Supports `<scheme>://<host>/*` patterns with `*.` host wildcard and `*` scheme-wide hosts.
 */
export function isOriginCovered(granted: string[], required: string): boolean {
  const req = parsePattern(required);
  if (!req) return false;
  return granted.some((g) => {
    const pat = parsePattern(g);
    if (!pat) return false;
    if (pat.scheme !== '*' && pat.scheme !== req.scheme) return false;
    return hostCovered(pat.host, req.host);
  });
}

export function areOriginsCovered(granted: string[], required: string[]): boolean {
  return required.every((r) => isOriginCovered(granted, r));
}

function hostCovered(grantedHost: string, requiredHost: string): boolean {
  if (grantedHost === '*') return true;
  if (grantedHost.startsWith('*.')) {
    const base = grantedHost.slice(2);
    if (requiredHost.startsWith('*.')) return requiredHost.slice(2) === base || requiredHost.slice(2).endsWith(`.${base}`);
    return requiredHost === base || requiredHost.endsWith(`.${base}`);
  }
  return grantedHost === requiredHost;
}

function parsePattern(pattern: string): { scheme: string; host: string } | null {
  const m = /^(\*|https?):\/\/([^/]+)\/.*$/.exec(pattern.trim());
  if (!m) return null;
  return { scheme: m[1] as string, host: (m[2] as string).toLowerCase() };
}

function tryParse(value: string): URL | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url;
  } catch {
    return null;
  }
}

function portSuffix(url: URL): string {
  return url.port ? `:${url.port}` : '';
}
