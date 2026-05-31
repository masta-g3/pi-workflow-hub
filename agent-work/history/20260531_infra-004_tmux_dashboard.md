# infra-004 — tmux dashboard substrate

## Summary

Implemented the minimal tmux command substrate and stable dashboard launcher for `wf-pi`. The CLI now opens a single stable `wf-pi` tmux dashboard session by default, while `wf-pi tui` remains the direct non-tmux entrypoint for reading the project backlog.

## Implemented

- Added workflow-specific names in `src/core/names.ts`:
  - CLI command: `wf-pi`
  - dashboard tmux session: `wf-pi`
  - project root env: `WF_PI_PROJECT_ROOT`
  - reserved ticket session prefix: `wf-pi-ticket-`
- Added `src/core/cli-command.ts` to build the dashboard command from the current Node executable and current CLI file:
  - avoids invoking a stale global `wf-pi` binary
  - shell-quotes paths with spaces and single quotes
- Added `src/core/chrome.ts` and `src/core/tmux.ts`:
  - fakeable `TmuxExec` boundary and real `execFile` implementation
  - `hasTmux`, `sessionExists`, `newSession`, `switchClient`, and `attachSessionArgs`
  - dashboard status bar configuration with theme-derived colors and tmux `#` escaping
- Added `src/app/dashboard.ts`:
  - creates the detached dashboard session when missing
  - switches to it when already inside tmux
  - attaches to it when outside tmux through a fakeable runner boundary
  - preserves `PI_CODING_AGENT_DIR` and sets `WF_PI_PROJECT_ROOT`
- Refactored `src/cli.ts`:
  - default and `dashboard` commands open/switch/attach the stable dashboard tmux session
  - `tui` runs directly without requiring tmux and reads `agent-work/features.yaml`
  - `help` prints minimal usage
  - missing tmux reports a clear `wf-pi tui` alternative
  - exported injectable `runCli`/`main` for process-local tests
- Updated `scripts/link-cli.mjs` so the generated ESM bin wrapper imports `dist/src/cli.js` and calls `main()`.
- Exported the new dashboard/tmux/chrome/name APIs from `src/index.ts`.
- Updated `docs/STRUCTURE.md` with the current tmux substrate, dashboard launcher, and bin wrapper architecture.

## Scope intentionally deferred

- Ticket-scoped Pi session spawn/attach/restart.
- tmux return-key binding from ticket sessions to the dashboard.
- Agent Hub generic grouping, rename, fork/worktree, MCP pool, config, or repo-history behavior.
- Live tmux tests.

## Validation

- Baseline before implementation: `npm test` passed with 34 tests.
- Targeted implementation tests passed:
  - `npm run build && node --test dist/test/names.test.js dist/test/cli-command.test.js dist/test/tmux.test.js dist/test/dashboard.test.js dist/test/cli.test.js`
- Full suite passed: `npm test` with 54 tests.
- CLI smoke passed: `node dist/cli.js help` and `node dist/cli.js tui`.
- Final `git diff --check` passed.
- Review used `code-critic`; result: LGTM.
- Reflection used `docs-critic`; accepted feedback to keep `wf-pi tui` docs durable.

## Follow-up candidates

- Add return-key binding when ticket session attach/start exists.
- Revisit project-scoped dashboard tmux session names if multi-checkout usage needs isolation.
