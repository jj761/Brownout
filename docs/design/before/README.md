# Before the redesign

An audit of the web app as it stood at `43aebf1`, written before the redesign. It covered the
landing page, the editor mid-failure on Retry Storm, the challenges list, a challenge, its
leaderboard, a submission result, the designs list and a shared snapshot. Only the current
design is pictured in this repository; the screenshots of the old interface can be checked out
from commit `4ae7c38` if needed.

## What reads as generic

- **The default dark-SaaS kit.** Inter on near-black zinc, an amber accent used for everything
  (buttons, eyebrow, icons, active state, the explanation card's labels), rounded-xl boxes with
  a 1px zinc border. It could be any developer tool.
- **Mono as decoration.** JetBrains Mono sets every number, the seed field, the clock and even
  plain labels like `hidden-1 passed`, so tables read as terminal output rather than data.
- **Landing.** Eyebrow with an icon, a two-line "Watch your X fail before Y does" slogan, a
  filled-plus-outline button pair, then a three-card feature grid with Lucide icons. The live
  demo, the one thing only Brownout has, starts below the fold at 1440x900 and sits in a box
  with a shadow like a screenshot. The closing row ("Ready to break something?") is a stock line.
- **Node cards.** Icon-on-top cards whose readouts are 10px mono at low contrast; utilization and
  queue are two thin unlabeled bars; the badge text wraps ("p99 2.72 / s"). Under load the cards
  tell you a box is red, not why.
- **Status colour.** Tailwind green, amber and red (`#22c55e`, `#f59e0b`, `#ef4444`) on zinc;
  the accent is the same amber as "warn", so a warning and a call to action look alike.
- **Editor shell.** Four regions with the same zinc panel and border, no hierarchy between the
  canvas and the chrome. The preset explanation card floats over the canvas and hides the left
  half of the design. Section labels are tracked capitals ("DEMOS", "COMPONENTS", "RUN").
- **Charts.** uPlot defaults with amber and sky series; the throughput legend runs under the
  node chart's title ("una Node (select one)").
- **List and result pages.** A centred 900px column of identical bordered cards; difficulty as
  four amber dots; a submission is five copies of one card. Plenty of empty screen, no sense of
  what was measured.
