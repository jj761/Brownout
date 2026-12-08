// Messages between the simulation pool and its worker threads.
import type { SimInput } from '@brownout/engine';
import type { RunSummary } from '@brownout/shared';

export interface SimRequest {
  id: number;
  input: SimInput;
  maxEvents: number;
}

export type SimReply =
  | { ready: true }
  | { id: number; ok: true; summary: RunSummary }
  | { id: number; ok: false; error: { name: string; message: string } };
