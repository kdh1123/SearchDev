import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  webServer: { command: 'node tests/fixtures/server.mjs', port: 4179, reuseExistingServer: true },
  use: { baseURL: 'http://127.0.0.1:4179' },
});
