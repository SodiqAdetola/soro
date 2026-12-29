// The guided workflow on the real bridge (added 2026-12-27): every unit row says where the unit
// stands and what comes next; the draft page lists the unit's steps in order with their states,
// and a finished step opens again only behind a warning; a finished review queue shows its
// completion state with the next step and the way back to the dashboard. axe-clean. Runs after
// the other journeys (they decide some of u1 and u2); the paid runs themselves need a provider
// key, which e2e never has, so the full click-through is console/tests/workflow.test.tsx.
import { expect, test } from '@playwright/test';
import { axeClean, origin, signIn } from './helpers.ts';

test('each unit row says where it stands and what comes next', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await page.goto(`${origin()}/`);
  await expect(page.getByTestId('next-up')).toBeVisible();
  for (const id of ['u1', 'u2', 'u3'])
    await expect(page.getByTestId(`where-${id}`)).not.toBeEmpty();
  // u1 still has text in review.
  await expect(page.getByTestId('where-u1')).toHaveText(
    /in review · \d+ waitingNext: review them$/,
  );
});

test('the draft page lists the unit’s steps; a finished one opens only behind a warning', async ({
  page,
}) => {
  await signIn(page, 'owner@example.test');
  await page.goto(`${origin()}/owner/c/zz-synthetic-dev/u/u3/draft`);
  const steps = page.getByRole('radiogroup', { name: 'Steps for this unit' });
  await expect(steps.getByRole('radio')).toHaveCount(4);
  await expect(steps.getByRole('radio').first()).toHaveAttribute(
    'aria-label',
    /^1\. Draft words and phrases: Done · \d+ approved$/,
  );
  await axeClean(page);
  await page.getByRole('button', { name: 'Draft words and phrases again' }).click();
  const dialog = page.getByRole('dialog', {
    name: /^Replace \d+ approved words? (and|or) phrases?\?$/,
  });
  await expect(dialog).toContainText('stays in the course until you have approved its replacement');
  await expect(dialog.getByRole('button', { name: 'Yes, draft again' })).toBeDisabled();
  await axeClean(page);
  await page.getByRole('button', { name: 'Keep what’s there' }).click();
  await expect(dialog).toHaveCount(0);
});

test('a finished review queue shows its completion state and the next step', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await page.goto(`${origin()}/c/zz-synthetic-dev/u/u2/audio`);
  // Decide whatever is left, until the queue is finished.
  const done = page.getByTestId('step-done');
  for (let i = 0; i < 10 && !(await done.isVisible()); i++) {
    const clip = page.getByRole('region', { name: /^Clip for / });
    if (!(await clip.isVisible())) break;
    await page.keyboard.press('a');
    await page.waitForTimeout(6000); // past the Undo hold
  }
  await expect(done).toBeVisible({ timeout: 15_000 });
  await expect(done.getByRole('heading')).toHaveText(/approved|Nothing is waiting/);
  await expect(done.getByRole('link', { name: 'Back to the dashboard' })).toHaveAttribute(
    'href',
    '/',
  );
  await axeClean(page);
});
