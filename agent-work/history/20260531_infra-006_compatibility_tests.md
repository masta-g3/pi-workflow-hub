**Feature:** infra-006 → Harden the shared-library boundary with Agent Hub-derived compatibility tests.

## Summary

Added focused compatibility/regression coverage for Agent Hub-derived infrastructure that has already been adapted into `wf-pi-extension`. The work stayed test-only: no source changes, no runtime dependency on `../pi-command-center`, and no implementation of deferred return binding, restart, config/defaults, status freshness reducer, or shared-package extraction.

## Implemented test coverage

- `test/names.test.ts`
  - Tightened no-leak assertions for workflow names and env constants to reject `pi-agent-hub`, `pi-hub`, `PI_AGENT_HUB`, and generic `AGENT_HUB` naming.
- `test/cli-command.test.ts`
  - Verified dashboard command builders keep using the current package CLI path (`node <cli> tui`) and do not emit Agent Hub names or recursive global dashboard commands.
- `test/dashboard.test.ts`
  - Verified `dashboardEnv()` preserves only the Pi agent dir plus `WF_PI_PROJECT_ROOT`, ignoring Agent Hub env variables.
- `test/tmux.test.ts`
  - Verified dashboard tmux chrome remains workflow/dashboard-specific and does not import Agent Hub session labels or rename hints.
- `test/paths.test.ts`
  - Verified operational session paths stay project-local under `agent-work/tickets/<ticket-id>/` and do not drift into `.pi` or Agent Hub state paths.
- `test/registry.test.ts`
  - Extended strict registry/heartbeat schema rejection for canonical feature fields and generic hub-like state (`description`, `priority`, `epic`, `depends_on`, `group`, `stateDir`, `agentHubSessionId`).
- `test/extension.test.ts`
  - Verified heartbeats remain gated by `WF_PI_TICKET_ID` + `WF_PI_SESSION_ID` even when Agent Hub env variables are present.
  - Verified `/wf` continues to route through the shared workflow dashboard launcher/env path.

## Scope decisions

- Compatibility assertions were added to existing focused test files instead of introducing a broad cross-module test file.
- Deferred Agent Hub-derived areas remain future-ticket scope:
  - guarded dashboard return binding for ticket sessions
  - ticket-session start/restart/fresh-restart helpers
  - config/defaults/prelude behavior
  - pure status freshness reducer
  - shared package extraction, only if stable duplication later justifies it

## Validation

- Baseline `npm test` passed before implementation.
- Targeted test runs passed for names, CLI/dashboard/tmux, paths/registry, and extension coverage.
- Final `npm test` passed with 62 tests.
- `git diff --check` passed.
- Review passed with `code-critic` (`LGTM`).
- Reflection made no durable doc updates because architecture/future-scope guidance was already covered in `docs/STRUCTURE.md` and `docs/AGENT_HUB_FEATURES_TO_BORROW.md`.
