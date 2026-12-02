# toml-json-path-replacer
Use JSON paths to set or remove values in TOML strings, while keeping comments and formatting.

## Installation
```bash
npm i toml-json-path-replacer
```

## Usage
```javascript
import { tomlJSONPathReplacer } from 'toml-json-path-replacer';
// or: const { tomlJSONPathReplacer } = require('toml-json-path-replacer');

const toml = `
name = "my-worker" # worker name
`;
const updatedTOML = tomlJSONPathReplacer(
  toml, // the TOML string
  ['name'], // the JSON path to set
  'my-updated-worker', // the new value, or undefined to remove the path
);
// name = "my-updated-worker" # worker name
```

`tomlJSONPathReplacer` returns a new string. It does not change its arguments.

## Examples
```javascript
const toml = `
workers_dev = false
route = { pattern = "example.org/*", zone_name = "example.org" } # my route

kv_namespaces = [
  { binding = "<MY_NAMESPACE>", id = "<KV_ID>" } # my kv
]

[limits]
cpu_ms = 100

[env.staging]
# Overrides above
route = { pattern = "staging.example.org/*", zone_name = "example.org" }
`;

tomlJSONPathReplacer(toml, ['workers_dev'], true);
// workers_dev = true

tomlJSONPathReplacer(toml, ['route', 'pattern'], 'api.example.org/*');
// route = { pattern = "api.example.org/*", zone_name = "example.org" } # my route

tomlJSONPathReplacer(toml, ['limits', 'cpu_ms'], 50);
// [limits]
// cpu_ms = 50

tomlJSONPathReplacer(toml, ['kv_namespaces', 0, 'id'], 'new-id');
// kv_namespaces = [
//   { binding = "<MY_NAMESPACE>", id = "new-id" } # my kv
// ]

tomlJSONPathReplacer(toml, ['env', 'staging', 'route', 'pattern'], 'api.staging.example.org/*');
// [env.staging]
// # Overrides above
// route = { pattern = "api.staging.example.org/*", zone_name = "example.org" }

tomlJSONPathReplacer(toml, ['env', 'staging', 'route'], {
  pattern: 'api.staging.example.com/*',
  zone_name: 'api.staging.example.com',
});
// [env.staging]
// # Overrides above
// route = { pattern = "api.staging.example.com/*", zone_name = "api.staging.example.com" }

tomlJSONPathReplacer(toml, ['env', 'production'], {
  route: {
    pattern: 'example.com/*',
    zone_name: 'example.com',
  },
});
// adds this to the end of the file:
// [env.production]
// route = { pattern = "example.com/*", zone_name = "example.com" }

tomlJSONPathReplacer(toml, ['env', 'staging'], undefined);
// removes the [env.staging] table
```

## Behavior

- **Paths.** Each path segment is a key or an array index. A number, or a digit string such as `"0"`, is an index when it points into an array. On an existing table it is a plain key.
- **Missing paths.** A missing path is created. New tables go to the end of the file. New top-level values go to the top of the file, where no table header can claim them.
- **Arrays.** You can replace any element or append one at the end. Skipping past the end throws `Cannot skip array elements when inserting.`
- **Type changes.** Setting a new type replaces the old value, its sub-tables included. A table array element that is set to a non-table turns the table array into an inline array.
- **Removals.** Pass `undefined` to remove a path and everything below it. A table stays in place, empty, when you remove its last key. Removing a path that does not exist returns the input unchanged.
- **Formatting.** Comments and layout outside the changed value stay as they are. Edits inside inline tables keep the text of the other keys.
- **Values.** Strings, numbers, booleans, `bigint`, `Date`, arrays, and plain objects are supported. Object properties set to `undefined` are skipped. `null` throws, because TOML has no null.
- **Errors.** Invalid input TOML throws a parse error. The function never returns invalid TOML: if an update would produce it, the function throws instead.

## Compatibility

- Node.js 20.19 or later, 22.13 or later, and 24 or later.
- Cloudflare Workers.
- Browsers, through a bundler or a CDN that serves ES modules.

The package ships ES modules and CommonJS, with TypeScript types for both.
