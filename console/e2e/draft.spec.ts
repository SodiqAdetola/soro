// Spec 002 T071 (US4): the maintainer estimates a run and sees its cost and cap before anything
// is spent; cancelling sends nothing; starting needs the explicit confirmation. Against fixture
// providers with no key: the start is refused with KEY_UNAVAILABLE, so no live call is possible.
// (The successful run, with the key given only to its paid step, is covered by
// tools/tests/console-server/jobs.test.ts.)
import { expect, test } from '@playwright/test';
import { axeClean, origin, signIn } from './helpers.ts';

test('the maintainer sees the cost and cap before any spend, and confirms explicitly', async ({
  page,
}) => {
  await signIn(page, 'owner@example.test');
  await page.goto(`${origin()}/owner/c/zz-synthetic-dev/u/u1/draft`);
  await page
    .getByRole('radio', { name: 'Voice the unit’s approved texts that have no clip' })
    .click();
  await page.getByRole('button', { name: 'Estimate the cost' }).click();
  const dialog = page.getByRole('dialog', { name: 'Start this run?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/^Estimated cost, at most: \$/)).toBeVisible();
  await expect(dialog.getByText(/^Cap tts\.synthesize: \$5\.00/)).toBeVisible();
  await expect(dialog.getByText(/don.t ask again/i)).toHaveCount(0);
  await axeClean(page);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();

  // A new estimate, then the explicit start: refused here, as there is no key.
  await page.getByRole('button', { name: 'Estimate the cost' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Spend up to \$.* and start$/ })
    .click();
  await expect(page.getByRole('alert')).toContainText('No provider key');
});

test('a reviewer who is not the maintainer cannot open it', async ({ page }) => {
  await signIn(page);
  await page.goto(`${origin()}/owner/c/zz-synthetic-dev/u/u1/draft`);
  await expect(page.getByText('Only the maintainer can open this')).toBeVisible();
});
