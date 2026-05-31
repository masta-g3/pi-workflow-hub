# sess-002 — Ticket Pi session spawn, attach, and return flow

## Outcome

Implemented the minimal ticket-session lifecycle for `wf-pi`:

- Added `wf-pi open-ticket <ticket-id>` as the CLI seam for opening or attaching a ticket-scoped Pi/tmux session.
- Added `src/app/ticket-session.ts` to read `agent-work/features.yaml`, create or reuse the ticket-local `session.json` row, ensure the recorded `wf-pi-ticket-<workflow-session-id>` tmux session exists, and attach/switch to it.
- Added minimal Pi process helpers for `pi --extension <resolved extension path>` and built/linked extension path resolution.
- Added ticket tmux chrome and guarded `Ctrl+Q` return binding support. Inside tmux, `open-ticket` switches to the ticket session and returns explicitly to the stable `wf-pi` dashboard, recreating it with the current CLI `tui` command if missing.
- Added tmux-server-global return-key state under `$PI_CODING_AGENT_DIR/wf-pi/return-key` or `~/.pi/agent/wf-pi/return-key`, because root tmux key bindings are not project-local.
- Updated `docs/STRUCTURE.md` with the current ticket-session CLI/app seam, env contract, return binding behavior, and Pi helper boundaries.

## Runtime contract

Ticket sessions launch in the project root with only the workflow extension loaded:

```text
WF_PI_PROJECT_ROOT=<project root>
WF_PI_TICKET_ID=<ticket id>
WF_PI_SESSION_ID=<workflow session id>
PI_CODING_AGENT_DIR=<preserved when present>
pi --extension <resolved extension path>
```

The v1 registry still supports one active operational session per ticket. It does not copy canonical feature metadata, and it reuses the existing workflow session ID/tmux name when reopening a dead or live session.

## Deliberately out of scope

- Skills/MCP pickers or setup.
- Workflow-step prompt dispatch.
- Restart/resume/new-conversation choices.
- Fork/worktree/multi-repo/session-group behavior from Agent Hub.
- Full interactive dashboard key loop; future dashboard code should call `openTicketSession()`.

## Validation

- Targeted tests for Pi args, extension path, tmux ticket chrome/return binding, ticket-session orchestration, path helper, and CLI dispatch passed.
- Full `npm test` passed: 144/144.
- `git diff --check` passed.
- Review used `code-critic`; result LGTM.
- Reflection used `docs-critic`; result LGTM.
