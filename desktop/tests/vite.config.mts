import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Builds the test scripts into Node CommonJS files: `npm test`.
const dir = import.meta.dirname;
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(dir, '../src/shared'),
      electron: resolve(dir, 'electron-stub.ts'),
    },
  },
  ssr: { noExternal: true },
  build: {
    ssr: true,
    outDir: resolve(dir, 'out'),
    emptyOutDir: true,
    rollupOptions: {
      input: { core: resolve(dir, 'core.test.ts'), sync: resolve(dir, 'sync.test.ts') },
      output: { format: 'cjs', entryFileNames: '[name].test.cjs' },
    },
  },
  logLevel: 'warn',
});
