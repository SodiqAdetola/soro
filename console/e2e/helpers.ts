// Shared steps for the console's journeys: open the startup link, sign in by email code with the
// keyboard only, and check a page with axe (WCAG 2.2 AA).
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export const startUrl = () => process.env.SORO_CONSOLE_E2E_URL!;
export const origin = () => new URL(startUrl()).origin;

export async function signIn(page: Page, email = 'reviewer@example.test') {
  await page.goto(startUrl());
  await page.getByLabel('Email address').focus();
  await page.keyboard.type(email);
  await page.keyboard.press('Enter');
  await page.getByLabel('Code from the email').focus();
  await page.keyboard.type('123456');
  await page.keyboard.press('Enter');
  // Signed in: the sidebar shows the reviewer.
  await expect(page.getByTestId('reviewer-id')).toBeVisible();
}

export async function axeClean(page: Page) {
  // Check what a reader sees: after dialogs and messages have finished fading in.
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running'),
  );
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    r.violations.map(
      (v) => `${v.id}: ${v.nodes.map((n) => `${n.html} ${n.failureSummary}`).join(' | ')}`,
    ),
  ).toEqual([]);
}
