# flow-005 — Next work and dependency blocker model

## Summary

Implemented pure workflow derivation for dependency blocker reasons, active/ready/blocked counts, and helper-compatible next-ticket recommendation data. The dashboard model now exposes this data for future rendering/actions without adding UI rendering, session launching, or workflow mutation.

## Implemented

- Added `WorkflowDependencyBlocker` and `WorkflowNextWorkSummary` types in `src/core/features.ts`.
- Extended `WorkflowTicket` with `blockerReasons`, preserving existing `blockedBy`, `blockedByMissing`, and `blocked` fields.
- Extended `WorkflowEpic` with workflow-scope `readyCount` and `blockedCount`.
- Extended `WorkflowSnapshot` with `nextWork` containing:
  - `activeCount`
  - `readyCount`
  - `blockedCount`
  - `recommendedTicketId`
  - `suggestedPlanFile`
- Matched workflow helper behavior for recommendations:
  - `in_progress` work is recommended before ready work.
  - only `done` dependencies satisfy blockers.
  - pending tickets with any non-`done` direct dependency are blocked.
  - candidate sorting uses integer priority, `created_at`, then ID.
  - non-integer numeric priorities fall back to `999`, matching the Python helper.
- Exposed the new data through `src/tui/dashboard-state.ts`:
  - global dashboard totals include workflow-scope active/ready/blocked counts.
  - `DashboardView.nextWork` passes through snapshot recommendation data.
  - epic rows expose workflow-scope ready/blocked counts while keeping filtered/visible counts separate.
  - ticket cards expose direct blocker reasons for detail panes.
- Exported the new public types from `src/index.ts`.
- Updated `docs/STRUCTURE.md` to describe `nextWork`, blocker reasons, and dashboard count semantics.

## Tests

- Added `test/features.test.ts` coverage for:
  - empty next-work summaries
  - active-over-ready recommendation
  - ready and blocked counts
  - blocker reasons for pending, in-progress, abandoned, and superseded dependencies
  - `done` dependencies not blocking
  - missing dependency reasons for programmatic inputs
  - helper-compatible priority/date/id sorting and non-integer priority fallback
- Added `test/dashboard-state.test.ts` coverage for:
  - dashboard totals exposing active/ready/blocked counts
  - `DashboardView.nextWork`
  - hidden completed counts following `DashboardState.showCompleted`
  - blocker reasons on selected cards
  - epic ready/blocked counts staying workflow-scoped under filtering

## Validation

- `npm run build && node --test dist/test/features.test.js dist/test/dashboard-state.test.js` passed.
- `npm test` passed with 112 tests.
- `git diff --check` passed.

## Review notes

`code-critic` found one dashboard model issue: epic `readyCount`/`blockedCount` were recomputed from filtered visible tickets. Fixed by passing through workflow-scope counts from `WorkflowEpic` and added a regression assertion for filtered views.

## Follow-up

Future UI work can decide where and how to render the global recommended next ticket and blocker details.
