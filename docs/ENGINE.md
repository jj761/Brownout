# Engine semantics

_This file describes `@brownout/engine` as implemented, including every amendment in
`DECISIONS.md` (A1–A24 and the later entries). Where it and the original design spec disagree,
this file describes what the code does._

Source map: `src/core` (event queue, RNG, distributions, call pool), `src/model` (compile,
stations, calls, faults), `src/components` (one file per node type), `src/metrics` (frames,
summary, SLOs, cost, log, traces), `src/traffic` (arrivals), `src/simulation.ts` (public API and
the event loop).

## Public API

Everything is exported from `packages/engine/src/index.ts`; nothing else is public.

| Export                                             | Use                                                                                                                                                                                                           |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createSimulation(input)`                          | Compiles a `SimInput` (`design`, `scenario`, `seed`, `options`) into a `Simulation`. Throws `InvalidDesignError` with the validation issues if the design has errors.                                         |
| `sim.advanceTo(t, budget?)`                        | Processes every event up to simulated time `t`, or until the budget (`maxEvents`, or `maxWallMs` with a `now()` clock supplied by the caller) runs out. Returns where it stopped and whether the run is done. |
| `sim.inject(fault, durationMs?)`                   | Applies a fault at the current simulated time and returns its id and `atMs` (§6).                                                                                                                             |
| `sim.clearFault(id)`                               | Ends a live fault early.                                                                                                                                                                                      |
| `sim.drainFrames()`, `drainTraces()`, `drainLog()` | Hand over what was produced since the last call (§8).                                                                                                                                                         |
| `sim.replicaStates()`, `sim.summary()`             | Current replica states, and the run summary (SLOs, cost, timeline).                                                                                                                                           |
| `runToCompletion(input, { maxEvents })`            | Runs to the end in one call and returns the summary. Throws `SimLimitError` past `maxEvents` (default `DEFAULT_MAX_EVENTS`, 300M). The API verifies challenge submissions with it.                            |

The web app runs a `Simulation` in a Web Worker and advances it in short wall-clock slices; the
API calls `runToCompletion` in worker threads with `collectFrames: false`.

## 1. Guarantees

- **Deterministic.** The same `(design, scenario, seed)` produces byte-identical frames, summary,
  traces and log on every run and machine. There is no wall clock, no `Math.random` and no
  iteration over unordered collections in the engine (enforced by lint and by the tsconfig
  having no Node types).
- **Chunking-invariant.** Any split of `[0, duration]` into `advanceTo` calls gives the same run.
  The loop only stops between events, and moving `now` forward with no event changes no state.
- **Observation is free.** Frames, the 1 s timeline, traces and the log never draw from an RNG
  stream or schedule anything but their own flush events, so turning tracing on or off cannot
  change a run. Tests check this byte for byte.
- **Live chaos equals replay.** A fault injected live at `now` and the same fault scheduled at
  that time in the scenario produce identical runs (amendment A3, §6).

## 2. Time and events

Time is a float in milliseconds. The future event list orders events by `(time, seq)`. `seq` is
one counter shared by every push, so events at the same instant run in the order they were
scheduled.

| Event             | Scheduled by                               | Payload               |
| ----------------- | ------------------------------------------ | --------------------- |
| `SOURCE_NEXT`     | the client, one ahead                      | —                     |
| `ARRIVAL`         | `issueCall`, at send + edge latency        | call slot, generation |
| `SERVICE_DONE`    | station, at start + sampled service time   | call slot, generation |
| `RESPONSE`        | `respond`, at answer + edge latency        | call slot, status     |
| `TIMEOUT`         | `issueCall`, at the caller's give-up time  | call slot, generation |
| `RETRY_SEND`      | caller, after backoff                      | call slot, generation |
| `HEALTH_CHECK`    | each load balancer, at `k · interval`      | node, k               |
| `AUTOSCALE_EVAL`  | each autoscaled service, at `k · interval` | node, k               |
| `REPLICA_READY`   | autoscaler, after the provisioning delay   | replica, epoch        |
| `FAILOVER_DONE`   | database, after the failover delay         | node                  |
| `QUEUE_REDELIVER` | message queue, after the redelivery delay  | call slot, generation |
| `FRAME_FLUSH`     | metrics, at `k · frameInterval`            | k                     |
| `TIMELINE_TICK`   | metrics, at `k · 1000`                     | k                     |

Periodic events are computed as `k · interval` (multiplication, never accumulation), so their
times are exact. `schedule()` drops any event later than `durationMs`, since it could never
fire. The run end is not an event: when `advanceTo` reaches `durationMs` with nothing left at or
before it, the final partial frame and timeline second are flushed and the run is finished.

### Event lanes

Most events are `ARRIVAL`, `RESPONSE` and `TIMEOUT`, and on any one edge each kind is pushed
in nondecreasing time order: `now + latency` and `now + timeout` are constant offsets. Each edge
therefore gets three FIFO **lanes**. Only a lane's head sits in the binary heap, as a record
carrying the head's own `(time, seq)`. Popping it advances the record to the next entry in
place. The pop order is exactly that of a single heap (property-tested against a sorted
reference), but the heap stays small: at 30k rps the reference design has about 1,700 heap
entries instead of about 450,000.

### Cancellation

A call's `TIMEOUT` is cancelled when its response arrives first, so stale timeouts never become
events.

- Heap events are cancelled through an indexed heap: every record knows its position.
- Lane entries are cancelled with a dead flag. Dead entries are skipped when they reach the head,
  and the heap root is settled before every peek and pop, so `peekTime()` is always the time of a
  live event.
- The queue's `size` counts live events only.

Removing an event leaves the relative order of all others unchanged. Cancelling an event that
would have been ignored when it fired therefore cannot change a run. Fingerprint A/B runs
confirmed this: outputs were byte-identical with cancellation on and off.

## 3. Randomness

The RNG is `sfc32`, seeded from `cyrb128("<seed>|<stream name>")` and warmed for 12 draws. Each
source of randomness has its own named stream, so adding a draw in one place never shifts
another (common random numbers across design variants):

| Stream              | Used for                                        |
| ------------------- | ----------------------------------------------- |
| `traffic.arrivals`  | arrival times (thinning)                        |
| `traffic.mix`       | read or write per root (`readRatio`)            |
| `traffic.keys`      | key per root (Zipf over the keyspace)           |
| `node:<id>:service` | service times at that node                      |
| `node:<id>:fault`   | `errorRate` fault draws                         |
| `node:<id>:route`   | load balancer `random` and `p2c` picks          |
| `edge:<id>:retry`   | retry jitter                                    |
| `edge:<id>:fanout`  | `callProbability` draws (only when `0 < p < 1`) |

Distributions: exponential `−mean·ln(1−u)`, normal by Box–Muller with two fresh draws,
lognormal with μ and σ solved from (mean, p99), and deterministic. Zipf sampling uses the
normalized CDF and a 65,536-entry guide table. The table narrows the binary search to one bucket
and returns exactly what a full search over the CDF would.

## 4. Calls

Every request on an edge is a **call record** in a struct-of-arrays pool (`core/callPool.ts`).
A slot is reference-counted:

- A normal call holds 2 references: the caller side and the callee side.
- A call over a partitioned edge holds only 1, the caller side.
- A pending `RETRY_SEND` or `QUEUE_REDELIVER` holds one more.

The slot is freed when its count reaches zero, and freeing bumps the slot's generation. Events
that carry `(slot, generation)` check the generation and are ignored if the slot was reused.

A call's life:

1. **`issueCall`** (caller) chooses the callee replica. A load balancer passes the replica it
   picked; any other caller uses the node router. It then sets the deadline (§4.1), schedules
   `ARRIVAL` at `now + latency` (unless the edge is partitioned) and schedules the caller's
   `TIMEOUT`.
2. **`ARRIVAL`** (callee replica) is handled in this order:
   - Refused with `UNAVAILABLE` if the replica is not serving (crashed, provisioning, removed).
   - Otherwise it starts at once if the queue is empty, the replica is not hung and there is
     capacity.
   - Otherwise it is queued.
   - If the queue is full, it is rejected with `REJECTED`.
3. **`SERVICE_DONE`** ends the local work. An `errorRate` fault may turn the result into
   `ERROR`. Otherwise the node type's step runs. The step either answers or sends child calls
   and waits.
4. **`finishCall`** frees the worker (blocking mode) and records the node's local latency
   (arrival → finish, which includes time spent waiting on children). It then sends the
   response.
5. **`RESPONSE`** at the caller. If the caller already timed out, the response is counted as a
   late response and dropped. Otherwise the caller cancels its timer and the outcome goes to the
   retry logic.
6. **Outcome.**
   - On a failure, the caller retries if all of these hold: attempts remain, the status is in
     `retryOn`, and the parent is still waiting.
   - Otherwise the final status goes to whoever is waiting: the root bookkeeping, the message
     queue, or the parent call's node.

A root request is the client's call over its single edge. There is no root table (A11): each
attempt carries `rootSentAt`, copied to retries, and a root's latency is
`finish − rootSentAt`.

### 4.1 Timeouts and deadlines (A10, revised in M2)

- A call's deadline is `min(now + edge.timeoutMs, parentDeadline)`. `parentDeadline` is the
  parent call's deadline when the caller **propagates** deadlines, and `∞` otherwise.
  - Load balancers, rate limiters, circuit breakers and caches always propagate.
  - A service propagates only with `deadlinePropagation: true`.
  - The client and message-queue deliveries start fresh (`∞`).
- The caller gives up at `max(deadline, now)`. When that equals its own edge timeout, the
  `TIMEOUT` goes into the edge's timeout lane. A tighter propagated deadline goes into the heap.
  Either way the timer is cancelled if the response wins.
  - _Revised in M2:_ the timer used to fire at the edge's own timeout even when a propagated
    deadline was earlier. A caller now gives up at the deadline it was given, which is what
    deadline propagation means in practice. The retry-storm fix depends on this.
- A service with `deadlinePropagation` refuses to start work whose deadline has already passed.
  It answers `TIMEOUT` at once and counts the call in `expiredDropped`. Other node types always
  serve what they dequeue.
- A propagating caller does not schedule a retry whose send time would be past its parent's
  deadline. The check uses the caller's propagation setting.

### 4.2 Retries

Retries are per edge. `maxAttempts` includes the first attempt. The delay before retrying after
attempt `n` (1-based) is:

- `none`: 0
- `fixed`: `baseMs`
- `exponential`: `min(maxMs, baseMs · 2^(n−1))`

Jitter then applies:

- `full`: `U(0, d)`
- `equal`: `d/2 + U(0, d/2)`

Jitter draws from the edge's retry stream, and only when `d > 0`. A retry is a new call record
with `attempt + 1`. A load balancer picks a target again for each retry, possibly a different
one. Only statuses listed in `retryOn` are retried; `OK` never is.

### 4.3 Fan-out (services)

A service calls the out-edges whose `appliesTo` matches the request kind (`all`, `read`,
`write`). Each such edge is called with probability `callProbability`, drawn from the edge's
fan-out stream.

- **Sequential** mode calls the edges in creation order and fails fast on the first failed child.
- **Parallel** mode sends every applicable child at once and joins them. The call fails with the
  first non-OK status received.

A service with no applicable children answers `OK` after its own service time.

### 4.4 Partitions (A9)

A partition drops traffic on its edge in both directions:

- Requests sent during it never arrive; the caller times out, and the trace hop ends as `TIMEOUT`.
- Requests already in flight when it starts are dropped on arrival.
- Responses sent or in flight during it are dropped.

The callee may still do the work; only the messages are lost.

## 5. Stations

Every non-client node is a set of replicas. Each replica is a queueing station with `workers`
servers and a FIFO queue of `queueCapacity`.

- **Blocking** concurrency: a worker is held from the start of service until the call finishes,
  including time spent waiting on children.
- **Async** concurrency: the worker is freed at `SERVICE_DONE`. The call then waits downstream
  without a worker but still counts toward `maxInFlight`.
- **Capacity**: `busy < workers`, and in async mode also `inFlight < maxInFlight`. A queued call
  starts as soon as capacity frees up.
- **In system** (A5): `queued + inFlight`, where `inFlight` covers calls in service and calls
  waiting downstream, in both modes. Little's Law holds against this count and local latency.
  `docs/VALIDATION.md` checks it node by node on the full reference design.
- **Gauges** are time-weighted: area += value · (now − last) before every change. Utilization is
  `busy / workers`.
- Every replica keeps an intrusive list of its **resident** calls (queued, in service or waiting
  downstream) for crash handling (A4).

Pass-through components have a fixed processing time, no queue, and always propagate deadlines:

| Component       | Processing time | Concurrency             |
| --------------- | --------------- | ----------------------- |
| Load balancer   | 0.1 ms          | async, `maxConnections` |
| Rate limiter    | 0.05 ms         | unbounded               |
| Circuit breaker | 0.05 ms         | unbounded               |

### Routing without a load balancer (A8)

The node router round-robins over deployed replicas in UP, SLOW, HUNG or DOWN state. Nobody
health-checks them, so a crashed replica still receives traffic and refuses it. PROVISIONING,
DRAINING and REMOVED replicas are skipped. Databases route by their own rules (§7.5).

## 6. Faults (A3, A4, A6)

### Fault timeline (A3)

Scheduled faults and live injections share one **fault timeline**: a list of start and end
actions sorted by `(t, seq)`. An action at time `t` is applied after every event with time ≤ `t`
and before any event with time > `t`.

- `inject(fault, durationMs?)` adds a start at `now`, plus an end if a duration is given. It
  applies them at once, unless events at `now` are still pending; then the next `advanceTo`
  applies them in order.
- `clearFault` adds an end at `now`. The end time is computed as `start + (now − start)`, so a
  replay with `durationMs = now − start` ends at exactly the same float.

**Share-link conversion (M4).** Convert live faults into scheduled ones by appending them after
the scenario's own faults, in id order, with `atMs` from `faultApplied` and the duration from the
clear time. Actions at the same instant then keep their original `seq` order and the replay is
identical. Do not sort live faults in among the scheduled ones.

### Fault kinds

- **crash** (a replica, or `all`): every resident call is aborted and answered `UNAVAILABLE`
  (connection reset, A4). The replica goes DOWN and refuses arrivals.
  - Pending `SERVICE_DONE` events go stale. Children of aborted calls keep running downstream,
    and their results are ignored.
  - Recovery brings the replica back UP and empty.
  - A cache comes back **cold**: it is cleared at the crash.
  - A crashed database primary starts failover (§7.5).
- **hang**: the replica finishes the calls already in service but starts nothing new. Arrivals
  queue until the queue is full, then are rejected. Callers time out. Load balancer health checks
  fail. A hung message queue stops delivering.
- **slow ×m**: service times on the replica are multiplied by `m`. Several slow faults multiply
  together. Health checks still pass, which is the gray-failure lesson.
- **errorRate f** (node-wide): at `SERVICE_DONE`, a fraction `f` of calls answer `ERROR` instead
  of doing their normal step. Overlapping faults use the largest `f`.
- **partition** (edge): see §4.4. Overlapping partitions are reference-counted.
- **zoneOutage** (zone 0–2): crashes every replica in the zone.
  - Load balancers, rate limiters and circuit breakers are regional and immune (zone −1, A6).
  - Caches and message queues live in zone 0.
  - Service and database replica `i` lives in zone `i % zones`.

Crash faults and zone outages on the same replica are counted. The replica recovers when the
last one ends. A fault on `all` replicas resolves its targets when it starts, so its end undoes
exactly those.

## 7. Components

### 7.1 Client

The client emits roots by thinning against `rateAt(shape, t)` from `@brownout/shared` (A22).
Only the next arrival is scheduled. Each root is a read with probability `readRatio`, and its key
is drawn from Zipf(`zipfExponent`) over `keyspace.size` keys, where key 0 is the hottest.

### 7.2 Load balancer

The load balancer picks one target replica across **all** its out-edges, from a target list that
is rebuilt when the topology changes. Strategies:

- `round_robin`
- `random`
- `least_outstanding`: fewest outstanding calls; ties go to the first in the list.
- `p2c`: two distinct random healthy candidates; the one with fewer outstanding calls wins, and
  ties go to the first.

"Outstanding" counts this LB's attempts to a replica from send to final outcome. If no target is
healthy, the call fails `UNAVAILABLE`.

Health checks run every `intervalMs` and probe every target instantly:

- DOWN or hung fails the probe; SLOW passes.
- After `unhealthyThreshold` consecutive failures the replica is marked unhealthy.
- After `healthyThreshold` consecutive passes it is marked healthy again.
- Both transitions are logged.
- Replicas that join the list (new, or newly ready) start healthy (A8).

### 7.3 Cache

A read-through LRU over integer keys. Capacity is `min(capacityKeys, keyspace)`. The cache is
async: a miss waits on the origin without holding a worker.

- **Read hit**: answers `OK` after the hit time.
- **Read miss**: calls the origin over its single out-edge, and fills the key on `OK`.
- **Write**: invalidates the key and forwards the call to the origin.
- **`prewarm`**: loads the `capacity` hottest keys, hottest last so it is evicted last.
- **Crash**: clears the cache.

The LRU is built on typed arrays: a direct `key → slot` index plus a doubly linked list. Every
operation is O(1) and allocation-free. It is property-tested against a `Map`-based LRU.

### 7.4 Rate limiter and circuit breaker

The **rate limiter** is a token bucket with capacity `burst` that starts full and refills lazily
at `ratePerSec`. Each call takes one token at `SERVICE_DONE`, or fails `RATE_LIMITED`.

The **circuit breaker** has three states:

- **CLOSED.** It records every outcome in a rolling window of 10 buckets of `windowMs / 10`.
  `CIRCUIT_OPEN` from further down does not count as a failure. It opens when the window holds
  at least `minimumCalls` calls and the failure rate is ≥ `failureRateThreshold`.
- **OPEN.** It fails fast with `CIRCUIT_OPEN` for `openMs`. The next call after that switches it
  to HALF_OPEN.
- **HALF_OPEN.** It lets `halfOpenCalls` trial calls through and fails the rest fast.
  - Any trial failure reopens the breaker.
  - When all trials succeed, it closes with an empty window.
  - Outcomes of calls from an earlier state are ignored.

### 7.5 Database (A7)

Station 0 is the initial primary and stations 1..R are read replicas. Writes go to the primary.
Reads round-robin over the read pool, which includes the primary only when `readsFromPrimary` is
set or there are no replicas. Reads skip stations that are not UP while any pool member is UP.

Service time is multiplied by `1 + α·u²`, where `u = busy / workers` at the start of service
(contention).

When the primary crashes and failover is enabled, `FAILOVER_DONE` fires after `delayMs`. If the
primary is still down, the lowest-index UP replica is promoted. The old primary rejoins as a
read replica when it recovers. Until then, writes are refused `UNAVAILABLE` while reads go on.

### 7.6 Message queue (A12, revised in M2)

**Enqueue.** The enqueue station has effectively unbounded workers. It acks a producer once the
message is stored in the backlog, or rejects the call with `REJECTED` when the backlog holds
`maxBacklog` messages. `QUEUE_BACKLOG_FULL` is logged at most once every 5 s.

**Delivery.**

- Up to `consumers` deliveries run at once over the single out-edge, with that edge's
  retries.
- A failed delivery is put back at the tail of the backlog after `redeliveryDelayMs`.
- After `maxDeliveries` failed deliveries the message is dead-lettered.
- A message's age is measured from its first enqueue.

**Crash.**

- The backlog is durable.
- While the node is DOWN or hung, it refuses producers and starts no deliveries.
- _Revised in M2:_ deliveries already in flight complete normally. They are not aborted and
  returned to the backlog as A12 first said. Consumers are separate processes, so a broker
  restart does not kill work they are already doing.

### 7.7 Autoscaling and cost (A13)

The evaluation runs every `evaluationIntervalMs`:

1. Utilization is measured over UP replicas during the last interval.
2. `desired = clamp(ceil(up · util / target), min, max)`.
3. Outside the cooldown:
   - **Scale up**, when desired exceeds UP plus PROVISIONING: free slots start PROVISIONING and
     become UP after `provisioningDelayMs`. A replica that a fault covers meanwhile comes up
     DOWN.
   - **Scale down**, when desired is below UP: the highest-index UP replicas start DRAINING.
     They are no longer routed to, finish what they hold, then are REMOVED.

An autoscaled service gets `max(replicas, max)` slots at compile time, so replica indexes are
stable and faults can name any of them. New replicas are spread over zones by index.

Cost is the integral, after warmup, of the hourly rate of every non-removed replica (A13). A
database always bills its primary plus all read replicas. Prices are in `@brownout/shared`
(`pricing.ts`).

## 8. Metrics

**Frames** come every `frameIntervalMs`. The default is the smallest of 100, 200, 250, 500 or
1000 ms that keeps the run at ≤ 3,000 frames, else `ceil(duration / 3000)` (A17). A frame is a
flat `Float64Array` block:

- 17 global fields
- 12 fields per node
- 3 fields per edge

The layout is in `shared/src/frames.ts`. Frame latency quantiles cover successful roots that
finished in that frame. `options.collectFrames: false` skips frames entirely (A18); the 1 s
timeline is always kept.

**Summary** (`summary()`, final at the end of the run): statistics cover roots **sent after
warmup**.

- `successRatio = ok / sent`. Unfinished roots count against it, so a system that hangs late in
  the run cannot look healthy.
- `errorRate = failed / (ok + failed)` excludes unfinished roots.
- Latency covers successful roots.
- Per node: arrivals, ok, failed (excluding rejections), rejected (queue full or connection
  refused), aborted, utilization, mean in system, local latency, `waitProbability`,
  `rejectRatio`.
- Conservation holds exactly: `arrivals = ok + failed + rejected + aborted + inSystemAtEnd`.

**SLOs** are evaluated against the summary. Missing data, such as no successful roots, fails the
objective. The budget check compares cost per hour.

**Log and traces.**

- `setTraceEvery(n)` traces every root whose id is a multiple of `n`. Each hop is recorded with
  its edge, direction, send and arrive time, and status.
- Between drains the engine keeps at most 100,000 hops and 10,000 log entries. Extra entries are
  counted in `stats()` and dropped.
- `replicaStates()` reports each replica's lifecycle, hung and slow flags, zone, busy workers,
  queue length and total arrivals.

## 9. Presets

Five demos in `@brownout/shared/presets`, each with a fixed variant and an explanation. Every
assertion in `test/scenarios/*.test.ts` holds on all five scenario seeds.

| Id                | Setup                                                                                                                                      | What breaks                                                                                                                           | Fixed variant                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `hockey-stick`    | LB → api (2 × 8 workers, blocking, lognormal 10/40 ms). Ramp 100 → 1,800 rps over 60 s; capacity is 1,600 rps.                             | p99 stays flat, then climbs more than 8× as utilization passes about 85% after 40 s.                                                  | 3 replicas: tail/early p99 ratio below 1.5.                                                                                           |
| `retry-storm`     | client (3 attempts, no backoff, 1 s timeout) → LB → api (2 × 16) → db (100 workers). 2,350 rps; db slow ×4 for 10 s from 20 s.             | Retries keep the db saturated after the fault ends: success below 50% from 30 s to the end.                                           | Exponential backoff with full jitter, deadline propagation on the api, and a breaker in front of the db: success above 95% from 45 s. |
| `thundering-herd` | api (4 × 32) → cache (13k keys, prewarmed) → db (8 workers). 2,000 rps, 99% reads, Zipf 1.2 over 100k keys; cache crashes at 20 s for 2 s. | The cold cache sends the full read load to the db: db load peaks above 4× baseline and thousands of requests fail.                    | Rate limiter (350/s, burst 50) between cache and db: fewer than 0.7× the failures.                                                    |
| `gray-failure`    | LB (round robin, health checks) → api (4 × 4 workers, queue 40). 160 rps; replica 2 slow ×10 from 10 s.                                    | The slow replica passes health checks and keeps a quarter of the traffic: p99 rises more than 10× and no replica is marked unhealthy. | `least_outstanding`: the slow replica's share falls below 8% and p99 improves more than 3×.                                           |
| `queue-rescue`    | api (4 × 32) → db (16 workers, writes 10/40 ms). Write spike 500 → 5,000 rps for 10 s from 20 s.                                           | Synchronous writes overload the db: more than 30% of requests fail.                                                                   | api → queue (20 consumers) → worker → db. Success stays above 99%; the backlog peaks above 20k and drains to zero.                    |

The retry-storm broken design intentionally triggers the `RETRY_STORM_RISK` validation warning.
Every fixed variant validates with no warnings.

## 10. Performance

- **Data layout.** The hot path allocates nothing: struct-of-arrays call pool, typed-array event
  records, ring-buffer queues, typed-array LRU, Zipf guide table, and per-edge lanes with
  cancellation (§2).
- **Fingerprint checks.** Every optimization was checked with fingerprint A/B runs (sha256 of
  frames, summary, traces and log), and each one changed no output.
- **Benchmark.** `pnpm bench` runs the reference design (client → LB → service → cache → DB)
  at 30,000 rps for 20 s with frames on. It reports the median of 5 runs after
  1 warm-up run.

| Measure (2026-12-07, i7-1255U, Node 24.14) | Value                     |
| ------------------------------------------ | ------------------------- |
| Events per run                             | 6.68M (about 11 per root) |
| Median events/s, pinned to the P-cores     | 2.80M                     |
| First, cool run                            | 3.50M                     |
| Wall time per run (median)                 | 2.39 s (8.4× real time)   |
| Peak RSS                                   | 115 MB                    |

The 3M events/s target is met while the CPU is cool. It is missed once the laptop
throttles: the i7-1255U is a 15 W part with 2 P-cores and 8 E-cores, and results vary by about
±40% with thermal state and scheduling.

To get comparable numbers on this machine, pin the run to the P-cores from PowerShell or cmd:

```
cmd /c "start /affinity 0xF /b /wait pnpm -s bench"
```

Unpinned runs that land on E-cores sustain about 1.9M events/s.

**Effect of cancelling timeouts.** Cancellation lowered the events/s figure while making each
run faster. Before it, stale timeouts were about 15% of all events. They were cheap to pop, which
inflated events/s to 4.1–4.3M. Wall time per run is the better comparison.

**Current profile.**

| Share | Where              |
| ----- | ------------------ |
| ~19%  | heap push and pop  |
| ~10%  | lane advance       |
| ~7%   | sampling           |
| ~5%   | `issueCall`        |
| ~2.5% | the latency sketch |

A 4-ary heap was tried and made no measurable difference.
