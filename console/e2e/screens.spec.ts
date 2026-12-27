// Screenshot tests for the redesigned console (docs/design/console mockups): the dashboard, the
// two review screens, the draft page's steps and a finished step's completion state (added
// 2026-12-27), wide (1440 px) and narrow (420 px), light and dark, on the e2e fixtures.
// Baselines live in screens.spec.ts-snapshots/ per platform: refresh the macOS ones locally with
// `--update-snapshots`, and the Linux ones with the "Update Linux screenshots" workflow
// (docs/dev/review-console.md "Screenshots").
// SORO_SCREENSHOT_DIR also saves each full page there, for comparing by eye with the mockups.
import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { origin, signIn } from './helpers.ts';

const WIDE = { width: 1440, height: 1000 };
const NARROW = { width: 420, height: 900 };

const SCREENS = [
  {
    name: 'dashboard',
    route: '/',
    ready: (page: Page) => page.getByTestId('next-up'),
  },
  {
    name: 'text-review',
    route: '/c/zz-synthetic-dev/u/u1/text',
    ready: (page: Page) => page.getByRole('region', { name: /^(Learning item|Sentence) / }),
  },
  {
    name: 'audio-review',
    route: '/c/zz-synthetic-dev/u/u2/audio',
    ready: (page: Page) => page.getByRole('region', { name: /^Clip for / }),
  },
  {
    // u1's words and phrases are in review: the steps' states, nothing estimated.
    name: 'draft-steps',
    route: '/owner/c/zz-synthetic-dev/u/u1/draft',
    ready: (page: Page) => page.getByRole('link', { name: 'Review them: Draft words and phrases' }),
  },
  {
    // u3 is released: its text review has nothing waiting, so it shows the completion state.
    name: 'step-done',
    route: '/c/zz-synthetic-dev/u/u3/text',
    ready: (page: Page) =>
      page.getByTestId('step-done').getByRole('link', { name: 'Back to the dashboard' }),
  },
];

async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  // No caret or focus ring left from sign-in.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

for (const scheme of ['light', 'dark'] as const) {
  for (const [size, viewport] of [
    ['wide', WIDE],
    ['narrow', NARROW],
  ] as const) {
    test(`screens, ${size}, ${scheme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      // The maintainer sees everything the mockups show: owner links and the spend meters.
      await signIn(page, 'owner@example.test');
      for (const s of SCREENS) {
        await page.goto(`${origin()}${s.route}`);
        await expect(s.ready(page)).toBeVisible();
        await settle(page);
        const file = `${s.name}-${size}-${scheme}.png`;
        if (process.env.SORO_SCREENSHOT_DIR)
          await page.screenshot({
            path: path.join(process.env.SORO_SCREENSHOT_DIR, file),
            fullPage: true,
          });
        await expect(page).toHaveScreenshot(file, {
          fullPage: true,
          maxDiffPixelRatio: 0.01,
          // The waveform and the session's dates are not part of the layout under test.
          mask: [page.getByTestId('waveform')],
        });
      }
    });
  }
}
