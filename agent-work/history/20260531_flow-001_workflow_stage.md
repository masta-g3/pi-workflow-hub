# flow-001 — Workflow stage derivation

## Summary

Implemented deterministic workflow stage derivation for feature tickets using the existing typed workflow model plus narrow `agent-work/` artifact evidence. The dashboard can now classify tickets as `init`, `prime`, `plan`, `execute`, `review`, `reflect`, `commit`, `done`, or `blocked` without relying on live tmux/Pi session state.

## Implemented

- Added `src/core/workflow-stage.ts` with:
  - canonical `WORKFLOW_STAGES` and typed stage/evidence models
  - `deriveWorkflowStage()` for pure stage precedence
  - `readWorkflowStageArtifactState(projectRoot, ticket)` for minimal file-backed evidence
- Extended `WorkflowTicket` with `stage: WorkflowStageState`.
- Extended `buildWorkflowSnapshot()` / `deriveWorkflowTickets()` to accept optional `stageArtifactsByTicketId` as a `Map` or record.
- Exported workflow stage types and helpers from `src/index.ts`.
- Added `test/workflow-stage.test.ts` covering pure derivation and artifact reader behavior.
- Updated `docs/STRUCTURE.md` and `docs/DASHBOARD_REFERENCE.md` with durable stage semantics.

## Stage semantics

Stage precedence is deterministic:

1. terminal feature statuses (`done`, `abandoned`, `superseded`) → `done`
2. incomplete or missing dependencies → `blocked`
3. explicit ticket artifact hints under `agent-work/tickets/<ticket-id>/` → highest hinted phase (`commit` > `reflect` > `review` > `execute` > `plan` > `prime` > `init`)
4. `plan_file` under `agent-work/history/` → `commit`
5. existing non-history `plan_file` → `execute`
6. missing or unchecked `plan_file` → `plan`
7. no durable workflow evidence → `init`

Important ambiguity rules:

- Stages are durable project evidence, not live session state.
- `completed_at` on a non-terminal row is inconsistency evidence and does not override `status`.
- `references`, `steps`, and `it_works_when` do not imply `prime`.
- `blocked` is derived state and remains non-canonical in `features.yaml`.

## Artifact reader scope

`readWorkflowStageArtifactState()` intentionally stays small:

- checks only `ticket.plan_file`
- scans only direct children of `agent-work/tickets/<ticket-id>/`
- recognizes exact phase hint names with `.md`, `.json`, `.log`, or matching directory names
- maps `plan-md` hints to `plan`
- reads no artifact contents
- rejects absolute or out-of-project paths and unsafe ticket IDs

Richer artifact inventory, previews, missing-path recovery, and UI rendering remain future `flow-*` work.

## Validation

- Baseline `npm test` passed before implementation.
- Test-first build failed on the missing stage API as expected.
- Targeted `npm run build && node --test dist/test/workflow-stage.test.js dist/test/features.test.js` passed.
- Final `npm test` passed with 16 tests.
- `git diff --check` passed.
- Review used `code-critic`; all findings were fixed, including path traversal protections.
- Reflection used `docs-critic`; result: LGTM.

## Discovered work

None.
