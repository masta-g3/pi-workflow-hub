# flow-004 — Feature file mutation helpers

## Summary

Implemented a narrow TypeScript write boundary for `agent-work/features.yaml`. The new helpers let future dashboard/workflow code read a hashed snapshot and mutate one ticket's `status` or `plan_file` while preserving unrelated YAML content, validating transitions, detecting stale writes, and writing atomically under a file lock.

## Implemented

- Added `src/core/feature-mutations.ts` with:
  - `readFeatureFileSnapshot(path)` returning parsed tickets plus a SHA-256 source hash.
  - `mutateFeatureFile(path, featureId, mutation, options)` for `status` and `plan_file` updates.
  - YAML AST row edits using the existing `yaml` dependency to preserve unrelated rows, key order, unknown fields, and comments where practical.
  - Same-directory `features.yaml.lock` serialization around read/hash-check/mutate/write.
  - Temp-file + rename atomic writes.
  - Stale write detection through `expectedSourceHash`.
- Status mutation semantics:
  - `pending → in_progress | abandoned | superseded`
  - `in_progress → pending | done | abandoned | superseded`
  - terminal statuses (`done`, `abandoned`, `superseded`) are immutable
  - terminal transitions stamp `completed_at` as a local `YYYY-MM-DD` date
  - `in_progress → pending` clears stale `completed_at` to `null`
  - same-status mutations are no-ops
- Plan file mutation semantics:
  - accepts only canonical forward-slash paths under `agent-work/plans/` or `agent-work/history/`
  - rejects absolute paths, backslashes, empty path segments, `.`, and `..`
  - `plan_file: null` removes the YAML field instead of writing YAML null
- Exported the new helpers and types from `src/index.ts`.
- Documented the mutation boundary in `docs/STRUCTURE.md`.

## Tests

Added `test/feature-mutations.test.ts` covering:

- snapshot parsing and stable source hashes
- parser error propagation with path context
- adding, updating, removing, and no-op `plan_file` mutations
- YAML preservation of sibling rows, unknown fields, order, and comments
- unsafe/non-canonical plan path rejection
- valid and invalid status transitions
- deterministic completion dates with injected `now`
- stale hash rejection
- same-hash concurrent-like writes where one succeeds and the other rejects as stale
- lock cleanup after failures

## Validation

- `npm run build && node --test dist/test/feature-mutations.test.js` passed during implementation.
- `npm run build && node --test dist/test/feature-mutations.test.js dist/test/features.test.js dist/test/workflow-stage.test.js` passed after review fixes.
- `npm test` passed with 108 tests.
- `git diff --check` passed.

## Review notes

`code-critic` found two high-impact issues, both fixed before reflection:

- Non-canonical plan paths could pass validation; path validation now rejects backslashes, empty segments, `.`, and `..`.
- `completed_at` used UTC formatting; it now uses local date components to match the existing workflow helper behavior.

## Follow-up

None. Dashboard UI actions and workflow dispatch remain intentionally out of scope and can call this core helper in later flow work.
