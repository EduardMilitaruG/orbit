import { defineConfig, devices } from '@playwright/test';

const PORT = 4790;
// CHROME_PATH lets a local run use an already-installed Chromium (CI installs Playwright's own).
const launchOptions = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {};
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false, // one shared sandbox server: tests run in order
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure', screenshot: 'only-on-failure', launchOptions },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } }, testIgnore: /mobile\.spec\.mjs/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /mobile\.spec\.mjs/ },
  ],
  webServer: {
    command: 'node tests/e2e/serve-sandbox.mjs',
    url: `http://127.0.0.1:${PORT}/api/bots`,
    env: { E2E_PORT: String(PORT) },
    reuseExistingServer: false,
    timeout: 30000,
  },
});
