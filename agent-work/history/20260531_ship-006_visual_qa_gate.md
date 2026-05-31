**Feature:** ship-006 → Add a mandatory screenshot-based visual inspection gate for TUI/UI workflow tickets.

## Outcome

Added a lightweight, repo-local visual QA gate for future dashboard/TUI/UI workflow tickets. The gate is non-interactive, deterministic, fails closed when evidence is incomplete, and accepts ANSI/text tmux captures as screenshot-equivalent artifacts when PNG capture is impractical.

## Implemented

- Added `scripts/check-visual-qa.mjs` and `npm run visual:check -- <ticket-id>`.
- The checker:
  - validates safe flat ticket IDs before filesystem inspection;
  - verifies the ticket exists in `agent-work/features.yaml`;
  - inspects only direct files under `agent-work/tickets/<ticket-id>/`;
  - requires distinct direct reference/target, before/current, and after/result visual artifacts;
  - requires `visual-notes.md` to include distinct substantive non-heading lines for reference/target, before/current, after/result, and comparison details.
- Added fixture-style tests covering passing evidence, missing artifact groups, unsafe IDs, non-recursive inspection, thin notes, and heading-only notes.
- Updated workflow dispatch prompts to tell agents that dashboard/TUI/UI tickets must preserve visual evidence, run `npm run visual:check -- <ticket-id>`, and report `BLOCKED` instead of approving/committing/marking done when the gate is missing or fails.
- Documented the mandatory gate in `docs/STRUCTURE.md` and `docs/DASHBOARD_REFERENCE.md`, including the required artifact pattern and a non-hanging tmux capture recipe based on dash-008.
- Included the checker in package contents and package-check assertions.

## Validation

- `npm run build` — passed.
- `node --test dist/test/visual-qa-check.test.js dist/test/workflow-actions.test.js` — passed, 14 tests.
- `npm run visual:check -- dash-008` — passed.
- `npm test` — passed, 290 tests.
- `node scripts/package-check.mjs` — passed.
- `git diff --check` — passed.

## Notes

No global workflow skills were edited, and no heavy image dependencies were added. The gate checks required evidence and written visual comparison; pixel/image diffing remains out of scope unless future UI drift warrants a separate ticket.
