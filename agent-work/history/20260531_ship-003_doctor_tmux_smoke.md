**Feature:** ship-003 → Add tmux smoke tests and doctor diagnostics.

## Summary

Implemented a read-only `wf-pi doctor` CLI command plus opt-in live tmux smoke coverage. The command diagnoses project feature-file validity, installed/source package build files, tmux/Pi availability, and stale or corrupt ticket-session state without creating, killing, attaching, or switching tmux sessions.

## Delivered Changes

- Added `src/core/doctor.ts` with line-oriented diagnostics and severities: `ok`, `warn`, `fail`, and `skip`.
- Wired `wf-pi doctor` into `src/cli.ts`, help output, dependency injection, exit-code behavior, and public exports.
- Package/build diagnostics locate the wf-pi package root from the running `cliFile`, not from the user project `cwd`.
- Doctor command uses a bounded default command executor with short timeouts so tmux/Pi probes and session liveness checks do not hang indefinitely.
- Session diagnostics reuse existing registry/heartbeat readers and `sessionExists`; they report corrupt per-ticket registry/heartbeat files, missing live tmux sessions, missing/mismatched heartbeats, and stale heartbeats with restart guidance.
- Added `test/tmux-smoke.test.ts` and `npm run test:tmux-smoke`; normal `npm test` loads the smoke test in skipped mode unless `WF_PI_TMUX_SMOKE=1` is set.
- Documented `wf-pi doctor`, package/source smoke expectations, and opt-in tmux smoke testing in `README.md` and `docs/STRUCTURE.md`.

## Safety Properties

- `wf-pi doctor` does not mutate workflow files or session state.
- `wf-pi doctor` does not run `tmux new-session`, `kill-session`, `attach-session`, or `switch-client`.
- Live tmux smoke testing creates one uniquely named detached session, uses short command/test timeouts, and removes the session in `finally` cleanup.
- Normal test runs do not require tmux.

## Validation

- `npm run build` passed.
- Targeted doctor/CLI/tmux-smoke tests passed; tmux smoke skips normally without `WF_PI_TMUX_SMOKE=1`.
- `npm test` passed.
- `npm run test:tmux-smoke` passed with local tmux available.
- `node dist/cli.js doctor` passed.
- `npm run package:check` passed.
- `git diff --check` passed.

## Discovered Work

None.
