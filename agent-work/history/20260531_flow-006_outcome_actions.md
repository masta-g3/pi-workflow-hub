# flow-006 — Outcome rendering and artifact actions

## Summary

Implemented archive/outcome detail support for completed workflow tickets and added read-only `open-plan` / `open-archive` path hooks. The dashboard can now receive parsed outcome data and artifact action descriptors without reading files in render helpers, mutating workflow state, spawning sessions, or opening editors.

## Implemented

- Added `src/core/outcomes.ts` for conservative Markdown outcome parsing from history/summary artifacts.
  - Recognizes headings such as `Outcome`, `Summary`, `Implemented*`, `Tests`, `Testing`, `Validation`, `Deferred`, `Scope intentionally deferred`, and `Follow-up*`.
  - Ignores fenced code blocks.
  - Selects current existing history first, then newest existing history, then summary; missing current history is reported when no better history exists.
  - Enforces project-relative path safety before file reads.
- Added pure artifact action descriptors in `src/core/artifacts.ts`.
  - `open-plan` targets active plan links, preferring `plan_file` source.
  - `open-archive` targets current history or newest existing history.
  - Unsupported absolute/traversing paths remain disabled with clear reasons.
- Extended dashboard view/render inputs with outcome summaries and artifact actions.
  - Selected-ticket details render parsed outcome/completed/deferred rows on larger layouts.
  - Compact layouts preserve lower `AGENT SESSIONS` and `METADATA` visibility.
  - Preview/outcome/action/session detail text remains render-only and does not broaden filtering.
- Added read-only CLI hooks:
  - `wf-pi open-plan <ticket-id>` prints the resolved active plan path.
  - `wf-pi open-archive <ticket-id>` prints the resolved archive path.
  - Hooks do not launch editors, copy paths, spawn tmux/Pi sessions, or mutate workflow state.
- Updated `docs/STRUCTURE.md` with outcome parser, artifact action, dashboard injection, and CLI hook boundaries.

## Tests

- Added `test/outcomes.test.ts` for Markdown parsing, heading aliases, fenced code handling, source selection, missing files, unsafe paths, and no-heading messages.
- Extended `test/artifacts.test.ts` for action descriptor targeting, disabled reasons, newest archive fallback, and unsafe action paths.
- Extended dashboard state/render tests for injected outcome data, derived actions, compact rendering, and width/session/metadata invariants.
- Extended CLI tests for open-plan/open-archive success, unknown ticket, missing ticket id, disabled actions, and help text.

## Validation

- Targeted tests passed:
  - `npm run build && node --test dist/test/outcomes.test.js dist/test/artifacts.test.js dist/test/dashboard-state.test.js dist/test/workflow-view.test.js dist/test/cli.test.js`
- Full suite passed:
  - `npm test` → 125 tests passing
- `git diff --check` passed.

## Review and reflection notes

- Review fixed two issues:
  - missing-current-history outcome reading now falls back to the newest existing history when available;
  - action descriptors reject non-project-relative targets instead of exposing unsafe paths.
- Reflection clarified durable docs for outcome source selection, action path safety, `actionsByTicketId`, and CLI hooks.

## Follow-up

Future interactive dashboard work can bind keyboard actions to these descriptors or CLI hooks. This ticket intentionally stops at read-only path resolution and compact rendering.
