# sess-001 — Ticket session identity

## Summary

Implemented the pure identity/convention layer for future ticket-scoped Pi/tmux sessions. Ticket sessions now have stable workflow-session-ID-based tmux names, derived display titles, minimal registry row creation/validation, an optional `agent` label, and a bundled path helper for ticket-local operational files.

## Implemented

- Added `src/core/names.ts` helpers:
  - `ticketTmuxSessionName(sessionId)` returns `wf-pi-ticket-<full-session-id>`.
  - full workflow session IDs are used; IDs are not truncated and ticket IDs are not used as tmux session names.
  - unsafe session IDs are rejected before producing tmux names.
  - `ticketSessionDisplayTitle({ ticketId, agent, description })` derives safe title text from current feature data without persisting canonical metadata in `session.json`.
- Added `src/core/paths.ts` helper:
  - `ticketSessionPaths(projectRoot, ticketId)` bundles state, registry, heartbeat, lock, and log paths under `agent-work/tickets/<ticket-id>/`.
- Extended `src/core/registry.ts`:
  - added optional `agent?: string` to `WorkflowSessionRecord`.
  - added `CreateWorkflowSessionRecordInput` and `createWorkflowSessionRecord()`.
  - created rows use resolved `projectCwd`, `status: "starting"`, matching timestamps, optional Pi session metadata, and `tmuxSession: ticketTmuxSessionName(id)`.
  - registry validation rejects mismatched ticket IDs, blank/non-string agents, unknown canonical feature metadata fields, unsupported status/schema fields, and tmux names not derived from the workflow session ID.
  - v1 one-active-session-per-ticket semantics remain unchanged.
- Updated `src/index.ts` exports for new helpers and types.
- Updated tests:
  - naming/display helper coverage in `test/names.test.ts`.
  - path bundle coverage in `test/paths.test.ts`.
  - registry creation, optional agent validation, stable tmux-name validation, and collision behavior in `test/registry.test.ts`.
  - extension registry fixtures updated to satisfy the stricter tmux-name contract.
- Updated `docs/STRUCTURE.md` with durable architecture notes for stable session-id tmux names, optional `agent`, derived display titles, path bundling, and registry collision/validation semantics.

## Collision and rename semantics

- Same ticket + same session ID may update operational metadata.
- Same ticket + different session ID is rejected by the one-active-session-per-ticket registry contract.
- A record whose `ticketId` does not match the per-ticket registry is rejected.
- A record whose `tmuxSession` is not `ticketTmuxSessionName(id)` is rejected.
- Registries are per-ticket and do not scan other ticket registries or live tmux sessions.
- Ticket description changes affect only derived display titles; ticket ID migration is treated as a different ticket path in v1.

## Deferred

- No tmux/Pi spawn, attach, return, restart, direct send, or live tmux collision handling was implemented.
- Cross-ticket/live tmux collision checks belong to the future launcher boundary.

## Validation

- Baseline targeted smoke before implementation passed.
- Targeted tests passed:
  - `npm run build && node --test dist/test/names.test.js dist/test/registry.test.js dist/test/paths.test.js`
- Full suite passed:
  - `npm test` with 69 tests
- `git diff --check` passed.
- Review used `code-critic`; result: LGTM.
- Reflection used `docs-critic`; accepted fixes to keep docs current-state oriented and clarify tmux-name validation.
