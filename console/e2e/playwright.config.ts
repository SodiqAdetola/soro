// End-to-end and accessibility tests for the review console (spec 002 T015; research D16): the
// built static export served by `soro console` on 127.0.0.1, against the e2e fixture set
// (tools/tests/fixtures/console, T030): the zz-synthetic dev course and a fake backend. No
// backend credential and no provider key are used. global-setup.ts builds nothing: run
// `pnpm --filter @soro/console build` first (CI does). Tests open the token URL that
// global-setup.ts reads from `soro console` (SORO_CONSOLE_E2E_URL); workers start after it runs.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.ts',
  // Its own configuration and backend (journey/playwright.config.ts).
  testIgnore: '**/journey/**',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  globalSetup: './global-setup.ts',
  use: {
    trace: 'retain-on-failure',
    viewport: { width: 1280, height: 800 },
  },
  // Screenshots first, on the fixtures as global-setup.ts makes them: the journeys after them
  // record decisions that change what the screens show.
  snapshotPathTemplate: '{testDir}/{testFileName}-snapshots/{arg}-{platform}{ext}',
  projects: [
    {
      name: 'screens',
      testMatch: '**/screens.spec.ts',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'chromium',
      testIgnore: ['**/screens.spec.ts', '**/journey/**'],
      dependencies: ['screens'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
  ],
});
