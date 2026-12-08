import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    start: 'src/start.ts',
    'sim/simWorker': 'src/sim/simWorker.ts',
  },
  format: ['esm'],
  platform: 'node',
  target: 'node24',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: false,
  // Workspace packages export TypeScript source, so bundle them in; keep npm deps external.
  noExternal: [/^@brownout\//],
});
