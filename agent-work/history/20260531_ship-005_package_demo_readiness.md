**Feature:** ship-005 → Prepare package checks and an example demo workflow project.

## Outcome

Prepared final package/demo readiness for `wf-pi-extension`. The package now includes a minimal demo workflow project, deterministic packed-package smoke, stronger package content checks, and updated user/developer documentation for package validation and isolated Pi package lifecycle smoke.

## Implemented

- Added `examples/demo-workflow/` as a small packaged workflow project:
  - `agent-work/features.yaml` has completed, in-progress, blocked pending, and ready pending tickets.
  - `agent-work/plans/demo-002.md` provides an active plan artifact.
  - `agent-work/history/20260531_demo-001.md` provides a completed history artifact.
  - `README.md` explains source, packed package, and isolated Pi lifecycle smoke usage.
- Added `test/demo-project.test.ts` to verify the demo feature file parses, covers dashboard-ready states, and renders semantic dashboard output without a full-screen golden snapshot.
- Added `scripts/package-smoke.mjs` and `npm run package:smoke`:
  - packs the package into a temp directory;
  - copies the demo project into a temp project;
  - installs the packed tarball with exact direct runtime/peer dependency versions from `package-lock.json`;
  - uses fake `tmux` and `pi` binaries so `doctor` is deterministic and does not require real host tools;
  - verifies installed `wf-pi help`, `--version`, `open-plan demo-002`, and `doctor`.
- Updated `npm run package:check` to run `npm test`, package content assertions, and package smoke.
- Strengthened `scripts/package-check.mjs` to require demo files and reject `node_modules` at any package path depth while preserving existing root source/test/workflow-artifact exclusions.
- Updated README, User Guide, Developer Guide, and Structure docs for the demo workflow, deterministic package smoke, package contents, and isolated `pi install --local` / `pi uninstall --local` cleanup.

## Review Fixes

- Fixed package smoke peer-dependency drift by installing exact direct runtime and peer dependency versions from the repository lockfile.
- Fixed package content checks so nested demo `node_modules` cannot be packed silently.
- Clarified docs so `npm run package:smoke` / `npm run package:check` are shown as repository-root commands, and `package:check` is documented as including `package:smoke`.

## Validation

- `npm test` — passed, 314 passing / 1 skipped.
- `npm run visual:check -- dash-008` — passed.
- `npm run package:smoke` — passed.
- `npm run package:check` — passed.
- `git diff --check` — passed.

## Notes

- No dashboard/TUI visual code was changed.
- No new `ship-005` visual artifacts were required; the existing `dash-008` visual gate remains the maintained example.
- Real Pi install/uninstall lifecycle smoke remains manual/optional and documented with a temp project plus isolated `PI_CODING_AGENT_DIR`; automated package checks use fake `tmux`/`pi` to stay deterministic.
