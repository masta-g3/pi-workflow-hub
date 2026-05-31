# sess-007 — Subagent session rows

## Outcome

Implemented selected-ticket dashboard rows for the main workflow-owned Pi session and explicitly linked `pi-tmux-subagents` child jobs. The detail panel now shows compact nested agent rows with status, agent label, model, freshness note, tmux session, and safe task/message context where appropriate.

## Key behavior

- Main workflow rows still come from `agent-work/tickets/<ticket-id>/session.json` plus a matching `heartbeat.json`.
- Subagent rows are composed read-only from optional `pi-tmux-subagents/jobs/<job-id>/` metadata:
  - `metadata.json` supplies safe row identity and explicit parent relationships.
  - `heartbeat.json` supplies live state when present and fresh.
  - `result.md` is checked only for existence; contents are never read.
- Subagents attach only through explicit parent chains:
  - direct children of the main workflow `session.id` or `piSessionId`
  - nested children of already included subagent IDs
  - no inference from prompt text, task/result text, tmux names, or cwd alone
- Jobs are filtered to the dashboard project root and safe flat IDs. Malformed external job files are skipped instead of breaking the dashboard.
- Freshness is explicit: `fresh`, `stale`, `missing`, or `done`.
- `liveSessionCount` counts only live statuses with `freshness: "fresh"`; stale/missing/done rows are displayed honestly but not counted live.
- Persistent subagents (`autoStopOnComplete: false`) are not marked done from `result.md` existence alone.
- The refresh watcher fingerprints safe subagent metadata/heartbeat/result stats, and the TUI periodically reloads while session rows exist so fresh rows can become stale even when files stop changing.

## Files changed

- `src/core/subagent-jobs.ts`
- `src/app/dashboard-refresh.ts`
- `src/app/refresh-watch.ts`
- `src/app/dashboard-tui.ts`
- `src/tui/dashboard-state.ts`
- `src/tui/workflow-view.ts`
- `docs/STRUCTURE.md`
- `test/subagent-jobs.test.ts`
- `test/dashboard-refresh.test.ts`
- `test/refresh-watch.test.ts`
- `test/dashboard-tui.test.ts`
- `test/workflow-view.test.ts`
- `agent-work/tickets/sess-007/` visual QA evidence

## Validation

- `npm run build` — passed
- Targeted session/subagent/dashboard tests — passed
- `npm run visual:check -- sess-007` — passed
- `npm test` — passed
- `git diff --check` — passed

## Follow-up candidates

- Consider future product direction for stale subagent cleanup only if lifecycle management becomes approved scope.
