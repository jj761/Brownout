# After the redesign

The redesigned views at 1440x900 in the default light theme: the landing page (first screen and
full page), the editor mid-failure on Retry Storm, the challenges list, a challenge, its
leaderboard, a submission result, the designs list and a shared snapshot, plus the landing page
and a shared snapshot at 390x844. The audit they answer is in `../before/README.md`, and the
rules behind them are in `DESIGN.md`.

## What changed

- **One system, two surfaces.** Reddit Sans on a cool grey ground with one cobalt accent for
  action, selection, focus and the p99 line. Mono is kept for seeds, slugs and ids. Corners are
  sharp (4 to 8px), and panels are separated by hairlines instead of shadows.
- **Status before brand.** Ok, warn and fail have their own colours, separate from the accent,
  each with a glyph (check, triangle, octagon). Failing meters and throughput bands are hatched,
  so a status never rests on colour alone.
- **Landing.** The h1 names the category ("Backend system design simulator"), and the first
  screen holds the live Retry Storm editor in a window on the sand ground, not below the fold.
  Then one screen each for the queueing engine (the M/M/1 curve), fault injection (the real
  chaos menu on a failing node) and the five challenges, which open as a disc on scroll. Last
  comes the closing call. The feature-card grid is gone.
- **Node cards.** 20px tabular figures for calls and p99, failures per second in fail ink,
  labelled utilization and queue meters, replica glyphs per state, and a border in the health
  colour. Edges fade to the fail colour and turn dashed above 20% failures, so a cascade can be
  seen travelling along the graph.
- **Editor shell.** The canvas is the brightest region; the toolbar, palette, inspector and
  bottom panel sit on the page ground with 13 to 14px type. The preset explanation sits in the
  sidebar under its demo instead of covering the design.
- **Charts.** uPlot themed from the CSS tokens: 13px axes, p50 in neutral, p99 in the accent,
  throughput as stacked status bands with hatched failures. The charts redraw when the theme
  changes.
- **List and result pages.** One frame for all of them: a 28px title with one line under it,
  then ruled tables with tabular numbers. A submission shows its verdict as one status line and
  each hidden seed as a compact check list. Load errors say what failed and offer a retry, and
  empty lists say how to start.
- **Phones.** The landing page and shared snapshots work at 390px. The editing surfaces still
  ask for a screen at least 1024px wide.
