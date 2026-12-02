/**
 * Checks the built package in any runtime. Node.js, the browser page, and the workerd test all call this with the loaded module.
 */
export function runSmoke({ tomlJSONPathReplacer }) {
  const passed = [];
  const check = (name, ok) => {
    if (!ok) {
      throw new Error(`Smoke check failed: ${name}`);
    }
    passed.push(name);
  };

  const toml = [
    '# worker settings',
    'name = "my-worker" # the name',
    '',
    '[limits]',
    'cpu_ms = 100',
    '',
    '[[d1_databases]]',
    'binding = "DB"',
  ].join('\n');

  check(
    'replaces a value and keeps its comment',
    tomlJSONPathReplacer(toml, ['name'], 'renamed').includes('name = "renamed" # the name'),
  );
  check(
    'adds a key to a table',
    tomlJSONPathReplacer(toml, ['limits', 'wall_ms'], 50).includes('cpu_ms = 100\nwall_ms = 50'),
  );
  check(
    'appends a table array element',
    tomlJSONPathReplacer(toml, ['d1_databases', 1], { binding: 'DB2' }).endsWith('[[d1_databases]]\nbinding = "DB2"'),
  );
  check(
    'removes a table',
    !tomlJSONPathReplacer(toml, ['limits'], undefined).includes('[limits]'),
  );
  check(
    'writes a Date',
    tomlJSONPathReplacer('', ['at'], new Date(0)) === 'at = 1970-01-01T00:00:00.000Z',
  );

  let message = '';
  try {
    tomlJSONPathReplacer(toml, ['d1_databases', 5], { binding: 'DB6' });
  } catch (error) {
    message = String(error);
  }
  check('rejects skipped array elements', message.includes('Cannot skip array elements'));

  return passed;
}
