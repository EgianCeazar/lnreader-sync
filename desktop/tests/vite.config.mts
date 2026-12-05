import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Builds the test scripts into CommonJS files: `npm test`.
const dir = import.meta.dirname;
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(dir, '../src/shared'),
    },
  },
  ssr: { noExternal: true },
  build: {
    ssr: true,
    outDir: resolve(dir, 'out'),
    emptyOutDir: true,
    rollupOptions: {
      // core.test runs inside Electron; sync.test needs no Electron at all.
      external: ['electron'],
      input: {
        core: resolve(dir, 'core.test.ts'),
        sync: resolve(dir, 'sync.test.ts'),
        backup: resolve(dir, 'backup.test.ts'),
      },
      output: { format: 'cjs', entryFileNames: '[name].test.cjs' },
    },
  },
  logLevel: 'warn',
});
