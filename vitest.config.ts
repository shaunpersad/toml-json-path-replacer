import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

const shared = {
  include: ['test/**/*.test.ts'],
};

// The same tests run twice: on Node.js, and inside workerd, the Cloudflare Workers runtime.
export default defineConfig({
  test: {
    // coverage runs on the Node.js project only, since V8 coverage does not reach inside workerd
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      reporter: ['text'],
      thresholds: { statements: 99, branches: 96, functions: 100, lines: 99 },
    },
    projects: [
      {
        test: { ...shared, name: 'node', environment: 'node' },
      },
      {
        plugins: [
          cloudflareTest({
            miniflare: {
              compatibilityDate: '2026-11-01',
            },
          }),
        ],
        test: { ...shared, name: 'workerd' },
      },
    ],
  },
});
