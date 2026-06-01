# dash-015 Scroll/Search/Filter Ticket List

**Feature:** dash-015 → User can scroll the dashboard ticket list within available terminal height and use interactive search/filter controls without losing stable sorted order or selection during refreshes.

## Outcome

Implemented a derived ticket-list viewport and compact dashboard filter footer.

- The middle ticket pane now computes visible ticket-card blocks from current pane rows and selected ticket id.
- Overflowing ticket lists keep the selected ticket visible when it is still in the filtered list and render a concise `showing start-end/total  ↑hidden ↓hidden` affordance.
- The dashboard exposes `/` to open a compact filter footer with `search`, `status`, and `model` fields, Tab/arrow field cycling, Enter apply, `x` clear, and Esc cancel.
- Status/stage filter parsing accepts canonical statuses, workflow stages, and explicit aliases such as `active` and `committed`; unknown/ambiguous tokens are rejected.
- The existing stable core ticket order remains unchanged; filtering narrows the current ordered list and adds no sort modes.
- Footer/help copy and durable docs now describe filter controls, clear behavior, overflow affordance, and selected-ticket visibility.

## Main files changed

- `src/tui/workflow-view.ts` — derived ticket viewport, overflow affordance, filter footer rendering, compact normal footer hints.
- `src/app/dashboard-tui.ts` — normal-mode `/` and `x`, filter footer input handling, status/stage parser, selected-state resolution after apply/clear.
- `src/tui/compose.ts` — exposes pane line count for row-derived viewport sizing.
- `test/workflow-view.test.ts`, `test/dashboard-state.test.ts`, `test/dashboard-tui.test.ts` — regression coverage for overflow selection visibility, stable filter order, no-match/reset behavior, parser errors, modal key scoping, and footer/help copy.
- `README.md`, `docs/USER_GUIDE.md`, `docs/DASHBOARD_REFERENCE.md`, `docs/STRUCTURE.md` — durable operator/design/architecture docs for the final dashboard behavior.
- `agent-work/tickets/dash-015/` — visual QA reference, before/current notes, after/result capture, and comparison notes.

## Validation

- `npm run build && node --test dist/test/dashboard-state.test.js dist/test/workflow-view.test.js dist/test/dashboard-tui.test.js`
- `npm test`
- `npm run visual:check -- dash-015`
- `git diff --check`
