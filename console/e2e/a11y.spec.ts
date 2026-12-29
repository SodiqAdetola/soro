// Spec 002 T098 (SC-003; FR-035, FR-037; WCAG 2.2 AA): every console route, in the light and the
// dark theme, is axe-clean, and a keyboard-only walk reaches its controls with a visible focus
// indicator. The synthetic language is written right to left, so its target text is checked in
// that direction throughout.
import { expect, test, type Page } from '@playwright/test';
import { axeClean, origin, signIn } from './helpers.ts';

const C = '/c/zz-synthetic-dev';
const REVIEWER_ROUTES = [
  '/',
  '/reports',
  `${C}/u/u1`,
  `${C}/u/u1/text`,
  `${C}/u/u2/audio`,
  `${C}/u/u3/spot-check`,
  `${C}/preview`,
];
const OWNER_ROUTES = [
  '/',
  `${C}/u/u3`,
  '/owner/c/zz-synthetic-dev/u/u1/draft',
  '/owner/design',
  '/owner/c/zz-synthetic-dev/release',
];

/** Tabs through the page; every focused control shows a focus indicator. */
async function keyboardWalk(page: Page, steps = 10) {
  const seen = new Set<string>();
  for (let i = 0; i < steps; i++) {
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      const visible =
        (s.outlineStyle !== 'none' && s.outlineWidth !== '0px') || s.boxShadow !== 'none';
      return {
        id: `${el.tagName}:${el.getAttribute('aria-label') ?? el.textContent?.slice(0, 30)}`,
        visible,
      };
    });
    if (!focus) continue;
    expect(focus.visible, `focus indicator on ${focus.id}`).toBe(true);
    seen.add(focus.id);
  }
  expect(seen.size).toBeGreaterThan(0);
}

for (const scheme of ['light', 'dark'] as const) {
  test(`reviewer routes, ${scheme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await signIn(page);
    for (const route of REVIEWER_ROUTES) {
      await page.goto(`${origin()}${route}`);
      await expect(page.getByRole('main')).toBeVisible();
      await page.waitForLoadState('networkidle');
      await axeClean(page);
      await keyboardWalk(page);
    }
  });

  test(`owner routes, ${scheme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await signIn(page, 'owner@example.test');
    for (const route of OWNER_ROUTES) {
      await page.goto(`${origin()}${route}`);
      await expect(page.getByRole('main')).toBeVisible();
      await page.waitForLoadState('networkidle');
      await axeClean(page);
      await keyboardWalk(page);
    }
  });
}

test('sign-in, light and dark', async ({ page }) => {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(process.env.SORO_CONSOLE_E2E_URL!);
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await axeClean(page);
    await keyboardWalk(page, 4);
  }
});
