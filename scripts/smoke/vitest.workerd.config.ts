import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// Runs the built package, not the source, inside workerd, the Cloudflare Workers runtime.
export default defineConfig({
  plugins: [
    cloudflareTest({
      miniflare: {
        compatibilityDate: '2026-11-01',
      },
    }),
  ],
  test: {
    name: 'workerd-smoke',
    include: ['scripts/smoke/workerd.test.mjs'],
  },
});
