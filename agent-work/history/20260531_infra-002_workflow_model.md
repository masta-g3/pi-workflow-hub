# infra-002 — Workflow feature model

## Summary

Implemented a typed, validated workflow domain layer for `agent-work/features.yaml` in `src/core/features.ts`. The reader now validates YAML shape, required ticket fields, status values, duplicate IDs, dependency references, and known optional workflow fields before returning typed tickets.

## Implemented

- Added canonical `FEATURE_STATUSES`, typed `FeatureTicket`, and parser options with source/path-aware error messages.
- Added robust `parseFeaturesYaml` / `readFeaturesFile` validation for:
  - root-level sequence requirement
  - object rows
  - required `id`, `status`, `description`, `priority`, and `depends_on`
  - optional dates, `epic`, `plan_file`, `references`, `steps`, and `it_works_when`
  - duplicate ticket IDs
  - unknown dependency IDs
  - syntactically malformed YAML
- Added pure workflow derivation helpers:
  - `deriveWorkflowTickets`
  - `buildWorkflowSnapshot`
  - `isFeatureStatus`
  - `isTerminalStatus`
  - `isSuccessfulStatus`
  - `selectWorkflowArtifact`
- Added workflow view-model types:
  - `WorkflowTicket`
  - `WorkflowEpic`
  - `WorkflowSnapshot`
  - `WorkflowArtifact`
- Exported the new public core model API from `src/index.ts`.
- Kept existing CLI and `/wf` extension scaffold behavior compatible with `readFeaturesFile()` returning `FeatureTicket[]`.

## Semantics captured

- `blocked` is derived state, not a canonical feature status.
- Terminal statuses are `done`, `abandoned`, and `superseded`.
- Only `done` satisfies dependencies; `abandoned` and `superseded` are terminal but still block dependents.
- Missing or blank epics normalize to `Ungrouped` in the view model.
- Default completed filtering hides terminal tickets and fully terminal epics.
- Ticket sorting is stable: non-terminal first, status rank, unblocked before blocked, priority ascending, then original file order.
- Artifact source selection is path classification only: feature metadata, active plan, or archived history from `plan_file`; no artifact file I/O was added.

## Documentation

Updated `docs/STRUCTURE.md` with the final parser/view-model shape and dependency semantics so future dashboard/session work uses the correct core model.

## Validation

- Baseline `npm test` passed before implementation.
- Targeted `npm run build && node --test dist/test/features.test.js` passed during implementation.
- Final `npm test` passed with 12 tests.
- `node dist/cli.js` passed against the current project `agent-work/features.yaml`.
- `git diff --check` passed.
- Review used `code-critic`; result: LGTM.
- Reflection used `docs-critic`; result: LGTM.

## Discovered work

None.
