import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure' },
  webServer: { command: 'npx vite build && npx vite preview --port 4173 --strictPort', port: 4173, reuseExistingServer: !process.env.CI },
  projects: [
    { name: 'phone', use: devices['Pixel 7'] },
    { name: 'desktop', use: devices['Desktop Chrome'] },
    // Safari's engine, for iPhone. Needs `npx playwright install webkit`, so it is on in CI and opt-in locally.
    ...(process.env.CI || process.env.IPHONE ? [{ name: 'iphone', use: devices['iPhone 15'] }] : []),
  ],
});
