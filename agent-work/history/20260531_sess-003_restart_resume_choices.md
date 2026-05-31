# sess-003 — Restart, resume, and new-conversation choices

## Outcome

Implemented explicit restart choices for ticket-scoped Pi/tmux sessions without replacing the ticket registry row.

- Added `wf-pi restart-ticket <ticket-id> <resume|new>`.
- Added `restartTicketSession()` in `src/app/ticket-session.ts`.
- Added saved Pi session resume support via `pi --extension <path> --session <file>`.
- Added `killSession()` to the tmux boundary and optional `sessionFile` support to Pi args.
- Changed `open-ticket` so an existing registry row with a missing tmux session does not silently relaunch; users must choose resume or new conversation.
- Resume restart preserves the workflow session id, tmux session name, and Pi metadata; it requires readable non-empty saved Pi history and clears stale heartbeat before relaunch.
- New-conversation restart preserves the workflow session id and tmux session name but clears Pi session metadata, acknowledgement, model/provider, error, pending dispatch, and stale heartbeat before relaunch.
- Launch failures mark the retained registry row `error` and keep it available for the next explicit restart.
- Dashboard rendering remains non-interactive; footer/session text points users to CLI seams and stopped/error session rows show `restart: resume/new` or `restart: new`.
- README and `docs/STRUCTURE.md` document the CLI-only action boundary and session lifecycle behavior.

## Validation

- `npm run build` — passed.
- Targeted tests passed:
  - `node --test dist/test/pi-process.test.js dist/test/tmux.test.js`
  - `node --test dist/test/ticket-session.test.js`
  - `node --test dist/test/cli.test.js dist/test/workflow-view.test.js`
- `npm test` — passed, 190 tests.
- CLI smoke: `node dist/cli.js help` showed `restart-ticket <ticket-id> <resume|new>`.
- `git diff --check` — passed.

## Deferred

- Interactive dashboard key handling remains future work; current dashboard hints are CLI-oriented only.
- A future status reducer could combine heartbeat freshness and tmux existence before rendering stopped/error rows.
