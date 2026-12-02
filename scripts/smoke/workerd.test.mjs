import { expect, it } from 'vitest';
import * as lib from '../../dist/index.js';
import { runSmoke } from './run.mjs';

it('runs the built package inside workerd', () => {
  const passed = runSmoke(lib);
  console.log(`ESM in workerd: ${passed.length} checks passed.`);
  expect(passed.length).toBeGreaterThan(0);
});
