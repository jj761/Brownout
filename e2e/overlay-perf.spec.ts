// Overlay frame rate with ~2k dots (M3 DoD). `?traceRate=` (dev only) traces enough roots
// to fill the overlay; the overlay publishes fps, dot count and its own draw time on window.
//
// Headless Chromium rasterizes on the CPU and shares it with the 10× sim worker: with no
// dots at all the page runs at ~54 fps here, so the frame rate alone mostly measures the
// machine. The overlay's own draw time is what this test guards; the 50 fps target is
// checked by eye in a real browser with the dev meter.
import { expect, test } from '@playwright/test';
import { loadPreset, openPlay, play, setSpeed } from './helpers';

interface Sample {
  fps: number;
  dots: number;
  drawMs: number;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

test('overlay: draws ~2k dots in under 4 ms a frame @perf', async ({ page }) => {
  test.setTimeout(90_000);
  await openPlay(page, '?traceRate=1700');
  await loadPreset(page, 'The Hockey Stick');
  await page.getByRole('button', { name: 'Close explanation' }).click();
  await setSpeed(page, '10');
  await play(page);

  // Let the dots build up, then sample the meter twice a second for 8 s.
  await page.waitForTimeout(2000);
  const samples: Sample[] = [];
  for (let i = 0; i < 16; i++) {
    await page.waitForTimeout(500);
    samples.push(
      await page.evaluate(() => {
        const s = window.__brownoutOverlay;
        return { fps: s?.fps ?? 0, dots: s?.dots ?? 0, drawMs: s?.drawMs ?? 0 };
      }),
    );
  }
  const busy = samples.filter((s) => s.dots >= 1500);
  const fps = median(busy.map((s) => s.fps));
  const drawMs = median(busy.map((s) => s.drawMs));
  const dots = Math.round(busy.reduce((a, s) => a + s.dots, 0) / Math.max(1, busy.length));
  const result = `${fps.toFixed(1)} fps, overlay draw ${drawMs.toFixed(2)} ms/frame, ${dots} dots (medians of ${busy.length} samples)`;
  test.info().annotations.push({ type: 'overlay', description: result });
  console.log(`[overlay] ${result}`);

  expect(busy.length).toBeGreaterThanOrEqual(8);
  // A quarter of a 60 Hz frame at most for the overlay itself. The page frame rate is
  // recorded above but not asserted: it depends on whatever else the machine is running.
  expect(drawMs).toBeLessThanOrEqual(4);
});
