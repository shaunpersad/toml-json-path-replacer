const lib = require('../../dist/index.cjs');

(async () => {
  const { runSmoke } = await import('./run.mjs');
  const passed = runSmoke(lib);
  console.log(`CommonJS on Node.js ${process.version}: ${passed.length} checks passed.`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
