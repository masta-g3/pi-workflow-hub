# sess-009 Bulk Restart Stale Ticket Sessions

## Outcome

Implemented dashboard-only bulk restart for ticket sessions via uppercase `R`, keeping lowercase `r` as the selected-ticket restart flow.

The bulk flow:

- Plans candidates from visible dashboard tickets only.
- Targets affected main session rows when Skills/MCP restart-to-apply, an injected theme restart-to-apply flag, or stale freshness is present.
- Ignores subagent rows and unmanaged sessions.
- Skips `running` and `starting` sessions by default.
- Requires explicit `y` confirmation; Enter prompts for confirmation and does not proceed.
- Uses existing `restartTicketSession` semantics per ticket and passes `activate: false` so the dashboard does not attach/switch to each restarted session.
- Preserves saved Pi history by choosing `resume` when a `piSessionFile` is present, otherwise starts a new conversation.
- Reports successes, skipped busy sessions, and per-ticket failures without retrying failed resumes as new conversations.

## Changed areas

- Added pure bulk restart planning in `src/tui/bulk-restart.ts`.
- Added dashboard TUI key handling, confirmation footer, sequential restart orchestration, and result messages in `src/app/dashboard-tui.ts`.
- Added `RestartTicketSessionOptions.activate` to let bulk restarts relaunch/configure session chrome without activating the tmux session; default behavior remains unchanged.
- Extended dashboard session rows with optional `restartToApplyTheme` support, but did not implement refresh-side theme stale detection.
- Updated renderer footer/help copy and durable docs for uppercase `R` behavior.
- Added visual QA artifacts under `agent-work/tickets/sess-009/`.

## Validation

- `npm run build`
- Targeted tests for bulk planner, dashboard TUI, ticket-session restart behavior, workflow view, and demo rendering
- `npm test`
- `npm run visual:check -- sess-009`
- `git diff --check`

## Follow-up

Theme apply-needed detection is not derived by dashboard refresh yet. The bulk planner can consume an injected `restartToApplyTheme` row flag if a future narrow theme comparison ticket supplies it.
