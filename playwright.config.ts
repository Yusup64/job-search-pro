import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.e2e.ts',
  workers: 1,
  timeout: 45_000,
  outputDir: process.env.JOB_SEARCH_TEST_OUTPUT ?? 'test-results',
  reporter: 'list',
})
