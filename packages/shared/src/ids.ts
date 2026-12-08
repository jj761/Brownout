import { customAlphabet, nanoid } from 'nanoid';

/** Stable node/edge id. RNG substreams key off it, so it must never change once created. */
export function newId(): string {
  return nanoid(10);
}

const slugAlphabet = customAlphabet(
  '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ',
  10,
);

/** URL-safe share slug. */
export function newSlug(): string {
  return slugAlphabet();
}
