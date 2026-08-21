import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  webServer: [
    { command: 'node tests/fixtures/server.mjs', port: 4179, reuseExistingServer: true },
    // 접근성·반응형 검사는 preview.html의 고정 데이터를 대상으로 실행합니다.
    {
      // vite 기본값은 localhost(IPv6)라서 Playwright가 확인하는 127.0.0.1과 어긋납니다.
      command: 'npx vite --host 127.0.0.1 --port 4180 --strictPort',
      port: 4180,
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
  use: { baseURL: 'http://127.0.0.1:4179' },
});
