# dash-006 — Dashboard help, legends, resize, and empty states

## Outcome

Implemented a focused dashboard UX pass for help, legends, footer hints, resize guidance, empty states, and narrow-screen behavior without advertising unimplemented interactions.

## Completed

- Added a pure renderer `help` state in `src/tui/workflow-view.ts`.
- Rendered a centered `WF DASHBOARD HELP` overlay on supported dashboard sizes (`lg`/`xl`) with:
  - implemented normal-mode keys: `?`, `p`, `s`, `m`, `Ctrl-C`;
  - send prompt behavior: printable text/Backspace, Enter, Esc;
  - picker behavior: arrows/`j`/`k`, left/right/Tab, Space, filter text/Backspace, Enter, Esc;
  - status legend for `PENDING`, `ACTIVE`, `BLOCKED`, `COMMITTED`, `ABANDONED`, and `SUPERSEDED`;
  - workflow timeline legend for `I→P→E→R→F→C`, current slot brackets, terminal marks, and blocked state.
- Made footer hints layout-aware and state-aware:
  - supported dashboard: `? help`, `p send`, `s skills`, `m mcp`, `Ctrl-C quit`, and exact CLI seams `open-ticket`, `restart-ticket`, `dispatch`;
  - help open: close/quit guidance only;
  - unsupported resize states: resize guidance plus `Ctrl-C quit`.
- Preserved resize behavior: unsupported narrow/medium widths and too-short terminals render resize banners instead of a compact dashboard or clipped help overlay.
- Added `?` handling in `src/app/dashboard-tui.ts`:
  - normal mode toggles help;
  - `?` or Esc closes help;
  - normal dashboard actions are suppressed while help is open;
  - send prompt and picker modes keep `?` as local text/filter input.
- Kept renderer pure: no filesystem, tmux, registry, or refresh reads in help rendering.
- Updated durable docs (`README.md`, `docs/DASHBOARD_REFERENCE.md`, `docs/STRUCTURE.md`) to describe actual implemented keys, help/legend behavior, resize limits, empty states, and current limitations.

## Validation

- `npm run build && node --test dist/test/workflow-view.test.js dist/test/dashboard-tui.test.js` — passed.
- `npm test` — passed, 266 tests.
- `git diff --check` — passed.
- `node dist/cli.js help` — passed.

## Deferred / follow-up

- Normal-mode ticket navigation, completed toggling, filtering, Enter-to-open, `n`/`r` session keys, and workflow dispatch hotkeys remain unimplemented; docs and help intentionally point users to CLI seams for those operations.
- A future ticket may add a true compact narrow-screen dashboard instead of resize guidance.
