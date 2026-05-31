# wf-pi-extension

Pi workflow dashboard for managing `agent-work/features.yaml` tickets and ticket-scoped Pi/tmux sessions.

## Run

```bash
npm install
npm test
npm run build
pi -e ./dist/src/extension/index.js
```

The package provides a `wf-pi` CLI and a Pi `/wf` command that opens or refreshes the stable dashboard tmux session. Use the CLI for ticket/session actions:

```text
wf-pi open-ticket <ticket-id>
wf-pi restart-ticket <ticket-id> <resume|new>
wf-pi dispatch <ticket-id> <action> [--yes]
wf-pi send <ticket-id> <prompt...>
```

`dispatch` sends a generated workflow-step prompt (`prime`, `plan-md`, `execute`, `review`, `reflect`, or `commit`) and records pending dispatch state. `send` sends a one-line ad hoc prompt exactly to an existing live ticket session; it does not create, restart, attach, or mutate workflow files.

`wf-pi tui` has a minimal implemented keyboard path: `p` opens a footer prompt for the selected ticket's live session, Enter sends, Esc cancels, and Ctrl-C exits while restoring raw terminal mode. Other dashboard keys shown in future plans are not implemented yet; use the CLI commands above for navigation/session/workflow operations.

`restart-ticket ... resume` requires saved Pi session history and relaunches with that conversation. `restart-ticket ... new` keeps the ticket registry row but clears Pi conversation metadata and starts fresh. When a workflow-owned Pi session is launched with `WF_PI_TICKET_ID` and `WF_PI_SESSION_ID`, the extension writes project-local heartbeat data under `agent-work/tickets/<ticket-id>/`.
