**Feature:** dash-005 → Implement workflow progress timeline and status grammar widgets.

## Outcome

Implemented the dashboard workflow progress timeline and user-facing status grammar as pure terminal rendering. Ticket rows and selected-ticket detail now explain workflow progress using existing feature status, dependency blockers, and durable workflow stage evidence; no live TUI, tmux, session, registry, or workflow-action behavior was added.

## Implemented scope

- Added a deterministic six-slot timeline in `src/tui/workflow-view.ts`:

  ```text
  I→P→E→R→F→C
  ```

  - `init` / `prime` → `I`
  - `plan` → `P`
  - `execute` → `E`
  - `review` → `R`
  - `reflect` → `F`
  - `commit` and successful terminal `done` → `C`

- Added plain-text-first timeline grammar:
  - pending/init: `[I]→p→e→r→f→c`
  - active execute: `I→P→[E]→r→f→c`
  - committed: `I→P→E→R→F→C✓`
  - blocked: `!I→p→e→r→f→c`
  - abandoned/superseded: `I→P→E→R→F→C×`
- Added terminal-first status labels:
  - `pending` → `PENDING`
  - `in_progress` → `ACTIVE`
  - `done` → `COMMITTED`
  - `abandoned` → `ABANDONED`
  - `superseded` → `SUPERSEDED`
  - derived blockers → `BLOCKED`
- Threaded `DashboardStyles` through ticket/detail rendering so color tone is additive while `plainStyles()` snapshots remain readable.
- Kept timeline fields fixed-width for card alignment and relied on existing `fit()`/visible-width helpers.
- Added a selected-ticket `WORKFLOW` section with timeline, status, derived stage, blockers, and stage evidence.
- Aligned `DashboardTicketCard.statusLabel` in `src/tui/dashboard-state.ts` with the same terminal-first user-facing labels.
- Updated status filter summaries to render grammar labels such as `ACTIVE` instead of raw values such as `in_progress`.
- Documented the finalized grammar in `docs/DASHBOARD_REFERENCE.md`.

## Tests

Updated `test/workflow-view.test.ts` to cover:

- pending, in-progress/execute, committed, blocked, and abandoned examples
- selected-ticket workflow explanation and blocker evidence
- no raw `in_progress` leakage in rendered dashboard output or status filter summaries
- no duplicate `BLOCKED BLOCKED` labels
- ANSI-free output under `plainStyles()`
- Unicode arrow width safety and existing dashboard dimension invariants

## Specialist involvement

- `frontend-designer` guided and approved the execute-time grammar: bracketed active slots, case-by-progress slots, terminal `✓` / `×`, blocked `!`, fixed-width timeline, and explicit arrow width testing.
- `code-critic` found a raw status leak in filter summaries; fixed by mapping status filters through user-facing grammar labels.
- `docs-critic` reviewed the durable docs update and accepted concise blocked/ticket-row terminology fixes.

## Validation

- `npm run build && node --test dist/test/dashboard-state.test.js dist/test/workflow-view.test.js` passed.
- `npm test` passed with 86 tests.
- `git diff --check` passed.

## Boundaries preserved

- No live TUI loop, tmux/session action, registry, heartbeat, file-watching, workflow dispatch, or feature-status mutation logic was added beyond the tracked workflow completion metadata.
- No new public API was introduced for the grammar helpers.
