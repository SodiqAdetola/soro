// Spec 002 T061 (US3): the dashboard on the fixture course, axe-clean; each unit's step comes
// from `soro status` against the fake backend, and a unit's action opens its review.
import { expect, test } from '@playwright/test';
import { axeClean, signIn } from './helpers.ts';

test('the dashboard shows each unit’s state and leads to its review', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Section 1' })).toBeVisible();
  await expect(
    page.getByTestId('unit-u1').getByRole('img', {
      name: /^Unit 1: Review text, Words and phrases in review · \d+ waiting · Next: review them$/,
    }),
  ).toBeVisible();
  await expect(page.getByTestId('next-up')).toContainText('Finish reviewing Unit 1');
  await axeClean(page);
  // Keyboard only: j focuses the first unit, Enter opens its page, whose one button is the review.
  await page.keyboard.press('j');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/c\/zz-synthetic-dev\/u\/u1$/);
  await expect(page.getByTestId('check-items')).toContainText('Waiting for you');
  await page.getByTestId('unit-next').click();
  await expect(page).toHaveURL(/\/c\/zz-synthetic-dev\/u\/u1\/text$/);
  await expect(page.getByTestId('unit-steps')).toContainText('You are here');
});
