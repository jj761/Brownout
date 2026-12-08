// worker_threads entry: runs one simulation per message to completion, without frames.
import { parentPort } from 'node:worker_threads';
import { runToCompletion } from '@brownout/engine';
import type { SimReply, SimRequest } from './protocol';

if (!parentPort) throw new Error('simWorker must run in a worker thread');
const port = parentPort;

port.on('message', ({ id, input, maxEvents }: SimRequest) => {
  let reply: SimReply;
  try {
    const summary = runToCompletion(
      { ...input, options: { ...input.options, collectFrames: false } },
      { maxEvents },
    );
    reply = { id, ok: true, summary };
  } catch (err) {
    const e = err instanceof Error ? err : new Error(String(err));
    reply = { id, ok: false, error: { name: e.name, message: e.message } };
  }
  port.postMessage(reply);
});

// Tell the pool this worker has loaded, so start-up time never counts against a run.
port.postMessage({ ready: true } satisfies SimReply);
