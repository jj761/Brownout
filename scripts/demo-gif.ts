// Records the Retry Storm demo in the editor (the broken design, then the fixed one) and
// turns the recording into docs/media/retry-storm.gif.
//
// Needs the web dev server (`pnpm dev`, or BASE_URL) and ffmpeg on the PATH:
//   pnpm demo:gif
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, type Page } from '@playwright/test';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:5173';
const OUT = resolve(import.meta.dirname, '../docs/media/retry-storm.gif');
const SIZE = { width: 1280, height: 720 };
/** Simulated seconds shown of each variant: past the slowdown (20–30 s) and the recovery. */
const SHOW_UNTIL_S = 60;

async function simSeconds(page: Page): Promise<number> {
  const text = (await page.getByTestId('sim-clock').textContent()) ?? '';
  const m = /(\d+):(\d+(?:\.\d+)?)/.exec(text);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

/** Loads the demo from the sidebar, which also shows its explanation card. */
async function openRetryStorm(page: Page): Promise<void> {
  await page
    .getByRole('region', { name: 'Demos' })
    .getByRole('button', { name: 'Retry Storm' })
    .click();
}

async function runUntil(page: Page, seconds: number): Promise<void> {
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  while ((await simSeconds(page)) < seconds) await page.waitForTimeout(100);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.waitForTimeout(1200); // hold the final state for a moment
}

async function record(dir: string): Promise<{ video: string; startS: number }> {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: SIZE,
    colorScheme: 'dark',
    recordVideo: { dir, size: SIZE },
  });
  // Hide the dev server's fps meter on the overlay; production builds do not have it.
  await context.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent =
        'div.pointer-events-none.absolute.top-2.right-2.tabular-nums { display: none }';
      document.head.appendChild(style);
    });
  });
  const started = Date.now();
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/play`);
  await openRetryStorm(page);
  await page.getByRole('button', { name: 'Close explanation' }).click();
  await page.getByLabel('Speed').selectOption('10');
  await page.waitForTimeout(500);
  const startS = (Date.now() - started) / 1000;

  await runUntil(page, SHOW_UNTIL_S);
  await openRetryStorm(page);
  await page.getByRole('button', { name: 'Load the fixed variant' }).click();
  await page.getByRole('button', { name: 'Close explanation' }).click();
  await page.waitForTimeout(400);
  await runUntil(page, SHOW_UNTIL_S);

  await context.close();
  await browser.close();
  const file = readdirSync(dir).find((f) => f.endsWith('.webm'));
  if (!file) throw new Error('Playwright did not write a video');
  return { video: join(dir, file), startS };
}

const dir = mkdtempSync(join(tmpdir(), 'brownout-gif-'));
try {
  const { video, startS } = await record(dir);
  mkdirSync(resolve(OUT, '..'), { recursive: true });
  // Two-pass palette for clean colours; 10 fps, 880 px wide and 128 colours keep it small.
  const filters = 'fps=10,scale=880:-1:flags=lanczos';
  execFileSync('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-ss',
    startS.toFixed(2),
    '-i',
    video,
    '-filter_complex',
    `${filters},split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
    OUT,
  ]);
  console.log(`Wrote ${OUT} (${(statSync(OUT).size / 1e6).toFixed(1)} MB)`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
