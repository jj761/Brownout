// Upserts the built-in challenges by slug. Run by `pnpm db:seed` and by the tests.
import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { challenges } from '../db/schema';
import { CHALLENGES, type ChallengeDefinition } from './definitions';
import { hiddenSeeds } from './seeds';

export async function seedChallenges(
  db: Db,
  secret: string,
  definitions: readonly ChallengeDefinition[] = CHALLENGES,
): Promise<number> {
  for (const c of definitions) {
    const row = {
      slug: c.slug,
      title: c.title,
      difficulty: c.difficulty,
      descriptionMd: c.descriptionMd,
      scenario: c.scenario,
      rules: c.rules,
      starterGraph: c.starter,
      referenceGraph: c.reference,
      hiddenSeeds: hiddenSeeds(c.slug, secret),
      sortOrder: c.sortOrder,
      published: true,
    };
    await db
      .insert(challenges)
      .values(row)
      .onConflictDoUpdate({
        target: challenges.slug,
        set: { ...row, slug: sql`excluded.slug` },
      });
  }
  return definitions.length;
}
