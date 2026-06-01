# flow-009 — Configurable workflow actions

## Outcome

Implemented a small workflow definition layer so wf-pi no longer hard-codes dispatchable workflow actions throughout CLI, dashboard, prompt generation, registry validation, and timeline rendering.

## Completed

- Added `src/core/workflow-definition.ts` with the default workflow definition and config parser/loader.
- Preserved default action ids and next-action behavior for `prime`, `plan-md`, `execute`, `review`, `reflect`, and `commit` when no config exists.
- Changed default dashboard/timeline abbreviations to match the rules rail: `PR`, `PL`, `EX`, `RV`, `RF`, `CM`.
- Kept `next-feature` / `NX` out of the default per-ticket dashboard progression by design.
- Added project workflow config at `agent-work/workflow.json` and optional user default config through `workflow.actions` in `$PI_CODING_AGENT_DIR/wf-pi/config.json` / `~/.pi/agent/wf-pi/config.json`.
- Applied precedence as: project config overrides user config, user config overrides built-in defaults; configured action arrays replace the default sequence.
- Kept durable workflow stages fixed to the existing wf-pi stage model; custom durable stages and custom prompt templates remain unsupported.
- Updated CLI validation, workflow dispatch, dashboard refresh/TUI cycling, prompt generation, and TUI timeline/help rendering to consume the loaded workflow definition at app/CLI boundaries.
- Kept pure TUI render helpers file-IO-free by passing workflow definitions into render/timeline helpers.
- Updated registry validation so `lastDispatch.action` accepts safe custom action ids while still rejecting malformed action ids and invalid dispatch state.
- Watched project-local `agent-work/workflow.json` in dashboard refresh fingerprints; documented that user-global config changes are picked up on refresh/restart but are not watched as their own project file trigger.
- Updated README, user guide, developer guide, dashboard reference, and structure docs for workflow config, precedence, limitations, and default labels.
- Added visual QA evidence under `agent-work/tickets/flow-009/` for the timeline/help abbreviation change.

## Validation

- `npm run build`
- Targeted CLI/dispatch/dashboard/render/config/registry tests
- `npm test`
- `npm run package:check`
- `npm run visual:check -- flow-009`
- `git diff --check`

## Deferred / Follow-up Candidates

- Custom durable workflow stages are intentionally out of scope and should be handled by a separate stage-model ticket if needed.
- Custom per-action prompt templates are intentionally out of scope until real workflow needs justify the added surface area.
- User-global workflow config is not an independent dashboard watch source; prefer project config for team-shared workflow definitions that should refresh immediately.
