import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 2 : 0,
  workers: process.env['CI'] ? 1 : undefined,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4335',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'desktop-chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'mobile-chromium',
      use: { ...devices['Pixel 7'] },
    },
  ],
  webServer: {
    command: process.env['RITVENA_PRODUCTION_E2E']
      ? 'npm run build && python3 -m http.server 4335 --bind 127.0.0.1 --directory dist/ritvena/browser'
      : 'npm run start -- --host 127.0.0.1 --port 4335',
    url: 'http://127.0.0.1:4335',
    reuseExistingServer: !process.env['CI'],
    timeout: 120000,
  },
});
