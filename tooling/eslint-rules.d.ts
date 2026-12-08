import type { Linter } from 'eslint';

export const enginePurityRules: Linter.RulesRecord;
export const sharedImportRules: Linter.RulesRecord;
export function noAppCrossImports(other: string): Linter.RulesRecord;
