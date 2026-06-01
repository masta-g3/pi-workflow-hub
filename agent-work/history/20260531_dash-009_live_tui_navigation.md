# dash-009 — Live TUI keyboard navigation

## Outcome

Implemented real normal-mode keyboard navigation for `wf-pi tui` and removed the visible terminal cursor while the dashboard owns the terminal.

## Implemented

- Added normal-mode live keyboard handling in `src/app/dashboard-tui.ts`:
  - `↑/↓` and `j/k` move selected tickets within the current visible epic.
  - `←/→` move selected epics.
  - `c` toggles completed visibility and requests a serialized data reload so completed-only epics can appear.
  - `q` exits in normal mode; `Ctrl-C` remains a global exit.
- Scoped key handling correctly:
  - help mode suppresses normal actions and closes with `?` or Esc;
  - send prompt mode keeps printable keys local and uses Esc/Enter for cancel/send;
  - Skills/MCP picker mode keeps movement/filter/toggle/apply keys local.
- Hid/restored the terminal cursor:
  - every render write prefixes `\x1b[?25l`;
  - the idempotent stop path writes `\x1b[?25h` and restores raw mode.
- Updated footer/help copy in `src/tui/workflow-view.ts` to advertise only implemented live keys.
- Updated durable docs after review:
  - `README.md`
  - `docs/USER_GUIDE.md`
  - `docs/DASHBOARD_REFERENCE.md`
  - `docs/STRUCTURE.md`
- Preserved real tmux/raw-terminal interaction evidence under `agent-work/tickets/dash-009/`:
  - before/after captures for ticket movement, epic movement, completed toggle, and quit;
  - raw terminal output proving cursor hide/restore escapes;
  - visual notes and reference target artifact.

## Tests and validation

- `npm run build` — passed.
- `node --test dist/test/dashboard-tui.test.js dist/test/workflow-view.test.js` — passed.
- `npm run visual:check -- dash-009` — passed.
- `npm run visual:check -- dash-008` — passed.
- `npm test` — passed.
- `npm run package:check` — passed.
- `git diff --check` — passed.
- Real tmux smoke evidence confirmed Down moved to `nav-002`, Right moved to `beta-001`, `c` showed completed work, `q` returned to shell, and cursor hide/restore escapes were emitted.

## Review notes

- `frontend-designer` advisory was used during plan/execute; accepted guidance on key scoping, completed reload behavior, and cursor lifecycle.
- `plan-critic` caught the completed-toggle stale snapshot issue; the implementation reloads data after toggling.
- Code review found no blocking issues; one additional idempotent cursor-restore assertion was added.
- Parent obtained an Opus read-only review with no blocking issues.

## Deferred

- No screenshot-level visual parity work was done; dash-010 owns visual parity.
- Text filtering, Enter-to-open, open/restart hotkeys, and workflow dispatch hotkeys remain future work and are documented as not implemented.
