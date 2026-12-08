// Background jobs on pg-boss: the submission verification queue.
import { PgBoss } from 'pg-boss';
import type { Logger } from 'pino';

export const VERIFY_QUEUE = 'verify-submission';

export interface Jobs {
  enqueueVerification(submissionId: string): Promise<void>;
  stop(): Promise<void>;
}

interface VerifyJob {
  submissionId: string;
}

export async function startJobs(opts: {
  databaseUrl: string;
  /** How many submissions are verified at once by this process. */
  concurrency: number;
  verify: (submissionId: string) => Promise<void>;
  log: Logger;
  /** Off in processes that only enqueue. */
  work?: boolean;
}): Promise<Jobs> {
  const boss = new PgBoss(opts.databaseUrl);
  boss.on('error', (err) => opts.log.error({ err }, '[jobs] pg-boss error'));
  await boss.start();
  await boss.createQueue(VERIFY_QUEUE, {
    // A job whose process died mid-run is picked up again; the job itself is idempotent.
    retryLimit: 2,
    retryDelay: 5,
    expireInSeconds: 15 * 60,
  });
  if (opts.work !== false) {
    await boss.work<VerifyJob>(
      VERIFY_QUEUE,
      { localConcurrency: opts.concurrency, batchSize: 1, pollingIntervalSeconds: 1 },
      async ([job]) => {
        if (job) await opts.verify(job.data.submissionId);
      },
    );
  }
  return {
    async enqueueVerification(submissionId) {
      await boss.send(VERIFY_QUEUE, { submissionId } satisfies VerifyJob);
    },
    stop: () => boss.stop({ graceful: true, timeout: 10_000 }),
  };
}
