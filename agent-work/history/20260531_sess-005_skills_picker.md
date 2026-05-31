# sess-005 — Project Skills picker for ticket sessions

## Outcome

Implemented a minimal project-scoped Pi Skills flow for workflow ticket sessions. The dashboard can show/edit enabled project Skills with `s`, selected Skills are persisted under the checkout, and new/restarted ticket sessions snapshot the current Skills selection for predictable launch behavior.

## Completed

- Added workflow Skills config parsing:
  - config path: `$PI_CODING_AGENT_DIR/wf-pi/config.json` or `~/.pi/agent/wf-pi/config.json`
  - default pool: `$PI_CODING_AGENT_DIR/wf-pi/skills/pool` or `~/.pi/agent/wf-pi/skills/pool`
  - strict config validation with missing pool dirs treated as empty.
- Added project Skills persistence/materialization:
  - state file: `<project>/.pi/sessions/skills.json`
  - materialized Skills: `<project>/.pi/skills/<name>`
  - symlink-preferred materialization with copy fallback.
  - safe detach/replace guards that refuse unmanaged symlinks and paths outside `<project>/.pi/skills/<name>`.
- Added Skills catalog and picker UI:
  - `src/skills/catalog.ts`, `src/skills/attach.ts`
  - pure two-column picker in `src/tui/two-column-picker.ts`
  - dashboard `s` key opens a project-scoped picker for the selected ticket checkout.
  - Enter applies, Esc cancels, arrows/`j`/`k` move, Tab/left/right switch columns, Space toggles, text filters.
- Integrated Skills into dashboard data/rendering:
  - refresh reads project Skills state and injects summaries into selected ticket cards.
  - detail pane shows `SKILLS <n> enabled (project) ...` and `restart to apply` when live session launch snapshot differs from current project Skills.
  - refresh watcher fingerprints `.pi/sessions/skills.json` so external Skills edits refresh the dashboard.
- Integrated Skills into ticket sessions:
  - first launch and explicit restarts snapshot sorted enabled Skill names in `WorkflowSessionRecord.skills`.
  - launch env includes `WF_PI_SKILLS_STATE_PATH`, `WF_PI_SKILLS_COUNT`, and `WF_PI_SKILLS` when non-empty.
  - attach to an existing live tmux session does not reread current Skills state or hot-reload Skills.
- Updated durable docs:
  - README usage and Project Skills section.
  - `docs/STRUCTURE.md` architecture, data model, dashboard, launch env, and keyboard sections.
  - `docs/DASHBOARD_REFERENCE.md` session/detail guidance.

## Validation

- Baseline `npm test` before implementation passed.
- Targeted tests passed for config, Skills persistence/materialization, picker behavior, registry/session launch, dashboard refresh/view/render/TUI flow, and refresh fingerprinting.
- Review fixes added tests for:
  - attaching to an existing live ticket session without reading corrupt current Skills state.
  - refusing to disable/delete a Skill whose persisted materialized path points outside the managed project `.pi/skills/<name>` path.
- Final validation before commit:
  - `npm test` passed: 234 tests.
  - `node dist/cli.js help` passed.
  - `git diff --check` passed.

## Notes

- Skills are project-scoped, not ticket-scoped.
- Running Pi sessions do not hot-reload Skills; users should restart the ticket session when the dashboard shows `restart to apply`.
- No MCP picker or broad Agent Hub session architecture was added.
