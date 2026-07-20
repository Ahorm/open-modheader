import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node tests/e2e/echo-server.mjs',
    url: 'http://127.0.0.1:32123/health',
    reuseExistingServer: true,
    timeout: 10_000,
  },
  globalSetup: './tests/e2e/global-setup.ts',
});
