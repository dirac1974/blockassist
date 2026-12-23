import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

// Resolve mock paths via fileURLToPath rather than URL.pathname: on Windows the
// latter yields a leading-slash, percent-encoded path (e.g. "/C:/Users/My%20Name/…")
// that Vitest cannot resolve when the home directory contains a space.
const here = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    environment: 'node',
    include: ['**/*.test.ts', '**/__tests__/**/*.test.ts'],
    exclude: ['node_modules', '.expo', 'dist'],
    coverage: {
      reporter: ['text', 'html', 'json-summary'],
      include: ['services/**', 'hooks/**', 'lib/**'],
      exclude: ['**/__tests__/**'],
    },
  },
  resolve: {
    alias: {
      // Stub react-native + expo modules in tests; pure functions only.
      'react-native': resolve(here, 'test-mocks/react-native.ts'),
      'expo-location': resolve(here, 'test-mocks/expo-location.ts'),
      'expo-secure-store': resolve(here, 'test-mocks/expo-secure-store.ts'),
      'expo-task-manager': resolve(here, 'test-mocks/expo-task-manager.ts'),
      'expo-background-fetch': resolve(here, 'test-mocks/expo-background-fetch.ts'),
      'expo-notifications': resolve(here, 'test-mocks/expo-notifications.ts'),
    },
  },
});
