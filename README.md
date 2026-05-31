# wf-pi-extension

Pi workflow dashboard for managing `agent-work/features.yaml` tickets and ticket-scoped Pi/tmux sessions.

## Run

```bash
npm install
npm test
npm run build
pi -e ./dist/src/extension/index.js
```

The package provides a `wf-pi` CLI for opening the stable dashboard tmux session and a Pi `/wf` command that opens or refreshes the same dashboard. When a workflow-owned Pi session is launched with `WF_PI_TICKET_ID` and `WF_PI_SESSION_ID`, the extension writes project-local heartbeat data under `agent-work/tickets/<ticket-id>/`.
