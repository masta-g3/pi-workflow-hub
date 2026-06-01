# ship-004 — User and developer docs

## Outcome

Wrote practical user and maintainer documentation for `wf-pi-extension` and updated Agent Hub reuse guidance. The docs explain installation, dashboard usage, workflow actions, ticket-session lifecycle, project-scoped Skills/MCP, doctor/smoke/package checks, visual QA applicability, architecture/state ownership, validation, and exactly which Agent Hub patterns were adapted, deferred, or rejected.

## Completed

- Reworked `README.md` into a concise front door with prerequisites, source/package smoke paths, CLI cheat sheet, implemented dashboard keys, session lifecycle, Skills/MCP summary, validation commands, and documentation map.
- Added `docs/USER_GUIDE.md` with copy/pasteable project setup, install, packed-package smoke, dashboard, workflow action, ticket session, Skills/MCP, troubleshooting, validation, and visual QA guidance.
- Added `docs/DEVELOPER_GUIDE.md` covering module boundaries, state ownership, session/heartbeat flow, workflow stage/artifact rules, safe extension patterns, validation, visual QA, and Agent Hub reuse summary.
- Updated `docs/STRUCTURE.md` with the final docs map and guide placement.
- Updated `docs/AGENT_HUB_FEATURES_TO_BORROW.md` with current implemented reuse status and marked older planning sections as historical reference.
- Review fixed a packed-package smoke doc bug by creating minimal `agent-work/features.yaml` before running `wf-pi doctor`, and clarified `send` wording to match CLI trimming behavior.

## Validation

- Topic coverage greps for install, dashboard, workflow actions, session lifecycle, Skills/MCP, doctor/smoke, visual QA, Agent Hub reuse, and developer architecture/state topics passed.
- Documented command smoke passed:
  - `node dist/cli.js help`
  - `node dist/cli.js --version`
  - `node dist/cli.js doctor`
  - packed-package `wf-pi help`, `wf-pi --version`, and `wf-pi doctor` with a minimal temp `agent-work/features.yaml`
- `npm test` passed: 312 passing, 1 skipped.
- `npm run package:check` passed and confirmed packaged docs/source artifacts.
- `git diff --check` passed.

## Notes

- No runtime code changes were made.
- No TUI visual changes were made; visual QA is documented as required for dashboard/TUI/UI visual-change tickets and not required for docs-only changes.
- No discovered follow-up tickets were required.
