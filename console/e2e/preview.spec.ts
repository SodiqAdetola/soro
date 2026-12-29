// Spec 002 T090 (US8; FR-031, FR-032): a lesson played in the preview makes no write request of any
// kind, to the console server or the backend. axe-clean.
import { expect, test } from '@playwright/test';
import { axeClean, origin, signIn } from './helpers.ts';

test('previewing a lesson records nothing', async ({ page }) => {
  await signIn(page);
  const writes: string[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.method() !== 'OPTIONS') writes.push(`${r.method()} ${r.url()}`);
  });
  await page.goto(`${origin()}/c/zz-synthetic-dev/preview`);
  await expect(page.getByRole('heading', { name: 'Preview: zz-synthetic-dev' })).toBeVisible();
  await axeClean(page);
  await page.getByRole('link', { name: 'Lesson l1' }).click();
  await expect(page.getByRole('progressbar')).toBeVisible();
  // As a new learner, the unit's first Tip opens before the first exercise.
  await page.getByRole('button', { name: 'Got it' }).click();
  // The first exercise: pick an option and check it.
  await page.getByRole('main').getByRole('radio').first().click();
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible();
  expect(writes).toEqual([]);
});
