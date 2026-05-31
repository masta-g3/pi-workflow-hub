# infra-005 — Extension heartbeat and `/wf` integration

## Summary

Implemented the Pi extension bridge for workflow-owned sessions. The extension now loads idempotently, writes project-local heartbeat data when launched with workflow session env vars, syncs status metadata onto an existing matching registry row, and makes `/wf` open or refresh the stable `wf-pi` dashboard through the shared launcher.

## Implemented

- Replaced the scaffold `/wf` command in `src/extension/index.ts` with dashboard launch integration:
  - derives `dist/cli.js` from the packaged extension path via `extensionDashboardCommand()`
  - preserves `PI_CODING_AGENT_DIR` and `WF_PI_PROJECT_ROOT` through `dashboardEnv()`
  - detects inside-tmux from non-empty `TMUX`
  - does not read `features.yaml` or show a delayed post-attach notification
- Added extension idempotency with `Symbol.for("wf-pi-extension.loaded")`:
  - duplicate loads register no extra commands or event handlers
  - `session_shutdown` clears heartbeat timers and releases the idempotency guard for reload
- Added workflow session env constants:
  - `WF_PI_TICKET_ID`
  - `WF_PI_SESSION_ID`
- Added heartbeat lifecycle handling for Pi events:
  - `session_start` → `waiting`
  - `agent_start` → `running`
  - `agent_end` → `waiting`
  - `session_shutdown` → `shutdown`
  - heartbeat timers only start when both workflow env vars are present
- Extended `WorkflowHeartbeat` with optional Pi metadata:
  - `sessionName`
  - `activeTheme`
  - existing `model`, `provider`, `piSessionFile`, and `piSessionId`
- Kept heartbeat parsing strict:
  - unknown heartbeat/theme/token keys fail loudly
  - theme token values must be strings or 0–255 integers
  - missing heartbeat files still return `undefined`
- Added registry sync boundary:
  - heartbeats always write `heartbeat.json` when env is present
  - `session.json` is updated only when an existing active session row has the same workflow session ID
  - the extension never creates registry sessions because ticket-session launch owns tmux/session creation
- Updated package exports for reusable constants/helpers.
- Updated durable docs:
  - `README.md` documents current `wf-pi`, `/wf`, and heartbeat behavior
  - `docs/STRUCTURE.md` documents heartbeat metadata, env contract, `/wf` launcher, and clarifies ticket-session spawning is future work

## Validation

- Baseline `npm test` passed before implementation.
- Targeted tests passed:
  - `npm run build && node --test dist/test/names.test.js dist/test/cli-command.test.js dist/test/registry.test.js dist/test/extension.test.js`
- Full suite passed:
  - `npm test` with 62 tests
- `git diff --check` passed.
- Review used `code-critic`; result: LGTM.
- Reflection used `docs-critic`; accepted fixes to avoid implying MCP/Skills scope or implemented ticket-session spawning.

## Follow-up candidates

- Future ticket-session launcher work should set `WF_PI_TICKET_ID`, `WF_PI_SESSION_ID`, and create the initial matching `session.json` row before launching Pi.
- A future status reducer can interpret heartbeat freshness/staleness for dashboard display.
