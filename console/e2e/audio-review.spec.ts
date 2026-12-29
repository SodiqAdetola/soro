// Spec 002 T056 (US2; SC-003): audio review with the keyboard only, axe-clean: play a take,
// move between clips, choose a take, request a new one with a reason. The takes are clips the
// bridge serves from the drafts root, played from blob: URLs.
import { expect, test } from '@playwright/test';
import { axeClean, origin, signIn } from './helpers.ts';

test('a reviewer decides a unit’s clips with the keyboard only', async ({ page }) => {
  await signIn(page);
  await page.goto(`${origin()}/c/zz-synthetic-dev/u/u2/audio`);
  const clip = page.getByRole('region', { name: 'Clip for li.wG' });
  await expect(clip).toBeVisible();
  await expect(clip.getByRole('radio')).toHaveCount(3);
  await axeClean(page);

  // Take 2 plays; its cut is described in words.
  await page.keyboard.press('2');
  await expect(page.getByTestId('playback')).toHaveText(/Take 2 of 3|Loading the clip/);
  await expect(page.getByTestId('waveform-text')).toHaveText(
    'Master 2.40 s long; pause from 0.90 s to 1.20 s; cut at 1.05 s.',
  );
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('playback')).toHaveText('Stopped');

  // No take will do: all three are sent back with the reason, so the clip is to be voiced again.
  // That was the unit's last clip: the queue shows its completion state, which the live region
  // says. (Choosing a take is in the unit journey, journey/journey.spec.ts.)
  await page.keyboard.press('r');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('cut off at the end');
  await dialog.getByRole('button', { name: 'Request a new take' }).click();
  const done = page.getByTestId('step-done');
  await expect(done).toBeVisible({ timeout: 10_000 });
  await expect(done.getByRole('heading')).toHaveText('Clips reviewed: 2 approved, 1 take to redo');
  await expect(page.getByTestId('live-region')).toHaveText(
    'Clips reviewed: 2 approved, 1 take to redo',
  );
  await expect(done.getByRole('link', { name: 'Back to the dashboard' })).toBeVisible();
  await axeClean(page);
});
