// Spec 002 T047 (US1; SC-003): text review with the keyboard only, axe-clean. The decisions go
// through the bridge to `soro review decide` against the fake backend.
import { expect, test, type Locator } from '@playwright/test';
import { axeClean, origin, signIn } from './helpers.ts';

/** The text an entry is named by in messages: its own, in the target language. */
const textOf = (entry: Locator) => entry.locator('[lang][dir="rtl"]').first().innerText();

test('a reviewer decides a unit’s text with the keyboard only', async ({ page }) => {
  await signIn(page);
  await page.goto(`${origin()}/c/zz-synthetic-dev/u/u1/text`);
  const first = page.getByRole('region', { name: /^(Learning item|Sentence) / });
  await expect(first).toBeVisible();
  await axeClean(page);
  const firstName = await first.getAttribute('aria-label');
  const firstText = await textOf(first);

  // Approve the first entry; focus moves to the next at once, and the decision is held for
  // Undo for a few seconds before it is recorded.
  await page.keyboard.press('a');
  await expect(page.getByTestId('undo-bar')).toBeVisible();
  await axeClean(page);
  await expect(page.getByTestId('live-region')).toHaveText(`Approved “${firstText}”`, {
    timeout: 10_000,
  });
  const second = page.getByRole('region', { name: /^(Learning item|Sentence) / });
  await expect(second).not.toHaveAttribute('aria-label', firstName!);
  await expect(second).toBeFocused();

  // Request changes on the next, with a reason, from the keyboard.
  const secondText = await textOf(second);
  await page.keyboard.press('r');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await axeClean(page);
  await page.keyboard.type('marks are wrong');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('live-region')).toHaveText(`Changes requested on “${secondText}”`, {
    timeout: 10_000,
  });

  // Undo before it is recorded: the entry comes back and nothing is recorded.
  const third = page.getByRole('region', { name: /^(Learning item|Sentence) / });
  const thirdName = await third.getAttribute('aria-label');
  const thirdText = await textOf(third);
  await page.keyboard.press('a');
  await expect(page.getByTestId('undo-bar')).toBeVisible();
  await page.keyboard.press('u');
  await expect(page.getByTestId('undo-bar')).toHaveCount(0);
  await expect(page.getByRole('region', { name: /^(Learning item|Sentence) / })).toHaveAttribute(
    'aria-label',
    thirdName!,
  );
  await expect(page.getByTestId('live-region')).toHaveText(
    `Undone: nothing was recorded for “${thirdText}”.`,
  );

  // The keyboard help lists the shortcuts.
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await axeClean(page);
  await page.keyboard.press('Escape');
});
