// M4 end to end: log in, save a design, run it with a live fault, share the run, replay
// the link in a fresh browser context (identical results), then fork it.
// Needs the API and Postgres (`pnpm db:up`); the config starts the API.
import { expect, test, type Page } from '@playwright/test';
import {
  failOnErrors,
  loadPreset,
  openPlay,
  play,
  setSpeed,
  simSeconds,
  waitForStatus,
} from './helpers';

async function devLogin(page: Page, username: string): Promise<void> {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Development login (no password)').fill(username);
  await dialog.getByRole('button', { name: 'Dev login' }).click();
  await expect(page.getByTestId('current-user')).toContainText(username);
}

const results = (page: Page) => page.getByTestId('results');

test('save, share and replay a run exactly, then fork it @db', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const run = Date.now().toString(36);
  const errors = failOnErrors(page);

  // Owner: log in from the header and save the Hockey Stick demo to their account.
  await openPlay(page);
  await loadPreset(page, 'The Hockey Stick');
  await page.getByRole('button', { name: 'Log in' }).click();
  await devLogin(page, `e2e-owner-${run}`);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/designs\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('save-state')).toHaveText('Saved');

  // Run, crash the API mid-run (a live fault), finish at max speed.
  await setSpeed(page, '2');
  await play(page);
  await expect.poll(() => simSeconds(page), { timeout: 30_000 }).toBeGreaterThan(8);
  await page.getByRole('button', { name: 'Chaos actions for API' }).click();
  await page.getByRole('menuitem', { name: 'Crash all' }).click();
  await setSpeed(page, 'max');
  await waitForStatus(page, 'done', 120_000);
  await page.getByRole('tab', { name: /Results/ }).click();
  const original = await results(page).innerText();
  expect(original).toMatch(/Success ratio/);

  // Share the finished run (seed + the live crash as a scheduled fault).
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const shareUrl = page.getByTestId('share-url');
  await expect(shareUrl).toHaveValue(/\/s\/[0-9A-Za-z]{10}$/);
  const url = await shareUrl.inputValue();

  // Viewer: a fresh context (no cookies, no local storage) replays the link.
  const viewerContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const viewer = await viewerContext.newPage();
  const viewerErrors = failOnErrors(viewer);
  await viewer.goto(url);
  await expect(viewer.getByTestId('shared-by')).toContainText(`e2e-owner-${run}`);
  await setSpeed(viewer, 'max');
  await play(viewer);
  await waitForStatus(viewer, 'done', 120_000);
  await viewer.getByRole('tab', { name: /Results/ }).click();
  expect(await results(viewer).innerText()).toBe(original);

  // Fork: anonymous viewers are asked to log in first, then get their own copy.
  await viewer.getByRole('button', { name: 'Fork' }).click();
  await devLogin(viewer, `e2e-viewer-${run}`);
  await viewer.getByRole('button', { name: 'Fork' }).click();
  await expect(viewer).toHaveURL(/\/designs\/[0-9a-f-]{36}$/);
  await expect(viewer.getByTestId('save-state')).toHaveText('Saved');
  await expect(viewer.getByTestId('current-user')).toContainText(`e2e-viewer-${run}`);

  await viewerContext.close();
  expect(errors).toEqual([]);
  expect(viewerErrors).toEqual([]);
});
