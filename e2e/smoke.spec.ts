// Smoke test: load a demo, run it, see charts, inject a fault.
import { expect, test } from '@playwright/test';
import { failOnErrors, loadPreset, openPlay, play, simSeconds } from './helpers';

test('play: run The Hockey Stick and crash the API @smoke', async ({ page }) => {
  const errors = failOnErrors(page);
  await openPlay(page);
  await loadPreset(page, 'The Hockey Stick');
  await play(page);

  await expect.poll(() => simSeconds(page), { timeout: 30_000 }).toBeGreaterThan(5);

  // The latency chart has plotted points and the p99 readout shows a value.
  await expect(page.getByTestId('chart-Latency')).toHaveAttribute('data-points', /^[1-9]\d*$/);
  await expect(page.getByTestId('readout-Latency')).toHaveText(/^p99 \d/);

  // Crash every API replica from the node's chaos menu; the event log records it.
  await page.getByRole('button', { name: 'Chaos actions for API' }).click();
  await page.getByRole('menuitem', { name: 'Crash all' }).click();
  await page.getByRole('tab', { name: /Event log/ }).click();
  await expect(page.getByTestId('event-log')).toContainText(/Crash.*API/);

  expect(errors).toEqual([]);
});
