# infra-001 — Agent Hub reuse map

## Summary

Audited the read-only Agent Hub reference repo (`../pi-command-center`) and converted `docs/AGENT_HUB_FEATURES_TO_BORROW.md` into the durable reuse map for `wf-pi-extension` infrastructure work.

The map defines the boundary for future tickets: borrow Agent Hub's tmux/Pi process substrate, registry/atomic persistence patterns, heartbeat/status model, project Skills/MCP attachment, theme/chrome helpers, and small TUI primitives, while keeping `agent-work/features.yaml` tickets and epics as the primary product model.

## Durable docs updated

- `docs/AGENT_HUB_FEATURES_TO_BORROW.md`
  - Renamed conceptually to an Agent Hub reuse map.
  - Added reuse principles centered on ticket-first workflow semantics.
  - Added Agent Hub module inventory with reuse classifications.
  - Added future `wf-pi-extension` module placement guidance.
  - Added area maps for tmux, Pi process launch, registry, heartbeat/extension lifecycle, Skills, MCP, TUI primitives, and tests.
  - Added adapt/defer/reject matrix for generic Agent Hub features.
  - Added migration risks, mitigations, exact source-to-destination API map, and follow-on ticket handoff.
- `docs/STRUCTURE.md`
  - Added a concise pointer telling future infrastructure work to consult the reuse map before porting Agent Hub-derived infrastructure.

## Workflow state

- `agent-work/features.yaml`
  - Set `infra-001` to `in_progress` during execute.
  - Set `plan_file` to this archived history path during commit.
  - Marked `infra-001` done via the workflow helper during commit.

## Key decisions captured

- Do not create a shared package yet; copy/adapt narrowly only when follow-on tickets need the behavior.
- Prefer project-local workflow state under `agent-work/tickets/` unless later tmux/session lifecycle work proves global cache is required.
- Keep all future tmux shelling centralized and tested without live tmux.
- Treat Agent Hub `sessions-view.ts`, groups, generic session rows, repo picker/history, fork/worktree flows, broad repo scanning, and pooled MCP as rejected or deferred for MVP workflow infrastructure.
- Keep Skills and MCP project-scoped initially, not ticket-scoped.
- Keep model/provider heartbeat fields optional until Pi exposes them.

## Validation

- `npm test` — passed.
- `grep -n "tmux\|registry\|heartbeat\|Skills\|MCP\|test" docs/AGENT_HUB_FEATURES_TO_BORROW.md` — confirmed required areas are covered.
- `git diff --check` — passed.
- `git status --short` — only ticket files changed before commit.
- `git -C ../pi-command-center status --short` — showed only pre-existing untracked files (`heatmap-last-year.png`, `progress.md`); no Agent Hub files were modified by this ticket.

## Follow-up

Proceed with `infra-002` through `infra-006` using `docs/AGENT_HUB_FEATURES_TO_BORROW.md` as the implementation boundary for Agent Hub-derived infrastructure.
