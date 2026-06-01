# Agent Hub Reuse Map

This document is the checked-in reuse map for adapting infrastructure from the read-only Agent Hub reference repo at `../pi-command-center` (`package.json` name: `pi-agent-hub`) into Pi Workflow Hub (`pi-workflow-hub`).

The goal is to borrow proven infrastructure mechanics without turning Pi Workflow Hub into a generic session hub.

```text
features.yaml ticket = source of truth
Pi/tmux session     = operational attachment to a ticket
epic                = primary grouping model
workflow artifact   = feature metadata, active plan, or archived history
```

## Current reuse status

Pi Workflow Hub has adapted Agent Hub's tmux/Pi process substrate, heartbeat/status model, restart/attach behavior, project Skills/MCP attachment, theme/chrome helpers, and small TUI primitives. Every borrowed behavior is adapted so the workflow ticket remains primary and the Pi/tmux session remains secondary operational state.

No shared package has been extracted. Keep future reuse narrow until duplicated Agent Hub/wf-pi behavior is concrete, stable, and worth maintaining across package boundaries.

| Agent Hub source family | wf-pi destination | Status | What was borrowed/adapted | Workflow-specific adaptation |
| --- | --- | --- | --- | --- |
| `src/core/tmux.ts`, app attach behavior | `src/core/tmux.ts`, `src/app/dashboard.ts`, `src/app/ticket-session.ts` | adapted | fakeable tmux executor, create/exists/kill, send via buffer, inside/outside tmux attach, guarded return binding | stable `wf-pi` dashboard, ticket-scoped `wf-pi-ticket-*` sessions, no generic session groups |
| `src/core/chrome.ts`, `src/tui/theme.ts` | `src/core/chrome.ts`, `src/tui/theme.ts` | adapted | theme-derived status bars and semantic style tokens | ticket/project labels, workflow tones, live heartbeat active-theme preference |
| `src/core/atomic-json.ts`, `src/core/registry.ts`, `src/core/paths.ts` | same wf-pi module names | adapted | atomic JSON writes, lock/update pattern, safe path helpers | project-local `agent-work/tickets/<ticket-id>/` registry/heartbeat state |
| `src/core/pi-process.ts`, `src/core/extension-path.ts` | same wf-pi module names | adapted | Pi launch args and built/linked extension path discovery | workflow env, ticket session resume/new modes, Skills/MCP launch snapshots |
| `src/extension/index.ts` | `src/extension/index.ts` | adapted | lifecycle events, heartbeat writes, duplicate-load guard | workflow ticket/session IDs, `/wf` dashboard command, direct MCP registration in workflow sessions |
| `src/skills/attach.ts`, `src/skills/catalog.ts`, `src/tui/two-column-picker.ts` | `src/skills/*`, `src/tui/two-column-picker.ts` | adapted | project skill discovery/materialization and picker pattern | project-scoped workflow Skills with restart-to-apply hints |
| `src/mcp/config.ts`, `src/mcp/register-tools.ts`, direct MCP helpers | `src/mcp/*` | adapted | catalog/state validation, direct client registration, tool name handling | project-scoped direct MCP only; pooled daemon lifecycle is not managed |
| text/layout/theme TUI primitives | `src/tui/*` | adapted | width-safe helpers, picker pattern, theme token mapping | workflow-specific dashboard; Agent Hub `sessions-view.ts` was not copied |
| generic session groups, repo history, fork/worktree flows, broad repo discovery, pooled MCP daemon | none | rejected/deferred | none as active wf-pi behavior | epics/features replace groups; project-local workflow state stays primary |

## Historical planning/reference sections

The sections below are retained as the original reuse planning map and follow-on reference. Future-tense classifications such as `copy-adapt early`, `adapt later`, and `defer` describe the original handoff state unless the current table above says the behavior is now implemented. Treat the current reuse status table as authoritative for shipped wf-pi behavior.

## Reuse principles

1. **Ticket first, session second.** `agent-work/features.yaml` owns ticket identity, status, epic grouping, dependencies, and plan/history references.
2. **Project-local by default.** Prefer transparent state under `agent-work/tickets/` unless tmux lifecycle or cross-project behavior proves global cache is necessary.
3. **Pure core before TUI.** Keep parsing, sorting, status reduction, artifact selection, registry updates, and command generation testable without live tmux or Pi.
4. **Centralize shelling.** All future tmux command strings belong in one core module; UI/controller code should call typed helpers.
5. **Borrow behavior, not product semantics.** Agent Hub groups, generic session rows, repo history, fork/worktree flows, and title sync are not workflow primitives.
6. **Keep extension loading idempotent.** Pi may load an installed package extension and an explicit `--extension` path in the same process.
7. **Let invalid state surface.** Malformed YAML, corrupt registry files, missing MCP servers, and unmanaged skill paths should produce clear errors rather than silent fallbacks.

## Agent Hub module inventory (historical planning reference)

| Area | Agent Hub source | Classification | Workflow reason |
| --- | --- | --- | --- |
| Names/env | `src/core/names.ts` | copy-adapt early | Central constants prevent accidental `pi-agent-hub` names leaking into `wf-pi` tmux sessions, state dirs, and extension env keys. |
| tmux executor and lifecycle | `src/core/tmux.ts` | copy-adapt early | Provides tested command execution, session create/exists/kill, capture, paste/send, inside-tmux switch, and guarded return binding. |
| tmux chrome | `src/core/chrome.ts` | copy-adapt early | Theme-derived status bars are useful for dashboard/ticket context and `Ctrl+Q return` hints. |
| CLI dashboard command | `src/core/cli-command.ts`, `src/app/dashboard.ts` | copy-adapt early | Avoids recursive/stale global CLI calls when launching the stable dashboard tmux session. |
| Pi args/extension path | `src/core/pi-process.ts`, `src/core/extension-path.ts` | copy-adapt early | Needed to launch ticket-scoped Pi sessions with the workflow extension and optional saved session file. |
| Config/prelude | `src/core/config.ts` | adapt later | Session prelude is useful, but keep config minimal until ticket sessions exist. |
| Atomic JSON | `src/core/atomic-json.ts` | copy-adapt early | Small, proven helper for registry/config/heartbeat writes. |
| Paths | `src/core/paths.ts` | copy-adapt early | Adapt to project-local workflow paths and only add global paths if justified by lifecycle. |
| Registry | `src/core/registry.ts` | copy-adapt early | Lock/update/upsert patterns map well to ticket session operational records. |
| Status reducer | `src/core/status.ts`, `src/core/types.ts` | copy-adapt early | Fresh/stale heartbeat + tmux existence + acknowledged waiting semantics are reusable as pure logic. |
| App actions | `src/app/actions.ts` | copy-adapt early | Inside/outside tmux attach planning maps directly to opening ticket sessions. |
| Session commands | `src/app/session-commands.ts` | copy-adapt early, trimmed | Start/restart/fresh restart patterns are needed; fork, worktree, multi-repo, group order are not MVP. |
| Delete cleanup | `src/app/delete-session.ts` | adapt later | Useful once registry and tmux session rows exist; must preserve feature/plan/history artifacts. |
| Controller/refresh loop | `src/app/controller.ts`, `src/app/refresh-loop.ts` | reference only | Status refresh patterns are useful, but session-first selection/grouping should not be copied wholesale. |
| TUI app loop | `src/app/run-tui.ts` | reference only | Good lifecycle reference; workflow dashboard needs its own controller/view model. |
| Extension heartbeat | `src/extension/index.ts` | copy-adapt early | Event bridge, heartbeat timers, active theme snapshot, and idempotency are directly relevant. |
| Skills attach/catalog | `src/skills/attach.ts`, `src/skills/catalog.ts` | adapt later | Project-scoped skill state and pool discovery are reusable after ticket session basics. |
| MCP config/register | `src/mcp/config.ts`, `src/mcp/register-tools.ts`, `src/mcp/adapter.ts`, `src/mcp/tool-names.ts` | adapt later | Direct project-scoped MCP enablement is reusable; pooled daemon waits. |
| MCP pool | `src/mcp/pool-*` | defer | Socket daemon lifecycle is unnecessary for dashboard MVP. |
| Text/form primitives | `src/tui/text-input.ts`, `src/tui/form.ts` | copy-adapt when UI starts | Cursor-aware input and forms are independent of generic session semantics. |
| Two-column picker | `src/tui/two-column-picker.ts` | copy-adapt when Skills/MCP starts | Fits enabled/available Skills and MCP pickers. |
| Theme helpers | `src/tui/theme.ts` | copy-adapt early or with UI | Theme tokens can drive TUI styling and tmux chrome. |
| Generic session view | `src/tui/sessions-view.ts`, `src/tui/render-model.ts` | reject as-is | It encodes session-first grouping, rename, reorder, fork, repo, and worktree flows. |
| Reference tests | `test/*.test.ts` | copy-adapt target behavior | Use fake tmux/Pi/filesystem tests as compatibility templates without importing product semantics. |

## Workflow module placement (historical planning reference)

This placement map guided the implementation. Current module names mostly match it, but `docs/STRUCTURE.md` is authoritative for shipped architecture.

```text
src/
  core/
    features.ts          # existing feature reader; expanded by infra-002
    workflow-model.ts    # ticket/epic/view-model derivation, if split from features.ts
    names.ts             # wf-specific CLI, tmux, env, state constants
    paths.ts             # project-local agent-work/tickets paths and optional global cache paths
    atomic-json.ts       # JSON read/write helpers
    registry.ts          # ticket session operational registry
    status.ts            # heartbeat/tmux status reducer
    tmux.ts              # all tmux command execution and return bindings
    pi-process.ts        # pi args/command builder
    extension-path.ts    # built/linked extension path lookup
    chrome.ts            # tmux chrome from theme tokens
  app/
    dashboard.ts         # stable dashboard open/attach/switch
    session-commands.ts  # create/start/restart/delete ticket sessions
    controller.ts        # workflow snapshot refresh and selection state
    refresh-loop.ts      # periodic status/artifact refresh
  extension/
    index.ts             # /wf command, heartbeat bridge, MCP registration when enabled
  skills/
    attach.ts
    catalog.ts
  mcp/
    config.ts
    register-tools.ts
    direct-client.ts
    adapter.ts
    tool-names.ts
  tui/
    text-input.ts
    form.ts
    two-column-picker.ts
    theme.ts
    layout.ts            # shared layout helpers only
    workflow-view.ts     # workflow-specific view, not Agent Hub sessions-view
```

Do not create these files during the audit ticket. This placement map is the handoff for follow-on implementation tickets.

## Area reuse maps

### tmux lifecycle and dashboard launcher

Agent Hub sources:

- `src/core/tmux.ts`
- `src/core/chrome.ts`
- `src/core/cli-command.ts`
- `src/core/names.ts`
- `src/app/dashboard.ts`
- `src/app/actions.ts`
- `test/tmux.test.ts`
- `test/dashboard.test.ts`
- `test/actions.test.ts`

Behavior to copy/adapt:

- `TmuxExec` interface plus fake-executor tests.
- `sessionExists`, `newSession`, `killSession`, `capturePane`, and `sendTextToSession` helpers.
- Inside-tmux switch via `switch-client`; outside-tmux attach via `tmux attach-session`.
- Temporary guarded root binding for `Ctrl+Q` return.
- Return binding state stored separately from registry state.
- Dashboard tmux creation that runs the current CLI file instead of a potentially stale binary on `PATH`.
- Theme-derived dashboard and managed-session status bars.

Workflow adaptations:

- Rename constants from Agent Hub to workflow-specific values. Candidate names:
  - CLI: `wf-pi`
  - dashboard tmux session: `wf-pi` or project-scoped `wf-pi-<project-slug>`; final choice belongs to `infra-004`.
  - ticket tmux prefix: `wf-pi-ticket-` plus stable registry/session ID prefix.
- Ticket tmux session names should not be raw feature IDs only; feature IDs can be visible labels, while stable generated IDs prevent rename/collision problems.
- Return binding should recreate/switch to the workflow dashboard and preserve relevant environment such as Pi agent dir and any future workflow state dir.
- Ticket status bar should show ticket ID, concise title, project, model if known, and `ctrl+q return`.
- Do not include Agent Hub's `Alt+R rename` binding until a workflow rename/alias feature is approved.

Risks and mitigations:

| Risk | Mitigation |
| --- | --- |
| tmux key binding collision | Preserve/restore previous binding and refuse to replace a live foreign owner, as Agent Hub does. |
| Nested tmux attach | Use `switch-client` inside tmux and `attach-session` only outside tmux. |
| Stale return binding state | Store active binding owner PID and add inspect/restore tests. |
| Shell quoting and tmux `#` format expansion | Keep quote helpers and tmux-format escaping covered by tests. |
| Dashboard command recursing into stale global CLI | Generate command from current CLI path as Agent Hub does. |

Test targets:

- `test/tmux.test.ts`: command args for status bars, return binding scripts, send/paste, capture, restore.
- `test/dashboard.test.ts`: create-if-missing, attach outside tmux, switch inside tmux, env preservation.
- `test/actions.test.ts`: attach plan for inside/outside tmux.

### Pi process launch, restart, and session prelude

Agent Hub sources:

- `src/core/pi-process.ts`
- `src/core/extension-path.ts`
- `src/core/config.ts`
- `src/app/session-commands.ts`
- `test/pi-process.test.ts`
- `test/session-commands.test.ts`
- `test/config.test.ts`

Behavior to copy/adapt:

- `buildPiArgs({ extensionPath, sessionFile, initialPrompt })` and conflict checks.
- Built/linked extension path discovery.
- Optional shell prelude wrapper that stops before launching Pi if setup fails.
- Start existing tmux session idempotently: configure chrome if tmux already exists, otherwise create it.
- Restart selected session by stopping tmux then relaunching with saved Pi session metadata.
- Fresh restart by clearing Pi session metadata and heartbeat while keeping the registry row.

Workflow adaptations:

- Initial prompt should be generated from ticket/workflow state, for example:
  - `Run ONLY the prime workflow step for tracked ticket <id>.`
  - `Run ONLY the execute workflow step for tracked ticket <id> using plan <path>.`
- Ticket session records should bind `ticketId`, `projectCwd`, `planFile` when known, tmux session, Pi session file/id, and timestamps.
- Session prelude is optional machine-local setup. Keep it in config only when a future ticket introduces workflow session launch.
- Do not port fork, hub-owned worktree, or multi-repo workspace logic during the first ticket-session implementation.

Risks and mitigations:

| Risk | Mitigation |
| --- | --- |
| Extension path differs in built vs linked usage | Keep candidate path lookup and add tests for likely dist layouts. |
| Prelude hides setup failures | Preserve Agent Hub behavior: prelude exit status blocks Pi launch. |
| Fresh restart accidentally deletes feature artifacts | Only clear operational session metadata and heartbeat files. |
| Prompt generation drifts from workflow skill rules | Centralize workflow prompt templates and test ticket IDs/plan paths. |

Test targets:

- `test/pi-process.test.ts`: args, session file, initial prompt, conflict errors.
- `test/session-commands.test.ts`: prelude wrapping, restart metadata mutation, fresh restart cleanup.
- `test/extension-path.test.ts`: linked and built path candidates if needed.

### Registry, paths, locks, and atomic persistence

Agent Hub sources:

- `src/core/atomic-json.ts`
- `src/core/paths.ts`
- `src/core/registry.ts`
- `src/app/delete-session.ts`
- `test/registry.test.ts`
- `test/delete-session.test.ts`

Behavior to copy/adapt:

- `readJson`, `readJsonOr`, and `writeJsonAtomic` with parent directory creation and temp-file rename.
- Small lock directory around registry update operations.
- Versioned registry shape with loud failure for unsupported formats.
- Upsert/remove helpers for operational session rows.
- Cleanup sequence: stop tmux, remove registry row, remove heartbeat; keep long-lived user artifacts.

Workflow adaptations:

- `agent-work/features.yaml` remains the source of truth. Registry rows must not duplicate canonical ticket status, description, priority, epic, dependencies, or plan/history metadata except as denormalized display cache if explicitly justified later.
- Preferred project-local layout for `infra-003` to evaluate:

```text
agent-work/tickets/<ticket-id>/session.json
agent-work/tickets/<ticket-id>/heartbeat.json
agent-work/tickets/<ticket-id>/logs/
```

- A global cache is allowed only if tmux/session lifecycle needs cross-project lookup:

```text
~/.pi/agent/wf-pi/projects/<project-hash>/registry.json
~/.pi/agent/wf-pi/projects/<project-hash>/heartbeats/<session-id>.json
```

- Registry rows should contain operational fields such as:

```ts
interface WorkflowSessionRecord {
  id: string;
  ticketId: string;
  projectCwd: string;
  tmuxSession: string;
  status: "starting" | "running" | "waiting" | "idle" | "error" | "stopped";
  planFile?: string;
  piSessionFile?: string;
  piSessionId?: string;
  acknowledgedAt?: number;
  model?: string;
  createdAt: number;
  updatedAt: number;
  error?: string;
}
```

Risks and mitigations:

| Risk | Mitigation |
| --- | --- |
| Concurrent dashboard/session updates | Keep Agent Hub lock/update pattern; add timeout tests. |
| Corrupt JSON | Fail loudly with path context; do not silently replace user state. |
| Hidden global state diverges from feature file | Prefer project-local state and keep global cache minimal if introduced. |
| Delete removes durable workflow artifacts | Delete only operational session/heartbeat/log state, never feature/plan/history files. |

Test targets:

- `test/atomic-json.test.ts` or `test/registry.test.ts`: atomic write round trip and concurrent-like validity.
- `test/paths.test.ts`: project-local path derivation and ticket ID safety.
- `test/registry.test.ts`: empty/missing registry, unsupported version, lock timeout, upsert/remove.
- `test/delete-session.test.ts`: tmux stop and operational cleanup while preserving artifacts.

### Heartbeat, status reducer, and extension lifecycle

Agent Hub sources:

- `src/core/status.ts`
- `src/core/types.ts`
- `src/extension/index.ts`
- `test/status.test.ts`
- `test/extension.test.ts`

Behavior to copy/adapt:

- Status vocabulary: `starting`, `running`, `waiting`, `idle`, `error`, `stopped`.
- Pure status reducer from session record + tmux state + heartbeat + current time.
- Stale heartbeat fallback to tmux activity.
- Waiting acknowledgement semantics: opening a waiting session can mark it read/idle.
- Extension event hooks: `session_start`, `agent_start`, `agent_end`, `session_shutdown`.
- Heartbeat file writes with Pi session file/id, cwd, state, timestamps, and active theme snapshot where available.
- Duplicate extension registration guard with cleanup on `session_shutdown`.

Workflow adaptations:

- Heartbeat shape should include workflow identity:

```ts
interface WorkflowHeartbeat {
  workflowSessionId: string;
  ticketId: string;
  projectCwd: string;
  piSessionFile?: string;
  piSessionId?: string;
  state: "starting" | "running" | "waiting" | "error" | "shutdown";
  stateSince: number;
  updatedAt: number;
  message?: string;
  model?: string;
  provider?: string;
  activeTheme?: ActiveThemeSnapshot;
}
```

- Model/provider fields are conditional. If Pi does not expose them, keep the dashboard model label empty or muted rather than inventing a default.
- The `/wf` command should remain in `src/extension/index.ts` and later open/refresh the workflow dashboard without duplicate registration side effects.
- MCP tool registration can share the extension lifecycle later, but heartbeat should not depend on MCP.

Risks and mitigations:

| Risk | Mitigation |
| --- | --- |
| Pi does not expose model/provider | Document field as optional and render empty model labels. |
| Duplicate registration | Use `Symbol.for("pi-workflow-hub.loaded")`-style process guard and delete it on shutdown. |
| Heartbeat timer leak | Clear interval and startup timers on shutdown tests. |
| Stale heartbeat vs live tmux ambiguity | Keep status reducer pure and covered with edge cases. |

Test targets:

- `test/status.test.ts`: running/waiting/idle/error/stopped, missing tmux, missing heartbeat, stale heartbeat, acknowledgement.
- `test/extension.test.ts`: idempotent registration, shutdown allows re-registration, heartbeat JSON shape, timer cleanup, active theme capture.

### Skills attachment

Agent Hub sources:

- `src/skills/attach.ts`
- `src/skills/catalog.ts`
- `src/tui/two-column-picker.ts`
- `test/skills.test.ts`
- `test/two-column-picker.test.ts`

Behavior to copy/adapt:

- Project skill state under `<project>/.pi/sessions/skills.json`.
- Available skill pool discovery from configured directories.
- Symlink-preferred materialization into `<project>/.pi/skills/<name>` with copy fallback.
- Bulk apply of picker selections in a single write.
- Guarded detach that refuses unmanaged symlink paths.

Workflow adaptations:

- Skills are project-scoped, not ticket-scoped, until Pi supports a clean ticket overlay model.
- Dashboard should show skill count in ticket/session metadata once state is loaded.
- Changing Skills should warn that existing ticket sessions may need restart to load tools.
- Skill pool config can use Agent Hub's pattern, but naming/config path should be workflow-specific if global config is introduced.

Risks and mitigations:

| Risk | Mitigation |
| --- | --- |
| Overwriting user-managed `.pi/skills` paths | Keep `assertManagedMaterialization` guard and explicit errors. |
| Parallel read-modify-write loops | Use a single bulk apply operation. |
| Ticket-scoped expectations | Label state as project-scoped in UI/docs. |

Test targets:

- `test/skills.test.ts`: load missing state, attach, detach, bulk set, unmanaged symlink refusal, missing pool dir behavior.
- `test/two-column-picker.test.ts`: enabled/available movement, filter, toggle, apply state.

### MCP configuration and tool registration

Agent Hub sources:

- `src/mcp/config.ts`
- `src/mcp/register-tools.ts`
- `src/mcp/direct-client.ts`
- `src/mcp/adapter.ts`
- `src/mcp/tool-names.ts`
- `src/mcp/pool-client.ts` / `pool-daemon.ts` as deferred references only
- `test/mcp-config.test.ts`
- `test/mcp-register-tools.test.ts`
- `test/mcp-direct-client.test.ts`
- `test/mcp-pool.test.ts` as deferred reference only

Behavior to copy/adapt:

- Versioned MCP catalog validation.
- Project MCP state under `<project>/.pi/sessions/mcp.json`.
- Bulk set of enabled server IDs.
- Direct client registration of enabled tools into Pi extension.
- Tool name normalization and collision handling.
- Text conversion for MCP results.

Workflow adaptations:

- MCP is project-scoped initially, matching Skills.
- Direct MCP registration is the MVP. Pooled MCP waits until direct enablement works and there is a measured startup/lifecycle problem.
- Dashboard should show enabled MCP count for the selected project/ticket session.
- If an enabled server is missing from the catalog, fail clearly instead of silently skipping it.

Risks and mitigations:

| Risk | Mitigation |
| --- | --- |
| Missing enabled server config | Preserve explicit error. |
| Tool name collisions | Keep tool-name normalization/collision tests. |
| Pooled daemon lifecycle too early | Defer pooled MCP and do not start daemons from dashboard MVP. |
| Secrets in catalog/env | Treat catalog as user-managed config; do not log full env values in UI. |

Test targets:

- `test/mcp-config.test.ts`: catalog validation, project state writes, missing/corrupt config behavior.
- `test/mcp-register-tools.test.ts`: enabled server registration, missing enabled server error, close cleanup, tool name collisions.
- `test/mcp-direct-client.test.ts`: direct client behavior when introduced.

### TUI primitives, theme, and render boundaries

Agent Hub sources:

- `src/tui/text-input.ts`
- `src/tui/form.ts`
- `src/tui/two-column-picker.ts`
- `src/tui/layout.ts`
- `src/tui/theme.ts`
- `src/core/chrome.ts`
- `src/tui/sessions-view.ts` as a negative reference
- `test/text-input.test.ts`
- `test/form.test.ts`
- `test/two-column-picker.test.ts`
- `test/theme.test.ts`
- `test/sessions-view.test.ts` as a negative reference for flows to avoid

Behavior to copy/adapt:

- Unicode-aware single-line text input.
- Cursor-aware forms and validation helpers.
- Two-column enabled/available picker.
- Theme token model and ANSI styling helpers.
- Width-safe truncation/padding patterns.
- Theme-derived tmux chrome.

Workflow adaptations:

- Build a workflow-specific view instead of copying `sessions-view.ts`:

```text
┌──────────────┬──────────────────────────────┬──────────────────────────────────────┐
│ Epic sidebar │ Ticket list / epic tickets   │ Selected ticket detail column        │
└──────────────┴──────────────────────────────┴──────────────────────────────────────┘
```

- Completed filtering, dependency blocking, ticket sorting, workflow stage, artifact source, and model labels belong in workflow view-model code.
- Model labels come from heartbeat/session state, not static agent labels.
- Avoid redundant generic `Agent` headings from the reference screenshot.
- Keep render functions pure and snapshot-testable.

Risks and mitigations:

| Risk | Mitigation |
| --- | --- |
| Session-first flows leak into workflow UI | Do not port `sessions-view.ts`; implement a new workflow view. |
| ANSI width bugs | Use Pi TUI width helpers or copy Agent Hub strip/truncate helpers with tests. |
| Navigation jumps on refresh | Preserve selected epic/ticket by ID in controller tests. |
| Completed work overwhelms dashboard | Keep completed visibility toggle in view model. |

Test targets:

- `test/text-input.test.ts`: cursor movement/editing.
- `test/form.test.ts`: focused fields and validation.
- `test/two-column-picker.test.ts`: picker behavior.
- `test/theme.test.ts`: theme resolution and token styling.
- Future `test/workflow-view.test.ts`: workflow render snapshots and width safety.
- Future `test/workflow-model.test.ts`: epic grouping, completed filtering, blocked state, sorting, artifact source.

## Adapt, defer, and reject matrix (historical planning reference)

| Agent Hub concept | Decision | Revisit condition |
| --- | --- | --- |
| Stable dashboard tmux session | copy-adapt early | Required for `wf-pi` dashboard. |
| Ticket-scoped Pi tmux session | copy-adapt early | Required for opening selected tickets. |
| Inside-tmux switch/return | copy-adapt early | Required for dashboard ↔ ticket loop. |
| Direct send/prompt | adapt after sessions | Useful once ticket sessions can receive workflow prompts. |
| Restart selected/fresh | copy-adapt after registry | Needed for session recovery and fresh workflow starts. |
| Restart all | defer | Revisit after selected-ticket restart is reliable. |
| Delete/forget session | adapt after registry | Must preserve feature/plan/history artifacts. |
| Rename session | adapt later | Revisit only as optional alias; ticket identity must stay from `features.yaml`. |
| Sync title from Pi `/name` | skip | Revisit only if Pi names become supplemental metadata, never identity. |
| Groups/group rename | skip | Epics replace groups. |
| Manual row reorder | defer/adapt cautiously | Revisit only through feature priority/order editing, not session order. |
| Generic session rows as primary UI | reject | Workflow tickets are primary rows. |
| Fork session | defer | Revisit for experiment branches after core workflow sessions are stable. |
| Hub-owned worktrees | defer | Revisit after Git/worktree safety requirements are explicit. |
| Multi-repo workspaces | defer | Revisit when ticket metadata supports extra repos. |
| Repo picker/history | defer | Revisit only if dashboard supports multi-project workflows. |
| Broad repo filesystem scanning | reject | Project-local dashboard should read current checkout only. |
| Subagent rows | adapt later | Could appear in selected ticket activity, not as top-level session rows. |
| Project Skills | adapt later | Project-scoped tool setup is useful after session basics. |
| Project MCP direct | adapt later | Project-scoped tools are useful after extension/heartbeat basics. |
| MCP pooled daemon | defer | Revisit only for measured direct-client performance/lifecycle issues. |
| Install doctor/diagnostics | defer | Revisit near packaging/release. |
| Generic `sessions-view.ts` | reject as-is | Only mine independent input/render helpers. |

## Migration risks and mitigations

| Area | Risk | Mitigation |
| --- | --- | --- |
| Product model | Copying Agent Hub turns `wf-pi` into another generic session launcher. | Keep `features.yaml` ticket and epic terminology in every type, view, and action. |
| State location | Global session state hides workflow artifacts from the repo. | Start with project-local `agent-work/tickets/`; add global cache only for explicit lifecycle needs. |
| tmux | Return key bindings can clobber user/global tmux config. | Preserve/restore prior binding and scope active state by owner PID. |
| tmux | Raw ticket IDs may be unsafe or collide. | Generate stable session IDs and treat ticket ID as display metadata. |
| Extension | Pi may load extension twice. | Use idempotent process guard and clear it on shutdown. |
| Heartbeat | Model/provider may not be available. | Keep fields optional and render no model label when unknown. |
| Registry | Concurrent writes can corrupt JSON or drop updates. | Use atomic write + lock + update callback pattern. |
| Cleanup | Deleting operational sessions could delete plans/history. | Restrict cleanup helpers to tmux, registry, heartbeat, and logs. |
| Skills | Skill symlink detach could remove unmanaged content. | Preserve managed-materialization checks. |
| MCP | Missing catalog entries can silently disable tools. | Throw clear errors for enabled-but-missing servers. |
| UI | ANSI formatting can break widths. | Keep width-safe helpers and snapshot tests. |
| Tests | Live tmux/Pi dependencies make CI flaky. | Test command generation with fake executors; reserve live smoke tests for manual/package checks. |

## Follow-on ticket handoff (historical planning reference)

| Ticket | Reuse-map handoff | Suggested tests |
| --- | --- | --- |
| `infra-002` | Implement robust feature reader, workflow domain types, epic grouping, dependency/blocker derivation, completed filtering, artifact-source selection. Agent Hub is mostly a negative reference here: do not use session groups/order as ticket model. | `test/features.test.ts`, `test/workflow-model.test.ts`, malformed YAML fixtures, multi-epic/blocked/completed fixtures. |
| `infra-003` | Add `atomic-json.ts`, `paths.ts`, and `registry.ts` adapted from Agent Hub for project-local ticket session state and heartbeat paths. Decide exact `agent-work/tickets/` layout. | `test/atomic-json.test.ts`, `test/paths.test.ts`, `test/registry.test.ts`. |
| `infra-004` | Add `names.ts`, `tmux.ts`, `chrome.ts`, `cli-command.ts`, and dashboard launcher behavior adapted from Agent Hub. Keep all tmux shelling centralized. | `test/tmux.test.ts`, `test/dashboard.test.ts`, `test/actions.test.ts`, no-live-tmux fake executor tests. |
| `infra-005` | Adapt extension heartbeat bridge, idempotent registration, `/wf` integration, and optional active theme/model fields. | `test/status.test.ts`, `test/extension.test.ts`, heartbeat fixture tests. |
| `infra-006` | Add compatibility tests that prove borrowed behaviors use wf-specific names, paths, state, and workflow semantics without importing generic hub product behavior. | Regression tests for names/env, return bindings, status freshness, extension idempotency, registry cleanup, and skipped generic semantics. |
| Dashboard epics | Reuse only TUI primitives, theme helpers, and chrome patterns. Build new workflow view model and view. | `test/workflow-view.test.ts`, `test/text-input.test.ts`, `test/form.test.ts`, `test/two-column-picker.test.ts`, snapshot-style render tests. |
| Skills/MCP epics | Adapt project-scoped Skills/MCP state, picker UI, and direct MCP registration after core session/extension work is stable. | `test/skills.test.ts`, `test/mcp-config.test.ts`, `test/mcp-register-tools.test.ts`, `test/two-column-picker.test.ts`. |

## Exact source-to-destination API map

| Behavior/API shape | Agent Hub source | wf destination | Notes |
| --- | --- | --- | --- |
| `TmuxExec` fakeable executor | `src/core/tmux.ts` | `src/core/tmux.ts` | Keep all tmux shelling injectable. |
| `newSession`, `sessionExists`, `killSession` | `src/core/tmux.ts` | `src/core/tmux.ts` | Adapt env and command inputs to workflow names. |
| `switchClientWithReturn` | `src/core/tmux.ts` | `src/core/tmux.ts` | Keep guarded return binding; remove rename action until approved. |
| `sendTextToSession` | `src/core/tmux.ts` | `src/core/tmux.ts` | Useful for sending workflow prompts to live ticket sessions. |
| `tmuxChromeFromTheme` | `src/core/chrome.ts` | `src/core/chrome.ts` | Display ticket/project context. |
| `buildPiArgs` | `src/core/pi-process.ts` | `src/core/pi-process.ts` | Include initial workflow prompt support. |
| `extensionPath` | `src/core/extension-path.ts` | `src/core/extension-path.ts` | Needed for linked and installed package runs. |
| `readJsonOr`, `writeJsonAtomic` | `src/core/atomic-json.ts` | `src/core/atomic-json.ts` | Small direct copy with tests. |
| `withRegistryLock`, `updateRegistry` | `src/core/registry.ts` | `src/core/registry.ts` | Adapt registry shape to ticket sessions. |
| `computeStatus`, `applyComputedStatus` | `src/core/status.ts` | `src/core/status.ts` | Adapt types and heartbeat fields. |
| Extension event handlers | `src/extension/index.ts` | `src/extension/index.ts` | Combine heartbeat, `/wf`, later MCP registration. |
| `setProjectSkills`, `listSkillPool` | `src/skills/*` | `src/skills/*` | Keep project-scoped. |
| `loadMcpCatalog`, `setProjectMcpServers`, `registerMcpTools` | `src/mcp/*` | `src/mcp/*` | Direct MCP only at first. |
| Text input/form/picker functions | `src/tui/*` | `src/tui/*` | Reuse as pure UI primitives. |

## Non-goals for initial infrastructure

- No code sharing package between Agent Hub and Pi Workflow Hub.
- No live tmux requirement in unit tests.
- No broad repo discovery.
- No generic session group lifecycle.
- No hub-owned worktree lifecycle.
- No multi-repo workspace manager.
- No pooled MCP daemon.
- No copying `sessions-view.ts` as the workflow dashboard.

This map should be revisited after `infra-006` only if repeated copy/adapt work produces concrete, stable duplication that justifies extraction.
