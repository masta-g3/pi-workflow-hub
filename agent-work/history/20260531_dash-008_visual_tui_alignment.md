# dash-008 — Visual TUI alignment

## Outcome

Aligned the live workflow dashboard TUI more closely with `agent-work/wf-pi-extension.png` by adding a dark full-screen renderer surface, card-style ticket/detail treatments, stronger selected-ticket emphasis, semantic header/footer polish, and mandatory visual QA evidence for the work.

## Implemented

- Added dashboard surface styling in `src/tui/theme.ts`:
  - dark app, pane, card, selected-card, and selected-border styles;
  - background styling that reapplies after nested ANSI resets;
  - no-op plain styles so semantic/plain renderer tests stay ANSI-free.
- Updated `src/tui/workflow-view.ts` renderer output:
  - paints the terminal body with a dark app surface after width normalization;
  - keeps top/footer as chrome while preserving exact visible widths;
  - lays out the top strip as left `wf dashboard`, centered source, and right sync/live/completed segments;
  - renders ticket rows as card-like blocks, with selected tickets receiving a bordered selected card treatment;
  - separates detail content into visible sections for Summary, Workflow, Preview, Artifacts, Agent Sessions, Skills, MCP, and Metadata;
  - keeps footer/help hints limited to implemented live TUI keys and CLI seams.
- Added semantic renderer/theme tests for:
  - surface background ANSI behavior across resets;
  - styled dashboard width invariants;
  - selected-card styling;
  - sectioned detail content;
  - absence of unimplemented key hints.
- Preserved visual QA evidence under `agent-work/tickets/dash-008/`:
  - target/reference image;
  - user-provided current screenshot;
  - before and after tmux ANSI/text captures;
  - visual notes comparing improvements and remaining intentional differences.
- Updated `docs/STRUCTURE.md` to document the dark app surface and future dashboard/TUI visual QA evidence requirement.

## Validation

- `npm run build` — passed.
- `node --test dist/test/theme.test.js dist/test/workflow-view.test.js` — passed, 28 tests.
- `npm test` — passed, 281 tests.
- `git diff --check` — passed.
- CLI/tmux render smoke — passed; before/after artifacts saved under `agent-work/tickets/dash-008/`.

## Specialist notes

- `frontend-designer` was retried during execution and review but returned provider usage-limit messages, so no design feedback was available.
- `plan-critic` returned LGTM during planning.
- `code-critic` initially found two in-scope polish issues: top strip grouping and Skills/MCP sectioning. Both were fixed, after-capture evidence was refreshed, and re-review returned LGTM.
- `docs-critic` returned LGTM for the reflection documentation update.

## Deferred

- No unimplemented navigation/filter/completed/session/workflow hotkeys were added or advertised.
- No PNG after-capture was produced; reliable non-interactive tmux ANSI/text evidence was preserved instead.
- Remaining visual differences from the packaged reference are expected where the live TUI reflects current project data and avoids reference-only future key hints.
