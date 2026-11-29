import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts', 'src/db/bootstrap-cli.ts', 'src/db/seed-cli.ts', 'src/db/sync-indexes.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node20',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: true,
  // The shared package ships TypeScript source; bundle it into the API output.
  noExternal: ['@jobsetu/shared'],
  // Dev-only (in-memory MongoDB); never loaded in production, so keep it out of the bundle.
  external: ['mongodb-memory-server'],
});
