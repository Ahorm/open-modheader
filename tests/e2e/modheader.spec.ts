import type { Page } from '@playwright/test';
import type {
  HeaderModification,
  HeaderOperation,
  HeaderRule,
  HeaderTarget,
  RuleScope,
} from '../../src/core/types';
import { expect, test, type ExtensionHarness } from './fixtures';

const BASE_URL = 'http://127.0.0.1:32123';
const UNGRANTED_URL = 'http://localhost:32123';
const allMethods = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'connect', 'other'];
const allResourceTypes = [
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
];

let sequence = 0;

function modification(
  header: string,
  value: string | undefined,
  operation: HeaderOperation = 'set',
  target: HeaderTarget = 'request',
  overrides: Partial<HeaderModification> = {},
): HeaderModification {
  return {
    id: `e2e-mod-${++sequence}`,
    target,
    operation,
    header,
    value,
    sensitive: false,
    valueStorage: 'local',
    ...overrides,
  };
}

function rule(
  profileId: string,
  mods: HeaderModification[],
  overrides: Partial<HeaderRule> = {},
): HeaderRule {
  const now = new Date().toISOString();
  return {
    id: `e2e-rule-${++sequence}`,
    profileId,
    name: `E2E rule ${sequence}`,
    enabled: true,
    priority: sequence,
    scope: 'persistent',
    condition: {
      urlMatchMode: 'all_granted',
      urlValue: '',
      schemes: ['http'],
      includeSubdomains: false,
      excludedRequestDomains: [],
      initiatorDomains: [],
      excludedInitiatorDomains: [],
      requestMethods: allMethods,
      resourceTypes: allResourceTypes,
      domainType: 'all',
    },
    actionKind: 'modify_headers',
    modifications: mods,
    source: 'user',
    status: { state: 'disabled', messages: [] },
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

async function defaultProfileId(extension: ExtensionHarness): Promise<string> {
  const profileId = (await extension.state()).profiles[0]?.id;
  if (!profileId) throw new Error('Default profile was not created');
  return profileId;
}

async function jsonNavigation(page: Page, url: string): Promise<Record<string, unknown>> {
  const response = await page.goto(url);
  expect(response?.ok()).toBe(true);
  return JSON.parse((await page.locator('body').innerText()) || '{}') as Record<string, unknown>;
}

function headersFrom(body: Record<string, unknown>): Record<string, string> {
  return body.headers as Record<string, string>;
}

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ extension }) => {
  await extension.reset();
});

test('E2E-01 sets a request header', async ({ extension }) => {
  const profileId = await defaultProfileId(extension);
  const created = rule(profileId, [modification('X-Environment', 'staging')]);
  const state = await extension.createRule(created);
  expect(state.rules.find((candidate) => candidate.id === created.id)?.status).toMatchObject({
    state: 'ready',
  });
  const installedRules = await extension.extensionPage.evaluate(() =>
    chrome.declarativeNetRequest.getDynamicRules(),
  );
  expect(installedRules).toHaveLength(1);

  const page = await extension.context.newPage();
  const body = await jsonNavigation(page, `${BASE_URL}/echo-request-headers`);
  expect(headersFrom(body)['x-environment']).toBe('staging');
});

test('E2E-02 removes Cookie from the request', async ({ extension }) => {
  await extension.context.addCookies([
    { name: 'e2e-session', value: 'secret', url: BASE_URL, sameSite: 'Lax' },
  ]);
  const profileId = await defaultProfileId(extension);
  await extension.createRule(rule(profileId, [modification('Cookie', undefined, 'remove')]));

  const page = await extension.context.newPage();
  const body = await jsonNavigation(page, `${BASE_URL}/echo-request-headers`);
  expect(headersFrom(body).cookie).toBeUndefined();
});

test('E2E-03 sets a response header visible to the browser', async ({ extension }) => {
  const profileId = await defaultProfileId(extension);
  await extension.createRule(
    rule(profileId, [modification('X-Environment', 'modified-by-extension', 'set', 'response')]),
  );

  const page = await extension.context.newPage();
  await page.goto(BASE_URL);
  const visibleHeader = await page.evaluate(async () => {
    const response = await fetch('/response-headers');
    return response.headers.get('x-environment');
  });
  expect(visibleHeader).toBe('modified-by-extension');
});

test('E2E-04 isolates a current-tab rule from an identical tab', async ({ extension }) => {
  const tabA = await extension.context.newPage();
  const tabB = await extension.context.newPage();
  await tabA.goto(`${BASE_URL}/echo-request-headers?tab=A`);
  await tabB.goto(`${BASE_URL}/echo-request-headers?tab=B`);
  const tabAId = await extension.tabId(tabA);
  const profileId = await defaultProfileId(extension);
  await extension.createRule(
    rule(profileId, [modification('X-Tab-Scope', 'A')], {
      scope: 'current_tab',
      tabBinding: { tabId: tabAId, originAtCreation: BASE_URL },
    }),
  );

  const bodyA = await jsonNavigation(tabA, `${BASE_URL}/echo-request-headers?tab=A&reload=1`);
  const bodyB = await jsonNavigation(tabB, `${BASE_URL}/echo-request-headers?tab=B&reload=1`);
  expect(headersFrom(bodyA)['x-tab-scope']).toBe('A');
  expect(headersFrom(bodyB)['x-tab-scope']).toBeUndefined();
});

test('E2E-05 keeps a denied-permission rule saved but inactive', async ({ extension }) => {
  const profileId = await defaultProfileId(extension);
  const deniedRule = rule(profileId, [modification('X-Denied', 'must-not-run')]);
  deniedRule.condition.urlMatchMode = 'current_origin';
  deniedRule.condition.urlValue = UNGRANTED_URL;
  const state = await extension.createRule(deniedRule);

  const saved = state.rules.find((candidate) => candidate.id === deniedRule.id);
  expect(saved).toBeDefined();
  expect(saved?.enabled).toBe(true);
  expect(saved?.status.state).toBe('permission_required');
  expect(saved?.status.messages[0]?.message).toContain(
    'cannot run until ModHeader receives access',
  );

  const permission = await extension.send<{ granted: boolean }>('PERMISSION_CHECK', {
    origins: [`${UNGRANTED_URL}/*`],
  });
  expect(permission.granted).toBe(false);
});

test('E2E-06 restores persistent rules but drops browser-session rules after restart', async ({
  extension,
}) => {
  const profileId = await defaultProfileId(extension);
  const persistent = rule(profileId, [modification('X-Persistent', 'yes')]);
  const session = rule(profileId, [modification('X-Browser-Session', 'yes')], {
    scope: 'browser_session' as RuleScope,
  });
  await extension.createRule(persistent);
  await extension.createRule(session);

  let page = await extension.context.newPage();
  let body = await jsonNavigation(page, `${BASE_URL}/echo-request-headers?before-restart`);
  expect(headersFrom(body)['x-persistent']).toBe('yes');
  expect(headersFrom(body)['x-browser-session']).toBe('yes');

  await extension.restart();
  page = await extension.context.newPage();
  body = await jsonNavigation(page, `${BASE_URL}/echo-request-headers?after-restart`);
  expect(headersFrom(body)['x-persistent']).toBe('yes');
  expect(headersFrom(body)['x-browser-session']).toBeUndefined();
  expect((await extension.state()).rules.map((candidate) => candidate.id)).toEqual([persistent.id]);
});

test('E2E-07 global pause removes and resume restores modifications', async ({ extension }) => {
  const profileId = await defaultProfileId(extension);
  await extension.createRule(rule(profileId, [modification('X-Pause-Test', 'active')]));
  const page = await extension.context.newPage();

  let body = await jsonNavigation(page, `${BASE_URL}/echo-request-headers?enabled`);
  expect(headersFrom(body)['x-pause-test']).toBe('active');

  await extension.send('EXTENSION_PAUSE', {});
  body = await jsonNavigation(page, `${BASE_URL}/echo-request-headers?paused`);
  expect(headersFrom(body)['x-pause-test']).toBeUndefined();

  await extension.send('EXTENSION_RESUME', {});
  body = await jsonNavigation(page, `${BASE_URL}/echo-request-headers?resumed`);
  expect(headersFrom(body)['x-pause-test']).toBe('active');
});

test('E2E-08 excludes an Authorization token from the default export', async ({ extension }) => {
  const profileId = await defaultProfileId(extension);
  const token = 'Bearer e2e-super-secret-token';
  await extension.createRule(
    rule(profileId, [
      modification('Authorization', token, 'set', 'request', {
        sensitive: true,
        valueStorage: 'local',
      }),
    ]),
  );

  const exported = await extension.send<{ json: string; containsSecrets: boolean }>(
    'EXPORT_CREATE',
    {
      profileIds: 'all',
      includeDisabled: true,
      includeSensitiveValues: false,
      pretty: true,
    },
  );
  expect(exported.containsSecrets).toBe(false);
  expect(exported.json).not.toContain(token);
  const file = JSON.parse(exported.json) as {
    profiles: Array<{ rules: Array<{ modifications: Array<{ value?: string }> }> }>;
  };
  expect(file.profiles[0]?.rules[0]?.modifications[0]?.value).toBeUndefined();
});

test('E2E-10 blocks matching requests', async ({ extension }) => {
  const profileId = await defaultProfileId(extension);
  const blocked = rule(profileId, [], { actionKind: 'block' });
  blocked.condition.urlMatchMode = 'exact_prefix';
  blocked.condition.urlValue = `${BASE_URL}/block-source`;
  await extension.createRule(blocked);

  const page = await extension.context.newPage();
  await expect(page.goto(`${BASE_URL}/block-source`)).rejects.toThrow(/ERR_BLOCKED_BY_CLIENT/);

  const controlPage = await extension.context.newPage();
  const unaffected = await controlPage.goto(`${BASE_URL}/health`);
  expect(unaffected?.ok()).toBe(true);
});

test('E2E-11 redirects matching requests', async ({ extension }) => {
  const profileId = await defaultProfileId(extension);
  const redirected = rule(profileId, [], {
    actionKind: 'redirect',
    redirectUrl: `${BASE_URL}/response-headers`,
  });
  redirected.condition.urlMatchMode = 'exact_prefix';
  redirected.condition.urlValue = `${BASE_URL}/redirect-source`;
  await extension.createRule(redirected);

  const page = await extension.context.newPage();
  const response = await page.goto(`${BASE_URL}/redirect-source`);
  expect(response?.ok()).toBe(true);
  expect(page.url()).toBe(`${BASE_URL}/response-headers`);
  expect(await page.locator('body').innerText()).toContain('"ok":true');
});

test('E2E-12 keeps disabled site rules visible and offers rule types in quick add', async ({
  extension,
}) => {
  const profileId = await defaultProfileId(extension);
  const activeSiteRule = rule(
    profileId,
    [modification('X-Visible-Rule', 'active'), modification('X-Delete-Me', 'remove-me')],
    { name: 'Active site rule' },
  );
  activeSiteRule.condition.urlMatchMode = 'exact_prefix';
  activeSiteRule.condition.urlValue = `${BASE_URL}/api-only`;
  await extension.createRule(activeSiteRule);
  await extension.createRule(
    rule(profileId, [modification('X-Hidden-Rule', 'inactive')], {
      name: 'Inactive site rule',
      enabled: false,
    }),
  );
  const sitePage = await extension.context.newPage();
  await sitePage.goto(BASE_URL);
  const siteTabId = await extension.tabId(sitePage);
  await extension.extensionPage.evaluate(
    (tabId) => chrome.tabs.update(tabId, { active: true }),
    siteTabId,
  );
  await extension.extensionPage.goto(`chrome-extension://${extension.extensionId}/popup.html`);

  await expect(extension.extensionPage.getByText('Active profiles')).toHaveCount(0);
  await expect(extension.extensionPage.getByText('Request headers – 3')).toBeVisible();
  await expect(extension.extensionPage.getByText('X-Visible-Rule')).toBeVisible();
  await expect(extension.extensionPage.getByText('X-Hidden-Rule')).toBeVisible();
  await expect(extension.extensionPage.getByText('Zero response headers')).toBeVisible();
  await expect(extension.extensionPage.getByText('URL filter')).toHaveCount(0);
  await expect(extension.extensionPage.getByText('Domains')).toHaveCount(0);
  await expect(extension.extensionPage.getByText('Lifetime', { exact: true })).toHaveCount(0);
  await expect(extension.extensionPage.getByText('Persistent', { exact: true })).toHaveCount(0);

  await extension.extensionPage
    .getByRole('button', { name: 'Edit: Active site rule' })
    .nth(1)
    .click();
  await extension.extensionPage.getByRole('button', { name: 'Delete' }).click();
  await extension.extensionPage
    .getByRole('button', { name: 'Edit: Active site rule' })
    .first()
    .click();
  await expect(extension.extensionPage.getByLabel('Lifetime')).toHaveCount(0);
  await extension.extensionPage.getByLabel('Value', { exact: true }).fill('updated');
  await extension.extensionPage.getByRole('button', { name: 'Save' }).click();
  await expect
    .poll(async () => {
      const saved = (await extension.state()).rules.find((candidate) =>
        candidate.modifications.some((item) => item.header === 'X-Visible-Rule'),
      );
      return {
        name: saved?.name,
        value: saved?.modifications[0]?.value,
        headers: saved?.modifications.map((item) => item.header),
      };
    })
    .toEqual({
      name: 'Active site rule',
      value: 'updated',
      headers: ['X-Visible-Rule'],
    });

  await extension.extensionPage
    .getByRole('switch', { name: 'Active site rule: Enabled', exact: true })
    .click();
  await expect
    .poll(async () => {
      const saved = (await extension.state()).rules.find(
        (candidate) => candidate.name === 'Active site rule',
      );
      return saved?.enabled;
    })
    .toBe(false);
  await extension.extensionPage.reload();
  await expect(
    extension.extensionPage.getByRole('button', { name: 'Edit: Active site rule' }),
  ).toBeVisible();
  await expect(
    extension.extensionPage.getByRole('switch', {
      name: 'Active site rule: Disabled',
      exact: true,
    }),
  ).not.toBeChecked();

  await expect(
    extension.extensionPage.getByRole('button', { name: '+ Add rule for this site' }),
  ).toHaveCount(0);
  const requestSection = extension.extensionPage
    .locator('.site-rule-category')
    .filter({ hasText: 'Request headers' });
  await requestSection.getByRole('button', { name: 'Add' }).click();
  await expect(requestSection.getByRole('button', { name: 'Add' })).toBeDisabled();
  const inlineEditor = extension.extensionPage.getByRole('group', {
    name: 'New rule for this site',
  });
  await expect(inlineEditor).toBeVisible();
  expect(
    await inlineEditor.evaluate((element) => {
      const category = element.closest('.site-rule-category');
      if (!category) return false;
      const editorRect = element.getBoundingClientRect();
      const categoryRect = category.getBoundingClientRect();
      return editorRect.left >= categoryRect.left && editorRect.right <= categoryRect.right + 1;
    }),
  ).toBe(true);
  expect(
    await requestSection.evaluate((section) => {
      const controls = [
        ...section.querySelectorAll(
          '.inline-rule-editor input, .inline-rule-editor select, .inline-rule-editor .inline-rule-actions',
        ),
      ];
      if (controls.length === 0) return false;
      return controls.every((control, index) => {
        const rect = control.getBoundingClientRect();
        return controls.slice(index + 1).every((other) => {
          const otherRect = other.getBoundingClientRect();
          const overlapsHorizontally = rect.left < otherRect.right && rect.right > otherRect.left;
          const overlapsVertically = rect.top < otherRect.bottom && rect.bottom > otherRect.top;
          return !(overlapsHorizontally && overlapsVertically);
        });
      });
    }),
  ).toBe(true);
  await expect(extension.extensionPage.getByLabel('Header name')).toBeVisible();
  const applyTo = requestSection.getByLabel('Apply to');
  await expect(applyTo.locator('option')).toHaveCount(6);
  await applyTo.selectOption('exact_prefix');
  await expect(requestSection.getByLabel('URL or domain')).toBeVisible();
  await expect(extension.extensionPage.getByText('Request headers – 2')).toBeVisible();
  await extension.extensionPage.getByRole('button', { name: 'Cancel' }).click();
  await expect(requestSection.getByRole('button', { name: 'Add' })).toBeEnabled();

  const responseSection = extension.extensionPage
    .locator('.site-rule-category')
    .filter({ hasText: 'Response headers' });
  await responseSection.getByRole('button', { name: 'Add' }).click();
  await expect(
    responseSection.getByRole('group', { name: 'New rule for this site' }),
  ).toBeVisible();
  await expect(responseSection.getByLabel('Header name')).toBeVisible();
});

test('E2E-12A offers creating the first rule for the active site', async ({ extension }) => {
  const sitePage = await extension.context.newPage();
  await sitePage.goto(BASE_URL);
  const siteTabId = await extension.tabId(sitePage);
  await extension.extensionPage.evaluate(
    (tabId) => chrome.tabs.update(tabId, { active: true }),
    siteTabId,
  );
  await extension.extensionPage.goto(`chrome-extension://${extension.extensionId}/popup.html`);

  await expect(extension.extensionPage.getByText('No rules match this site yet.')).toBeVisible();
  await expect(extension.extensionPage.getByText('Header rules are unavailable')).toHaveCount(0);

  await extension.extensionPage.getByRole('button', { name: '+ Request headers' }).click();
  await expect(
    extension.extensionPage.getByRole('group', { name: 'New rule for this site' }),
  ).toBeVisible();
  await expect(extension.extensionPage.getByLabel('Header name')).toBeVisible();
});

test('E2E-13 removes profile controls from the options UI', async ({ extension }) => {
  await extension.extensionPage.goto(`chrome-extension://${extension.extensionId}/options.html`);
  await expect(extension.extensionPage.getByText('Profiles', { exact: true })).toHaveCount(0);
  await expect(extension.extensionPage.getByText('+ New profile', { exact: true })).toHaveCount(0);

  await extension.extensionPage.goto(
    `chrome-extension://${extension.extensionId}/options.html#/rule/new`,
  );
  await expect(extension.extensionPage.getByLabel('Profile', { exact: true })).toHaveCount(0);

  await extension.extensionPage.goto(
    `chrome-extension://${extension.extensionId}/options.html#/import-export`,
  );
  await expect(extension.extensionPage.getByText('Profiles', { exact: true })).toHaveCount(0);
});

test('E2E-14 filters block and redirect rules in the rules table', async ({ extension }) => {
  const profileId = await defaultProfileId(extension);
  await extension.createRule(
    rule(profileId, [], {
      name: 'Block analytics',
      actionKind: 'block',
      enabled: false,
    }),
  );
  await extension.createRule(
    rule(profileId, [], {
      name: 'Redirect legacy API',
      actionKind: 'redirect',
      redirectUrl: `${BASE_URL}/new-api`,
      enabled: false,
    }),
  );

  await extension.extensionPage.goto(`chrome-extension://${extension.extensionId}/options.html`);

  await extension.extensionPage.getByRole('button', { name: 'Block requests' }).click();
  await expect(extension.extensionPage.getByText('Block analytics', { exact: true })).toBeVisible();
  await expect(
    extension.extensionPage.getByText('Redirect legacy API', { exact: true }),
  ).toHaveCount(0);

  await extension.extensionPage.getByRole('button', { name: 'Redirect requests' }).click();
  await expect(
    extension.extensionPage.getByText('Redirect legacy API', { exact: true }),
  ).toBeVisible();
  await expect(extension.extensionPage.getByText('Block analytics', { exact: true })).toHaveCount(
    0,
  );
});

test('E2E-15 filters all rules by resource from the sidebar', async ({ extension }) => {
  const profileId = await defaultProfileId(extension);
  const youtubeRule = rule(profileId, [modification('X-Site', 'youtube')], {
    name: 'YouTube headers',
  });
  youtubeRule.condition.urlMatchMode = 'current_origin';
  youtubeRule.condition.urlValue = 'https://www.youtube.com';
  const appRule = rule(profileId, [modification('X-Site', 'app')], {
    name: 'App headers',
  });
  appRule.condition.urlMatchMode = 'current_origin';
  appRule.condition.urlValue = 'https://app.pdfhighlighter.io';
  await extension.createRule(youtubeRule);
  await extension.createRule(appRule);

  await extension.extensionPage.goto(`chrome-extension://${extension.extensionId}/options.html`);
  await expect(
    extension.extensionPage.getByRole('button', { name: 'www.youtube.com', exact: true }),
  ).toBeVisible();
  await expect(
    extension.extensionPage.getByRole('button', { name: 'app.pdfhighlighter.io', exact: true }),
  ).toBeVisible();

  await extension.extensionPage
    .getByRole('button', { name: 'www.youtube.com', exact: true })
    .click();
  await expect(extension.extensionPage.getByText('YouTube headers', { exact: true })).toBeVisible();
  await expect(extension.extensionPage.getByText('App headers', { exact: true })).toHaveCount(0);

  await extension.extensionPage.getByRole('button', { name: 'All rules', exact: true }).click();
  await expect(extension.extensionPage.getByText('YouTube headers', { exact: true })).toBeVisible();
  await expect(extension.extensionPage.getByText('App headers', { exact: true })).toBeVisible();
});

test('E2E-16 creates and reuses a user template with Apply to at the top', async ({ extension }) => {
  await extension.extensionPage.goto(
    `chrome-extension://${extension.extensionId}/options.html#/templates`,
  );
  await extension.extensionPage.getByRole('button', { name: '+ Create template' }).click();
  await expect(extension.extensionPage.getByRole('heading', { name: 'New template' })).toBeVisible();

  await expect(extension.extensionPage.locator('.editor-apply')).toHaveCount(0);
  await expect(extension.extensionPage.getByRole('heading', { name: 'Test' })).toHaveCount(0);
  await expect(extension.extensionPage.locator('.editor-matching')).not.toHaveAttribute('open', '');

  await extension.extensionPage.getByLabel('Name', { exact: true }).fill('Reusable API header');
  await extension.extensionPage.getByLabel('Header name').fill('X-Reusable');
  await extension.extensionPage.getByLabel('Value', { exact: true }).fill('template-value');
  await extension.extensionPage.getByRole('button', { name: 'Save template' }).click();

  const templateCard = extension.extensionPage.locator('.card').filter({
    hasText: 'Reusable API header',
  });
  await expect(templateCard).toBeVisible();
  await templateCard.getByRole('button', { name: 'Use template' }).click();
  await expect(extension.extensionPage.getByRole('heading', { name: 'Edit rule' })).toBeVisible();
  await expect(extension.extensionPage.getByLabel('Header name')).toHaveValue('X-Reusable');
  await expect(extension.extensionPage.locator('.editor-apply')).toHaveCount(0);
  const basicUrlMode = extension.extensionPage.locator('.editor-basic').getByLabel('URL mode');
  await expect(basicUrlMode).toBeVisible();
  await basicUrlMode.selectOption('current_origin');
  await expect(
    extension.extensionPage.locator('.editor-basic').getByLabel('URL or domain'),
  ).toBeVisible();
  await expect(extension.extensionPage.locator('.editor-matching')).not.toHaveAttribute('open', '');

  await extension.extensionPage.getByText('Request matching', { exact: true }).click();
  await extension.extensionPage.getByLabel('post', { exact: true }).uncheck();
  const ruleType = extension.extensionPage.getByRole('combobox', {
    name: 'Rule type',
    exact: true,
  });
  await ruleType.selectOption('block');
  await expect(extension.extensionPage.locator('.editor-matching')).toHaveAttribute('open', '');
  await expect(extension.extensionPage.getByLabel('post', { exact: true })).not.toBeChecked();
  await ruleType.selectOption('redirect');
  await ruleType.selectOption('response_headers');
  await expect(extension.extensionPage.getByLabel('target')).toHaveValue('response_headers');
  await expect(extension.extensionPage.getByLabel('target').locator('option')).toHaveCount(4);

  const state = await extension.state();
  expect(state.userTemplates).toHaveLength(1);
  expect(state.rules).toHaveLength(1);
  expect(state.rules[0]?.modifications[0]?.id).not.toBe(
    state.userTemplates[0]?.rule.modifications[0]?.id,
  );
});

test('E2E-17 sends a real test request and shows the response below the rule', async ({
  extension,
}) => {
  const profileId = await defaultProfileId(extension);
  const testedRule = rule(profileId, [modification('X-Rule-Test', 'observed')], {
    name: 'Request test rule',
  });
  testedRule.condition.urlMatchMode = 'exact_prefix';
  testedRule.condition.urlValue = `${BASE_URL}/echo-request-headers`;
  await extension.createRule(testedRule);

  await extension.extensionPage.goto(
    `chrome-extension://${extension.extensionId}/options.html#/rule/${testedRule.id}`,
  );
  await extension.extensionPage.getByRole('button', { name: 'Test', exact: true }).click();

  const resultPanel = extension.extensionPage.locator('.editor-request-test-result');
  await expect(resultPanel).toBeVisible();
  await expect(resultPanel.getByText(/HTTP 200/)).toBeVisible();
  await expect(resultPanel.locator('pre').last()).toContainText('x-rule-test');
  await expect(resultPanel.locator('pre').last()).toContainText('observed');

  await extension.extensionPage.goto(`chrome-extension://${extension.extensionId}/options.html`);
  await extension.extensionPage
    .getByRole('button', { name: 'Test Request test rule', exact: true })
    .click();
  const resultRow = extension.extensionPage.locator('.rule-test-row');
  await expect(resultRow.getByText(/HTTP 200/)).toBeVisible();
  await expect(resultRow.locator('pre').last()).toContainText('x-rule-test');
});

test('E2E-18 tests unsaved request data from the rule editor', async ({ extension }) => {
  await extension.extensionPage.goto(
    `chrome-extension://${extension.extensionId}/options.html#/rule/new`,
  );
  const advanced = extension.extensionPage.locator('.editor-advanced');
  await expect(advanced).not.toHaveAttribute('open', '');
  await expect(extension.extensionPage.getByLabel('Description')).not.toBeVisible();
  await expect(extension.extensionPage.getByRole('group', { name: 'Schemes' })).not.toBeVisible();
  await expect(extension.extensionPage.getByLabel('Priority (1–100)')).not.toBeVisible();
  await expect(extension.extensionPage.getByText('Permission status:', { exact: true })).not.toBeVisible();
  await expect(extension.extensionPage.getByLabel('Initiated by domains (comma-separated)')).not.toBeVisible();
  await advanced.locator('summary').click();
  await expect(extension.extensionPage.getByLabel('Description')).toBeVisible();
  await expect(extension.extensionPage.getByRole('group', { name: 'Schemes' })).toBeVisible();
  await expect(extension.extensionPage.getByLabel('Priority (1–100)')).toBeVisible();
  await expect(extension.extensionPage.getByText('Permission status:', { exact: true })).toBeVisible();
  await expect(extension.extensionPage.getByLabel('Initiated by domains (comma-separated)')).toBeVisible();
  await extension.extensionPage.getByLabel('URL mode').selectOption('exact_prefix');
  await extension.extensionPage
    .getByLabel('URL or domain')
    .fill(`${BASE_URL}/echo-request-headers`);
  await extension.extensionPage.getByLabel('Header name').fill('X-Draft-Test');
  await extension.extensionPage.getByLabel('Value', { exact: true }).fill('draft-value');

  await extension.extensionPage.getByRole('button', { name: 'Test', exact: true }).click();

  const resultPanel = extension.extensionPage.locator('.editor-request-test-result');
  await expect(resultPanel.getByText(/HTTP 200/)).toBeVisible();
  await expect(resultPanel.locator('pre').last()).toContainText('x-draft-test');
  await expect(resultPanel.locator('pre').last()).toContainText('draft-value');
  expect((await extension.state()).rules).toHaveLength(0);

  await expect(
    extension.extensionPage.getByRole('button', { name: 'Save as disabled' }),
  ).toHaveCount(0);
  await expect(
    extension.extensionPage.getByRole('button', { name: 'Save and enable' }),
  ).toHaveCount(0);
  await extension.extensionPage.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(async () => (await extension.state()).rules[0]?.enabled)
    .toBe(true);
});

test('E2E-20 groups rules into folders and runs bulk tests for checked rules', async ({
  extension,
}) => {
  const profileId = await defaultProfileId(extension);
  const first = rule(profileId, [modification('X-Bulk-One', '1')], { name: 'Echo one' });
  first.condition.urlMatchMode = 'exact_prefix';
  first.condition.urlValue = `${BASE_URL}/echo-request-headers`;
  const second = rule(profileId, [modification('X-Bulk-Two', '2')], { name: 'Echo two' });
  second.condition.urlMatchMode = 'exact_prefix';
  second.condition.urlValue = `${BASE_URL}/echo-request-headers?second`;
  await extension.createRule(first);
  await extension.createRule(second);

  const page = extension.extensionPage;
  await page.goto(`chrome-extension://${extension.extensionId}/options.html`);
  await expect(page.getByText('Warnings', { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('navigation').getByText('Import / Export', { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('.topbar input[type="search"]')).toHaveCount(0);

  const statusFilter = page.getByRole('combobox', { name: 'Filter by status' });
  await expect(statusFilter).toHaveValue('');
  await statusFilter.selectOption('disabled');
  await expect(page.getByText('Echo one', { exact: true })).toHaveCount(0);

  const movedSearch = page.getByRole('searchbox', { name: 'Search rules…' });
  await movedSearch.fill('Echo one');
  await expect(page.getByText('Echo two', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Response', exact: true }).click();

  await page.getByRole('button', { name: 'Reset filters' }).click();
  await expect(statusFilter).toHaveValue('');
  await expect(movedSearch).toHaveValue('');
  await expect(page.getByRole('button', { name: 'All', exact: true })).toHaveClass(/primary/);
  await expect(page.getByText('Echo one', { exact: true })).toBeVisible();
  await expect(page.getByText('Echo two', { exact: true })).toBeVisible();

  // The bulk Test button is visible but inactive until rules are checked.
  const bulkTest = page.getByRole('button', { name: 'Test', exact: true });
  await expect(bulkTest).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Add to folder', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Enabled', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Disabled', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();

  // The "+" button opens the new-folder dialog; the name is required.
  await page.getByRole('button', { name: 'New folder' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('combobox')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Folder name is required.')).toBeVisible();
  await dialog.getByLabel('Name').fill('Smoke');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Smoke', exact: true })).toBeVisible();

  // Assign the first rule to the folder from Basic information (empty by default).
  await page.goto(`chrome-extension://${extension.extensionId}/options.html#/rule/${first.id}`);
  const folderSelect = page.getByRole('combobox', { name: 'Folder', exact: true });
  await expect(folderSelect).toHaveValue('');
  await folderSelect.selectOption({ label: 'Smoke' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('table.rule-table')).toBeVisible();

  // The Folder column shows the assignment, and the folder chip filters the table.
  await expect(page.getByRole('row', { name: /Echo one/ }).getByText('Smoke')).toBeVisible();
  await page.getByRole('button', { name: 'Smoke', exact: true }).click();
  await expect(page.getByText('Echo two', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Echo one', { exact: true })).toBeVisible();

  // The header checkbox selects only the rule visible in the current folder.
  const selectVisible = page.getByLabel('Select all visible rules');
  await selectVisible.check();
  await expect(page.getByLabel('select Echo one')).toBeChecked();
  await bulkTest.click();
  await expect(page.locator('.rule-test-row')).toHaveCount(1);
  await expect(page.getByText('HTTP 200 OK')).toHaveCount(1);

  await page.getByRole('button', { name: 'Smoke', exact: true }).click();
  await expect(page.getByText('Echo two', { exact: true })).toBeVisible();

  // With all rules visible, the same checkbox adds the second rule to the selection.
  await selectVisible.check();
  await expect(bulkTest).toBeEnabled();
  await bulkTest.click();

  await expect(page.locator('.rule-test-row')).toHaveCount(2);
  await expect(page.getByText('HTTP 200 OK')).toHaveCount(2);
  // The echoed body proves the rule's header modification was applied to the test request.
  await expect(page.locator('.rule-test-result > pre').first()).toContainText('x-bulk-one');

  const hideTestDetails = page.getByRole('button', { name: 'Hide request details' });
  await expect(hideTestDetails).toBeVisible();
  await hideTestDetails.click();
  await expect(page.locator('.rule-test-row')).toHaveCount(0);
  await expect(hideTestDetails).toHaveCount(0);

  // The selected rules can be assigned to an existing folder from the bulk toolbar.
  await page.getByRole('button', { name: 'Add to folder', exact: true }).click();
  const assignDialog = page.getByRole('dialog', { name: 'Add to folder' });
  await expect(assignDialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  await assignDialog.getByRole('combobox', { name: 'Choose a folder' }).selectOption({
    label: 'Smoke',
  });
  await assignDialog.getByRole('button', { name: 'Save' }).click();
  await expect(assignDialog).toHaveCount(0);
  await expect
    .poll(async () => {
      const saved = (await extension.state()).rules.filter((candidate) =>
        [first.id, second.id].includes(candidate.id),
      );
      return saved.length === 2 && saved.every((candidate) => candidate.folderId === saved[0]?.folderId);
    })
    .toBe(true);
});

test('E2E-21 imports a Chrome copied request into New rule', async ({ extension }) => {
  const page = extension.extensionPage;
  await page.goto(`chrome-extension://${extension.extensionId}/options.html#/rule/new`);
  await expect(page.locator('.topbar').getByRole('button', { name: 'Import' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Import request' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import request from Chrome' });
  await dialog
    .getByPlaceholder('Paste the request copied from Chrome DevTools…')
    .fill(
      `curl '${BASE_URL}/echo-request-headers' -X POST -H 'X-Imported: yes' --data-raw '{"hello":"world"}'`,
    );
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();

  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel('URL or domain')).toHaveValue(
    `${BASE_URL}/echo-request-headers`,
  );
  await expect(page.getByLabel('Header name')).toHaveValue('X-Imported');
  await expect(page.getByLabel('Value', { exact: true })).toHaveValue('yes');
  await expect(page.getByLabel('Request body')).toHaveValue('{"hello":"world"}');

  await page.getByRole('button', { name: 'Test', exact: true }).click();
  const result = page.locator('.editor-request-test-result');
  await expect(result.getByText('POST', { exact: true })).toBeVisible();
  await expect(result.locator('pre').last()).toContainText('x-imported');

  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(async () => {
      const saved = (await extension.state()).rules[0];
      return {
        source: saved?.source,
        method: saved?.testRequest?.method,
        body: saved?.testRequest?.body,
      };
    })
    .toEqual({ source: 'import', method: 'POST', body: '{"hello":"world"}' });
});

test('E2E-22 imports a URL-free template and loads it into New rule', async ({ extension }) => {
  const page = extension.extensionPage;
  await page.goto(`chrome-extension://${extension.extensionId}/options.html#/templates/new`);
  await expect(page.getByRole('button', { name: 'Import request' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load template' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Import request' }).click();
  const importDialog = page.getByRole('dialog', { name: 'Import request from Chrome' });
  await importDialog
    .getByPlaceholder('Paste the request copied from Chrome DevTools…')
    .fill(`curl 'https://ignored.example/api' -X POST -H 'X-From-Template: loaded'`);
  await importDialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByLabel('Header name')).toHaveValue('X-From-Template');
  await page.getByRole('button', { name: 'Save template' }).click();

  await expect
    .poll(async () => {
      const template = (await extension.state()).userTemplates[0];
      return {
        mode: template?.rule.condition.urlMatchMode,
        url: template?.rule.condition.urlValue,
      };
    })
    .toEqual({ mode: 'all_granted', url: '' });

  await page.goto(`chrome-extension://${extension.extensionId}/options.html#/rule/new`);
  await page.getByRole('button', { name: 'Load template' }).click();
  const templateDialog = page.getByRole('dialog', { name: 'Load template' });
  await expect(templateDialog.getByText('Disable cache', { exact: true })).toBeVisible();
  await templateDialog.getByRole('button', { name: 'POST request' }).click();
  await expect(templateDialog).toHaveCount(0);
  await expect(page.getByLabel('Header name')).toHaveValue('X-From-Template');
  await expect(page.getByLabel('Value', { exact: true })).toHaveValue('loaded');
});
