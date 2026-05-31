# flow-002 — Ticket artifact inventory

## Summary

Implemented a narrow, project-local artifact inventory resolver for workflow tickets and exposed the resulting data through the dashboard view model. The resolver links supported `agent-work` plan/history/ticket scratch/summary artifacts, reports missing or unsupported expected paths, and avoids rendering, content previews, session actions, or workflow mutations.

## Implemented

- Added `src/core/artifacts.ts` with `readTicketArtifactInventory(projectRoot, ticket)` and typed artifact inventory models.
- Supported artifact links:
  - `agent-work/features.yaml` as the fallback metadata source.
  - `ticket.plan_file` when under `agent-work/plans/` or `agent-work/history/`.
  - existing `agent-work/plans/<ticket-id>.md` convention files.
  - direct history files whose basename contains the ticket id as a token.
  - direct ticket scratch children under `agent-work/tickets/<ticket-id>/`.
  - `summary.md`, `summary.json`, and `summary.log` as both scratch and summary links.
- Added path safety for unsafe ticket ids, absolute paths, and paths escaping the project root.
- Reported unsupported project-relative `plan_file` values instead of linking non-workflow paths.
- Excluded reserved operational scratch entries from artifact inventory: `session.json`, `heartbeat.json`, `session.lock`, and `logs`.
- Extended `ResolveDashboardViewOptions` with `artifactsByTicketId` and `DashboardTicketCard.artifacts` without changing rendering or filter behavior.
- Exported artifact resolver/types from `src/index.ts`.
- Updated `docs/STRUCTURE.md` with the durable artifact inventory boundary.

## Tests

- Added `test/artifacts.test.ts` for active plan, archived history, missing plan, scratch-only, summary, unsupported path, and path-safety fixtures.
- Updated `test/dashboard-state.test.ts` to verify injected artifact inventories appear on dashboard ticket cards.

## Validation

- `npm run build && node --test dist/test/artifacts.test.js dist/test/dashboard-state.test.js` passed during review.
- `npm test` passed with 91 tests.
- `git diff --check` passed.

## Follow-up

None.
