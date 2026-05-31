# ship-001 Package CLI Install

**Feature:** ship-001 → Finish CLI commands and package manifest for local and Pi package installation.

## Outcome

Finished the local/package install surface for `wf-pi-extension` without adding release or publish automation.

Implemented:

- Added `wf-pi --version` / `wf-pi -v`, reading the version from the package metadata found relative to the running CLI file so source, built, and packed installs report the same version.
- Added concise installed-CLI error reporting through the generated `dist/cli.js` wrapper: user-facing failures print `wf-pi: <message>` and set exit code `1` instead of dumping stack traces.
- Added clear missing-project diagnostics for `wf-pi open-plan` and `wf-pi open-archive` when `agent-work/features.yaml` is absent from the current project checkout.
- Kept existing tmux-gated command behavior unchanged: dashboard/session/workflow send commands still require tmux; `tui`, help, version, and artifact path commands do not.
- Added `scripts/package-check.mjs` and changed `npm run package:check` to run tests and then assert real `npm pack --dry-run --json` contents.
- Package check now verifies the manifest wiring and packed files:
  - `bin.wf-pi` → `dist/cli.js`
  - `main` → `dist/src/index.js`
  - `types` → `dist/src/index.d.ts`
  - `pi.extensions` includes `dist/src/extension/index.js`
  - `pi.image` → `agent-work/wf-pi-extension.png`
  - required README/docs/image/dist files are present
  - source, tests, node_modules, ticket work artifacts, and tarballs are absent
  - `dist/cli.js` remains executable
- Updated README install/smoke instructions for source builds, packed npm installs, and local Pi package installs using temporary directories and `pi install --local`.
- Documented that local Pi installs record the package source path in project `.pi/settings.json`, so real installs should use a stable checkout or tarball path.
- Updated `docs/STRUCTURE.md` with the current CLI version/error behavior and package check expectations.

## Files changed

- `src/cli.ts`
- `test/cli.test.ts`
- `scripts/link-cli.mjs`
- `scripts/package-check.mjs`
- `package.json`
- `README.md`
- `docs/STRUCTURE.md`
- `agent-work/features.yaml`

## Validation

- `npm test` — passed, 256 tests.
- `npm run package:check` — passed; package check reported 127 packed files.
- `git diff --check` — passed.
- Packed package smoke in a temporary project — passed:
  - `npm pack --pack-destination "$tmp"`
  - `npm install --ignore-scripts "$tmp"/wf-pi-extension-*.tgz`
  - `./node_modules/.bin/wf-pi help`
  - `./node_modules/.bin/wf-pi --version`
  - missing-project `open-plan` diagnostic
- Local Pi install smoke in a temporary project — passed during execution:
  - `PI_CODING_AGENT_DIR="$tmp/pi-home" pi install "$tmp"/wf-pi-extension-*.tgz --local`
  - `pi list` showed the project package
  - `.pi/settings.json` recorded the tarball path

## Deferred / follow-up

None for this ticket. Release automation, publishing, and broader dashboard navigation remain out of scope.
