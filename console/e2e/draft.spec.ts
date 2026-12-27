// Spec 002 T071 (US4), as the unit's steps (2026-12-27): the maintainer sees the step's estimate
// and cap directly under it before anything is spent; starting needs its own Start. Against
// fixture providers with no key: the start is refused with KEY_UNAVAILABLE, so no live call is
// possible. (The successful run, with the key given only to its paid step, is covered by
// tools/tests/console-server/jobs.test.ts.) Runs after audio-review.spec.ts, which sends one of
// u2's takes back, so u2 has a take to redo.
import { expect, test } from '@playwright/test';
import { axeClean, origin, signIn } from './helpers.ts';

test('the maintainer sees the cost and cap before any spend, and starts explicitly', async ({
  page,
}) => {
  await signIn(page, 'owner@example.test');
  await page.goto(`${origin()}/owner/c/zz-synthetic-dev/u/u2/draft?step=redo`);
  const redo = page.getByTestId('step-redo');
  await expect(page.getByRole('radio', { name: /^4\. Redo requested takes: / })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  const estimate = redo.getByTestId('estimate');
  await expect(estimate.getByText(/^Estimated cost, at most: \$/)).toBeVisible();
  await expect(estimate.getByText(/^Cap tts\.synthesize: \$5\.00/)).toBeVisible();
  await expect(page.getByText(/don.t ask again/i)).toHaveCount(0);
  await axeClean(page);

  // The explicit start: refused here, as there is no key.
  await estimate.getByRole('button', { name: /^Spend up to \$.* and start$/ }).click();
  await expect(page.getByRole('alert')).toContainText('No provider key');
});

test('a reviewer who is not the maintainer cannot open it', async ({ page }) => {
  await signIn(page);
  await page.goto(`${origin()}/owner/c/zz-synthetic-dev/u/u1/draft`);
  await expect(page.getByText('Only the maintainer can open this')).toBeVisible();
});
