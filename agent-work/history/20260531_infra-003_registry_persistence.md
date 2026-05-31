# infra-003 — Project-local registry persistence

## Summary

Implemented the project-local persistence substrate for future ticket-scoped workflow sessions. Operational state now lives under `agent-work/tickets/<ticket-id>/` with atomic JSON writes, safe ticket path helpers, a strict versioned per-ticket session registry, ticket-local locks, and heartbeat persistence.

## Implemented

- Added `src/core/atomic-json.ts`:
  - `readJson`
  - `readJsonOr` with fallback only for missing files
  - `writeJsonAtomic` with parent creation, unique temp files, pretty JSON, trailing newline, and rename-based replacement
- Added `src/core/paths.ts`:
  - project-local `agent-work/` and `agent-work/tickets/` path helpers
  - per-ticket `session.json`, `heartbeat.json`, `session.lock`, and `logs/` paths
  - safe flat ticket ID validation for `[A-Za-z0-9][A-Za-z0-9._-]*`
- Added `src/core/registry.ts`:
  - `WorkflowSessionRecord`, `WorkflowTicketSessionRegistry`, and `WorkflowHeartbeat` types
  - missing registry default `{ version: 1, session: null }`
  - strict runtime validation for versions, required fields, allowed statuses/states, ticket ID matches, and unknown schema keys
  - one-active-session-per-ticket upsert/remove helpers
  - lock-directory protected read-modify-write updates with timeout support
  - heartbeat read/write helpers that validate schema and ticket ID without computing live status
- Updated `src/core/workflow-stage.ts` to use the shared ticket path helper for artifact hints and to classify history `plan_file` paths only when normalized under `agent-work/history/` without `.`/`..` segments.
- Exported the new core APIs from `src/index.ts`.
- Updated `docs/STRUCTURE.md` with the final project-local state layout, v1 schemas, strict validation behavior, and heartbeat/status boundary.

## State layout

```text
agent-work/tickets/<ticket-id>/
├── session.json
├── session.lock/
├── heartbeat.json
└── logs/
```

`agent-work/features.yaml` remains the source of truth for canonical ticket metadata. The registry stores operational session state only and intentionally does not launch tmux/Pi, compute live status, or run extension heartbeat timers.

## Validation

- Baseline `npm test` passed before implementation.
- Targeted tests passed:
  - `npm run build && node --test dist/test/atomic-json.test.js`
  - `npm run build && node --test dist/test/paths.test.js`
  - `npm run build && node --test dist/test/registry.test.js`
  - workflow-stage regression tests
- Final `npm test` passed with 34 tests.
- Final `git diff --check` passed.
- Review used `code-critic`; accepted fixes for strict unknown-key rejection and hardened history path classification.
- Reflection used `docs-critic`; accepted wording fix for nested history paths.

## Follow-up candidates

- Future status reducer/extension work can reconcile heartbeat `workflowSessionId` against the active registry session when live session semantics are introduced.
- Multi-session-per-ticket support would require a versioned schema migration; v1 intentionally supports one active session per ticket.
