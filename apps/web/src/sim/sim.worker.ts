// Web Worker entry: owns one SimRunner. The play loop re-enters through a MessageChannel
// self-post (not setTimeout(0), which browsers clamp to 4 ms after a few nested calls).
import type { MainToWorker, WorkerToMain } from '@brownout/shared';
import { SimRunner } from './runner';

const channel = new MessageChannel();

const runner = new SimRunner({
  post: (msg: WorkerToMain, transfer?: Transferable[]) => {
    self.postMessage(msg, { transfer: transfer ?? [] });
  },
  now: () => performance.now(),
  schedule: (delayMs) => {
    if (delayMs > 0) setTimeout(() => runner.tick(), delayMs);
    else channel.port2.postMessage(null);
  },
});

channel.port1.onmessage = () => runner.tick();
self.onmessage = (e: MessageEvent<MainToWorker>) => runner.handle(e.data);
