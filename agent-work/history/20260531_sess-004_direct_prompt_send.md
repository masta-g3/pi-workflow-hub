# sess-004 — Direct prompt/send-to-agent

## Outcome

Implemented direct one-line prompt sending to existing ticket-scoped Pi/tmux sessions from both the CLI and the dashboard footer.

## Implemented

- Added `src/app/session-send.ts` as the direct-send app seam.
  - Reads the tracked ticket from `agent-work/features.yaml`.
  - Requires an existing ticket session registry row.
  - Requires a sendable session status: `running`, `waiting`, or `idle`.
  - Respects matching heartbeat `shutdown` and `error` states as non-sendable.
  - Verifies the recorded tmux session exists before delivery.
  - Rejects blank and multiline prompts before tmux checks.
  - Sends text through the existing tmux buffer helper instead of shell quoting.
  - Does not create, restart, attach, mutate `features.yaml`, or write `lastDispatch`.
- Added `wf-pi send <ticket-id> <prompt...>`.
  - Distinct from `wf-pi dispatch <ticket-id> <action> [--yes]`.
  - `dispatch` sends generated workflow-step prompts and records pending dispatch state.
  - `send` sends ad hoc one-line prompt text and reports immediate delivery status only.
- Added minimal implemented dashboard input for direct send.
  - `p` opens a footer send prompt for the selected ticket only when a sendable live session row exists.
  - Enter sends, Esc cancels, and Ctrl-C exits.
  - Raw terminal mode and input listeners are cleaned up on stop, startup failure, Ctrl-C, SIGINT, and SIGTERM.
  - Unhandled escape sequences such as arrows are ignored instead of leaking into the prompt.
- Updated dashboard rendering to avoid unsupported keyboard claims.
  - Footer advertises implemented `p send` plus CLI seams.
  - Artifact actions render as `CLI open-plan` and `CLI open-archive` instead of shortcut keys.
  - Completed-empty copy no longer references an unimplemented `c` key.
- Updated `README.md` and `docs/STRUCTURE.md` with the direct-send contract, implemented dashboard keys, and raw-mode cleanup expectations.

## Validation

- Baseline `npm run build` passed before implementation.
- Targeted send/dashboard/CLI/render tests passed during execution and review.
- Full `npm test` passed after review and before commit: 207 tests.
- `git diff --check` passed.
- CLI smoke passed: `node dist/cli.js help | grep "wf-pi send <ticket-id> <prompt"`.

## Review notes

- `code-critic` found one high-impact issue: `runDashboardTui()` installed signal handling after awaiting startup.
- Fixed by wiring signal/done handling immediately, racing startup with stop paths, and cleaning up in `finally`.
- Added regression tests for startup cleanup and arrow escape handling.
- `docs-critic` reviewed the reflection documentation updates and returned LGTM.

## Deferred

- Broader dashboard navigation, filtering, and workflow-action keyboard shortcuts remain future work.
- Durable direct-send history was intentionally not added; immediate CLI/dashboard feedback is the v1 delivery result.
