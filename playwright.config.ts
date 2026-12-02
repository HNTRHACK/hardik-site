// Acceptance tests against the built site: npm run build && npm test
import { defineConfig } from '@playwright/test';

const baseURL = process.env.BASE_URL ?? 'http://localhost:4399';

export default defineConfig({
  testDir: 'tests',
  workers: 3,
  reporter: 'list',
  use: { baseURL, channel: 'chrome' },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
    { name: 'laptop', use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: { command: 'npx astro preview --port 4399', url: baseURL, reuseExistingServer: true },
});
