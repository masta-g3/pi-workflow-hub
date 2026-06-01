# dash-013 — Open selected ticket artifact from dashboard

## Outcome

Implemented the dashboard `o artifact` shortcut for the selected ticket. The shortcut uses existing resolved artifact action descriptors, prefers an enabled active plan over an enabled archive/history artifact, and reports unavailable artifacts with concise path-free footer messages.

## Implementation

- Added `openArtifactPath` as an injectable dashboard TUI dependency for tests and the default runtime opener.
- Added safe default opener behavior:
  - opens with `$VISUAL` or `$EDITOR`;
  - rejects absolute or outside-project artifact paths;
  - releases/restores raw terminal mode and cursor visibility around the editor process.
- Kept artifact paths only in the selected-ticket `ARTIFACTS` section; no persistent right-pane open/unavailable labels are rendered.
- Added footer/help copy for `o artifact`.
- Updated user/dashboard/structure docs to describe the new shortcut and path-display rule.
- Preserved visual evidence in `agent-work/tickets/dash-013/dashboard-snapshot.txt`.

## Validation

- TDD first: dashboard TUI tests initially failed before `openArtifactPath` existed.
- Targeted final validation passed:
  - `git diff --check`
  - `npm run build && node --test dist/test/dashboard-tui.test.js dist/test/workflow-view.test.js dist/test/artifacts.test.js dist/test/dashboard-refresh.test.js`
- Review added opener safety coverage for missing editor configuration and outside-project paths.

## Follow-up candidates

- If desired later, decide explicitly whether OS-level open commands (`open`, `xdg-open`, etc.) should be supported in addition to `$VISUAL`/`$EDITOR`.
