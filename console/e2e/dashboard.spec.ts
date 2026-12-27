// Spec 002 T061 (US3): the dashboard on the fixture course, axe-clean; counts come from
// `soro status` against the fake backend, and a unit's link opens its review.
import { expect, test } from '@playwright/test';
import { axeClean, signIn } from './helpers.ts';

test('the dashboard shows each unit’s state and leads to its review', async ({ page }) => {
  await signIn(page);
  const table = page.getByRole('table', { name: 'Units of zz-synthetic-dev' });
  await expect(table).toBeVisible();
  await expect(page.getByTestId('unit-u3').getByText('Ready', { exact: true })).toBeVisible();
  await expect(page.getByTestId('unit-u1').getByText('Not ready')).toBeVisible();
  await axeClean(page);
  // Keyboard only: j focuses the first unit's text review, Enter opens it.
  await page.keyboard.press('j');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/c\/zz-synthetic-dev\/u\/u1\/text$/);
});
