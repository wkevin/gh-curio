import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    // Default to the Node environment; component test files opt in to the
    // jsdom environment via the `// @vitest-environment jsdom` pragma so
    // pure-Node tests (most of `lib/__tests__/`) don't pay the jsdom boot
    // cost.
    environment: 'node',
    include: [
      'lib/__tests__/**/*.test.ts',
      'components/__tests__/**/*.test.{ts,tsx}',
      'app/**/__tests__/**/*.test.{ts,tsx}',
      'server/**/__tests__/**/*.test.ts',
      'scripts/__tests__/**/*.test.ts',
    ],
    // Each test file uses a fresh temp dir; no global setup needed.
    pool: 'forks', // isolate module state across files
  },
  // The app tsconfig uses `jsx: "preserve"` so Next.js can do the transform.
  // Vitest runs the JSX through esbuild directly, so we tell it to use the
  // automatic runtime (matches React 19 conventions) — without this, JSX in
  // .tsx test files resolves to bare `React.createElement` calls and blows
  // up with "React is not defined".
  esbuild: {
    jsx: 'automatic',
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
