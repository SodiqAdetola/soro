// Spec 002 T081 (US6; FR-028a): the maintainer accepts a learner's answer. A marked answer passes
// its checks and is approved on the same screen, which resolves its reports; an answer that fails
// a check (the synthetic bundle's stub validator fails text containing FAIL) waits in the review
// queue and its reports stay open. axe-clean.
import { expect, test } from '@playwright/test';
import { axeClean, origin, signIn } from './helpers.ts';

test('accept-answer: approved when its checks pass, queued when one fails', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await page.goto(`${origin()}/reports`);
  const typed = page.getByRole('region', { name: 'Exercise l1.e03' });
  await expect(typed).toBeVisible();
  await expect(typed.getByText('2 reports')).toBeVisible();
  await axeClean(page);

  // Passing: the typed answer with its marks added.
  await typed.getByRole('button', { name: 'Accept an answer' }).click();
  const field = typed.getByLabel('Answer to accept (add the marks it should have)');
  await expect(field).toHaveValue('בכ');
  await field.fill('בָּכָ');
  await typed.getByRole('button', { name: 'Submit and check' }).click();
  await expect(typed.getByText(/^Checks on /)).toBeVisible();
  await typed.getByRole('button', { name: 'Approve the answer' }).click();
  await expect(page.getByTestId('live-region')).toHaveText(
    'Answer approved; its reports are resolved.',
  );
  await expect(page.getByRole('region', { name: 'Exercise l1.e03' })).toHaveCount(0);

  // Failing: the synthetic language's test validator fails text containing FAIL; it waits in
  // the queue, and the reports stay open.
  const other = page.getByRole('region', { name: 'Exercise l4.e03' });
  await other.getByRole('button', { name: 'Accept an answer' }).click();
  await other.getByLabel('Answer to accept (add the marks it should have)').fill('FAIL');
  await other.getByRole('button', { name: 'Submit and check' }).click();
  await expect(
    other.getByText(/A check failed, so the answer is in the review queue/),
  ).toBeVisible();
  await expect(other.getByRole('button', { name: 'Approve the answer' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Exercise l4.e03' })).toBeVisible();
});
