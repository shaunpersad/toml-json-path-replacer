## Development
Building needs the Node.js version in `.nvmrc`. The published package supports the Node.js versions in the `engines` field of `package.json`.

- `npm test` runs the tests on Node.js and inside workerd.
- `npm run test:coverage` measures coverage on Node.js and fails below the thresholds in `vitest.config.ts`.
- `npm run lint` and `npm run typecheck` check the code.
- `npm run build` builds the package into `dist`.
- `npm run check:package` checks the package exports with publint and Are the Types Wrong.
- `npm run smoke:node` runs the built package from CommonJS and ES modules.
- `npm run smoke:workerd` runs the built package inside workerd.
- `npm run smoke:browser` runs the built package in Chromium, Firefox, and WebKit. Run `npx playwright install` first.

The property tests run 1,000 random cases by default. Set `PROPERTY_RUNS` to run more, for example `PROPERTY_RUNS=20000 npm test`.

## Releasing
Publishing a GitHub release publishes the package to npm.

1. Update the version, for example `npm version 1.0.0`. This commits the change and creates the `v1.0.0` tag.
2. Push the commit and the tag: `git push --follow-tags`.
3. On GitHub, create a release from the tag and publish it.
   Mark the release as a pre-release to publish it under the `next` tag on npm.

The release workflow runs the full CI suite first.
It stops if the release tag does not match the version in `package.json`.
To check a release locally without publishing it, run `npm publish --dry-run`.

The workflow uses npm trusted publishing, so the repository needs no npm token.
The trusted publisher on npmjs.com must name the repository `shaunpersad/toml-json-path-replacer` and the workflow file `release.yaml`.
