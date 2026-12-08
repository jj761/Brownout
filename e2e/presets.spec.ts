// Every demo and its fixed variant runs live at 10× and then to completion (M3 DoD).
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

const PRESETS = [
  'The Hockey Stick',
  'Retry Storm',
  'Thundering Herd',
  'Gray Failure',
  'Queue to the Rescue',
];

/** Runs live at 10×, then the rest at max speed, and checks the results card. */
async function runVariant(page: Page): Promise<void> {
  await setSpeed(page, '10');
  await play(page);
  const t0 = await simSeconds(page);
  // 12 s of sim time needs ~1.2 s at a full 10×. The wall-clock budget is generous
  // because the heavier demos drop below 10× when the API and dev servers share the
  // CPU; this checks the live run makes progress faster than real time, not the speed.
  await expect
    .poll(async () => (await simSeconds(page)) - t0, { timeout: 8000 })
    .toBeGreaterThan(12);
  await setSpeed(page, 'max');
  await waitForStatus(page, 'done', 90_000);
  await page.getByRole('tab', { name: 'Results' }).click();
  await expect(page.getByTestId('results')).toContainText('Success ratio');
}

for (const title of PRESETS) {
  test(`preset: ${title} and its fixed variant run @presets`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors = failOnErrors(page);
    await openPlay(page);
    await loadPreset(page, title);
    await runVariant(page);

    await page.getByRole('button', { name: 'Load the fixed variant' }).click();
    await waitForStatus(page, 'idle');
    await runVariant(page);
    expect(errors).toEqual([]);
  });
}
