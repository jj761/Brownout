# Brownout design system

One system for both surfaces: the landing page at `/` (marketing) and the editor with its list and
result pages (tool). The tokens live in `apps/web/src/styles/index.css` as CSS variables and a
Tailwind v4 `@theme`; nothing else defines a colour, size or duration.

The product UI is the imagery. The landing page shows the real editor running the Retry Storm
preset; no stock photographs, illustrations or decorative icons stand in for it.

## 1. Colour

### Grounds and ink

The light theme is the default; the dark theme is its inverse. Elevation is told by tone and a
1px line, never by shadow (one exception: menus and dialogs, which float over content).

| Token           | Light      | Dark       | Use                                                          |
| --------------- | ---------- | ---------- | ------------------------------------------------------------ |
| `--bg`          | `#eef0f3`  | `#17181a`  | page ground, panels, top bar                                 |
| `--surface`     | `#e2e5ea`  | `#0b0c0e`  | the canvas, inset wells, table header rows                   |
| `--raised`      | `#fafbfc`  | `#202226`  | node cards, inputs, menus, dialogs                           |
| `--ink`         | `#0b0c0e`  | `#eef0f3`  | text, glyphs, strong lines                                   |
| `--muted`       | `#5d6470`  | `#9a9ea6`  | labels, units, help text, inactive tabs                      |
| `--line`        | ink at 13% | ink at 13% | hairlines, panel borders, table rules                        |
| `--line-strong` | ink at 30% | ink at 30% | input borders, secondary button outline                      |
| `--header`      | `#0b0c0e`  | `#0b0c0e`  | the global top bar (inverse in light, deepest in dark)       |
| `--sand`        | `#d9ccb7`  | `#2a2622`  | the lit ground behind the product window on the landing page |

Contrast, light: ink 17.1:1 on `--bg`, muted 5.2:1 on `--bg` and 4.7:1 on `--surface`. Dark: ink
15.6:1 on `--bg`, muted 6.6:1 on `--bg` and 5.9:1 on `--raised`.

### The one accent

Cobalt, for the primary button, links, the focus ring, the selection ring and the p99 series. It
is never a status.

| Token          | Light                       | Dark                        |
| -------------- | --------------------------- | --------------------------- |
| `--action`     | `#1f2de6` (7.1:1 on `--bg`) | `#5f86ff` (5.4:1 on `--bg`) |
| `--action-ink` | `#ffffff` (8.2:1 on cobalt) | `#0b0c0e` (5.9:1)           |

### Status set

A separate semantic set, built from the Okabe-Ito colourblind-safe hues: bluish green, amber,
vermillion and grey. Warn and fail also differ in lightness, and every status carries a glyph or a
pattern, so none is told by colour alone. `-ink` variants are for text; the plain token is for
glyphs, meters, borders and chart fills (3:1 or more against the ground they sit on).

| Status  | Light fill / text                     | Dark      | Glyph                | Pattern                           |
| ------- | ------------------------------------- | --------- | -------------------- | --------------------------------- |
| ok      | `#007a55` / `#006e4c` (5.5:1)         | `#34c38f` | check in a circle    | solid                             |
| warn    | `#a86b00` (3.9:1) / `#8a5a00` (5.2:1) | `#f0b429` | triangle with a bar  | solid                             |
| fail    | `#c2410c` / `#b93a0a` (5.0:1)         | `#ff7849` | octagon with a cross | 45° hatch on meters, dashed edges |
| neutral | `#646b77` / `#5d6470`                 | `#9aa0a8` | hollow circle        | none                              |

Thresholds (unchanged from the plan): utilization and queue fill are ok under 60%, warn under 85%,
fail at 85% and over.

**Replica states**, each with its own glyph (12px) so the row reads in greyscale:

| State                   | Colour         | Glyph                              |
| ----------------------- | -------------- | ---------------------------------- |
| up                      | ok             | filled square                      |
| busy (> 80% of workers) | warn           | filled square with a hollow centre |
| slow                    | warn           | square, left half filled           |
| hung                    | fail           | square with two pause bars         |
| down                    | fail           | cross                              |
| provisioning            | neutral        | dashed square outline              |
| draining                | neutral        | square outline with a down arrow   |
| not running             | neutral at 50% | square outline                     |

**Live overlay dots** (3px): request neutral, response ok, response slower than the p99 SLO warn,
failure fail.

## 2. Type

Reddit Sans (variable, weights 400 and 500 only) for everything; JetBrains Mono only for real
code and identifiers: seeds, share slugs, submission and seed ids. Both are self-hosted
(`@fontsource-variable/reddit-sans`, `@fontsource/jetbrains-mono`), since the production Content
Security Policy allows no font origin but our own. Every metric uses tabular numerals
(`font-variant-numeric: tabular-nums`), never mono. Sentence case everywhere; no tracked capitals.
Display weight 500 with tracking -3% (-4% at 56px and up).

| Level   | Marketing (1440 / 390) | Tool                                                     |
| ------- | ---------------------- | -------------------------------------------------------- |
| h1      | 72 / 40, leading 1.02  | page title 28/34 (list and result pages)                 |
| h2      | 48 / 30, leading 1.08  | panel title 16/24                                        |
| h3      | 28 / 24                | group title 14/20, weight 500                            |
| lead    | 20/30 / 18/28          | –                                                        |
| body    | 16/26                  | 14/20                                                    |
| small   | 14/20                  | 13/18 (labels, units, help, table cells)                 |
| readout | –                      | 20/24 tabular (node card figures), 16/20 (the run clock) |

Nothing is ever set below 13px, including chart axes, badges and the canvas status line.

## 3. Space, radius, elevation

- **Spacing scale** (px): 4, 8, 12, 16, 24, 32, 48, 64, 96, 128. Panels pad 16; fields stack 12
  apart; a group opens 24 under the previous.
- **Radius (sharp):** 4 for controls and buttons, 6 for panels and menus, 8 for cards and frames.
  Node cards take 6. Replica glyphs and meters are square.
- **Elevation:** level 0 the ground, level 1 a panel (`--bg` with a 1px `--line`), level 2 a
  raised card or input (`--raised`). Menus, dialogs and toasts add one shadow:
  `0 8px 24px rgb(11 12 14 / .16)`.

## 4. Motion

| Token          | Value                       | Use                                             |
| -------------- | --------------------------- | ----------------------------------------------- |
| `--m-in`       | 150ms                       | hover in, button step                           |
| `--m-out`      | 120ms                       | hover out, menus closing                        |
| `--m-press`    | 90ms                        | button press                                    |
| `--m-panel`    | 200ms                       | a menu or dialog opening, a toast arriving      |
| `--m-slide`    | 240ms                       | the tab indicator travelling                    |
| `--m-state`    | 300ms                       | a meter or border changing level                |
| `--ease`       | `cubic-bezier(.2,.8,.2,1)`  | every UI step                                   |
| `--ease-enter` | `cubic-bezier(.22,1,.36,1)` | the landing hero's entrance, the landing moment |

Hover: buttons step 1px up and press to 1px down at scale .985; a linked card lifts 2px; links
draw their underline left to right; arrows move 3px. No bounce, no overshoot. Only transform,
opacity and colour animate. Under `prefers-reduced-motion` every transition is instant and the
landing moment shows its finished state.

## 5. Buttons and links

- **Primary:** filled `--action`, label `--action-ink`, 500 weight, an arrow after the label on
  the landing page. One filled button per view marks the main action.
- **Secondary (landing):** a text link at the button's height with an underline and an arrow.
- **Tool buttons:** 32px tall, 1px `--line-strong` border on `--raised`, 13px or 14px label,
  optional 16px glyph. Icon-only tool buttons are 32x32 with an `aria-label`. The run's Play is the
  toolbar's one filled button.
- **Links:** `--action` with a hairline underline that darkens on hover; nav words rest bare and
  draw a 1px line under the word.
- **Focus:** a 2px `--action` ring, 2px off the control, no transition. Inputs add the action
  border.

## 6. The two surfaces

### Marketing (`/`)

Every section is one or two screens tall at 1440x900, content on one 1280px wrap with equal
edges, the hero alone on the first screen. The hero is the centred composition: a pill, the h1
naming the category, a lead with one hard fact, the primary and secondary actions, then the real
editor running Retry Storm in a window on the sand ground, fading at the hero's foot. The hero
enters once on load (the h1 line by line, then the lead and buttons; the window settles from .98);
one section carries the page's moment: its inset panel opens as a disc on scroll and its contents
show whole once the disc holds them. Sections are parted by space on one ground. Buttons are a verb
and an object ("Open the sandbox", "Try a challenge"). No feature-card grid.

### Tool (editor, lists, results): the adaptations

1. **Dense type.** Panels, the inspector, tables and node cards use 13px and 14px text, never
   smaller. Every metric uses tabular numerals; mono appears only for seeds, slugs and ids.
2. **Fixed workspace.** The editor fills the viewport with fixed panels: global bar 44px,
   toolbar 48px, palette 232px, inspector 288px, bottom panel 232px (resizable). The canvas fits the design with 5% padding; at 1440 a five-node preset lands near 70% zoom, so node cards are designed to read there: figures and meters carry the state, labels are secondary. The landing's
   screen-height sections, its "nothing sticky" rule and its 100svh hero do not apply.
3. **Functional motion only.** State changes (meters, borders, replica glyphs), panel resize,
   menus, dialogs and toasts. No entrance animations on panels. The one authored moment is the
   cascade: an edge whose failure ratio rises fades to the fail colour and turns dashed over
   300ms, so a cascade visibly travels along the graph.
4. **Status before brand.** Health is always the status set, with its glyphs and patterns. The
   cobalt accent marks only action, selection, focus and the p99 line.
5. **List and result pages** use the tool's density on the 1280px wrap: a 28px page title with one
   line under it, then tables with 1px row rules rather than card grids.

## 7. Component inventory

- **Global bar.** 44px, `--header` ground with light ink. Mark and name on the left, then Play,
  Challenges, My designs at 14px/500; the current page has a 2px underline. Right: shortcuts,
  theme toggle, login or the user menu, all 32px controls.
- **Editor toolbar.** 48px on `--bg` with a bottom line. Left: the design title (14px/500,
  editable), the validation badge (status glyph and count), Save and Share. Right, as one group:
  Zones, the run clock (16px tabular, "0:34.8 / 1:30.0") with its status word, Play, Step, Speed,
  Reset and the seed field (mono) with its dice button.
- **Palette item.** A row, not a card: a 28px square type badge (glyph on `--raised`, 1px line),
  the name at 14px/500 and one line of description at 13px muted. Focusable; Enter adds the
  component; the row is draggable. Hover tints the row with ink at 4%.
- **Inspector field.** Label 13px/500 above the control; a 32px input on `--raised` with its unit
  inside at the right in muted 13px; help text 13px muted under it. Groups open with a 14px/500
  title and a hairline. Toggles are 32px switches with their label on the left.
- **Tabs.** Text tabs at 14px/500, muted when inactive, a 2px ink indicator under the active one
  that slides between tabs. A count sits beside its label in tabular figures.
- **Table.** 13px cells, 40px rows, a 1px rule under each row, numbers right-aligned in tabular
  figures, the header row on `--surface` in muted 13px/500. A row that links lifts its ground to
  `--raised` on hover.
- **Toast.** Bottom right, `--raised` with a 1px line and the menu shadow, a status glyph in its
  status colour, 14px text that says what happened and what to do next. Arrives in 200ms.
- **Node card.** A 184px instrument readout on `--raised`, radius 6. Header: the type badge, the
  name at 14px/500 and the health glyph on the right (ok, warn or fail, from utilization). Under
  it the replica row. Then the readout: requests per second and p99 (or the type's own figure:
  hit rate, backlog, breaker state, tokens) at 20px tabular with 13px units, failures per second
  in fail ink when any. Then two labelled meters, utilization and queue, each a 6px square track
  with its value in tabular figures at the right; at fail level the fill is hatched. The border is
  1px in the health colour, 2px at warn and fail. A validation error adds a 2px dashed fail
  outline 3px out; selection adds a 2px cobalt ring.
- **Edge.** Straight, ink at 35% when idle; width `1 + log10(1 + calls/s)` capped at 8; the
  colour moves to fail with the failure ratio, and above 20% failures the stroke turns dashed.
  Arrow marker in the stroke colour. Hover shows a 13px chip with calls/s, failure % and retries/s.
- **Chart theme (uPlot).** Axes and tick labels 13px Reddit Sans tabular in `--muted`; grid ink
  at 8%; no chart borders, charts are separated by hairlines. Latency: p50 in `--muted`, p99 in
  cobalt, 1.5px lines on a log axis. Throughput stacked: ok, timeout (warn), rejected (fail at
  55% with hatch), unavailable (fail with hatch), other (neutral). Node chart: utilization in ink,
  queue in cobalt on its own scale. Fault markers are dashed fail lines with a 13px tag; the scrub
  cursor is a 1.5px ink line.
- **Empty, loading and error states.** Empty: one line that says what is missing and the action
  that fills it. Loading: skeleton blocks in `--surface` at the final layout's size, with a slow
  opacity pulse (off under reduced motion). Errors: say what went wrong and how to recover, with a
  retry button where a retry can help.
