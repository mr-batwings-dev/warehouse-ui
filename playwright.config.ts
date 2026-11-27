import { defineConfig, devices } from '@playwright/test'

// The evaluator starts UI + API itself, so there is deliberately no `webServer` here.
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1, // tests share one warehouse database; run serially for deterministic state
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  reporter: [
    ['list'],
    ['json', { outputFile: process.env.PLAYWRIGHT_JSON_OUTPUT_FILE || 'test-results/results.json' }],
  ],
  use: {
    baseURL: process.env.UI_BASE_URL || process.env.BASE_URL || 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})
