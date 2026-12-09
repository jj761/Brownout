// /: five screens. The hero with the real editor running the Retry Storm demo, the queueing
// engine, fault injection, the challenges (the page's one scroll moment), and the close.
import { Zap } from 'lucide-react';
import { lazy, Suspense, useRef } from 'react';
import { Link } from 'react-router';
import { Dot } from '../components/editor/ReplicaDots';
import { QueueCurve } from '../components/landing/QueueCurve';
import { useIris } from '../components/landing/useIris';
import { StatusIcon } from '../components/ui/status';
import { NODE_META } from '../editor/nodeMeta';
import '../styles/landing.css';

// The demo pulls in the editor canvas and the simulation worker: load it after the words.
const LiveDemo = lazy(() => import('../components/landing/LiveDemo'));

const SOURCE = 'https://github.com/jj761/Brownout';

function Arrow() {
  return (
    <svg className="m-arrow" viewBox="0 0 16 16" width="16" height="16" aria-hidden>
      <path
        d="M3 8h9.5M8.5 4l4 4-4 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="square"
      />
    </svg>
  );
}

const CHALLENGES = [
  {
    title: 'First Contact',
    level: 1,
    what: 'A steady 2,000 requests per second, 90% of them reads',
  },
  {
    title: 'Flash Sale',
    level: 2,
    what: 'Traffic climbs from 2,000 to 20,000 requests per second at 25 s',
  },
  { title: 'Zone Down', level: 3, what: '5,000 requests per second, and zone 0 goes dark at 30 s' },
  {
    title: 'Retry Storm Survivor',
    level: 3,
    what: 'Clients retry every failed request 3 times, immediately',
  },
  {
    title: 'Write Wave',
    level: 4,
    what: 'A bulk import lifts traffic from 1,000 to 8,000 requests per second',
  },
];

export default function Landing() {
  const iris = useRef<HTMLElement>(null);
  useIris(iris);
  return (
    <>
      <main id="main" className="landing">
        <section className="hero" data-enter aria-labelledby="hero-h">
          <div className="wrap">
            <div className="hero__grid hero-text">
              <div className="hero__words">
                <p className="pill" data-enter-item="first">
                  Runs in your browser at up to 50× speed
                </p>
                <h1 id="hero-h">
                  <span className="line">
                    <span>Backend system design simulator</span>
                  </span>
                </h1>
                <p className="lead" data-enter-item="1">
                  Drag in load balancers, services, caches, queues and databases, send real traffic,
                  and watch queues fill and failures cascade before production does.
                </p>
                <div className="btn-row" data-enter-item="2">
                  <Link to="/play" className="btn btn--primary">
                    Open the sandbox <Arrow />
                  </Link>
                  <Link to="/challenges" className="btn btn--link">
                    Try a challenge <Arrow />
                  </Link>
                </div>
              </div>
              <div className="hero__window">
                <div className="hero__app app-frame" data-ui>
                  <Suspense fallback={<div className="demo-wait" aria-hidden />}>
                    <LiveDemo />
                  </Suspense>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="engine" aria-labelledby="engine-h">
          <div className="wrap">
            <div className="split fill">
              <div className="split__words">
                <h2 id="engine-h">The simulator runs on queueing math</h2>
                <p className="body-lg">
                  Every request is an event in a deterministic simulation. A service at 90% load
                  behaves like one: latency climbs long before anything fails.
                </p>
                <ul className="facts">
                  <li>Checked against M/M/1, M/M/c, M/M/1/K, M/D/1 and Little&apos;s Law</li>
                  <li>The same design and seed give the same run, every time</li>
                  <li>Runs in a web worker, so the page stays quick while it works</li>
                </ul>
              </div>
              <div className="split__visual">
                <QueueCurve />
              </div>
            </div>
          </div>
        </section>

        <section id="chaos" aria-labelledby="chaos-h">
          <div className="wrap">
            <h2 id="chaos-h">The chaos menu breaks a running design</h2>
            <div className="split split--flip fill">
              <div className="split__words">
                <p className="body-lg">
                  Crash or hang replicas, slow a node down, raise its error rate, cut a link or take
                  a whole zone down. Each fault is marked on the charts.
                </p>
                <p className="body">
                  Share the run as a link: it replays exactly, the faults included, at the same
                  moments.
                </p>
              </div>
              <div className="split__visual">
                <ChaosPicture />
              </div>
            </div>
          </div>
        </section>

        <section
          id="challenges"
          ref={iris}
          className="ground-inverse iris"
          aria-labelledby="challenges-h"
        >
          <div className="wrap">
            <div className="head-split">
              <h2 id="challenges-h">5 challenges, ranked by cost</h2>
              <p className="body">
                Each one sets the traffic, the faults and the hardware prices. Meet every objective
                on hidden seeds for as little as you can: the server reruns your design and ranks it
                on a leaderboard.
              </p>
            </div>
            <table className="challenge-table" data-ui>
              <thead>
                <tr>
                  <th scope="col">Challenge</th>
                  <th scope="col">Level</th>
                  <th scope="col">What happens</th>
                </tr>
              </thead>
              <tbody>
                {CHALLENGES.map((c) => (
                  <tr key={c.title}>
                    <th scope="row">{c.title}</th>
                    <td>
                      <span className="level" role="img" aria-label={`Level ${c.level} of 4`}>
                        {[1, 2, 3, 4].map((i) => (
                          <i key={i} className={i <= c.level ? 'on' : undefined} />
                        ))}
                      </span>
                    </td>
                    <td>{c.what}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>
              <Link to="/challenges" className="btn btn--primary">
                Try a challenge <Arrow />
              </Link>
            </p>
          </div>
        </section>
      </main>

      <footer className="closing" aria-labelledby="close-h">
        <div className="wrap">
          <div className="closing__cta">
            <div className="closing__head">
              <h2 id="close-h">Break a design before your users do</h2>
              <Link to="/play" className="btn btn--primary">
                Open the sandbox <Arrow />
              </Link>
            </div>
            <p className="closing__word" aria-hidden>
              Brownout
            </p>
          </div>
          <div className="closing__links">
            <nav aria-label="Footer" className="footer-cols">
              <div>
                <h3>Simulator</h3>
                <Link to="/play">Play</Link>
                <Link to="/challenges">Challenges</Link>
                <Link to="/designs">My designs</Link>
              </div>
              <div>
                <h3>Project</h3>
                <a href={SOURCE}>Source on GitHub</a>
                <a href={`${SOURCE}/blob/main/LICENSE`}>MIT licence</a>
              </div>
            </nav>
            <p className="legal">© 2026 jj761. Brownout is open source under the MIT licence.</p>
          </div>
        </div>
      </footer>
    </>
  );
}

/** The editor's API card at 36 s of the Retry Storm run, with its chaos menu open. */
function ChaosPicture() {
  const Icon = NODE_META.service.icon;
  return (
    <div
      className="chaos-pic"
      aria-label="The chaos menu open on a failing API node"
      role="img"
      data-ui
    >
      <div className="chaos-pic__inner">
        <div className="chaos-pic__node w-46 rounded-md border-2 border-fail bg-raised p-[10px]">
          <div className="flex items-center gap-2">
            <span className="grid size-6 shrink-0 place-items-center rounded-sm border border-line-strong bg-bg">
              <Icon className="size-3.5" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">API</span>
              <span className="block text-xs text-muted">Service</span>
            </span>
            <StatusIcon status="fail" />
          </div>
          <div className="mt-2 flex h-6 items-center justify-between">
            <span className="flex gap-1">
              <Dot state="hung" />
              <Dot state="busy" />
            </span>
            <span className="grid size-6 place-items-center rounded-sm bg-ink/10">
              <Zap className="size-3.5" aria-hidden />
            </span>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-line pt-2">
            <div>
              <span className="block text-xs text-muted">calls</span>
              <span className="text-[20px] leading-6 font-medium tabular-nums">7.3k</span>
              <span className="ml-0.5 text-xs text-muted">req/s</span>
            </div>
            <div>
              <span className="block text-xs text-muted">p99</span>
              <span className="text-[20px] leading-6 font-medium tabular-nums">1.41</span>
              <span className="ml-0.5 text-xs text-muted">s</span>
            </div>
          </div>
          <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-fail-ink tabular-nums">
            <StatusIcon status="fail" className="size-3.5" /> 3.6k failed/s
          </p>
          <div className="mt-2.5 space-y-1.5 text-xs tabular-nums">
            {[
              ['util', '100%'],
              ['queue', '5.0k/5.0k'],
            ].map(([label, text]) => (
              <div key={label} className="grid grid-cols-[38px_1fr_auto] items-center gap-2">
                <span className="text-muted">{label}</span>
                <div className="relative h-1.5 bg-ink/10">
                  <div className="hatch absolute inset-0 bg-fail" />
                </div>
                <span className="font-medium text-fail-ink">{text}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="chaos-pic__menu float w-52 p-1 text-sm">
          <p className="px-2 py-1 text-xs text-muted">Chaos: API</p>
          {['Crash replica', 'Crash all', 'Hang replica', 'Slow ×5', 'Error 20%'].map((item, i) => (
            <p key={item} className={i === 2 ? 'menu-item is-hot' : 'menu-item'}>
              {item}
              {['Crash replica', 'Hang replica', 'Slow ×5'].includes(item) && (
                <span className="ml-auto text-muted">›</span>
              )}
            </p>
          ))}
          <p className="my-1 h-px bg-line" />
          <p className="menu-item">Recover all (1)</p>
        </div>
      </div>
    </div>
  );
}
