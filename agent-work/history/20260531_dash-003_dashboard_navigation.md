**Feature:** dash-003 → Implement epic sidebar, ticket cards, completed-work toggle, filtering, ticket sorting, and keyboard navigation.

## Outcome

Implemented the dashboard navigation/view-model layer as pure TypeScript helpers and integrated it with the existing terminal renderer. The dashboard can now derive compact epic rows and ticket cards, hide/show completed work, filter visible tickets, preserve/recover selection, and move selection through visible epics/tickets without adding a live TUI loop or any tmux/session actions.

## Implemented scope

- Added `src/tui/dashboard-state.ts` as the pure UI-state layer for:
  - `DashboardState` and `DashboardAction`
  - completed-work visibility
  - text/status/stage/model filters
  - resolved `DashboardView`, `DashboardEpicRow`, and `DashboardTicketCard` rows
  - selected epic/ticket preservation and fallback when rows become hidden
  - clamped non-wrapping epic/ticket navigation reducers
- Updated `src/tui/workflow-view.ts` to render through `resolveDashboardView()`:
  - compact epic sidebar rows with selected marker, visible counts, active counts, and hidden/done counts
  - dense `xl`/`lg` ticket cards with priority, stage/status, model label, blockers, artifact kind, and description
  - completed/filter state in the top strip
  - pure footer affordances for move/completed/filter only
  - filter strip and no-match/completed-hidden empty states
- Exported dashboard state helpers and types from `src/index.ts`.
- Updated `docs/STRUCTURE.md` to document `src/tui/dashboard-state.ts` as the home for pure dashboard state/reducer/render-model logic.

## Boundaries preserved

This ticket did not add:

- live terminal event loop or keyboard capture
- tmux attach/spawn/restart actions
- filesystem polling
- session discovery or heartbeat reads
- persistence for filter/completed state
- plan/history preview loading

Model labels remain injected pure data; missing model labels render as `—` and do not match model filters.

## Testing

Added `test/dashboard-state.test.ts` for reducer and view-model behavior:

- default completed hiding and hidden counts
- completed toggle and terminal epic visibility
- stable core ticket sorting
- selected ticket/epic preservation and recovery
- text/status/stage/blocked/model filtering
- filter composition after completed visibility
- no-match reasons
- clamped, non-wrapping ticket and epic navigation

Updated `test/workflow-view.test.ts` for render integration:

- width/row invariants across supported and resize layouts
- epic row counts and selection markers
- ticket card content for `xl` and `lg`
- completed/filter/model/no-match affordances
- no duplicate stage/status labels such as `BLOCKED BLOCKED`
- CJK width safety

## Specialist reviews

- `frontend-designer` was used during planning.
- Execute-time `frontend-designer` checkpoint attempts failed with subagent API errors before usable feedback.
- Parent-run frontend-designer review was LGTM overall; accepted the non-blocking polish to suppress duplicate `BLOCKED BLOCKED` card labels.
- `code-critic` review accepted two fixes:
  - model filters match only injected model labels, not the display-only `—` placeholder
  - no-match filter states keep the `FILTER / ...` strip visible
- `docs-critic` reviewed the reflection doc update and returned LGTM.

## Validation

- Baseline targeted test before implementation passed.
- Targeted dashboard tests passed:
  - `npm run build && node --test dist/test/dashboard-state.test.js dist/test/workflow-view.test.js`
- Full suite passed:
  - `npm test` → 85 tests passing
- `git diff --check` passed.
