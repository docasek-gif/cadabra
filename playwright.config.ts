import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  reporter: 'list',
  use: { baseURL: 'http://localhost:4173' },
  // The service worker only exists in a production build, so test the built app.
  webServer: {
    command: 'npm run build && npm run preview',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: /screens\.spec/ },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, testIgnore: /screens\.spec/ },
    // Screenshots for docs/screenshots, at iPad landscape size like the mockups.
    // Only run on demand: npm run screens
    {
      name: 'screens',
      testMatch: /screens\.spec/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1194, height: 834 } },
    },
  ],
});
