// Architecture rules shared by eslint.config.js and the lint-guard test.

/**
 * Engine purity: no DOM/Node APIs, no wall clock, no ambient randomness,
 * and no runtime imports besides @brownout/shared.
 */
export const enginePurityRules = {
  'no-restricted-globals': [
    'error',
    ...[
      'Date',
      'performance',
      'setTimeout',
      'setInterval',
      'setImmediate',
      'queueMicrotask',
      'window',
      'document',
      'self',
      'globalThis',
      'process',
      'require',
      'crypto',
      'fetch',
    ].map((name) => ({
      name,
      message: `Engine purity: '${name}' is not allowed in packages/engine/src.`,
    })),
  ],
  'no-restricted-properties': [
    'error',
    {
      object: 'Math',
      property: 'random',
      message: 'Engine purity: use a named RNG stream from core/rng.ts.',
    },
  ],
  'no-restricted-imports': [
    'error',
    {
      patterns: [
        {
          regex: '^(?!@brownout/shared$|[.]{1,2}/).*',
          message: 'Engine purity: src may import only @brownout/shared and relative modules.',
        },
      ],
    },
  ],
};

/** shared may depend on zod and nanoid only. */
export const sharedImportRules = {
  'no-restricted-imports': [
    'error',
    {
      patterns: [
        {
          regex: '^(?!zod(/|$)|nanoid(/|$)|[.]{1,2}/).*',
          message: '@brownout/shared may import only zod, nanoid and relative modules.',
        },
      ],
    },
  ],
};

export const noAppCrossImports = (other) => ({
  'no-restricted-imports': [
    'error',
    {
      patterns: [
        {
          group: [`@brownout/${other}`, `@brownout/${other}/*`],
          message: 'Apps must not import each other.',
        },
      ],
    },
  ],
});
