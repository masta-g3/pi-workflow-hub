# sess-008 — Forget stale ticket sessions from dashboard

## Outcome

Implemented a selected-ticket dashboard forget action for stale or unwanted workflow-owned Pi/tmux sessions. Pressing `f` opens an explicit confirmation footer; only `y` confirms, while Enter does not confirm and `n`/Esc cancel.

Confirmed cleanup is intentionally narrow:

- validates the selected ticket first
- takes the ticket session lock
- stops the recorded live `wf-pi-ticket-*` tmux session when tmux is available and the session exists
- writes an empty v1 `session.json` registry for that ticket
- removes only `heartbeat.json`
- preserves `agent-work/features.yaml`, active plans, archived history, Skills/MCP state, summaries, logs, visual QA files, notes, and other ticket scratch artifacts

Failure boundaries are explicit: malformed registry JSON and live tmux kill failures surface as errors before clearing registry/heartbeat state. Missing tmux and missing recorded tmux sessions are non-fatal for stale local state cleanup.

## Implemented

- Added `forgetTicketSession()` in `src/app/ticket-session.ts` using existing tmux and registry seams.
- Added dashboard `f forget` handling in `src/app/dashboard-tui.ts`, including selected-ticket targeting, in-progress guards, reload after success, and concise success/error footer messages.
- Extended `src/tui/workflow-view.ts` with forget confirmation footer, normal footer hint, and help copy.
- Updated README and durable docs to describe selected-ticket scope, explicit confirmation, and artifact preservation.
- Added visual QA evidence under `agent-work/tickets/sess-008/`.

## Validation

- `npm run build && node --test dist/test/ticket-session.test.js dist/test/dashboard-tui.test.js dist/test/workflow-view.test.js && node scripts/check-visual-qa.mjs sess-008`
- `npm test`
- `git diff --check`

## Follow-up Candidates

- A future ticket can add a scriptable CLI `forget-ticket` command if needed.
- A future maintenance action can decide whether reserved logs should ever be cleaned; this feature deliberately preserves logs.
