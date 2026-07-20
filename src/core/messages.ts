// Versioned typed message protocol per spec §11.12.
import type {
  ExtensionMode,
  ExtensionSettings,
  ExtensionState,
  HeaderRule,
  Profile,
  RuleStatus,
  UserTemplate,
  DnrRule,
  CompilerWarning,
} from './types';

export const MESSAGE_VERSION = 1 as const;

export interface ExtensionMessage<TType extends string = string, TPayload = unknown> {
  version: typeof MESSAGE_VERSION;
  requestId: string;
  type: TType;
  payload: TPayload;
}

export interface ExtensionResponse<T = unknown> {
  requestId: string;
  ok: boolean;
  data?: T;
  error?: { code: string; message: string; details?: unknown };
}

export type MessageType =
  | 'STATE_GET'
  | 'SETTINGS_UPDATE'
  | 'PROFILE_CREATE'
  | 'PROFILE_UPDATE'
  | 'PROFILE_DELETE'
  | 'PROFILE_REORDER'
  | 'RULE_CREATE'
  | 'RULE_UPDATE'
  | 'RULE_DELETE'
  | 'TEMPLATE_CREATE'
  | 'TEMPLATE_UPDATE'
  | 'TEMPLATE_DELETE'
  | 'RULE_TEST'
  | 'RULE_REQUEST_TEST'
  | 'RULES_RECOMPILE'
  | 'EXTENSION_PAUSE'
  | 'EXTENSION_RESUME'
  | 'PERMISSION_CHECK'
  | 'PERMISSION_REQUEST'
  | 'IMPORT_PREVIEW'
  | 'IMPORT_COMMIT'
  | 'EXPORT_CREATE'
  | 'TAB_CONTEXT_GET'
  | 'SECRET_SET'
  | 'FOLDER_CREATE'
  | 'RESET_ALL';

export interface TabContext {
  tabId: number | null;
  url: string | null;
  hostname: string | null;
  scheme: string | null;
  supported: boolean;
  hasPermission: boolean;
  matchingRuleIds: string[];
}

export interface RuleTestRequest {
  ruleId?: string;
  candidateRule?: HeaderRule;
  testUrl: string;
  method: string;
  resourceType: string;
  initiatorUrl?: string;
  tabId?: number;
}

export interface RuleTestResult {
  matched: boolean;
  matchedRuleIds: string[];
  compiledPreview: DnrRule[];
  warnings: CompilerWarning[];
  missingPermissionOrigins: string[];
}

export interface RuleRequestTestResult {
  outcome: 'response' | 'blocked' | 'redirected';
  method: string;
  requestedUrl: string;
  responseUrl: string;
  status: number;
  statusText: string;
  ok: boolean;
  contentType: string;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  body: string;
  truncated: boolean;
}

export interface ImportPreviewData {
  profiles: number;
  rules: number;
  containsSecrets: boolean;
  warnings: string[];
  requiredOrigins: string[];
  token: string;
}

export interface ImportCommitRequest {
  token: string;
  mode: 'merge' | 'replace';
  importDisabled: boolean;
  includeSecrets: boolean;
}

export interface ExportRequest {
  profileIds: 'all' | string[];
  includeDisabled: boolean;
  includeSensitiveValues: boolean;
  pretty: boolean;
}

export interface MutationResult {
  state: ExtensionState;
  statuses?: Record<string, RuleStatus>;
  warnings?: CompilerWarning[];
}

export interface PayloadByType {
  STATE_GET: Record<string, never>;
  SETTINGS_UPDATE: { settings: Partial<ExtensionSettings> };
  PROFILE_CREATE: { profile: Partial<Profile> & { name: string } };
  PROFILE_UPDATE: { profileId: string; patch: Partial<Profile> };
  PROFILE_DELETE: { profileId: string };
  PROFILE_REORDER: { orderedIds: string[] };
  RULE_CREATE: { rule: HeaderRule; secretValues?: Record<string, string> };
  RULE_UPDATE: { rule: HeaderRule; secretValues?: Record<string, string> };
  RULE_DELETE: { ruleId: string };
  TEMPLATE_CREATE: { template: UserTemplate };
  TEMPLATE_UPDATE: { template: UserTemplate };
  TEMPLATE_DELETE: { templateId: string };
  RULE_TEST: RuleTestRequest;
  RULE_REQUEST_TEST: {
    ruleId?: string;
    candidateRule?: HeaderRule;
    url: string;
    method?: string;
    body?: string;
    secretValues?: Record<string, string>;
  };
  RULES_RECOMPILE: Record<string, never>;
  EXTENSION_PAUSE: Record<string, never>;
  EXTENSION_RESUME: Record<string, never>;
  PERMISSION_CHECK: { origins: string[] };
  PERMISSION_REQUEST: { origins: string[] };
  IMPORT_PREVIEW: { json: string };
  IMPORT_COMMIT: ImportCommitRequest;
  EXPORT_CREATE: ExportRequest;
  TAB_CONTEXT_GET: Record<string, never>;
  SECRET_SET: { key: string; value: string };
  FOLDER_CREATE: { name: string };
  RESET_ALL: { revokePermissions: boolean };
}

export function createMessage<T extends MessageType>(
  type: T,
  payload: PayloadByType[T],
): ExtensionMessage<T, PayloadByType[T]> {
  return {
    version: MESSAGE_VERSION,
    requestId:
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`,
    type,
    payload,
  };
}

export type ExtensionModeChange = { mode: ExtensionMode };
