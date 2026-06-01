# dash-014 — Dashboard ticket session open/restart

**Feature:** Open and restart ticket sessions from dashboard.

## Outcome

The live dashboard is now the primary UI for selected ticket session lifecycle operations:

- `Enter` opens, switches to, or attaches the selected ticket's Pi/tmux session through the existing `openTicketSession` app seam.
- `r` opens a compact footer choice flow for the selected ticket only: resume saved Pi history or start a new conversation through `restartTicketSession`.
- Dashboard session actions pass `cwd`, `ticketId`, `insideTmux`, `dashboardCommand`, and `env` through the same session seams used by the CLI.
- Default attach/switch operations release and restore raw terminal state while the dashboard owns the terminal.
- Help/footer copy advertises implemented dashboard keys and no longer presents CLI open/restart as the normal path.
- CLI `open-ticket` and `restart-ticket` remain intact for scripts and non-interactive use.

## Files changed

- `src/app/dashboard-tui.ts` — added injected open/restart dependencies, Enter handling, restart-choice footer flow, in-flight guards, dashboard-first error messages, and `dashboardCommand` propagation.
- `src/tui/workflow-view.ts` — added restart footer rendering and updated normal footer/help copy for `Enter open` and `r restart`.
- `src/cli.ts` — passes the current `node <cli> tui` command into direct TUI runs so ticket sessions can return to the dashboard.
- `test/dashboard-tui.test.ts` — covered no-selection, success/failure, retries, restart choices, missing history, in-flight guards, and modal key scoping.
- `test/workflow-view.test.ts`, `test/cli.test.ts` — updated rendered copy and CLI propagation assertions.
- `README.md`, `docs/USER_GUIDE.md`, `docs/DASHBOARD_REFERENCE.md`, `docs/STRUCTURE.md`, `docs/DEVELOPER_GUIDE.md` — documented dashboard-first session controls and removed stale CLI-primary wording.
- `agent-work/tickets/dash-014/` — preserved visual QA evidence for footer/help behavior.

## Validation

- Baseline `npm run build` passed before implementation.
- TDD build initially failed on missing dashboard session action options, then passed after implementation.
- `npm run build && node --test dist/test/dashboard-tui.test.js dist/test/workflow-view.test.js dist/test/cli.test.js` passed during execute.
- `npm test` passed during execute.
- Review reran `npm run build && node --test dist/test/dashboard-tui.test.js dist/test/workflow-view.test.js dist/test/cli.test.js && npm run visual:check -- dash-014 && git diff --check`; all passed.
- Parent supplied final validation evidence before commit: `npm run build && node --test dist/test/dashboard-tui.test.js dist/test/workflow-view.test.js dist/test/cli.test.js dist/test/ticket-session.test.js && npm run visual:check -- dash-014 && git diff --check` passed.

## Follow-up

None required for this ticket. Workflow dispatch hotkeys and broader session management remain outside dash-014 scope.
