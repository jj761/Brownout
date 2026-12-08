// Server-sent events for one submission: the current state first, then every change,
// until the submission finishes or the client goes away.
import type { Request, Response } from 'express';
import type { SubmissionDto } from '@brownout/shared';
import type { SubmissionEvents } from './notify';

const HEARTBEAT_MS = 15_000;
const TERMINAL = new Set(['passed', 'failed', 'error']);

export async function streamSubmission(
  req: Request,
  res: Response,
  opts: {
    id: string;
    events: SubmissionEvents;
    load: () => Promise<SubmissionDto>;
    heartbeatMs?: number;
  },
): Promise<void> {
  res.status(200).set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();

  let closed = false;
  let last = '';
  let sending = Promise.resolve();
  const heartbeat = setInterval(() => res.write(': ping\n\n'), opts.heartbeatMs ?? HEARTBEAT_MS);
  // Subscribe before the first load, so no change can slip in between.
  const unsubscribe = opts.events.subscribe(opts.id, () => void send());

  function close(): void {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    unsubscribe();
    res.end();
  }

  // Sends are chained so events reach the client in order.
  function send(): Promise<void> {
    sending = sending.then(async () => {
      if (closed) return;
      try {
        const dto = await opts.load();
        const json = JSON.stringify(dto);
        if (closed || json === last) return;
        last = json;
        res.write(`event: submission\ndata: ${json}\n\n`);
        if (TERMINAL.has(dto.status)) close();
      } catch {
        close();
      }
    });
    return sending;
  }

  req.on('close', close);
  await send();
}
