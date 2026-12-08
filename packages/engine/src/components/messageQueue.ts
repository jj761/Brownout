// Message queue (amendment A12). The enqueue station acks producers; a
// delivery loop pushes messages to the single downstream edge with bounded concurrency.
// The backlog is durable: it survives a crash, deliveries stop while the node is down,
// and deliveries already in flight complete normally.
import type { MessageQueueConfig } from '@brownout/shared';
import { EV_QUEUE_REDELIVER, PARENT_QUEUE, R_UP, ST_OK, ST_REJECTED } from '../core/constants';
import { log } from '../metrics/observe';
import { issueCall } from '../model/calls';
import { finishCall, schedule } from '../model/station';
import type { NodeRt, SimState } from '../model/state';

/** At most one QUEUE_BACKLOG_FULL log per node per this many ms. */
const FULL_LOG_INTERVAL = 5000;

export class MqState {
  // Backlog: FIFO ring of messages in struct-of-arrays form (power-of-two capacity).
  private cap = 1024;
  private head = 0;
  len = 0;
  private kind = new Uint8Array(this.cap);
  private key = new Int32Array(this.cap);
  private rootId = new Int32Array(this.cap);
  private enqueuedAt = new Float64Array(this.cap);
  private deliveries = new Uint8Array(this.cap);

  // Message popped by shift().
  outKind = 0;
  outKey = 0;
  outRootId = 0;
  outEnqueuedAt = 0;
  outDeliveries = 0;

  active = 0;
  peakBacklog = 0;
  delivered = 0;
  deadLettered = 0;
  maxAge = -1;
  lastFullLog = -Infinity;

  readonly maxBacklog: number;
  readonly consumers: number;
  readonly maxDeliveries: number;
  readonly redeliveryDelay: number;

  constructor(cfg: MessageQueueConfig) {
    this.maxBacklog = cfg.maxBacklog;
    this.consumers = cfg.consumers;
    this.maxDeliveries = cfg.maxDeliveries;
    this.redeliveryDelay = cfg.redeliveryDelayMs;
  }

  push(kind: number, key: number, rootId: number, enqueuedAt: number, deliveries: number): void {
    if (this.len === this.cap) this.grow();
    const i = (this.head + this.len) & (this.cap - 1);
    this.kind[i] = kind;
    this.key[i] = key;
    this.rootId[i] = rootId;
    this.enqueuedAt[i] = enqueuedAt;
    this.deliveries[i] = deliveries;
    this.len++;
    if (this.len > this.peakBacklog) this.peakBacklog = this.len;
  }

  /** Pops the oldest message into the out* fields. Caller must check len > 0. */
  shift(): void {
    const i = this.head;
    this.outKind = this.kind[i]!;
    this.outKey = this.key[i]!;
    this.outRootId = this.rootId[i]!;
    this.outEnqueuedAt = this.enqueuedAt[i]!;
    this.outDeliveries = this.deliveries[i]!;
    this.head = (i + 1) & (this.cap - 1);
    this.len--;
  }

  /** Enqueue time of the message at the head, or NaN when empty. */
  headEnqueuedAt(): number {
    return this.len > 0 ? this.enqueuedAt[this.head]! : NaN;
  }

  private grow(): void {
    const cap = this.cap * 2;
    const mask = this.cap - 1;
    const kind = new Uint8Array(cap);
    const key = new Int32Array(cap);
    const rootId = new Int32Array(cap);
    const enq = new Float64Array(cap);
    const del = new Uint8Array(cap);
    for (let n = 0; n < this.len; n++) {
      const i = (this.head + n) & mask;
      kind[n] = this.kind[i]!;
      key[n] = this.key[i]!;
      rootId[n] = this.rootId[i]!;
      enq[n] = this.enqueuedAt[i]!;
      del[n] = this.deliveries[i]!;
    }
    this.kind = kind;
    this.key = key;
    this.rootId = rootId;
    this.enqueuedAt = enq;
    this.deliveries = del;
    this.cap = cap;
    this.head = 0;
  }
}

/** Starts deliveries while consumers are free and the queue node is up. */
export function mqPump(sim: SimState, node: NodeRt): void {
  const mq = node.mq!;
  const r = node.replicas[0]!;
  if (r.state !== R_UP || r.hung) return;
  const edge = node.outEdges[0]!;
  while (mq.active < mq.consumers && mq.len > 0) {
    mq.shift();
    mq.active++;
    // Parent = the queue itself: parentGen carries the node index, childIdx the
    // delivery count, rootSentAt the enqueue time (for the message age).
    issueCall(
      sim,
      PARENT_QUEUE,
      node.index,
      mq.outDeliveries,
      edge,
      mq.outKind,
      mq.outKey,
      mq.outRootId,
      mq.outEnqueuedAt,
      1,
      Infinity,
      -1,
    );
  }
}

/** SERVICE_DONE at the enqueue station: store the message and ack, or reject when full. */
export function mqStep(sim: SimState, slot: number, node: NodeRt): void {
  const c = sim.calls;
  const mq = node.mq!;
  if (mq.len >= mq.maxBacklog) {
    if (sim.now - mq.lastFullLog >= FULL_LOG_INTERVAL) {
      mq.lastFullLog = sim.now;
      log(sim, 'warn', 'QUEUE_BACKLOG_FULL', `${node.name} backlog is full`, node.id);
    }
    finishCall(sim, slot, ST_REJECTED);
    return;
  }
  mq.push(c.kind[slot]!, c.key[slot]!, c.rootId[slot]!, sim.now, 0);
  finishCall(sim, slot, ST_OK);
  mqPump(sim, node);
}

/** A delivery (after the edge's retries) finished. */
export function mqDeliveryDone(sim: SimState, slot: number, status: number): void {
  const c = sim.calls;
  const node = sim.nodes[c.callerNode[slot]!]!;
  const mq = node.mq!;
  mq.active--;
  if (status === ST_OK) {
    mq.delivered++;
    const age = sim.now - c.rootSentAt[slot]!;
    if (age > mq.maxAge) mq.maxAge = age;
  } else {
    const deliveries = c.childIdx[slot]! + 1;
    if (deliveries < mq.maxDeliveries) {
      c.childIdx[slot] = deliveries;
      c.refs[slot]!++; // held by the QUEUE_REDELIVER event
      schedule(sim, sim.now + mq.redeliveryDelay, EV_QUEUE_REDELIVER, slot, c.gen[slot]!, 0);
    } else {
      mq.deadLettered++;
    }
  }
  mqPump(sim, node);
}

/** QUEUE_REDELIVER: the failed message goes back to the tail of the backlog. */
export function onQueueRedeliver(sim: SimState, slot: number, gen: number): void {
  const c = sim.calls;
  if (!c.isLive(slot, gen)) return;
  const node = sim.nodes[c.callerNode[slot]!]!;
  node.mq!.push(
    c.kind[slot]!,
    c.key[slot]!,
    c.rootId[slot]!,
    c.rootSentAt[slot]!,
    c.childIdx[slot]!,
  );
  c.release(slot);
  mqPump(sim, node);
}
