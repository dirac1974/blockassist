import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// @blockassist/sdk is linked from ../sdk with its own node_modules. Pin the shared runtime libraries to
// this package's copies so PublicKey / Buffer instances are the same classes on both sides.
const local = (p: string): string => fileURLToPath(new URL(`./node_modules/${p}`, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@solana/web3.js': local('@solana/web3.js'),
      buffer: local('buffer'),
    },
    dedupe: ['react', 'react-dom'],
  },
  define: {
    'process.env.NODE_DEBUG': 'undefined',
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 4096,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./test/setup.ts'],
    include: ['test/**/*.spec.{ts,tsx}'],
  },
});
