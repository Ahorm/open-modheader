// Central constants per spec §9.5–§9.7, §11.10–§11.11.

export const SCHEMA_VERSION = 3;

export const HEADER_NAME_MAX_LENGTH = 256;
export const HEADER_VALUE_MAX_LENGTH = 8192;
export const REGEX_MAX_LENGTH = 1024;

export const HEADER_NAME_PATTERN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

// Chrome allowlist for `append` on request headers (spec §9.5).
export const APPEND_REQUEST_ALLOWLIST: ReadonlySet<string> = new Set([
  'accept',
  'accept-encoding',
  'accept-language',
  'access-control-request-headers',
  'cache-control',
  'connection',
  'content-language',
  'cookie',
  'forwarded',
  'if-match',
  'if-none-match',
  'keep-alive',
  'range',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'user-agent',
  'via',
  'want-digest',
  'x-forwarded-for',
]);

// Automatically flagged as sensitive (spec §9.6).
export const SENSITIVE_HEADERS: ReadonlySet<string> = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'api-key',
  'x-auth-token',
  'x-access-token',
]);

export const HTTP_METHODS = [
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'head',
  'options',
  'connect',
  'other',
] as const;

export const RESOURCE_TYPES = [
  'main_frame',
  'sub_frame',
  'stylesheet',
  'script',
  'image',
  'font',
  'object',
  'xmlhttprequest',
  'ping',
  'csp_report',
  'media',
  'websocket',
  'webtransport',
  'webbundle',
  'other',
] as const;

// Internal quotas, deliberately below browser limits (spec §11.11).
export const MAX_ENABLED_LOGICAL_RULES = 4000;
export const MAX_REGEX_RULES = 900;
export const QUOTA_WARNING_RATIO = 0.8;

// DNR ID allocation (spec §11.9).
export const DNR_ID_START = 10_000;

// Priority policy (spec §9.11).
export const PRIORITY_MIN = 1;
export const PRIORITY_MAX = 100;
export const PROFILE_PRIORITY_MULTIPLIER = 1000;

// Import limits (spec §9.13).
export const IMPORT_MAX_FILE_SIZE = 2 * 1024 * 1024;
export const IMPORT_MAX_PROFILES = 1000;
export const IMPORT_MAX_RULES = 4000;

export const EXPORT_FORMAT = 'modheader';
export const EXPORT_FORMAT_VERSION = 1;
export const APP_VERSION = '0.1.0';

export const PROFILE_COLORS = [
  '#3f51c1',
  '#0e9f6e',
  '#d97706',
  '#dc2626',
  '#7c3aed',
  '#0891b2',
  '#be185d',
  '#4b5563',
] as const;

export const UNSUPPORTED_URL_PROTOCOLS = ['chrome:', 'chrome-extension:', 'edge:', 'about:', 'file:', 'devtools:'];
export const CHROME_WEBSTORE_HOSTS = ['chrome.google.com', 'chromewebstore.google.com'];
