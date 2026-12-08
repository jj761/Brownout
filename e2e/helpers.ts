import { expect, type Page } from '@playwright/test';

/** Sim time shown by the run clock, in seconds ("1:05.3 / 1:30.0" → 65.3). */
export async function simSeconds(page: Page): Promise<number> {
  const text = (await page.getByTestId('sim-clock').textContent()) ?? '';
  const m = /(\d+):(\d+(?:\.\d+)?)/.exec(text);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
}

/** Fails the test on uncaught page errors and console errors. */
export function failOnErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  return errors;
}

export async function openPlay(page: Page, query = ''): Promise<void> {
  await page.goto(`/play${query}`);
  await expect(page.getByTestId('sim-clock')).toBeVisible();
}

export async function loadPreset(page: Page, title: string): Promise<void> {
  await page.getByRole('region', { name: 'Demos' }).getByRole('button', { name: title }).click();
  await expect(page.getByRole('region', { name: `${title} explanation` })).toBeVisible();
}

export async function setSpeed(page: Page, speed: string): Promise<void> {
  await page.getByLabel('Speed').selectOption(speed);
}

export async function play(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
}

export async function waitForStatus(page: Page, status: string, timeout = 60_000): Promise<void> {
  await expect(page.getByTestId('sim-status')).toHaveAttribute('data-status', status, { timeout });
}

/**
 * Completes the open login dialog with a development login. A production web build has no
 * dev-login form, so against one (a local `pnpm start` with DEV_LOGIN=true) the helper logs
 * in through the API and reloads the page to pick up the session.
 */
export async function devLogin(page: Page, username: string): Promise<void> {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const field = dialog.getByLabel('Development login (no password)');
  if ((await field.count()) > 0) {
    await field.fill(username);
    await dialog.getByRole('button', { name: 'Dev login' }).click();
  } else {
    const origin = new URL(page.url()).origin;
    const res = await page.request.post('/api/auth/dev-login', {
      data: { username },
      headers: { Origin: origin },
    });
    expect(res.status(), 'dev-login must be enabled on the server').toBe(200);
    await page.reload();
  }
  await expect(page.getByTestId('current-user')).toContainText(username);
}
