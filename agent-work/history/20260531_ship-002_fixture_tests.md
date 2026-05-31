**Feature:** ship-002 → Build fixture-driven tests for features, sessions, rendering, and dashboard actions.

## Outcome

Added reusable fixture-driven test coverage for the workflow dashboard without production feature changes. The tests now exercise realistic feature progression, temp project state, dashboard refresh/render behavior, workflow dispatch, CLI boundaries, and picker behavior through real app seams and mocked tmux/Pi boundaries.

## Completed

- Added `test/fixtures/features.ts` with a compact representative workflow backlog across `tui`, `agents`, `telemetry`, and `planner` epics.
- Added `test/fixtures/project.ts` for temporary project setup, plan/history/summary artifacts, session registries, heartbeats, project Skills, project MCP, and cleanup via `t.after`.
- Added `test/fixtures/fakes.ts` for reusable fake tmux execution.
- Added fixture-backed assertions for:
  - `features.yaml` parsing, grouping, blockers, next-work recommendation, and artifact classification.
  - dashboard refresh data including artifacts, stage hints, outcome summaries, heartbeat-over-registry model labels, stale Skills/MCP flags, and live session counts.
  - dashboard view state filters, completed visibility, and navigation over realistic epics.
  - dashboard rendering with semantic assertions and width/row invariants rather than full-screen snapshots.
  - workflow `plan-md` dispatch prompt delivery and pending registry state.
  - CLI dispatch, direct send, open-plan, and open-archive flows through injected dependencies.
  - picker filtering with realistic Skills/MCP-style names.
- Updated `docs/STRUCTURE.md` to document the durable `test/fixtures/` pattern and cleanup expectations.

## Validation

- Baseline before implementation: `npm test` passed.
- Review validation after cleanup fix: targeted fixture tests passed (`85` tests).
- Final commit validation: `npm test` passed (`263` tests).
- Final commit validation: `git diff --check` passed.

## Deferred

- No product or implementation follow-up required.
