// The console's usability and accessibility pass (spec 002, added 2026-12-27; contracts/console-ui.md
// "Interaction"): pages scroll with the wheel at every window size and nothing is clipped; a skip
// link leads past the sidebar; the theme can be chosen (Light, Dark, System) and is remembered;
// whole unit rows open their next step, with hover feedback; icon-only buttons have tooltips;
// Escape closes every dialog; dialogs stay in view on a scrolled page.
import { expect, test, type Page } from '@playwright/test';
import { origin, signIn } from './helpers.ts';

const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

test('pages scroll with the wheel at narrow and wide sizes, to their last line', async ({
  page,
}) => {
  await signIn(page, 'owner@example.test');
  for (const size of [
    { width: 420, height: 700 },
    { width: 1440, height: 700 },
  ]) {
    await page.setViewportSize(size);
    for (const [route, last] of [
      ['/', 'unit-u3'],
      ['/c/zz-synthetic-dev/u/u1/text', 'shortcut-legend'],
    ] as const) {
      await page.goto(`${origin()}${route}`);
      await expect(page.getByTestId(last)).toBeAttached();
      await page.waitForLoadState('networkidle');
      await page.mouse.move(size.width / 2, size.height / 2);
      for (let i = 0; i < 40; i++) await page.mouse.wheel(0, 400);
      await expect.poll(() => scrollY(page)).toBeGreaterThan(0);
      await expect(page.getByTestId(last)).toBeInViewport();
      // Nothing on the page scrolls on its own and hides content.
      const clipped = await page.evaluate(() =>
        [...document.querySelectorAll('body *')]
          .filter((el) => {
            const s = getComputedStyle(el);
            return (
              (s.overflowY === 'hidden' || s.overflowY === 'clip') &&
              el.scrollHeight > el.clientHeight + 2 &&
              el.clientHeight > 40
            );
          })
          .map((el) => el.outerHTML.slice(0, 80)),
      );
      expect(clipped).toEqual([]);
    }
  }
});

test('a skip link is the first stop and moves focus to the page’s content', async ({ page }) => {
  await signIn(page);
  await page.goto(`${origin()}/`);
  await page.getByTestId('next-up').waitFor();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
});

test('the theme can be chosen in the sidebar, follows the system by default, and is remembered', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await signIn(page);
  const group = page.getByRole('radiogroup', { name: 'Theme' });
  await expect(group.getByRole('radio', { name: 'System' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  const bg = () =>
    page.evaluate(
      () => getComputedStyle(document.querySelector('[data-testid="frame"]')!).backgroundColor,
    );
  const light = await bg();
  await group.getByRole('radio', { name: 'Dark' }).click();
  await expect.poll(bg).not.toBe(light);
  const dark = await bg();
  await page.reload();
  await page.getByRole('radiogroup', { name: 'Theme' }).waitFor();
  await expect(page.getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true');
  await expect.poll(bg).toBe(dark);
  // System follows the operating system.
  await page.getByRole('radio', { name: 'System' }).click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(bg).toBe(dark);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(bg).toBe(light);
});

test('a whole unit row opens its next step, with hover feedback; icon buttons have tooltips', async ({
  page,
}) => {
  await signIn(page);
  const row = page.getByTestId('unit-u1');
  await row.waitFor();
  const before = await row.evaluate((el) => getComputedStyle(el).backgroundColor);
  await row.hover({ position: { x: 40, y: 20 } });
  await expect
    .poll(() => row.evaluate((el) => getComputedStyle(el).backgroundColor))
    .not.toBe(before);
  expect(await row.evaluate((el) => getComputedStyle(el).cursor)).toBe('pointer');
  const more = row.getByRole('button', { name: 'More actions for Unit 1' });
  await more.hover();
  await expect(page.getByRole('tooltip')).toHaveText('More actions for Unit 1');
  await row.click({ position: { x: 40, y: 20 } });
  await expect(page).toHaveURL(/\/c\/zz-synthetic-dev\/u\/u1\/text$/);
});

test('Escape closes dialogs, and a dialog stays in view on a scrolled page', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 600 });
  await signIn(page, 'owner@example.test');
  await page.goto(`${origin()}/owner/c/zz-synthetic-dev/u/u1/draft`);
  // (The fixture course has no plan, so voicing is the run it can estimate.)
  await page
    .getByRole('radio', { name: 'Voice the unit’s approved texts that have no clip' })
    .click();
  await page.mouse.wheel(0, 2000);
  await page.getByRole('button', { name: 'Estimate the cost' }).click();
  const dialog = page.getByRole('dialog', { name: 'Start this run?' });
  await expect(dialog).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  // The keyboard help, from anywhere.
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
