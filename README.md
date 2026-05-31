# wf-pi-extension

Pi workflow dashboard for managing `agent-work/features.yaml` tickets and ticket-scoped Pi/tmux sessions.

## Run

```bash
npm install
npm test
npm run build
pi -e ./dist/src/extension/index.js
```

The package provides a `wf-pi` CLI and a Pi `/wf` command that opens or refreshes the stable dashboard tmux session. The dashboard renderer is currently non-interactive; use the CLI for ticket/session actions:

```text
wf-pi open-ticket <ticket-id>
wf-pi restart-ticket <ticket-id> <resume|new>
wf-pi dispatch <ticket-id> <action> [--yes]
```

`restart-ticket ... resume` requires saved Pi session history and relaunches with that conversation. `restart-ticket ... new` keeps the ticket registry row but clears Pi conversation metadata and starts fresh. When a workflow-owned Pi session is launched with `WF_PI_TICKET_ID` and `WF_PI_SESSION_ID`, the extension writes project-local heartbeat data under `agent-work/tickets/<ticket-id>/`.
