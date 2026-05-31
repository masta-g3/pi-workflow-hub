# dash-004 — Selected-ticket detail panel

## Summary

Implemented the selected-ticket detail panel as a pure render-model enhancement. The dashboard can now receive injected preview lines, artifact inventories, and ticket session rows, then render compact detail sections for summary/outcome, workflow explanation, preview, artifacts, agent sessions, and metadata without live filesystem reads, session discovery, tmux actions, or workflow mutations.

## Implemented

- Extended `src/tui/dashboard-state.ts`:
  - Added `DashboardTicketSessionRow` for UI-facing session rows using `WorkflowSessionStatus`.
  - Added `ResolveDashboardViewOptions.previewLinesByTicketId` and `sessionsByTicketId`.
  - Added `previewLines` and `sessions` to `DashboardTicketCard` with copied array values and empty-array defaults.
  - Kept filtering unchanged: preview/session detail text is render-only and does not affect `ticketLabels()`.
- Updated `src/tui/workflow-view.ts`:
  - Passed `artifactsByTicketId`, preview lines, and sessions through to `resolveDashboardView()`.
  - Rendered selected ticket details from `DashboardTicketCard` instead of only the nested `WorkflowTicket`.
  - Added compact sections:
    - ticket summary with status, model, stage, artifact kind
    - summary/outcome with current artifact path and existence/missing outcome
    - workflow timeline/status/evidence
    - injected preview lines capped to three rows
    - artifact inventory summary with missing/unsupported issues and key links
    - injected session rows capped to three rows
    - ticket metadata: priority, dates, dependencies, references, plan file
  - Preserved pure rendering: no filesystem imports, registry reads, heartbeat reads, tmux inspection, or session actions.
  - Compacted section spacing so required session and metadata rows remain visible in the `100x30` lg layout.
- Exported `DashboardTicketSessionRow` from `src/index.ts`.
- Updated `docs/STRUCTURE.md` to document injected dashboard detail data and the selected-ticket detail pane boundary.

## Tests

- Updated `test/dashboard-state.test.ts` to verify injected preview lines and session rows are exposed on selected ticket cards, missing injections default to empty arrays, and model labels remain injected rather than inferred.
- Updated `test/workflow-view.test.ts` to verify:
  - selected detail panel sections and injected content
  - artifact inventory current/missing/summary rows
  - session rows with injected model labels and `stopped` status
  - no-preview, no-artifact, and no-session empty states
  - no static `codex`/`claude` labels in fixtures
  - exact-width rendering and required lower detail sections at `100x30`

## Specialist feedback

- `frontend-designer` was used during planning and guided section order, injected-data-only boundaries, model-label behavior, distinct empty states, and compact hierarchy.
- Execute-time `frontend-designer` checkpoints failed due external subagent/model limits, so implementation followed the accepted planning guidance.
- `plan-critic` feedback accepted:
  - preview/session text must not broaden filtering semantics
  - use existing `stopped` status/no-session empty state instead of inventing `offline`
- `code-critic` feedback accepted during review:
  - compact detail-pane spacing for lg height budgets
  - add regression assertions for metadata/session visibility in `100x30`
- `docs-critic` feedback accepted during reflection:
  - clarify `modelByTicketId` versus selected-detail data
  - avoid treating example model names as a durable contract

## Validation

- Baseline targeted dashboard tests passed before implementation.
- Targeted tests passed after implementation and review:
  - `npm run build && node --test dist/test/dashboard-state.test.js dist/test/workflow-view.test.js`
- Full suite passed:
  - `npm test` → 94 tests passing
- `git diff --check` passed.
