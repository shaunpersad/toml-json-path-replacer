import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm', 'cjs'],
  /**
   * ES2022 runs in every supported runtime: Node.js 20.19, workerd, Chrome 94, Firefox 93, and Safari 16.4.
   */
  target: 'es2022',
  platform: 'neutral',
  dts: true,
  sourcemap: true,
  clean: true,
});
