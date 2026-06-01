**Feature:** dash-010 → Reach screenshot-level visual parity

## Outcome

Implemented a focused visual-parity pass for the workflow dashboard TUI. The live dashboard now renders with a cohesive dark full-screen surface, dark top/bottom chrome, stronger selected epic/ticket emphasis, pane/card backgrounds, sectioned detail dividers, and semantic status/timeline accents while preserving honest implemented hotkeys and real project data.

Parent image inspection and parent-requested Opus visual QA both passed: `agent-work/tickets/dash-010/after-live.png` has meaningful structural parity with `agent-work/tickets/dash-010/reference-target.png`; remaining differences are cosmetic or due to real current data density.

## Implemented

- Preserved dashboard background layers by making foreground color tokens reset foreground only (`\x1b[39m`) instead of resetting all ANSI state.
- Kept status-line/background resets for chrome and nested background styling so selected/card/app fills survive colored labels.
- Added selected epic fill with a blue left accent and retained selected ticket blue card/border emphasis.
- Added a live-session dot in the header only when live session count is nonzero.
- Allowed `plan_file: null` in parsed YAML as equivalent to a missing plan file because workflow helpers can emit null for unplanned tickets; the TypeScript model remains `plan_file?: string`.
- Updated durable docs for the accepted dark visual language, background-preserving ANSI styling, image evidence expectations, rendered-ANSI PNG fallback, and null `plan_file` parsing behavior.

## Evidence

Ticket-local visual QA artifacts are preserved under `agent-work/tickets/dash-010/`:

- `reference-target.png` — reference screenshot copied from `agent-work/wf-pi-extension.png`.
- `before-current-user.png` — user-provided rejected current screenshot.
- `after-live.png` — closest image artifact rendered from the live tmux ANSI capture.
- `after-live.ansi` and `after-live.txt` — live tmux capture at 150×45.
- `before-live.ansi` and `before-live.txt` — initial baseline capture, which showed a dashboard load error caused by `plan_file: null`.
- `visual-notes.md` — comparison notes, parent-inspection requirement, and screenshot blocker documentation.
- `screenshot-blocker.txt` — native `screencapture` failure: `could not create image from display`.
- `render_ansi_png.py` — ticket-local fallback renderer used to produce `after-live.png` from ANSI evidence in this non-interactive environment.

## Validation

Final validation passed before commit:

- `npm run build`
- targeted workflow-view/theme/features/dashboard-tui tests
- `npm run visual:check -- dash-010`
- `npm run visual:check -- dash-009`
- `npm test`
- `npm run package:check`
- `git diff --check`

## Files Changed

- `src/tui/theme.ts`
- `src/tui/workflow-view.ts`
- `src/core/features.ts`
- `test/theme.test.ts`
- `test/workflow-view.test.ts`
- `test/dashboard-tui.test.ts`
- `test/features.test.ts`
- `docs/DASHBOARD_REFERENCE.md`
- `docs/STRUCTURE.md`
- `agent-work/features.yaml`
- `agent-work/tickets/dash-010/*`
