// Spec 002 Phase 3 checkpoint: open the link `soro console` printed, sign in by email code, see the
// reviewer's courses; the page is axe-clean (WCAG 2.2 AA) at each step, and the console token
// leaves the address bar at once.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const startUrl = () => process.env.SORO_CONSOLE_E2E_URL!;

async function axeClean(page: import('@playwright/test').Page) {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    r.violations.map(
      (v) => `${v.id}: ${v.nodes.map((n) => n.html + ' ' + n.failureSummary).join(' | ')}`,
    ),
  ).toEqual([]);
}

test('a reviewer signs in with an email code and sees their courses', async ({ page }) => {
  await page.goto(startUrl());
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(page.url()).not.toContain('console-token');
  await axeClean(page);
  await page.getByLabel('Email address').fill('reviewer@example.test');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/We sent a code to reviewer@example.test/)).toBeVisible();
  await page.getByLabel('Code from the email').fill('123456');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'zz-synthetic-dev', level: 1 })).toBeVisible();
  await expect(page.getByTestId('reviewer-id')).toHaveText('rev-zz-01');
  await axeClean(page);
});

test('without the startup link, the console says to open it', async ({ page }) => {
  await page.goto(new URL(startUrl()).origin + '/');
  await expect(page.getByText('Open the link printed by soro console')).toBeVisible();
});
