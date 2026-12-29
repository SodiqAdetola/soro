// The unit journey (spec 002 FR-045, T128): one designed unit of a synthetic course, taken from its
// approved plan to built packs through the real console, on the real migrations and policies
// (scripts/test-stack.mjs), with a messy history. Only the AI and voice providers are fake. Run
// `pnpm --filter @soro/console build` first, then `pnpm --filter @soro/console journey`. Needs
// Docker and the Supabase CLI. It empties the test stack, never your own local backend.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: 'journey.spec.ts',
  workers: 1,
  retries: 0,
  timeout: 10 * 60_000,
  expect: { timeout: 20_000 },
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 800 },
    actionTimeout: 20_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
