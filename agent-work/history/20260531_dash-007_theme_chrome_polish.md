# dash-007 — Theme/chrome polish

## Outcome

Polished the workflow dashboard's Pi visual alignment by centralizing semantic theme tokens, applying ANSI styling safely in the terminal renderer, and deriving dashboard/ticket tmux chrome from Pi theme data without adding new UI behavior.

## Implemented

- Added `src/tui/theme.ts` dashboard theme support:
  - built-in dark/light token maps;
  - semantic style functions for `accent`, `success`, `warning`, `error`, `muted`, `dim`, `border`, and `statusLineBg`;
  - project/global Pi settings and conventional theme-file loading;
  - active heartbeat theme overlay support;
  - ANSI stripping helpers for tests.
- Applied sparse semantic styling in `src/tui/workflow-view.ts`:
  - status/timeline tones stay text-backed and monochrome-readable;
  - sync/live/footer states use semantic tokens;
  - pane separators and headings use theme styling;
  - visible dimensions remain exact under styled output and CJK text.
- Wired theme data into app seams:
  - `wf-pi tui` uses the selected ticket's matching non-shutdown heartbeat `activeTheme` before project/global theme fallback;
  - dashboard tmux chrome uses project/global Pi theme settings;
  - ticket tmux chrome prefers matching live heartbeat theme, then project/global settings, then dark fallback;
  - selected-ticket heartbeat theme exposure is deterministic and ignores mismatched/shutdown heartbeats.
- Updated durable docs in `docs/STRUCTURE.md` and `docs/DASHBOARD_REFERENCE.md` to describe semantic theme tokens, ANSI width expectations, tmux chrome alignment, and heartbeat theme precedence.

## Validation

- Baseline: `npm run build && node --test dist/test/workflow-view.test.js dist/test/tmux.test.js` — passed before implementation.
- Targeted: `npm run build && node --test dist/test/theme.test.js dist/test/workflow-view.test.js dist/test/dashboard-refresh.test.js dist/test/dashboard.test.js dist/test/ticket-session.test.js dist/test/dashboard-tui.test.js` — passed.
- Review targeted: `npm run build && node --test dist/test/theme.test.js dist/test/workflow-view.test.js dist/test/tmux.test.js dist/test/dashboard-refresh.test.js dist/test/dashboard.test.js dist/test/ticket-session.test.js dist/test/dashboard-tui.test.js` — passed.
- `npm test` — passed, 279 tests.
- `git diff --check` — passed.
- `node dist/cli.js help` — passed.

## Specialist notes

- `frontend-designer` was attempted during planning and execution but returned provider usage-limit messages, so no design feedback was available.
- `plan-critic` feedback was accepted by making selected-ticket heartbeat theme handling and stale/mismatched tests mandatory.
- `code-critic` returned LGTM.
- `docs-critic` feedback was accepted by clarifying that dashboard tmux chrome uses project/global theme settings while live TUI and ticket chrome can use matching heartbeat themes.

## Deferred

- No new dashboard controls, compact layouts, theme package discovery, Agent Hub generic session behavior, or screenshot snapshots were added.
