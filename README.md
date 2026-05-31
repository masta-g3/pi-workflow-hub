# wf-pi-extension

Pi workflow dashboard for managing `agent-work/features.yaml` tickets and ticket-scoped Pi/tmux sessions.

## Run

```bash
npm install
npm test
npm run build
pi -e ./dist/src/extension/index.js
```

The first implementation target is a dashboard command that reads the current project's `agent-work/features.yaml`, shows ticket/workflow state, and opens active tickets in dedicated Pi tmux sessions.
