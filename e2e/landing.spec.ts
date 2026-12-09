// The landing page: hero, the live Retry Storm demo, calls to action; plus the global theme
// toggle, the shortcuts help and the small-screen notice in the editor.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

test('landing: the live demo runs and switches to the fixed design @smoke', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Backend system design simulator',
    }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the sandbox' }).first()).toHaveAttribute(
    'href',
    '/play',
  );
  await expect(page.getByRole('link', { name: 'Try a challenge' }).first()).toHaveAttribute(
    'href',
    '/challenges',
  );

  const demo = page.getByRole('figure', { name: 'Live simulation of the Retry Storm demo' });
  await demo.scrollIntoViewIfNeeded();
  // The run advances on its own and reports how many requests succeed.
  const clock = demo.getByTestId('demo-clock');
  await expect
    .poll(async () => (await clock.textContent()) ?? '', { timeout: 30_000 })
    .toMatch(/^0:0[2-9]|^0:[1-9]|^1:/);
  await expect(demo.getByTestId('demo-success')).toBeVisible();
  await expect(demo.getByTestId('demo-success')).toHaveText(/^\d+%$/);

  const after = demo.getByRole('button', { name: 'After the fix' });
  await after.click();
  await expect(after).toHaveAttribute('aria-pressed', 'true');
  await expect(demo.getByRole('button', { name: 'Before' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );

  await demo.getByRole('button', { name: 'Pause the demo' }).click();
  await expect(demo.getByRole('button', { name: 'Play the demo' })).toBeVisible();
});

// <html> also carries the landing hero's entrance classes, so check the theme class itself
// and that the other theme is gone.
const LIGHT = /(^|\s)light(\s|$)/;
const DARK = /(^|\s)dark(\s|$)/;
async function expectTheme(page: Page, theme: 'light' | 'dark') {
  const html = page.locator('html');
  await expect(html).toHaveClass(theme === 'light' ? LIGHT : DARK);
  await expect(html).not.toHaveClass(theme === 'light' ? DARK : LIGHT);
}

test('the dark theme persists across reloads', async ({ page }) => {
  await page.goto('/');
  await expectTheme(page, 'light');
  await page.getByRole('button', { name: 'Switch to the dark theme' }).click();
  await expectTheme(page, 'dark');
  await page.reload();
  await expectTheme(page, 'dark');
  await page.getByRole('button', { name: 'Switch to the light theme' }).click();
  await expectTheme(page, 'light');
});

test('? opens the keyboard shortcuts', async ({ page }) => {
  await page.goto('/challenges');
  await expect(page.getByRole('heading', { level: 1, name: 'Challenges' })).toBeVisible();
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Play or pause the run');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('the editor asks for a larger screen below 1024 px', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto('/play');
  await expect(page.getByText(/needs a larger screen/)).toBeVisible();
});
