// Hidden seeds: derived from a secret, so the public repository never contains the seeds a
// deployment verifies with. The same secret and slug always give the same seeds.
import { createHmac } from 'node:crypto';

export const HIDDEN_SEED_COUNT = 5;

export function hiddenSeeds(slug: string, secret: string): string[] {
  return Array.from({ length: HIDDEN_SEED_COUNT }, (_, i) =>
    createHmac('sha256', secret).update(`${slug}:${i}`).digest('base64url').slice(0, 16),
  );
}

/** The public label shown in place of seed `i` (0-based). */
export const maskedSeed = (i: number): string => `hidden-${i + 1}`;

export { PRACTICE_SEED } from '@brownout/shared';
