// Rule and header validation per spec §9.5–§9.7, §12.5.
import {
  APPEND_REQUEST_ALLOWLIST,
  HEADER_NAME_MAX_LENGTH,
  HEADER_NAME_PATTERN,
  HEADER_VALUE_MAX_LENGTH,
  HTTP_METHODS,
  PRIORITY_MAX,
  PRIORITY_MIN,
  REGEX_MAX_LENGTH,
  RESOURCE_TYPES,
  SENSITIVE_HEADERS,
} from '@core/constants';
import type { HeaderModification, HeaderRule, StatusMessage } from '@core/types';

export interface ValidationIssue extends StatusMessage {
  field?: string;
}

const HAS_CRLF = /[\r\n]/;

export function normalizeHeaderName(name: string): string {
  return name.trim().toLowerCase();
}

export function isSensitiveHeader(name: string): boolean {
  return SENSITIVE_HEADERS.has(normalizeHeaderName(name));
}

export function validateHeaderName(raw: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const name = raw.trim();
  if (name.length === 0) {
    issues.push(issue('HEADER_NAME_REQUIRED', 'error', 'Header name is required.', 'header'));
    return issues;
  }
  if (HAS_CRLF.test(raw)) {
    issues.push(
      issue(
        'HEADER_NAME_CRLF',
        'error',
        'Header name must not contain CR or LF characters.',
        'header',
      ),
    );
  }
  if (/\s/.test(name)) {
    issues.push(
      issue('HEADER_NAME_SPACE', 'error', 'Header name must not contain spaces.', 'header'),
    );
  }
  if (name.length > HEADER_NAME_MAX_LENGTH) {
    issues.push(
      issue(
        'HEADER_NAME_TOO_LONG',
        'error',
        `Header name must be at most ${HEADER_NAME_MAX_LENGTH} characters.`,
        'header',
      ),
    );
  }
  if (issues.length === 0 && !HEADER_NAME_PATTERN.test(name)) {
    issues.push(
      issue(
        'HEADER_NAME_INVALID',
        'error',
        'Header name may contain only HTTP token characters.',
        'header',
      ),
    );
  }
  return issues;
}

export function validateHeaderValue(
  value: string | undefined,
  operation: string,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (operation === 'remove') return issues;
  if (value === undefined) {
    issues.push(
      issue(
        'HEADER_VALUE_REQUIRED',
        'error',
        'Header value is required for set and append.',
        'value',
      ),
    );
    return issues;
  }
  if (HAS_CRLF.test(value)) {
    issues.push(
      issue(
        'HEADER_VALUE_CRLF',
        'error',
        'Header value must not contain CR or LF characters.',
        'value',
      ),
    );
  }
  if (value.length > HEADER_VALUE_MAX_LENGTH) {
    issues.push(
      issue(
        'HEADER_VALUE_TOO_LONG',
        'error',
        `Header value must be at most ${HEADER_VALUE_MAX_LENGTH} characters.`,
        'value',
      ),
    );
  }
  return issues;
}

export function validateModification(mod: HeaderModification): ValidationIssue[] {
  // Session-stored values live in chrome.storage.session, not in the logical model,
  // so an absent local value is legitimate for them (spec §11.8).
  const skipValueRequired = mod.valueStorage === 'session' && mod.value === undefined;
  const issues: ValidationIssue[] = [
    ...validateHeaderName(mod.header),
    ...(skipValueRequired ? [] : validateHeaderValue(mod.value, mod.operation)),
  ];
  if (!['set', 'append', 'remove'].includes(mod.operation)) {
    issues.push(issue('OPERATION_INVALID', 'error', 'Unknown header operation.', 'operation'));
  }
  if (!['request', 'response'].includes(mod.target)) {
    issues.push(issue('TARGET_INVALID', 'error', 'Unknown header target.', 'target'));
  }
  if (
    mod.operation === 'append' &&
    mod.target === 'request' &&
    !APPEND_REQUEST_ALLOWLIST.has(normalizeHeaderName(mod.header))
  ) {
    issues.push(
      issue(
        'APPEND_UNSUPPORTED',
        'error',
        'Chrome only supports Append for a limited set of request headers. Use Set or choose a supported header.',
        'operation',
      ),
    );
  }
  return issues;
}

export function validateRule(rule: HeaderRule): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const actionKind = rule.actionKind ?? 'modify_headers';

  if (!rule.name.trim()) {
    issues.push(issue('RULE_NAME_REQUIRED', 'error', 'Rule name is required.', 'name'));
  }
  if (actionKind === 'modify_headers' && rule.modifications.length === 0) {
    issues.push(
      issue(
        'RULE_NO_MODIFICATIONS',
        'error',
        'Add at least one header modification.',
        'modifications',
      ),
    );
  }
  if (actionKind === 'modify_headers') {
    for (const mod of rule.modifications) {
      issues.push(...validateModification(mod));
    }
  }
  if (actionKind === 'redirect' && !isValidHttpUrl(rule.redirectUrl ?? '')) {
    issues.push(
      issue('REDIRECT_URL_INVALID', 'error', 'Enter a valid http(s) redirect URL.', 'redirectUrl'),
    );
  }
  if (
    !Number.isInteger(rule.priority) ||
    rule.priority < PRIORITY_MIN ||
    rule.priority > PRIORITY_MAX
  ) {
    issues.push(
      issue(
        'RULE_PRIORITY_RANGE',
        'error',
        `Priority must be an integer between ${PRIORITY_MIN} and ${PRIORITY_MAX}.`,
        'priority',
      ),
    );
  }

  const c = rule.condition;
  switch (c.urlMatchMode) {
    case 'current_origin':
    case 'exact_prefix': {
      if (!isValidHttpUrl(c.urlValue)) {
        issues.push(issue('URL_INVALID', 'error', 'Enter a valid http(s) URL.', 'urlValue'));
      }
      break;
    }
    case 'domain_subdomains': {
      if (!isValidDomain(c.urlValue)) {
        issues.push(
          issue('DOMAIN_INVALID', 'error', 'Enter a valid domain, e.g. example.com.', 'urlValue'),
        );
      }
      break;
    }
    case 'url_filter': {
      if (!c.urlValue.trim()) {
        issues.push(issue('URL_FILTER_REQUIRED', 'error', 'URL filter is required.', 'urlValue'));
      } else if (HAS_CRLF.test(c.urlValue)) {
        issues.push(
          issue('URL_FILTER_CRLF', 'error', 'URL filter must not contain CR or LF.', 'urlValue'),
        );
      }
      break;
    }
    case 'regex': {
      if (!c.urlValue.trim()) {
        issues.push(
          issue('REGEX_REQUIRED', 'error', 'Regular expression is required.', 'urlValue'),
        );
      } else if (c.urlValue.length > REGEX_MAX_LENGTH) {
        issues.push(
          issue(
            'REGEX_TOO_LONG',
            'error',
            `Regular expression must be at most ${REGEX_MAX_LENGTH} characters.`,
            'urlValue',
          ),
        );
      }
      break;
    }
    case 'all_granted':
      break;
    default:
      issues.push(issue('URL_MODE_INVALID', 'error', 'Unknown URL match mode.', 'urlMatchMode'));
  }

  if (c.schemes.length === 0) {
    issues.push(issue('SCHEMES_REQUIRED', 'error', 'Select at least one scheme.', 'schemes'));
  }
  if (c.requestMethods.length === 0) {
    issues.push(
      issue('METHODS_REQUIRED', 'error', 'Select at least one HTTP method.', 'requestMethods'),
    );
  }
  for (const m of c.requestMethods) {
    if (!(HTTP_METHODS as readonly string[]).includes(m)) {
      issues.push(
        issue('METHOD_INVALID', 'error', `Unsupported HTTP method: ${m}`, 'requestMethods'),
      );
    }
  }
  if (c.resourceTypes.length === 0) {
    issues.push(
      issue(
        'RESOURCE_TYPES_REQUIRED',
        'error',
        'Select at least one resource type.',
        'resourceTypes',
      ),
    );
  }
  for (const rt of c.resourceTypes) {
    if (!(RESOURCE_TYPES as readonly string[]).includes(rt)) {
      issues.push(
        issue(
          'RESOURCE_TYPE_INVALID',
          'error',
          `Unsupported resource type: ${rt}`,
          'resourceTypes',
        ),
      );
    }
  }
  for (const list of [c.excludedRequestDomains, c.initiatorDomains, c.excludedInitiatorDomains]) {
    for (const d of list) {
      if (!isValidDomain(d)) {
        issues.push(issue('DOMAIN_LIST_INVALID', 'error', `Invalid domain: ${d}`, 'domains'));
      }
    }
  }
  if (rule.scope === 'current_tab' && !rule.tabBinding) {
    issues.push(
      issue('TAB_BINDING_REQUIRED', 'error', 'Current-tab rule requires a bound tab.', 'scope'),
    );
  }

  // Broad scope warning (spec §12.7).
  if (
    c.urlMatchMode === 'all_granted' ||
    (c.urlMatchMode === 'url_filter' && c.urlValue.trim() === '*')
  ) {
    issues.push(
      issue(
        'BROAD_SCOPE',
        'warning',
        'This rule applies to every site you granted access to. Narrow the scope if possible.',
      ),
    );
  }

  return issues;
}

export function hasBlockingErrors(issues: ValidationIssue[]): boolean {
  return issues.some((i) => i.severity === 'error');
}

export function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

const DOMAIN_PATTERN =
  /^(?!-)(?:[a-z0-9¡-￿](?:[a-z0-9¡-￿-]{0,61}[a-z0-9¡-￿])?\.)*[a-z0-9¡-￿](?:[a-z0-9¡-￿-]{0,61}[a-z0-9¡-￿])?$/i;

export function isValidDomain(value: string): boolean {
  const v = value.trim();
  if (!v || v.length > 253 || HAS_CRLF.test(v)) return false;
  if (v === 'localhost') return true;
  return DOMAIN_PATTERN.test(v) && v.includes('.');
}

function issue(
  code: string,
  severity: 'info' | 'warning' | 'error',
  message: string,
  field?: string,
): ValidationIssue {
  return { code, severity, message, field };
}
