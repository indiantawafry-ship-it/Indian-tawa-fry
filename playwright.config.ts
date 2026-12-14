import { defineConfig, devices } from '@playwright/test';

// QA suite (e2e/). Runs against the local app (npm run dev on :3000), which uses the SAME
// database as the live site: every test only touches tagged QA data on tables 16.x and the
// QA accounts in .env.qa.local, and `node scripts/qa-cleanup.mjs --apply` removes it.
export default defineConfig({
  testDir: './e2e',
  outputDir: './e2e/results',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'e2e/results/report.json' }]],
  use: {
    baseURL: process.env.QA_BASE_URL || 'http://localhost:3000',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    { name: 'api', testMatch: /api\/.*\.spec\.ts/, dependencies: ['setup'] },
    { name: 'desktop', testMatch: /ui\/.*\.spec\.ts/, dependencies: ['setup'], use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 800 } } },
    { name: 'tablet', testMatch: /ui\/.*\.spec\.ts/, dependencies: ['setup'], use: { ...devices['Desktop Chrome'], viewport: { width: 768, height: 1024 }, hasTouch: true } },
    { name: 'mobile', testMatch: /ui\/.*\.spec\.ts/, dependencies: ['setup'], use: { ...devices['Pixel 7'] } },
  ],
});
