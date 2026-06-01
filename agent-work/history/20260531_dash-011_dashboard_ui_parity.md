# dash-011 — Dashboard UI parity rebuild

## Summary

Rebuilt the live `wf-pi tui` dashboard render layer around a small pure composition system so the terminal UI is closer to `agent-work/wf-pi-extension.png`: calmer pane spacing, framed chrome, numbered ticket cards, sectioned details, node timelines, and width-safe wrapping.

## Implemented

- Added `src/tui/compose.ts` with reusable width-safe primitives: `PaneBuilder`, inner wrapping/padding, split rows, fixed columns, rules/headings, checklist/bullet/key-value helpers, tables, rounded boxes, and fixed-width workflow timeline nodes/labels/badges.
- Reworked `src/tui/workflow-view.ts` to compose the three-pane dashboard from those primitives:
  - outer frame and evenly distributed footer hints;
  - padded epic pane with selected row fill;
  - wider middle ticket pane, numbered ticket cards, selected rounded card border, right-side agent/model/date metadata, and clipped-description ellipsis;
  - two-line terminal-native timeline (`●/○` graph plus `I P E R F C` labels);
  - sectioned detail pane with artifact/outcome summary, preview, artifact labels, compact action labels, session table, compact empty integrations, and metadata.
- Tuned layout/theme constants:
  - narrower epic pane and wider ticket pane at large sizes;
  - shared spacing constants;
  - optional node fill styling for status chips.
- Fixed live TUI polish issues discovered during use:
  - suppresses transient `sync: stale 0s` redraws during debounced reloads once a good frame is visible;
  - preserves newer keyboard navigation when an in-flight refresh completes after a user moves selection;
  - keeps artifact action labels from looking like unimplemented shortcut keys.
- Updated durable docs to describe the final dashboard renderer, node timeline grammar, composition layer, clipping affordance, action labels, and refresh/navigation behavior.

## Evidence

Visual evidence for the final live render is stored in `agent-work/tickets/dash-011/`:

- `reference-target.png`
- `before-current.png`
- `after-live.png`
- `after-live.ansi`
- `after-live.txt`
- `after-live-size.txt`
- `visual-notes.md`

## Validation

- `npm test` — 329 tests, 328 pass, 1 skipped
- `npm run package:check`
- `npm run visual:check -- dash-011`
- `npm run visual:check -- dash-009`
- `npm run visual:check -- dash-010`
- `git diff --check`
- Code review via `code-critic`: fixed stale help text and misleading action label issues.
- Docs review via `docs-critic`: passed with no blockers.
