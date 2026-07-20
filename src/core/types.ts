// Data model per spec §11.8.

export type ExtensionMode = 'enabled' | 'paused';
export type ThemeMode = 'system' | 'light' | 'dark';
export type RuleScope = 'persistent' | 'browser_session' | 'current_tab';
export type HeaderTarget = 'request' | 'response';
export type HeaderOperation = 'set' | 'append' | 'remove';
export type RuleActionKind = 'modify_headers' | 'block' | 'redirect';
export type UrlMatchMode =
  'current_origin' | 'domain_subdomains' | 'exact_prefix' | 'url_filter' | 'regex' | 'all_granted';

export type Scheme = 'http' | 'https';
export type DomainType = 'all' | 'firstParty' | 'thirdParty';
export type RuleSource = 'user' | 'import' | 'preset';
export type Locale = 'en' | 'ru';

export interface ExtensionState {
  schemaVersion: number;
  mode: ExtensionMode;
  settings: ExtensionSettings;
  profiles: Profile[];
  rules: HeaderRule[];
  userTemplates: UserTemplate[];
  folders: RuleFolder[];
  dnrIdRegistry: Record<string, number[]>;
  createdAt: string;
  updatedAt: string;
}

export interface RuleFolder {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExtensionSettings {
  theme: ThemeMode;
  defaultScope: RuleScope;
  defaultUrlMatchMode: UrlMatchMode;
  confirmPersistentSecrets: boolean;
  autoReloadAfterSave: boolean;
  badgeMode: 'rules' | 'off';
  locale: Locale;
  onboardingCompleted: boolean;
}

export interface Profile {
  id: string;
  name: string;
  description?: string;
  color: string;
  enabled: boolean;
  priority: number;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface HeaderRule {
  id: string;
  profileId: string;
  folderId?: string;
  name: string;
  description?: string;
  enabled: boolean;
  priority: number;
  scope: RuleScope;
  tabBinding?: TabBinding;
  condition: RuleCondition;
  actionKind: RuleActionKind;
  redirectUrl?: string;
  testRequest?: {
    method: string;
    body?: string;
  };
  modifications: HeaderModification[];
  source: RuleSource;
  status: RuleStatus;
  createdAt: string;
  updatedAt: string;
}

export interface UserTemplate {
  id: string;
  name: string;
  description?: string;
  rule: HeaderRule;
  createdAt: string;
  updatedAt: string;
}

export interface TabBinding {
  tabId: number;
  windowId?: number;
  originAtCreation: string;
}

export interface RuleCondition {
  urlMatchMode: UrlMatchMode;
  urlValue: string;
  schemes: Scheme[];
  includeSubdomains: boolean;
  excludedRequestDomains: string[];
  initiatorDomains: string[];
  excludedInitiatorDomains: string[];
  requestMethods: string[];
  resourceTypes: string[];
  domainType: DomainType;
}

export interface HeaderModification {
  id: string;
  target: HeaderTarget;
  operation: HeaderOperation;
  header: string;
  value?: string;
  sensitive: boolean;
  valueStorage: 'local' | 'session';
}

export type RuleStatusState =
  'ready' | 'disabled' | 'permission_required' | 'invalid' | 'conflict' | 'compile_error';

export interface RuleStatus {
  state: RuleStatusState;
  messages: StatusMessage[];
  lastCompiledAt?: string;
}

export interface StatusMessage {
  code: string;
  severity: 'info' | 'warning' | 'error';
  message: string;
  relatedRuleIds?: string[];
}

export interface SessionSecretStore {
  values: Record<string, string>;
}

// DNR structural types kept chrome-free so core stays testable in Node.
export interface DnrHeaderInfo {
  header: string;
  operation: HeaderOperation;
  value?: string;
}

export interface DnrRuleCondition {
  urlFilter?: string;
  regexFilter?: string;
  requestDomains?: string[];
  excludedRequestDomains?: string[];
  initiatorDomains?: string[];
  excludedInitiatorDomains?: string[];
  requestMethods?: string[];
  excludedRequestMethods?: string[];
  resourceTypes?: string[];
  domainType?: 'firstParty' | 'thirdParty';
  tabIds?: number[];
  isUrlFilterCaseSensitive?: boolean;
}

export interface DnrRule {
  id: number;
  priority: number;
  action:
    | {
        type: 'modifyHeaders';
        requestHeaders?: DnrHeaderInfo[];
        responseHeaders?: DnrHeaderInfo[];
      }
    | { type: 'block' }
    | { type: 'redirect'; redirect: { url: string } };
  condition: DnrRuleCondition;
}

export interface CompilerWarning {
  code: string;
  severity: 'info' | 'warning';
  message: string;
  ruleIds: string[];
}

export interface CompilationResult {
  dynamicRules: DnrRule[];
  sessionRules: DnrRule[];
  statuses: Record<string, RuleStatus>;
  warnings: CompilerWarning[];
}
