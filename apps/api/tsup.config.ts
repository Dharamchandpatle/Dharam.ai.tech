import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    server: 'src/server.ts',
    'db/bootstrap-cli': 'src/db/bootstrap-cli.ts',
    'db/seed-cli': 'src/db/seed-cli.ts',
    'db/sync-indexes': 'src/db/sync-indexes.ts',
    'pdf-import-worker': 'src/jobs/pdf-import-worker.mjs',
  },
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
