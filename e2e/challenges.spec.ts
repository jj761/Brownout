// M5 end to end: open a challenge, practise locally (the starter fails), submit the
// reference design, watch it pass live, and find yourself on the leaderboard.
// Needs the API and Postgres (`pnpm db:up`); the config migrates, seeds and starts the API.
import { expect, test } from '@playwright/test';
import { CHALLENGES } from '../apps/api/src/challenges/definitions';
import { devLogin, failOnErrors, play, setSpeed, waitForStatus } from './helpers';

test('practise, submit and reach the leaderboard @db', async ({ page, baseURL }) => {
  test.setTimeout(240_000);
  const username = `e2e-solver-${Date.now().toString(36)}`;
  const errors = failOnErrors(page);
  const firstContact = CHALLENGES.find((c) => c.slug === 'first-contact')!;

  await page.goto('/challenges');
  await page.getByRole('link', { name: 'First Contact' }).click();
  await expect(page).toHaveURL(/\/challenges\/first-contact$/);
  await expect(page.getByRole('heading', { name: 'First Contact' })).toBeVisible();

  // The practice run judges the starter exactly like a submission would: it fails.
  await setSpeed(page, 'max');
  await play(page);
  await waitForStatus(page, 'done', 120_000);
  await expect(page.getByTestId('practice-verdict')).toContainText('missed a goal');

  // Submitting while logged out asks for a login first.
  await page.getByRole('button', { name: 'Submit' }).click();
  await devLogin(page, username);

  // Submit the known-good design through the API (building it by hand is not the point
  // here), then follow it on the submission page.
  const res = await page.request.post('/api/challenges/first-contact/submissions', {
    data: { graph: firstContact.reference },
    headers: { Origin: new URL(baseURL!).origin },
  });
  expect(res.status()).toBe(202);
  const { submissionId } = (await res.json()) as { submissionId: string };
  await page.goto(`/submissions/${submissionId}`);
  await expect(page.getByTestId('submission-status')).toHaveText('Passed', { timeout: 120_000 });
  await expect(page.getByLabel('Results per hidden seed')).toContainText('hidden-5');

  await page.getByRole('link', { name: 'Leaderboard' }).click();
  await expect(page.getByRole('table', { name: 'Leaderboard' })).toContainText(username);

  expect(errors).toEqual([]);
});
