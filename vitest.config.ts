import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

const shared = {
  include: ['test/**/*.test.ts'],
};

// The same tests run twice: on Node.js, and inside workerd, the Cloudflare Workers runtime.
export default defineConfig({
  test: {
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
