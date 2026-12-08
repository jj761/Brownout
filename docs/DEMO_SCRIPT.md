# Demo script (60–90 seconds)

A screen recording that shows what Brownout is, one failure, its fix, and the challenge loop.
Record at 1440×900 or larger, dark theme, browser zoom 100%, with the app running locally
(`pnpm dev`) and logged in with the development login.

**Before recording**

- Clear the sandbox so `/play` opens on the default demo: in the browser console run
  `localStorage.removeItem('brownout:sandbox:v1')`, then reload.
- Open `/challenges/retry-storm-survivor` once so its page is cached, then go back to `/`.
- Close other tabs and apps so the simulation runs at full speed.

| Time      | On screen                                                                                                                                                            | Voice-over                                                                                                                                                                          |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:08 | The landing page. Let the live Retry Storm demo run past 20 s so the success rate drops.                                                                             | "This is Brownout, a system-design simulator. You draw an architecture, send traffic through it, and watch it fail before production does."                                         |
| 0:08–0:15 | Click **After the fix** on the demo; the run restarts and stays near 100%.                                                                                           | "Same traffic, same database slowdown, one fixed design. Everything here is a real simulation, not an animation."                                                                   |
| 0:15–0:22 | Click **Open the sandbox**. The editor opens on The Hockey Stick; switch to **Retry Storm** in the sidebar and close the explanation card.                           | "In the sandbox you get five classic failure modes. This one is a retry storm."                                                                                                     |
| 0:22–0:38 | Set speed to **10×** and press **Space**. Point at the latency chart as p99 shoots up at 20 s, the API card turns red, and the throughput chart fills with timeouts. | "At twenty seconds the database slows down for ten seconds. Clients retry immediately, load triples, and even after the database recovers, the system never does. It's metastable." |
| 0:38–0:50 | Pause. Open the explanation card again (click Retry Storm), press **Load the fixed variant**, then play at 10×.                                                      | "The fix is three changes: backoff with jitter, deadline propagation, and a circuit breaker. Now it degrades during the slowdown and recovers within seconds."                      |
| 0:50–0:58 | While it runs, right-click the **API** card and choose **Crash all**. The event log tab shows the crash; the charts dip and recover.                                 | "You can break anything live: crash replicas, slow a database, partition a link, take down a zone."                                                                                 |
| 0:58–1:05 | Press **Share**, copy the link, paste it into a new tab, and play.                                                                                                   | "Every run is deterministic, so a share link replays it exactly, crash included."                                                                                                   |
| 1:05–1:20 | Go to **Challenges**, open **Retry Storm Survivor**, press **Submit** on a passing design. The submission page goes from queued to running to passed.                | "Challenges fix the traffic and the hardware. The server runs your design on five hidden seeds and ranks passing designs by cost."                                                  |
| 1:20–1:25 | Open the **Leaderboard**.                                                                                                                                            | "Brownout: watch your architecture fail before production does."                                                                                                                    |

**Tips**

- For the challenge step, have a passing design ready: open the challenge, build it, and
  check it with Play (the practice verdict) before recording. Submissions are limited to 10 an
  hour per user.
- If the run shows "lagging" in the top bar, the machine is too busy for 10×; close other
  apps or record at 5×.
- `pnpm demo:gif` re-records the short GIF used in the README; it does not replace this
  video.
