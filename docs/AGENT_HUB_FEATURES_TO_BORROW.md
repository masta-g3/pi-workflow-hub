# Agent Hub Features to Borrow

This document records which `pi-agent-hub` capabilities should be ported, adapted, shared, deferred, or skipped for `wf-pi-extension`.

Source project inspected: `../pi-command-center` (`package.json` name: `pi-agent-hub`).

Relevant Agent Hub docs/code:

- `../pi-command-center/docs/FEATURES.md`
- `../pi-command-center/docs/CONFIG.md`
- `../pi-command-center/docs/STRUCTURE.md`
- `../pi-command-center/src/core/tmux.ts`
- `../pi-command-center/src/app/session-commands.ts`
- `../pi-command-center/src/extension/index.ts`
- `../pi-command-center/src/core/registry.ts`
- `../pi-command-center/src/core/status.ts`
- `../pi-command-center/src/skills/attach.ts`
- `../pi-command-center/src/mcp/config.ts`
- `../pi-command-center/src/tui/*`

## Summary recommendation

`wf-pi-extension` should reuse Agent Hub's **tmux/Pi process substrate**, **heartbeat model**, **restart/attach behavior**, **Skills/MCP project attachment**, and **small TUI primitives**. It should not copy the generic session-dashboard product model wholesale. In this project, epics and tickets from `agent-work/features.yaml` are the source of truth; sessions are secondary operational state attached to tickets.

## Borrowing matrix

| Agent Hub capability | Recommendation | Why |
| --- | --- | --- |
| Stable dashboard tmux session | Port/adapt early | `wf-pi` needs one persistent control-center tmux session, just like `pi-hub`. |
| Managed ticket Pi tmux sessions | Port/adapt early | Core behavior: selected ticket opens/creates a dedicated Pi session. |
| Inside-tmux attach/switch behavior | Port/adapt early | `Enter` should switch to ticket session when already inside tmux and attach when outside. |
| `Ctrl+Q` return binding | Port/adapt early | Essential dashboard loop: work in ticket session, return to workflow dashboard. |
| Session heartbeat extension | Port/adapt early | Needed for live state: running/waiting/idle/error, session file, Pi session id, model/theme later. |
| Status reducer | Port/adapt early | Agent Hub already solves stale heartbeat vs tmux activity vs acknowledged waiting state. |
| Restart selected session | Port/adapt early | Ticket sessions need restart/resume behavior. |
| Fresh/new conversation restart | Port/adapt early | Useful when a ticket session should be reset while keeping the ticket row. |
| Restart all | Defer | Useful eventually, but less important than selected-ticket flow. |
| Direct send/prompt into session | Port/adapt | Useful for sending workflow prompts without opening a ticket session. |
| Delete/forget session | Port/adapt | Needed to clean stale ticket sessions while preserving ticket/history files. |
| Rename session | Adapt lightly | Ticket title should mostly derive from ticket id/description; manual aliases can be optional. |
| Sync title from Pi `/name` | Defer/skip | Ticket identity should come from `features.yaml`, not Pi session names. |
| Groups and group rename | Skip as-is | Epics replace Agent Hub groups. Do not maintain a second grouping model. |
| Manual row reorder | Adapt cautiously | Ticket ordering should come from epic/status/priority/file order, not generic session order. |
| Fork session | Defer | Useful for experiment branches but not necessary for first workflow dashboard. |
| Hub-owned worktrees | Defer | Valuable for isolated implementation tickets, but high complexity and Git-risky for MVP. |
| Multi-repo workspaces | Defer | Some tickets span repos, but workflow model should work for one project first. |
| Project Skills picker | Port/share | User explicitly wants skill attachment; existing project-level state works well. |
| MCP picker and config | Port/share | User explicitly wants MCP attachment; existing catalog/project state is reusable. |
| MCP pooled daemon | Defer | Advanced optimization; direct MCP enablement is enough initially. |
| Subagent rows | Adapt later | Could show child agents in the ticket activity box, but ticket sessions come first. |
| Theme snapshot and dashboard theming | Port/adapt | Keeps dashboard visually Pi-native and consistent with active sessions. |
| tmux chrome/status bars | Port/adapt | Useful for clear `Ctrl+Q return` hints and active ticket context. |
| Two-column picker UI | Share/port | Good fit for Skills/MCP enabled-vs-available selectors. |
| Text input/form primitives | Share/port | Reusable for filters, prompts, and small dialogs. |
| Repo picker/history | Defer | Less relevant to project-local workflow dashboard. |
| Session prelude | Port/adapt | Useful machine-local setup before launching ticket Pi sessions. |
| Install diagnostics/doctor | Defer | Nice for packaged release, not critical for first feature epics. |

## Components to port or share first

### 1. tmux lifecycle and attachment

Agent Hub files:

- `src/core/tmux.ts`
- `src/app/actions.ts`
- `src/app/dashboard.ts`
- `src/core/names.ts`

Needed behaviors:

- Create/attach/switch to one stable dashboard tmux session.
- Create ticket-scoped Pi sessions with stable tmux names.
- If already inside tmux, switch the current client instead of nesting attaches.
- Configure dashboard and ticket-session tmux status bars.
- Install a temporary return binding so `Ctrl+Q` returns from a ticket Pi session to the dashboard.

Workflow adaptation:

- Dashboard tmux name should be workflow-specific, for example `wf-pi` or `wf-pi-<project-slug>`.
- Ticket tmux names should include a stable ticket/session id, not the feature id raw if it can contain unsafe characters.
- Ticket status bar should show ticket id, short title, model, and `Ctrl+Q return`.

### 2. Pi process launch and restart

Agent Hub files:

- `src/core/pi-process.ts`
- `src/app/session-commands.ts`
- `src/core/extension-path.ts`
- `src/core/config.ts`

Needed behaviors:

- Build `pi --extension <wf-extension>` args consistently.
- Resume existing Pi session files when restarting normally.
- Support a fresh/new-conversation restart by clearing Pi session metadata while keeping the ticket session record.
- Optionally run a configured shell prelude before Pi starts.

Workflow adaptation:

- Initial prompt should be ticket-aware, for example: `Prime ticket <id> from agent-work/features.yaml` or the next workflow-step prompt.
- A ticket session record should bind to `ticketId`, `projectCwd`, current `plan_file`, and Pi session metadata.

### 3. Heartbeat and live status

Agent Hub files:

- `src/extension/index.ts`
- `src/core/status.ts`
- `src/core/types.ts`

Needed behaviors:

- Ticket Pi sessions publish heartbeat files.
- Dashboard computes `starting`, `running`, `waiting`, `idle`, `error`, `stopped`.
- Heartbeat includes Pi session file/id and updated timestamp.
- Dashboard can mark waiting sessions acknowledged when opened.

Workflow adaptation:

- Heartbeat should include `ticketId` and eventually active model/provider.
- Activity summary in the right column should use heartbeat/session registry data.
- The status reducer should remain pure and tested.

Open design question:

- Agent Hub does not currently expose the selected model directly in its heartbeat. `wf-pi-extension` needs a model label in the ticket list. We should extend the workflow heartbeat to include provider/model when Pi exposes it through extension context or model-select events.

### 4. Registry and atomic state

Agent Hub files:

- `src/core/registry.ts`
- `src/core/atomic-json.ts`
- `src/core/paths.ts`

Needed behaviors:

- Persist dashboard-managed session rows.
- Use atomic writes and a small registry lock for concurrent updates.
- Keep heartbeat files separate from registry rows.

Workflow adaptation:

- `agent-work/features.yaml` remains the ticket source of truth.
- Registry stores only operational session state tied to ticket ids.
- Prefer project-local workflow state unless cross-project operation forces global state.

Possible project-local paths:

```text
agent-work/tickets/<ticket-id>/session.json
agent-work/tickets/<ticket-id>/heartbeat.json
agent-work/tickets/<ticket-id>/logs/
```

Possible global paths if needed:

```text
~/.pi/agent/wf-pi/projects/<project-hash>/registry.json
~/.pi/agent/wf-pi/projects/<project-hash>/heartbeats/<session-id>.json
```

Recommendation: start project-local for transparency, then add global cache only if tmux/session lifecycle needs it.

### 5. Skills picker

Agent Hub files:

- `src/skills/attach.ts`
- `src/skills/catalog.ts`
- `src/tui/two-column-picker.ts`

Needed behaviors:

- Show enabled and available skills in a two-column picker.
- Attach selected skills into the project so Pi can load them.
- Support editing the skill pool path later.

Workflow adaptation:

- Skills are project-scoped, not ticket-scoped, unless Pi later supports clean ticket-scoped resource overlays.
- The dashboard should clearly say that ticket sessions may need restart after changing skills.

### 6. MCP picker and registration

Agent Hub files:

- `src/mcp/config.ts`
- `src/mcp/register-tools.ts`
- `src/mcp/direct-client.ts`
- `src/mcp/adapter.ts`
- `src/tui/two-column-picker.ts`

Needed behaviors:

- Read MCP catalog.
- Write enabled MCP servers for the selected project.
- Register enabled MCP tools from the Pi extension.

Workflow adaptation:

- MCP state should remain project-scoped initially.
- Ticket sessions should show enabled MCP count in their activity/metadata area.
- Pooled MCP can wait until direct MCP support is working.

### 7. TUI primitives

Agent Hub files:

- `src/tui/text-input.ts`
- `src/tui/form.ts`
- `src/tui/two-column-picker.ts`
- `src/tui/layout.ts`
- `src/tui/theme.ts`

Useful pieces:

- Cursor-aware text input.
- Small forms and dialogs.
- Two-column enabled/available picker.
- Width-safe truncation and ANSI-safe padding.
- Theme token helpers.

Workflow adaptation:

- Do not port `sessions-view.ts` wholesale. Its modes and assumptions are session-first.
- Build a new workflow-specific view with three core regions: epic sidebar, ticket list, right detail column.
- Reuse only primitives that are independent of generic session management.

## Features to adapt, not copy directly

### Epics replace groups

Agent Hub groups are arbitrary labels for sessions. `wf-pi-extension` should not copy this directly because epics already group tickets in `features.yaml`.

Adapted behavior:

- Left sidebar = epic groups.
- No separate group rename/move flow in MVP.
- Moving a ticket to another epic should be a feature-file edit action later, not a session grouping action.

### Ticket ordering replaces session ordering

Agent Hub supports manual session order. Workflow ticket order should derive from:

1. Completed visibility setting.
2. Epic selection.
3. Status and blocker state.
4. Priority.
5. Original YAML file order.

Manual reordering can be deferred because it implies editing `features.yaml` order or priority.

### Rename is less important

Agent Hub titles are manually managed session labels. Workflow session labels should derive from ticket id and description. Manual rename can exist as a session alias, but it should not obscure ticket identity.

### Forking is not an MVP workflow action

Forking an existing Pi conversation may be valuable for exploratory alternatives, but the dashboard first needs reliable ticket sessions and workflow artifacts.

## Features to defer

### Worktrees

Hub-owned worktree sessions are powerful but risky/complex:

- Git cleanliness checks.
- Branch creation and merge/discard flows.
- Worktree cleanup.
- Failure modes with dirty repos.

Recommendation: defer until after basic ticket sessions and workflow actions are stable.

Potential future value:

- One ticket = one isolated branch/worktree.
- Commit workflow can merge or archive worktree state.

### Multi-repo workspaces

Useful for cross-repo tickets, but the project-local `features.yaml` model should be proven first.

Future behavior:

- Ticket metadata references extra repos.
- Ticket session launches in a symlink workspace.
- Skills/MCP remain attached to primary project.

### Pooled MCP

Direct MCP registration is enough initially. Pooled MCP adds daemon lifecycle and socket state that is not necessary for dashboard MVP.

### Repo history and repo picker

Agent Hub supports generic new sessions across repos. `wf-pi-extension` starts from the current project; repo picking is not central.

## Features to skip or avoid

### Generic session groups

Skip because epics are the grouping model.

### Generic session dashboard rows as primary UI

Skip because tickets are primary. Sessions should appear as status/activity attached to tickets.

### Broad repo filesystem scanning

Agent Hub intentionally avoids it and this project should too. The dashboard should read the current project's `agent-work/features.yaml`, not discover arbitrary projects by scanning the filesystem.

### Separate empty group lifecycle

Not relevant. Empty epics should exist only if represented in source data or future config.

## Proposed first implementation sequence

1. Pure workflow view model:
   - parse features
   - group by epic
   - completed filtering
   - ticket sorting
   - selected artifact source
2. Dashboard TUI shell:
   - epic sidebar
   - ticket list
   - right detail boxes
   - keyboard navigation and completed toggle
3. Project-local ticket session registry:
   - ticket id -> tmux session/Pi session metadata
   - atomic writes
4. tmux lifecycle:
   - dashboard session
   - ticket session launch/attach
   - `Ctrl+Q` return
5. Heartbeat/status:
   - extension writes heartbeat
   - dashboard renders activity box and model label
6. Restart/delete/direct-send actions.
7. Skills/MCP pickers.
8. Deferred advanced features: fork, worktrees, multi-repo, pooled MCP.

## Design rule

Borrow Agent Hub infrastructure, not Agent Hub product semantics.

In `wf-pi-extension`:

```text
features.yaml ticket = source of truth
Pi/tmux session     = operational attachment to a ticket
epic                = primary grouping model
workflow artifact   = feature metadata, active plan, or archived history
```
