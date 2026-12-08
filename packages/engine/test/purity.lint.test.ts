// Proves the engine-purity lint guard actually fires .
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import { enginePurityRules } from '../../../tooling/eslint-rules.js';

const eslint = new ESLint({
  overrideConfigFile: true,
  overrideConfig: [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      rules: enginePurityRules,
    },
  ],
});

async function ruleIds(code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: 'packages/engine/src/fixture.ts' });
  return (result?.messages ?? []).map((m) => m.ruleId ?? 'parse-error');
}

describe('engine purity lint guard', () => {
  it('rejects Math.random', async () => {
    expect(await ruleIds('export const x = Math.random();')).toContain('no-restricted-properties');
  });

  it('rejects wall-clock and host globals', async () => {
    const ids = await ruleIds(
      'export const a = Date.now(); export const b = performance.now(); setTimeout(() => {}, 1);',
    );
    expect(ids.filter((id) => id === 'no-restricted-globals')).toHaveLength(3);
  });

  it('rejects third-party and node imports', async () => {
    expect(
      await ruleIds("import { readFileSync } from 'node:fs'; export { readFileSync };"),
    ).toContain('no-restricted-imports');
    expect(await ruleIds("import { z } from 'zod'; export { z };")).toContain(
      'no-restricted-imports',
    );
  });

  it('allows @brownout/shared and relative imports', async () => {
    expect(
      await ruleIds(
        "import { newId } from '@brownout/shared'; import { y } from './y'; export { newId, y };",
      ),
    ).toEqual([]);
  });
});
