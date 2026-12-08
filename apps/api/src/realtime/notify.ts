// Submission updates over Postgres LISTEN/NOTIFY. The verification job notifies with the
// submission id; every API process keeps one listening connection and fans the ids out to
// its in-process subscribers (open SSE streams).
import type postgres from 'postgres';

export const SUBMISSION_CHANNEL = 'submission_updates';

export function notifySubmission(sql: postgres.Sql, submissionId: string): Promise<void> {
  return sql.notify(SUBMISSION_CHANNEL, submissionId).then(() => undefined);
}

type Listener = () => void;

export class SubmissionEvents {
  private readonly listeners = new Map<string, Set<Listener>>();
  private stopListening: (() => Promise<void>) | null = null;

  constructor(private readonly sql: postgres.Sql) {}

  async start(): Promise<void> {
    const { unlisten } = await this.sql.listen(SUBMISSION_CHANNEL, (id) => this.emit(id));
    this.stopListening = unlisten;
  }

  /** Calls `fn` whenever submission `id` changes. Returns the unsubscribe function. */
  subscribe(id: string, fn: Listener): () => void {
    let set = this.listeners.get(id);
    if (!set) this.listeners.set(id, (set = new Set()));
    set.add(fn);
    return () => {
      set.delete(fn);
      if (set.size === 0) this.listeners.delete(id);
    };
  }

  subscriberCount(): number {
    let n = 0;
    for (const set of this.listeners.values()) n += set.size;
    return n;
  }

  async close(): Promise<void> {
    this.listeners.clear();
    await this.stopListening?.();
    this.stopListening = null;
  }

  private emit(id: string): void {
    for (const fn of this.listeners.get(id) ?? []) fn();
  }
}
