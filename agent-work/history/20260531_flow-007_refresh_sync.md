# flow-007 — Refresh sync indicators

## Summary

Implemented a minimal non-interactive dashboard refresh loop for `wf-pi tui`. The dashboard now polls workflow files and artifacts, debounces reloads, renders `synced`/`stale`/`error` sync labels, preserves selection/filter state across refreshes, and keeps the last successful dashboard data visible when reloads fail.

## Implemented

- Added `src/core/refresh.ts` for pure refresh state and sync label formatting.
  - States: `init`, `synced`, `stale`, `error`.
  - Labels include `—`, `synced now`, `synced Ns ago`, `stale Ns`, and `error: <message>`.
- Added `src/app/dashboard-refresh.ts` to load one render-ready dashboard snapshot from project files.
  - Reads `agent-work/features.yaml`, workflow-stage artifact hints, ticket artifact inventories, outcome summaries, session registries, and heartbeats.
  - Builds injected dashboard maps for artifacts, outcomes, actions, sessions, model labels, and live session count.
  - Resolves dashboard state through the existing view model so selected IDs and filters survive refreshes where possible.
- Added `src/app/refresh-watch.ts` for deterministic polling and explicit debounce.
  - Polls `agent-work/features.yaml`, direct files in `agent-work/plans/`, direct files in `agent-work/history/`, direct ticket directories under `agent-work/tickets/`, and direct children of discovered ticket directories.
  - Fingerprints sorted path/type/size/mtime data.
  - Uses default `1000ms` polling and `250ms` debounce.
- Added `src/app/dashboard-tui.ts` as a minimal redraw runner for `wf-pi tui`.
  - Replaces the previous placeholder through CLI delegation.
  - Starts the watcher before the initial data load so startup edits are covered by the fingerprint baseline.
  - Serializes refresh loads so older reloads cannot overwrite newer dashboard state.
  - Retains last-good data during reload errors and renders a small initial error screen if no successful snapshot exists.
  - Does not read stdin, add navigation, edit filters, or implement a full key loop.
- Updated public exports and `docs/STRUCTURE.md` to document the refresh reducer, loader, watcher, TUI runner, polling scope, sync labels, last-good error behavior, and no-key-loop boundary.

## Tests

- Added `test/refresh.test.ts` for pure refresh reducer and labels.
- Added `test/dashboard-refresh.test.ts` for data loading, artifact/outcome/session injection, stage hints, state preservation, and heartbeat error reporting.
- Added `test/refresh-watch.test.ts` for polling fingerprints, optional directories, debounce coalescing, and scanner errors.
- Added `test/dashboard-tui.test.ts` for startup rendering, initial errors, stale-before-refresh behavior, last-good error retention, watcher-before-load ordering, and serialized refreshes.
- Updated CLI and renderer tests for `wf-pi tui` delegation and sync labels in the top strip.

## Validation

- Baseline build passed before implementation.
- Targeted refresh/dashboard test suite passed.
- Full test suite passed: `npm test` → 178 tests.
- `git diff --check` passed.

## Review and reflection notes

- Review used `code-critic` and fixed two lifecycle issues:
  - watcher baseline now starts before initial data load;
  - reloads are serialized to avoid stale overwrites from older in-flight loads.
- Reflection updated `docs/STRUCTURE.md`; `docs-critic` reported no issues.

## Follow-up

A future ticket can add interactive dashboard keyboard navigation, filter input, completed toggles, and manual refresh. This ticket intentionally stopped at non-interactive refresh and redraw plumbing.
