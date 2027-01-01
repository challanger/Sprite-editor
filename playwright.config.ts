import { defineConfig, devices } from '@playwright/test';

// Set CHROMIUM_PATH to test with a Chromium that is already installed, where Playwright cannot download its own.
const launchOptions = { executablePath: process.env.CHROMIUM_PATH };

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:4173', serviceWorkers: 'block', trace: 'retain-on-failure' },
  webServer: { command: 'npx vite build && npx vite preview --port 4173 --strictPort', port: 4173, reuseExistingServer: !process.env.CI },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'], launchOptions } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], launchOptions } },
    // Safari's engine, for iPhone. Needs `npx playwright install webkit`, so it is on in CI and opt-in locally.
    ...(process.env.CI || process.env.IPHONE ? [{ name: 'iphone', use: devices['iPhone 15'] }] : []),
  ],
});
