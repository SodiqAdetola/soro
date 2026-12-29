// Spec 002 T093 (US9): with no release signing key on this machine, a prod build is refused by
// `pack build` itself, and the console shows that refusal as it is: nothing can be published.
import { expect, test } from '@playwright/test';
import { axeClean, origin, signIn } from './helpers.ts';

test('a build the commands refuse cannot be published', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await page.goto(`${origin()}/owner/c/zz-synthetic-dev/release`);
  await expect(page.getByRole('heading', { name: 'Release zz-synthetic-dev' })).toBeVisible();
  await page.getByRole('button', { name: 'Build and check' }).click();
  await expect(page.getByRole('alert')).toContainText('nothing can be published');
  await expect(page.getByRole('button', { name: 'Publish' })).toHaveCount(0);
  await axeClean(page);
});
