// Pure local matcher for UX preview, badge counting and the Test tab (spec §9.10).
// Mirrors a practical subset of DNR urlFilter semantics; never contacts a server.
import type { DnrRuleCondition, HeaderRule } from '@core/types';
import { buildDnrCondition } from './compiler';

export interface MatchRequest {
  url: string;
  method?: string;
  resourceType?: string;
  initiatorUrl?: string;
  tabId?: number;
}

export function ruleMatches(rule: HeaderRule, request: MatchRequest): boolean {
  let condition: DnrRuleCondition;
  try {
    condition = buildDnrCondition(rule);
  } catch {
    return false;
  }
  return conditionMatches(condition, request);
}

/**
 * Popup association is intentionally broader than request matching. A rule belongs to a site
 * when its URL scope targets the same hostname, even if its path, initiator, resource type or
 * current-tab binding prevents it from firing for the page's main-frame request.
 */
export function ruleBelongsToSite(rule: HeaderRule, pageUrl: string): boolean {
  let page: URL;
  try {
    page = new URL(pageUrl);
  } catch {
    return false;
  }
  if (page.protocol !== 'http:' && page.protocol !== 'https:') return false;

  const condition = rule.condition;
  switch (condition.urlMatchMode) {
    case 'all_granted':
      return true;
    case 'current_origin':
    case 'exact_prefix': {
      const targetHost = hostnameFromRuleValue(condition.urlValue);
      if (!targetHost) return false;
      return condition.includeSubdomains
        ? domainMatches(page.hostname.toLowerCase(), targetHost)
        : page.hostname.toLowerCase() === targetHost;
    }
    case 'domain_subdomains': {
      const targetHost = hostnameFromRuleValue(condition.urlValue);
      return targetHost ? domainMatches(page.hostname.toLowerCase(), targetHost) : false;
    }
    case 'url_filter': {
      if (urlFilterMatches(condition.urlValue, pageUrl)) return true;
      const targetHost = hostnameFromRuleValue(condition.urlValue);
      return targetHost ? domainMatches(page.hostname.toLowerCase(), targetHost) : false;
    }
    case 'regex': {
      try {
        if (new RegExp(condition.urlValue).test(pageUrl)) return true;
      } catch {
        // Invalid rules should still be associated when their hostname is recognizable below.
      }
      return condition.urlValue
        .replaceAll('\\', '')
        .toLowerCase()
        .includes(page.hostname.toLowerCase());
    }
    default:
      return false;
  }
}

export function conditionMatches(condition: DnrRuleCondition, request: MatchRequest): boolean {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;

  if (
    condition.tabIds &&
    request.tabId !== undefined &&
    !condition.tabIds.includes(request.tabId)
  ) {
    return false;
  }
  if (condition.tabIds && request.tabId === undefined) return false;

  if (condition.requestMethods && request.method) {
    if (!condition.requestMethods.includes(request.method.toLowerCase())) return false;
  }
  if (condition.resourceTypes && request.resourceType) {
    if (!condition.resourceTypes.includes(request.resourceType)) return false;
  }

  const hostname = url.hostname.toLowerCase();
  if (condition.excludedRequestDomains?.some((d) => domainMatches(hostname, d))) return false;

  if (condition.initiatorDomains || condition.excludedInitiatorDomains) {
    const initiatorHost = safeHostname(request.initiatorUrl);
    if (condition.initiatorDomains) {
      if (
        !initiatorHost ||
        !condition.initiatorDomains.some((d) => domainMatches(initiatorHost, d))
      )
        return false;
    }
    if (
      condition.excludedInitiatorDomains &&
      initiatorHost &&
      condition.excludedInitiatorDomains.some((d) => domainMatches(initiatorHost, d))
    ) {
      return false;
    }
  }

  if (condition.domainType) {
    const initiatorHost = safeHostname(request.initiatorUrl);
    if (initiatorHost) {
      const firstParty = sameSite(hostname, initiatorHost);
      if (condition.domainType === 'firstParty' && !firstParty) return false;
      if (condition.domainType === 'thirdParty' && firstParty) return false;
    }
  }

  if (condition.regexFilter) {
    try {
      return new RegExp(condition.regexFilter).test(request.url);
    } catch {
      return false;
    }
  }
  if (condition.urlFilter) {
    return urlFilterMatches(condition.urlFilter, request.url);
  }
  return true;
}

/**
 * Subset of DNR urlFilter semantics: `||` domain anchor, `|` start/end anchors,
 * `*` wildcard, `^` separator placeholder. Case-insensitive by default.
 */
export function urlFilterMatches(filter: string, rawUrl: string): boolean {
  const url = rawUrl.toLowerCase();
  let f = filter.toLowerCase();

  let startAnchor = false;
  let domainAnchor = false;
  let endAnchor = false;

  if (f.startsWith('||')) {
    domainAnchor = true;
    f = f.slice(2);
  } else if (f.startsWith('|')) {
    startAnchor = true;
    f = f.slice(1);
  }
  if (f.endsWith('|')) {
    endAnchor = true;
    f = f.slice(0, -1);
  }

  const pattern = f
    .split('*')
    .map((part) => part.split('^').map(escapeRegex).join('(?:[^0-9a-z%_.-]|$)'))
    .join('.*');

  let source = pattern;
  if (domainAnchor) {
    // Matches at a domain boundary: scheme://(sub.)*<rest>
    source = `^[a-z][a-z0-9+.-]*://(?:[^/?#]*\\.)?${source}`;
  } else if (startAnchor) {
    source = `^${source}`;
  }
  if (endAnchor) {
    source = `${source}$`;
  }
  try {
    return new RegExp(source).test(url);
  } catch {
    return false;
  }
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function domainMatches(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function hostnameFromRuleValue(value: string): string | null {
  const trimmed = value.trim().replace(/^\|\|?/, '');
  try {
    const candidate = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
    const hostname = new URL(candidate).hostname.toLowerCase().replace(/^\*\./, '');
    return hostname || null;
  } catch {
    const loose = trimmed
      .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
      .split(/[/?#]/, 1)[0]
      ?.replace(/^\*\./, '')
      .replace(/:\d+$/, '')
      .toLowerCase();
    return loose && /^[a-z0-9.-]+$/i.test(loose) ? loose : null;
  }
}

function safeHostname(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function sameSite(hostA: string, hostB: string): boolean {
  const base = (h: string) => h.split('.').slice(-2).join('.');
  return base(hostA) === base(hostB);
}
