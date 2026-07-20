import type { HeaderRule } from '@core/types';

export interface RuleResource {
  key: string;
  label: string;
}

export function getRuleResource(
  rule: HeaderRule,
  allGrantedLabel = 'All granted sites',
): RuleResource {
  const { urlMatchMode } = rule.condition;
  const value = rule.condition.urlValue.trim();

  if (urlMatchMode === 'all_granted') {
    return { key: 'all-granted', label: allGrantedLabel };
  }

  const hostname = hostnameFromValue(value);
  if (hostname) return { key: `host:${hostname}`, label: hostname };

  const label = value || urlMatchMode;
  return { key: `condition:${urlMatchMode}:${label.toLowerCase()}`, label };
}

function hostnameFromValue(value: string): string | null {
  try {
    return new URL(value).hostname.toLowerCase() || null;
  } catch {
    // Domain rules and declarative URL filters are not necessarily valid URLs.
  }

  const domainFilter = value.match(/^\|\|([^/^|*]+)(?:\/|\||$)/)?.[1];
  const candidate = (domainFilter ?? value).replace(/^\.+/, '').replace(/\/$/, '').toLowerCase();
  return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(candidate)
    ? candidate
    : null;
}
