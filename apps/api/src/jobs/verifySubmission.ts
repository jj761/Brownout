// The verification job: runs a submitted design on every hidden seed of its challenge and
// records the verdict. Status moves queued → running → passed | failed | error, and every
// change is announced on the submission_updates channel.
import { and, eq, inArray } from 'drizzle-orm';
import type { Logger } from 'pino';
import type { Database } from '../db/client';
import { challenges, designSnapshots, submissions } from '../db/schema';
import { seedResult, verdict } from '../challenges/judge';
import { maskedSeed } from '../challenges/seeds';
import { notifySubmission } from '../realtime/notify';
import { SimRunError, SimTimeoutError, type SimPool } from '../sim/pool';

export interface VerifyDeps {
  database: Database;
  pool: SimPool;
  log: Logger;
}

/** What a submitter sees when their design could not be judged. */
export function describeRunError(err: unknown): string {
  if (err instanceof SimTimeoutError) {
    return 'The simulation took too long to finish. Try a design with fewer components or less fan-out.';
  }
  if (err instanceof SimRunError && err.name === 'SimLimitError') {
    return 'The simulation produced too many events to finish. Try a design with less fan-out or fewer retries.';
  }
  if (err instanceof SimRunError && err.name === 'InvalidDesignError') {
    return `The design could not be simulated: ${err.message}`;
  }
  return 'Verification failed unexpectedly.';
}

export async function verifySubmission(deps: VerifyDeps, submissionId: string): Promise<void> {
  const { database, pool, log } = deps;
  const { db, sql } = database;

  // A job retried after a crash finds the submission still running; anything finished is
  // left alone.
  const [claimed] = await db
    .update(submissions)
    .set({ status: 'running', startedAt: new Date() })
    .where(
      and(eq(submissions.id, submissionId), inArray(submissions.status, ['queued', 'running'])),
    )
    .returning();
  if (claimed === undefined) return;
  await notifySubmission(sql, submissionId);

  const finish = async (values: Partial<typeof submissions.$inferInsert>) => {
    await db
      .update(submissions)
      .set({ ...values, finishedAt: new Date() })
      .where(eq(submissions.id, submissionId));
    await notifySubmission(sql, submissionId);
  };

  try {
    const [row] = await db
      .select({ graph: designSnapshots.graph, challenge: challenges })
      .from(designSnapshots)
      .innerJoin(challenges, eq(challenges.id, claimed.challengeId))
      .where(eq(designSnapshots.id, claimed.snapshotId))
      .limit(1);
    if (row === undefined) throw new Error('submission without snapshot or challenge');
    const { graph, challenge } = row;

    // One failed run decides the outcome: cancel the others instead of waiting for them.
    const abort = new AbortController();
    let summaries;
    try {
      summaries = await Promise.all(
        challenge.hiddenSeeds.map((seed) =>
          pool
            .run({ design: graph, scenario: challenge.scenario, seed }, { signal: abort.signal })
            .catch((err: unknown) => {
              abort.abort();
              throw err;
            }),
        ),
      );
    } catch (err) {
      log.warn({ submissionId, err }, '[verify] run failed');
      await finish({ status: 'error', error: describeRunError(err) });
      return;
    }
    const results = summaries.map((summary, i) =>
      seedResult(maskedSeed(i), summary, challenge.rules),
    );
    const { passed, costPerHour } = verdict(results);
    await finish({ status: passed ? 'passed' : 'failed', passed, costPerHour, results });
    log.info({ submissionId, passed, costPerHour }, '[verify] done');
  } catch (err) {
    log.error({ submissionId, err }, '[verify] failed');
    await finish({ status: 'error', error: describeRunError(err) });
  }
}
