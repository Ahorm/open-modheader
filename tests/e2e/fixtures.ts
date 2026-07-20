import { test as base, chromium, type BrowserContext, type Page } from '@playwright/test';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtensionState, HeaderRule } from '../../src/core/types';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const extensionPath = path.join(projectRoot, '.e2e-extension');

interface StateResponse {
  state: ExtensionState;
}

export class ExtensionHarness {
  context!: BrowserContext;
  extensionPage!: Page;
  extensionId = '';

  constructor(private readonly userDataDir: string) {}

  async start(): Promise<void> {
    const executablePath = process.env.PLAYWRIGHT_CHROME_PATH;
    this.context = await chromium.launchPersistentContext(this.userDataDir, {
      executablePath,
      headless: false,
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
        '--no-first-run',
        '--no-default-browser-check',
      ],
    });

    let worker = this.context.serviceWorkers()[0];
    worker ??= await this.context.waitForEvent('serviceworker', { timeout: 20_000 });
    this.extensionId = new URL(worker.url()).host;
    this.extensionPage = await this.context.newPage();
    await this.extensionPage.goto(`chrome-extension://${this.extensionId}/options.html`);
  }

  async restart(): Promise<void> {
    await this.context.close();
    await this.start();
  }

  async stop(): Promise<void> {
    await this.context.close();
  }

  async reset(): Promise<void> {
    for (const page of this.context.pages()) {
      if (page !== this.extensionPage) await page.close();
    }
    await this.context.clearCookies();
    await this.send('RESET_ALL', { revokePermissions: false });
  }

  async send<T>(type: string, payload: unknown): Promise<T> {
    return this.extensionPage.evaluate(
      async ({ messageType, messagePayload }) => {
        const response = await chrome.runtime.sendMessage({
          version: 1,
          requestId: crypto.randomUUID(),
          type: messageType,
          payload: messagePayload,
        });
        if (!response?.ok) throw new Error(response?.error?.message ?? 'Extension request failed');
        return response.data;
      },
      { messageType: type, messagePayload: payload },
    ) as Promise<T>;
  }

  async state(): Promise<ExtensionState> {
    return (await this.send<StateResponse>('STATE_GET', {})).state;
  }

  async createRule(
    rule: HeaderRule,
    secretValues?: Record<string, string>,
  ): Promise<ExtensionState> {
    const result = await this.send<StateResponse>('RULE_CREATE', { rule, secretValues });
    return result.state;
  }

  async tabId(page: Page): Promise<number> {
    const url = page.url();
    const id = await this.extensionPage.evaluate(async (pageUrl) => {
      const tabs = await chrome.tabs.query({});
      return tabs.find((tab) => tab.url === pageUrl)?.id ?? null;
    }, url);
    if (id === null) throw new Error(`Could not resolve Chrome tab id for ${url}`);
    return id;
  }
}

interface WorkerFixtures {
  extension: ExtensionHarness;
}

export const test = base.extend<object, WorkerFixtures>({
  extension: [
    // Playwright requires fixture dependencies to use an object destructuring pattern.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use, workerInfo) => {
      const userDataDir = path.join(
        projectRoot,
        'test-results',
        `chrome-profile-${workerInfo.workerIndex}`,
      );
      await rm(userDataDir, { recursive: true, force: true });
      await mkdir(userDataDir, { recursive: true });
      const extension = new ExtensionHarness(userDataDir);
      await extension.start();
      await use(extension);
      await extension.stop();
    },
    { scope: 'worker' },
  ],
});

export { expect } from '@playwright/test';
