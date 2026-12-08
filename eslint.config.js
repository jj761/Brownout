import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { enginePurityRules, noAppCrossImports, sharedImportRules } from './tooling/eslint-rules.js';

export default defineConfig(
  globalIgnores([
    '**/node_modules/**',
    '**/dist/**',
    '**/coverage/**',
    'playwright-report/**',
    'test-results/**',
    // Gitignored throwaway scripts.
    'packages/engine/scratch/**',
  ]),

  js.configs.recommended,
  tseslint.configs.recommended,

  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['tooling/*.d.ts'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },

  // Plain JS config/tooling files run in Node.
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    languageOptions: { globals: globals.node },
  },

  { files: ['apps/web/public/**/*.js'], languageOptions: { globals: globals.browser } },
  { files: ['packages/engine/src/**/*.ts'], rules: enginePurityRules },
  { files: ['packages/shared/src/**/*.ts'], rules: sharedImportRules },

  {
    files: ['apps/web/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat['recommended-latest']],
    languageOptions: { globals: globals.browser },
  },
  { files: ['apps/web/src/**/*.{ts,tsx}'], rules: noAppCrossImports('api') },

  {
    files: ['apps/api/**/*.ts', 'packages/engine/bin/**/*.ts', 'packages/engine/bench/**/*.ts'],
    languageOptions: { globals: globals.node },
  },
  { files: ['apps/api/src/**/*.ts'], rules: noAppCrossImports('web') },

  prettier,
);
