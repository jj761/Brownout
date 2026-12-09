// Records the README's walkthrough video and takes its screenshots in one pass through the
// app: the landing page, a Retry Storm run with live chaos and the fix, editing, saving and
// sharing, a challenge practised and verified, the leaderboard, saved designs, the shortcuts and
// the dark theme. Writes docs/media/walkthrough.gif (a short highlight reel of the recording),
// two GIFs of single features, and PNGs.
//
// Needs `pnpm dev` (web and API, with DEV_LOGIN=true and the challenges seeded) and ffmpeg on
// the PATH. It logs in as a development user and submits a design, so run it against a local
// database:
//   pnpm demo:media
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, type Locator, type Page } from '@playwright/test';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:5173';
const USER = process.env.DEMO_USER ?? 'demo';
const OUT = resolve(import.meta.dirname, '../docs/media');
const VIEW = { width: 1440, height: 900 };
const VIDEO = { width: 1280, height: 800 };

/** The dev server's fps meter on the overlay; production builds do not have it. */
const HIDE_DEV_METER = `addEventListener('DOMContentLoaded', () => {
  const style = document.createElement('style');
  style.textContent = 'div.pointer-events-none.absolute.top-2.right-2.tabular-nums { display: none }';
  document.head.appendChild(style);
});`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Sim time shown by the run clock, in seconds. */
async function simSeconds(page: Page): Promise<number> {
  const text = (await page.getByTestId('sim-clock').textContent()) ?? '';
  const m = /(\d+):(\d+(?:\.\d+)?)/.exec(text);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

async function runTo(page: Page, seconds: number): Promise<void> {
  while ((await simSeconds(page)) < seconds) await sleep(100);
}

async function runStatus(page: Page, status: string, timeout = 120_000): Promise<void> {
  await page.locator(`[data-testid="sim-status"][data-status="${status}"]`).waitFor({ timeout });
}

/** A caption pinned to the bottom of the video; an empty text hides it. */
async function caption(page: Page, text: string): Promise<void> {
  await page.evaluate((t) => {
    let el = document.getElementById('walkthrough-caption');
    if (!el) {
      el = document.createElement('div');
      el.id = 'walkthrough-caption';
      Object.assign(el.style, {
        position: 'fixed',
        left: '50%',
        bottom: '28px',
        transform: 'translateX(-50%)',
        zIndex: '2147483647',
        maxWidth: '80%',
        padding: '10px 18px',
        borderRadius: '6px',
        background: 'rgba(11, 12, 14, 0.9)',
        color: '#eef0f3',
        font: '500 20px/28px "Reddit Sans", system-ui, sans-serif',
        textAlign: 'center',
        pointerEvents: 'none',
      });
      document.body.appendChild(el);
    }
    el.textContent = t;
    el.style.display = t ? 'block' : 'none';
  }, text);
}

async function say(page: Page, text: string, holdMs = 2200): Promise<void> {
  await caption(page, text);
  await sleep(holdMs);
}

/**
 * A screenshot without the caption: the whole viewport, one part of the page, or (with `upTo`)
 * the viewport cut off 40px below that part, so a short page does not end in empty space.
 */
async function shot(
  page: Page,
  name: string,
  part?: Locator,
  { upTo }: { upTo?: Locator } = {},
): Promise<void> {
  await caption(page, '');
  const path = join(OUT, `${name}.png`);
  if (part) {
    await part.screenshot({ path });
  } else if (upTo) {
    const box = await upTo.boundingBox();
    const height = box ? Math.min(VIEW.height, Math.ceil(box.y + box.height + 40)) : VIEW.height;
    await page.screenshot({ path, clip: { x: 0, y: 0, width: VIEW.width, height } });
  } else {
    await page.screenshot({ path });
  }
  console.log(`  ${name}.png`);
}

const marks: Record<string, number> = {};

async function tour(page: Page, t0: number): Promise<void> {
  const mark = (name: string) => (marks[name] = (Date.now() - t0) / 1000);
  const demos = page.getByRole('region', { name: 'Demos' });

  // 1. The landing page: the live demo in the hero, then the sections under it.
  await page.goto(`${BASE_URL}/`);
  await page.getByTestId('demo-clock').waitFor();
  await sleep(1500);
  mark('landing:in');
  await say(page, 'Brownout: a backend system design simulator that runs in your browser', 3500);
  await say(page, 'The hero runs the real editor: Retry Storm, live at 2× speed', 6000);
  mark('landing:out');
  await shot(page, 'landing');
  mark('sections:in');
  await page.getByRole('button', { name: 'After the fix' }).click();
  await say(page, '“After the fix” loads the same traffic on the repaired design', 4500);
  for (const id of ['engine', 'chaos', 'challenges']) {
    await page.evaluate(
      (s) => document.getElementById(s)?.scrollIntoView({ behavior: 'smooth' }),
      id,
    );
    await sleep(2600);
  }
  mark('sections:out');
  await shot(page, 'landing-challenges');

  // 2. The sandbox: a demo with its explanation, run until the cascade.
  await page.goto(`${BASE_URL}/play`);
  await page.getByTestId('sim-clock').waitFor();
  await demos.getByRole('button', { name: 'Retry Storm' }).click();
  await page.getByRole('region', { name: 'Retry Storm explanation' }).waitFor();
  await say(page, 'The sandbox: five demos, each with an explanation and a fixed variant', 3500);
  await page.getByLabel('Speed').selectOption('10');
  mark('storm:in');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await caption(page, 'At 20 s the database slows down for 10 s; clients retry at once');
  await runTo(page, 24);
  await caption(page, 'Queues fill, p99 climbs past the timeout, failures cascade up the graph');
  await runTo(page, 40);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  mark('storm:out');
  await sleep(800);
  await shot(page, 'editor-retry-storm');
  await say(
    page,
    'Paused at 40 s: the database recovered, but the retries keep the API saturated',
    4000,
  );

  // 3. Inspect a node: its settings on the right, its own chart below.
  await page.getByTestId('node-API').click();
  await sleep(600);
  await say(page, 'Select a component to edit it in the inspector and chart it below', 3500);
  await page.getByRole('tab', { name: /Event log/ }).click();
  await say(page, 'The event log records every fault, timeout storm and recovery', 3000);
  await page.getByLabel('Speed').selectOption('max');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await runStatus(page, 'done');
  mark('results:in');
  await page.getByRole('tab', { name: /Results/ }).click();
  await sleep(600);
  await say(page, 'Results: SLOs, latency percentiles, success ratio and the cost per hour', 3500);
  mark('results:out');
  await shot(page, 'results');

  // 4. The fixed variant, with chaos injected while it runs.
  await demos.getByRole('button', { name: 'Retry Storm' }).click();
  await page.getByRole('button', { name: 'Load the fixed variant' }).click();
  await page.getByRole('button', { name: 'Close explanation' }).click();
  await page.getByRole('tab', { name: 'Charts' }).click();
  await say(page, 'The fixed design: backoff with jitter, deadlines and a circuit breaker', 3000);
  await page.getByLabel('Speed').selectOption('5');
  mark('chaos:in');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await caption(page, 'Chaos while it runs: open a component’s chaos menu');
  await runTo(page, 12);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('button', { name: 'Chaos actions for API' }).click();
  await page.getByRole('menuitem', { name: 'Crash all' }).waitFor();
  await sleep(500);
  await caption(page, 'Crash every API replica…');
  await sleep(1200);
  await page.getByRole('menuitem', { name: 'Crash all' }).click();
  await sleep(300);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await runTo(page, 17);
  await caption(page, '…then recover them and watch the system come back');
  await page.getByRole('button', { name: 'Chaos actions for API' }).click();
  await page.getByRole('menuitem', { name: /Recover all/ }).click();
  await runTo(page, 30);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  mark('chaos:out');
  await sleep(600);
  await shot(page, 'charts-chaos');

  // 5. Edit: add a component from the palette, then undo.
  await say(page, 'Build your own: click or drag components from the palette', 2500);
  await page
    .getByRole('region', { name: 'Components' })
    .getByRole('button', { name: /^Cache/ })
    .click();
  await sleep(1200);
  await say(page, 'Every change is validated as you go; Ctrl+Z undoes it', 2500);
  await page.keyboard.press('Control+z');
  await sleep(800);

  // 6. Accounts: save to My designs (log in first), then share a replayable link.
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const login = page.getByRole('dialog');
  await login.waitFor();
  await say(page, 'Saving needs an account: GitHub login, or a development login locally', 2500);
  await login.getByLabel('Development login (no password)').fill(USER);
  await login.getByRole('button', { name: 'Dev login' }).click();
  await login.waitFor({ state: 'hidden' });
  await page.getByTestId('current-user').waitFor();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await say(page, 'Saved to My designs', 2000);
  mark('share:in');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const shareUrl = await page.getByTestId('share-url').inputValue();
  await sleep(400);
  await say(page, 'Share makes a link that replays this exact run, faults included', 3000);
  await shot(page, 'share-dialog', page.getByRole('dialog'));
  await page.keyboard.press('Escape');
  await page.goto(shareUrl);
  await page.getByTestId('shared-by').waitFor();
  await page.getByLabel('Speed').selectOption('10');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await say(
    page,
    'Anyone with the link sees it read-only, and can fork it into their own designs',
    4500,
  );
  mark('share:out');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await shot(page, 'shared-snapshot');

  // 7. A challenge: practise in the browser, submit, watch the server verify it. The video
  // submits the unchanged starter, so it shows the verdict without giving the answer away.
  await page.goto(`${BASE_URL}/challenges`);
  await page.getByRole('table', { name: 'Challenges' }).waitFor();
  await say(page, 'Five challenges with fixed traffic, faults and hardware prices', 3000);
  await shot(page, 'challenges', undefined, {
    upTo: page.getByRole('table', { name: 'Challenges' }),
  });
  await page.evaluate(() => localStorage.removeItem('brownout:challenge:first-contact:v1'));
  await page.getByRole('link', { name: 'First Contact' }).click();
  await page.getByRole('heading', { name: 'First Contact' }).waitFor();
  await say(
    page,
    'The brief and goals on the left; only the allowed components in the palette',
    3500,
  );
  mark('challenge:in');
  await page.getByLabel('Speed').selectOption('max');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await caption(page, 'A practice run is judged exactly like a submission');
  await runStatus(page, 'done');
  await page.getByTestId('practice-verdict').waitFor();
  await sleep(1500);
  await say(page, 'The starter misses its goals: the practice verdict says which', 2500);
  await shot(page, 'challenge-practice');
  await caption(page, 'Submit: the server reruns the design on five hidden seeds');
  await page.getByRole('button', { name: 'Submit' }).click();
  const status = page.getByTestId('submission-status');
  await status.waitFor();
  await status.filter({ hasText: /^(Passed|Failed|Error)$/ }).waitFor({ timeout: 180_000 });
  await sleep(1500);
  mark('challenge:out');
  await say(
    page,
    'The verdict streams in live, seed by seed, with the goal each seed missed',
    3500,
  );
  await shot(page, 'submission-failed', undefined, {
    upTo: page.getByLabel('Results per hidden seed'),
  });
  mark('leaderboard:in');
  await page.getByRole('link', { name: 'Leaderboard' }).first().click();
  await page.getByRole('table', { name: 'Leaderboard' }).waitFor();
  await say(page, 'Passing designs are ranked by cost on the leaderboard', 3000);
  mark('leaderboard:out');
  await shot(page, 'leaderboard', undefined, {
    upTo: page.getByRole('table', { name: 'Leaderboard' }),
  });
  const board = (await (
    await page.request.get(`${BASE_URL}/api/challenges/first-contact/leaderboard`)
  ).json()) as { entries: { submissionId: string }[] };
  const best = board.entries[0];
  if (best) {
    await page.goto(`${BASE_URL}/submissions/${best.submissionId}`);
    await status.filter({ hasText: 'Passed' }).waitFor();
    await say(page, 'A passing submission: every goal met on every hidden seed', 3000);
    await shot(page, 'submission-passed', undefined, {
      upTo: page.getByLabel('Results per hidden seed'),
    });
  }

  // 8. Saved designs, the shortcuts and the dark theme.
  await page.goto(`${BASE_URL}/designs`);
  await page.getByRole('table', { name: 'Designs' }).waitFor();
  await say(page, 'My designs: open, duplicate or delete what you saved', 3000);
  await shot(page, 'designs', undefined, { upTo: page.getByRole('table', { name: 'Designs' }) });
  await page.goto(`${BASE_URL}/play`);
  await page.getByTestId('sim-clock').waitFor();
  mark('shortcuts:in');
  await page.keyboard.press('?');
  const keys = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await keys.waitFor();
  await say(page, 'Everything works from the keyboard: press ? for the shortcuts', 3000);
  mark('shortcuts:out');
  await shot(page, 'shortcuts', keys);
  await page.keyboard.press('Escape');
  mark('dark:in');
  await demos.getByRole('button', { name: 'Thundering Herd' }).click();
  await page.getByRole('button', { name: 'Switch to the dark theme' }).click();
  await page.getByLabel('Speed').selectOption('5');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await caption(page, 'A dark theme, with the same colourblind-safe status set');
  await runTo(page, 24);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await sleep(600);
  await shot(page, 'editor-dark');
  await say(page, 'Brownout: watch your architecture fail before production does', 3500);
  mark('dark:out');
  await page.getByRole('button', { name: 'Switch to the light theme' }).click();
}

/** Close-ups at twice the pixel density: a component card in the middle of Retry Storm. */
async function closeUps(): Promise<void> {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: 2 });
  await page.addInitScript(HIDE_DEV_METER);
  await page.goto(`${BASE_URL}/play`);
  await page.getByTestId('sim-clock').waitFor();
  await page
    .getByRole('region', { name: 'Demos' })
    .getByRole('button', { name: 'Retry Storm' })
    .click();
  await page.getByLabel('Speed').selectOption('10');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await runTo(page, 40);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await sleep(500);
  await shot(page, 'node-card', page.getByTestId('node-API'));
  await browser.close();
}

/** The landing page and a shared snapshot on a phone. */
async function phoneShots(shareUrl: string | null): Promise<void> {
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
  });
  await page.addInitScript(HIDE_DEV_METER);
  await page.goto(`${BASE_URL}/`);
  await page.getByTestId('demo-clock').waitFor();
  await sleep(8000);
  await shot(page, 'phone-landing');
  if (shareUrl) {
    await page.goto(shareUrl);
    await page.getByTestId('shared-by').waitFor();
    await sleep(1500);
    await shot(page, 'phone-shared');
  }
  await browser.close();
}

function ffmpeg(args: string[]): void {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args]);
}

/** A GIF of one stretch of the recording, sped up to keep it short. */
function gif(video: string, name: string, from: number, to: number, speed: number): void {
  const out = join(OUT, `${name}.gif`);
  const filters = `setpts=PTS/${speed},fps=10,scale=960:-1:flags=lanczos`;
  ffmpeg([
    '-ss',
    from.toFixed(2),
    '-t',
    (to - from).toFixed(2),
    '-i',
    video,
    '-filter_complex',
    `${filters},split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
    out,
  ]);
  console.log(`  ${name}.gif (${(statSync(out).size / 1e6).toFixed(1)} MB)`);
}

/** The walkthrough: the marked stretches of the recording, each sped up, in one short GIF. */
const HIGHLIGHTS: [name: string, speed: number][] = [
  ['landing', 2.5],
  ['sections', 3],
  ['storm', 2],
  ['results', 1.5],
  ['chaos', 2.5],
  ['share', 2.5],
  ['challenge', 3],
  ['leaderboard', 2],
  ['shortcuts', 2],
  ['dark', 2.5],
];

function reel(video: string): void {
  const out = join(OUT, 'walkthrough.gif');
  const parts = HIGHLIGHTS.map(([name, speed], i) => {
    const from = marks[`${name}:in`];
    const to = marks[`${name}:out`];
    if (from === undefined || to === undefined) throw new Error(`No marks for ${name}`);
    return `[0:v]trim=start=${from.toFixed(2)}:end=${to.toFixed(2)},setpts=(PTS-STARTPTS)/${speed}[v${i}]`;
  });
  const inputs = HIGHLIGHTS.map((_, i) => `[v${i}]`).join('');
  ffmpeg([
    '-i',
    video,
    '-filter_complex',
    `${parts.join(';')};${inputs}concat=n=${HIGHLIGHTS.length}:v=1:a=0,fps=10,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
    out,
  ]);
  console.log(`  walkthrough.gif (${(statSync(out).size / 1e6).toFixed(1)} MB)`);
}

mkdirSync(OUT, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), 'brownout-media-'));
try {
  console.log('Recording the walkthrough');
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: VIEW, recordVideo: { dir, size: VIDEO } });
  await context.addInitScript(HIDE_DEV_METER);
  const t0 = Date.now();
  const page = await context.newPage();
  let shareUrl: string | null = null;
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame() && f.url().includes('/s/')) shareUrl = f.url();
  });
  try {
    await tour(page, t0);
  } finally {
    await context.close();
    await browser.close();
  }

  console.log('Close-ups');
  await closeUps();

  console.log('Phone screenshots');
  await phoneShots(shareUrl);

  const webm = readdirSync(dir).find((f) => f.endsWith('.webm'));
  if (!webm) throw new Error('Playwright did not write a video');
  // Playwright's WebM is noisy, and dithering turns noise into bytes: cut the GIFs from a
  // clean x264 encode instead.
  const video = join(dir, 'clean.mp4');
  console.log('Encoding');
  ffmpeg([
    '-i',
    join(dir, webm),
    '-vf',
    'fps=30',
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-crf',
    '28',
    '-pix_fmt',
    'yuv420p',
    '-an',
    video,
  ]);
  reel(video);
  gif(video, 'chaos', marks['chaos:in']!, marks['chaos:out']!, 1);
  gif(video, 'challenge', marks['challenge:in']!, marks['challenge:out']!, 1.25);
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
