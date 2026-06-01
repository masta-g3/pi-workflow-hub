# Pi Workflow Hub Developer Guide

This guide is for maintainers extending Pi Workflow Hub (`pi-workflow-hub`). For full data model detail, read [`STRUCTURE.md`](STRUCTURE.md); this file focuses on where to work, what owns state, how sessions flow, and what to validate.

## Maintainer orientation

Pi Workflow Hub is ticket-first. `agent-work/features.yaml` is the canonical workflow source of truth; tmux/Pi sessions are operational attachments to tickets.

```text
feature ticket       canonical workflow metadata/status/dependencies/plan refs
workflow artifacts   plans, history, ticket scratch files
session registry     current operational Pi/tmux attachment for one ticket
heartbeat            latest runtime status from workflow-owned Pi extension
Skills/MCP state     project-scoped tool configuration snapshotted at launch/restart
```

## Module map

| Area | Files | Maintainer rule |
| --- | --- | --- |
| Feature/workflow core | `src/core/features.ts`, `workflow-stage.ts`, `artifacts.ts`, `outcomes.ts`, `feature-mutations.ts` | Keep parsing, mutation/append, stage, and artifact rules pure or narrowly bounded. |
| Persistence/session core | `src/core/paths.ts`, `atomic-json.ts`, `registry.ts`, `refresh.ts`, `subagent-jobs.ts` | Keep project-local state strict; fail loudly on corrupt workflow files. |
| tmux/Pi substrate | `src/core/tmux.ts`, `chrome.ts`, `cli-command.ts`, `pi-process.ts`, `extension-path.ts`, `names.ts` | Centralize shelling and command construction; test with fake executors. |
| App orchestration | `src/app/dashboard.ts`, `dashboard-tui.ts`, `ticket-session.ts`, `workflow-dispatch.ts`, `session-send.ts`, `dashboard-refresh.ts`, `refresh-watch.ts` | Compose core helpers and enforce user-action boundaries. |
| TUI rendering | `src/tui/dashboard-state.ts`, `workflow-view.ts`, `layout.ts`, `theme.ts`, `two-column-picker.ts` | Keep rendering pure and width-safe; do not read files or shell out from render helpers. |
| Pi extension | `src/extension/index.ts` | Register `/wf`, heartbeat lifecycle, and enabled direct MCP tools only in workflow env. |
| Skills | `src/skills/catalog.ts`, `attach.ts` | Project-scoped discovery/materialization; guard against unmanaged path removal. |
| MCP | `src/mcp/config.ts`, `register-tools.ts`, `direct-client.ts`, `adapter.ts`, `tool-names.ts` | Project-scoped catalog/state and direct client registration; no pooled daemon lifecycle. |
| CLI | `src/cli.ts` | Keep help text and command behavior aligned with README/user docs. |
| Tests | `test/*.test.ts`, `test/fixtures/*` | Prefer fixture projects and fake tmux boundaries; live tmux only in opt-in smoke. |

## State ownership

### Canonical workflow state

`agent-work/features.yaml` owns:

- ticket id, description, status, priority, epic
- dependencies
- plan/history references
- acceptance hints and references
- completion date for terminal status transitions

Only narrow feature-file helpers should edit canonical workflow YAML: `mutateFeatureFile` owns status/`plan_file` row updates, and `createFeatureTicket` owns dashboard ticket appends. Do not mirror canonical ticket metadata into session registry rows for convenience.

### Workflow artifacts

```text
agent-work/plans/<ticket-id>.md
agent-work/history/*
agent-work/tickets/<ticket-id>/
```

Plans and history are durable workflow artifacts. Ticket scratch directories can also contain summaries, visual QA artifacts, logs, and workflow phase hints. Artifact readers should scan only documented project-local locations and report unsupported/missing paths clearly.

### Operational session state

```text
agent-work/tickets/<ticket-id>/session.json
agent-work/tickets/<ticket-id>/heartbeat.json
agent-work/tickets/<ticket-id>/session.lock/
agent-work/tickets/<ticket-id>/logs/
```

`session.json` is the one-active-session registry for a ticket. It records workflow session id, tmux session name, launch snapshots, Pi metadata, status, and last dispatch. It does not own ticket status or workflow completion.

`heartbeat.json` is the latest extension-written runtime status. It is operational and can become stale; durable workflow stage still comes from feature status/dependencies/artifacts.

### Project Skills/MCP state

```text
<project>/.pi/sessions/skills.json
<project>/.pi/skills/<name>/
<project>/.pi/sessions/mcp.json
```

Skills and MCP are project-scoped in v1. First ticket launch and explicit restart snapshot enabled Skill names and MCP server IDs into `session.json` and launch env. Running sessions do not hot-reload changes.

Global/user config paths:

```text
$PI_CODING_AGENT_DIR/wf-pi/config.json
~/.pi/agent/wf-pi/config.json
$PI_CODING_AGENT_DIR/wf-pi/mcp.json
~/.pi/agent/wf-pi/mcp.json
$PI_CODING_AGENT_DIR/wf-pi/return-key
~/.pi/agent/wf-pi/return-key
```

The return-key state is global because tmux key bindings are server-global; workflow ticket/session state remains project-local.

## Session lifecycle

```mermaid
sequenceDiagram
    participant User
    participant CLI as wf-pi CLI
    participant Features as agent-work/features.yaml
    participant Registry as session.json
    participant Tmux as tmux
    participant Pi as ticket Pi session
    participant Ext as wf-pi extension
    participant Heartbeat as heartbeat.json

    User->>CLI: dashboard Enter or wf-pi open-ticket <id>
    CLI->>Features: read selected ticket
    CLI->>Registry: create/read workflow session row
    CLI->>Tmux: create or attach wf-pi-ticket-* session
    Tmux->>Pi: pi --extension <wf extension>
    Pi->>Ext: lifecycle events
    Ext->>Heartbeat: write runtime status
    Ext->>Registry: update matching session status
    User->>CLI: dashboard w or wf-pi dispatch <id> execute
    CLI->>Tmux: send workflow prompt through tmux buffer
    CLI->>Registry: record lastDispatch pending
```

Important boundaries:

- Dashboard Enter and `open-ticket` can create the first registry row and tmux session.
- Dashboard `w` and CLI `dispatch` require an existing live/sendable session and never start/restart sessions.
- Workflow dispatch sends generated prompts plus optional appended caller messages; it records `lastDispatch` in the session registry but does not mutate `features.yaml`, plan/history metadata, or terminal ticket statuses.
- Load workflow definitions at app/CLI boundaries (`dashboard-refresh`, dashboard TUI, CLI dispatch, workflow dispatch) and inject them into pure render helpers. Do not read config from `src/tui/*` rendering code.
- The configurable workflow surface is intentionally small: action id, skill, label, short label, confirmation metadata, and `defaultForStages`; durable stage derivation remains fixed unless a future ticket explicitly changes it. Project `agent-work/workflow.json` overrides user `workflow.actions`, and render helpers receive the resolved definition rather than loading either file.
- `send` is separate from workflow dispatch and never mutates `lastDispatch`.
- Dashboard `r` and `restart-ticket resume|new` are explicit selected-ticket restarts; a missing tmux session is not silently relaunched by open.
- Dashboard `f` is explicit selected-ticket stale-state cleanup; it is confirmation-gated and clears only operational `session.json`/`heartbeat.json`, preserving feature metadata, plans, history, and ticket scratch artifacts.
- Extension heartbeats are written only when `WF_PI_TICKET_ID` and `WF_PI_SESSION_ID` identify a workflow-owned session.

## Workflow stage and artifacts

Workflow stage is durable project evidence, not live tmux activity. The core stage model derives `init`, `prime`, `plan`, `execute`, `review`, `reflect`, `commit`, `done`, or `blocked` from:

1. terminal feature statuses
2. incomplete/missing dependencies
3. ticket-local phase hint files under `agent-work/tickets/<ticket-id>/`
4. `plan_file` paths under `agent-work/history/`
5. active `plan_file` paths under `agent-work/plans/`
6. missing plan/evidence

Selected-ticket artifact inventory is read-only and should link only safe project-relative paths. See [`STRUCTURE.md`](STRUCTURE.md#workflow-stage-model) and [`STRUCTURE.md`](STRUCTURE.md#ticket-artifact-inventory) for the full rules.

## Extending workflow behavior safely

When adding a workflow capability:

1. Add/adjust pure core types and reducers first.
2. Add focused tests around malformed input and edge cases.
3. Add the app seam that performs I/O or tmux/Pi orchestration.
4. Add TUI view-model/render support only after data is available as injected state.
5. Update CLI help and docs together.
6. For dashboard/TUI visual changes, capture visual QA evidence and run `npm run visual:check -- <ticket-id>`.

Avoid broad rewrites and avoid importing Agent Hub session-first semantics. If a docs or UX change reveals a command bug, fix it in a separate approved implementation ticket rather than silently widening a docs ticket.

## Validation

Baseline deterministic checks:

```bash
npm test
npm run package:check
git diff --check
```

Optional live tmux smoke:

```bash
npm run test:tmux-smoke
```

Useful CLI/package checks while editing docs:

```bash
npm run build
node dist/cli.js help
node dist/cli.js --version
node dist/cli.js doctor
npm pack --dry-run
npm run package:smoke
```

`npm test` builds and runs Node's built-in test runner over compiled tests. `npm run package:check` runs the test suite again, verifies package contents, and runs deterministic packed-package smoke against `examples/demo-workflow` with fake `tmux`/`pi` binaries. Package contents include `README.md`, `docs/*.md`, the demo workflow project, the CLI wrapper, built source, Pi extension metadata targets, and reference image.

## Visual QA

Visual QA is mandatory for dashboard/TUI/UI visual-change tickets, not for docs-only Markdown changes. UI tickets should store reference/current/result artifacts and `visual-notes.md` under `agent-work/tickets/<ticket-id>/`, then run:

```bash
npm run visual:check -- <ticket-id>
```

See [`DASHBOARD_REFERENCE.md`](DASHBOARD_REFERENCE.md#mandatory-visual-qa-gate) for the required artifact groups.

## Agent Hub reuse summary

Pi Workflow Hub borrowed/adapted infrastructure patterns from the read-only Agent Hub reference repo at `../pi-command-center` (`package.json` name: `pi-agent-hub`). The product model is different: Agent Hub is session-first; wf-pi is ticket/workflow-first.

| Agent Hub source family | wf-pi destination | What was borrowed/adapted | Workflow-specific adaptation |
| --- | --- | --- | --- |
| tmux lifecycle/attach | `src/core/tmux.ts`, `src/app/dashboard.ts`, `src/app/ticket-session.ts` | fakeable executor, create/exists/kill, send via buffer, inside/outside tmux attach, guarded return key | stable `wf-pi` dashboard and `wf-pi-ticket-*` ticket sessions; no generic session groups |
| chrome/theme | `src/core/chrome.ts`, `src/tui/theme.ts` | theme-derived tmux chrome and semantic styling | project/ticket labels, workflow status tones, active-theme heartbeat preference |
| atomic persistence | `src/core/atomic-json.ts`, `src/core/paths.ts`, `src/core/registry.ts` | atomic JSON writes, lock/update pattern, safe path helpers | project-local `agent-work/tickets/<ticket-id>/` operational state |
| Pi launch | `src/core/pi-process.ts`, `src/core/extension-path.ts` | Pi arg construction and built/linked extension path lookup | workflow env, project Skills/MCP snapshots, resume/new restart modes |
| extension lifecycle | `src/extension/index.ts` | lifecycle event hooks, heartbeat writes, duplicate-load guard | workflow ticket/session IDs, `/wf` dashboard command, direct MCP registration in workflow env |
| Skills picker/materialization | `src/skills/*`, `src/tui/two-column-picker.ts` | pool discovery, symlink/copy materialization, two-column picker | project-scoped Skills with restart-to-apply session hints |
| MCP config/registration | `src/mcp/*` | catalog/state validation, direct stdio/HTTP clients, tool names | project-scoped MCP; pooled daemon intentionally not managed |
| TUI primitives | `src/tui/layout.ts`, `src/tui/two-column-picker.ts`, `src/tui/theme.ts` | width-safe helpers, picker pattern, theme token mapping | workflow-specific dashboard instead of Agent Hub `sessions-view.ts` |

Intentionally not borrowed as active wf-pi behavior: generic session groups, generic session rows as the primary UI, repo picker/history, hub-owned worktrees, fork session lifecycle, broad repo discovery, and pooled MCP daemon management.

The detailed reuse/adaptation map is [`AGENT_HUB_FEATURES_TO_BORROW.md`](AGENT_HUB_FEATURES_TO_BORROW.md). It includes both current implemented reuse status and historical/future handoff notes.
