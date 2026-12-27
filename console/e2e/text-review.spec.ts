// Spec 002 T047 (US1; SC-003): text review with the keyboard only, axe-clean. The decisions go
// through the bridge to `soro review decide` against the fake backend.
import { expect, test } from '@playwright/test';
import { axeClean, origin, signIn } from './helpers.ts';

test('a reviewer decides a unit’s text with the keyboard only', async ({ page }) => {
  await signIn(page);
  await page.goto(`${origin()}/c/zz-synthetic-dev/u/u1/text`);
  const first = page.getByRole('region', { name: /^(Learning item|Sentence) / });
  await expect(first).toBeVisible();
  await axeClean(page);
  const firstName = await first.getAttribute('aria-label');

  // Approve the first entry; focus moves to the next.
  await page.keyboard.press('a');
  await expect(page.getByTestId('live-region')).toHaveText(
    `Approved ${firstName!.split(' ').at(-1)}`,
  );
  const second = page.getByRole('region', { name: /^(Learning item|Sentence) / });
  await expect(second).not.toHaveAttribute('aria-label', firstName!);
  await expect(second).toBeFocused();

  // Request changes on the next, with a reason, from the keyboard.
  const secondName = await second.getAttribute('aria-label');
  await page.keyboard.press('r');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await axeClean(page);
  await page.keyboard.type('marks are wrong');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('live-region')).toHaveText(
    `Changes requested on ${secondName!.split(' ').at(-1)}`,
  );

  // The keyboard help lists the shortcuts.
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await axeClean(page);
  await page.keyboard.press('Escape');
});
