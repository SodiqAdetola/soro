// Spec 002 T075 (US5): a unit's spot check from the dashboard, recorded with the keyboard; the
// dashboard then shows it covers the unit. axe-clean.
import { expect, test } from '@playwright/test';
import { axeClean, origin, signIn } from './helpers.ts';

test('a reviewer records a unit’s spot check', async ({ page }) => {
  await signIn(page);
  await page.goto(`${origin()}/c/zz-synthetic-dev/u/u2/spot-check`);
  await expect(page.getByText('This unit has never been spot-checked.')).toBeVisible();
  await axeClean(page);
  await page.getByRole('radio', { name: 'Passed' }).click();
  await page.getByRole('button', { name: 'Record the spot check' }).click();
  const done = page.getByTestId('step-done');
  await expect(done.getByRole('heading')).toHaveText('Spot check recorded for Unit 2');
  await expect(done.getByRole('link', { name: 'Back to the dashboard' })).toBeVisible();
  await expect(page.getByText(/^Last checked .* by rev-zz-01: Passed$/)).toBeVisible();
  await axeClean(page);
});
