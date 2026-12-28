import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  fullyParallel: true,
  workers: 4,
  reporter: 'list',
  outputDir: 'node_modules/.cache/playwright-results',
});
