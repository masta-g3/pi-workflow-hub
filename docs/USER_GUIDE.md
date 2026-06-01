# Pi Workflow Hub User Guide

Pi Workflow Hub (`pi-workflow-hub`) is a Pi package and CLI for operating `agent-work/features.yaml` workflow tickets from a terminal dashboard and ticket-scoped Pi/tmux sessions.

## Prerequisites

- Node.js `>=22.19.0`
- npm
- Pi (`pi`) for package/extension usage
- tmux for `wf-pi`, `wf-pi dashboard`, `open-ticket`, `restart-ticket`, `dispatch`, and `send`

The direct renderer and diagnostic commands can run without tmux:

```bash
wf-pi tui
wf-pi help
wf-pi --version
wf-pi doctor
```

## Prepare a workflow project

Run wf-pi from a project checkout with `agent-work/features.yaml`. The feature file is a root-level YAML sequence. Minimal example:

```yaml
- id: docs-001
  status: pending
  description: Document the workflow
  priority: 1
  depends_on: []
  created_at: 2026-05-31
  completed_at: null
  epic: docs
```

Common optional fields include `plan_file`, `references`, `steps`, and `it_works_when`. See [`STRUCTURE.md`](STRUCTURE.md#feature-ticket) for the full schema and workflow stage rules.

## Install and smoke test from source

From the `pi-workflow-hub` checkout:

```bash
npm install
npm test
npm run build
node dist/cli.js help
node dist/cli.js --version
node dist/cli.js doctor
pi -e ./dist/src/extension/index.js
```

During source development, run commands through `node dist/cli.js ...` or link/use the package binary after building.

## Smoke a packed package

Use a temp project so the smoke test does not depend on global state. The maintained demo workflow project lives at `examples/demo-workflow` and includes completed, active, ready, and blocked tickets:

```bash
tmp=$(mktemp -d)
npm pack --pack-destination "$tmp"
cp -R examples/demo-workflow "$tmp/project"
cd "$tmp/project"
npm install "$tmp"/pi-workflow-hub-*.tgz
./node_modules/.bin/wf-pi help
./node_modules/.bin/wf-pi --version
./node_modules/.bin/wf-pi open-plan demo-002
./node_modules/.bin/wf-pi doctor
```

From the repository root, run either deterministic check with fake `tmux`/`pi` commands for `doctor`. `package:check` includes `package:smoke`.

```bash
npm run package:smoke
# or
npm run package:check
```

`wf-pi tui` is interactive, so automated package smoke uses parser/render tests plus non-interactive CLI commands such as `doctor` and `open-plan`.

From the same temp project, smoke Pi local package install with isolated Pi agent config:

```bash
PI_CODING_AGENT_DIR="$tmp/pi-home" pi install "$tmp"/pi-workflow-hub-*.tgz --local
PI_CODING_AGENT_DIR="$tmp/pi-home" pi list
PI_CODING_AGENT_DIR="$tmp/pi-home" pi uninstall "$tmp"/pi-workflow-hub-*.tgz --local
```

`pi install --local` writes project-local Pi settings under the temp project's `.pi/` directory. `PI_CODING_AGENT_DIR="$tmp/pi-home"` keeps Pi agent config outside your real home directory, and `pi uninstall` is the cleanup alias for `pi remove`. Pi records the package source path in `.pi/settings.json`, so use a stable checkout or tarball path for a real project-local install.

## Open the dashboard

From a workflow project checkout:

```bash
wf-pi
wf-pi dashboard
```

Both commands open, switch to, or attach the stable `wf-pi` dashboard tmux session. From inside Pi, `/wf` opens or refreshes the same dashboard session through the extension.

Run the dashboard directly in the current terminal:

```bash
wf-pi tui
```

`wf-pi tui` is useful when tmux is unavailable or when you want to inspect the renderer without creating/switching tmux sessions.

## Dashboard keys

Implemented normal-mode keys:

| Key | Action |
| --- | --- |
| `?` | Toggle help/legend overlay; close with `?` or Esc. |
| `↑/↓`, `j/k` | Move selected ticket within the current visible epic. |
| `←/→` | Move selected epic. |
| `c` | Toggle completed visibility and refresh dashboard data so completed-only epics can appear. |
| `/` | Open the compact ticket filter footer for search, status/stage, and model filters. |
| `x` | Clear active ticket filters. |
| `Enter` | Open, switch to, or attach the selected ticket's Pi/tmux session. |
| `r` | Open restart choices for the selected ticket: resume saved Pi history or start a new conversation. |
| `R` | Confirm bulk restart of visible affected stale/apply-needed main sessions; skips running/starting sessions and subagent rows. |
| `f` | Forget the selected ticket session after explicit confirmation: stop live tmux when present and clear only operational session/heartbeat state. |
| `n` | Open a footer form to create a new pending workflow ticket. |
| `o` | Open the selected ticket's artifact in `$VISUAL` or `$EDITOR`, preferring an active plan and otherwise an archive/history artifact. |
| `p` | Open a one-line prompt for the selected ticket's existing sendable live session. |
| `w` | Open workflow dispatch for the selected ticket's existing sendable live session. |
| `s` | Open the project Skills picker. |
| `m` | Open the project MCP server picker. |
| `q`, `Ctrl-C` | Exit and restore raw terminal mode. |

Create-ticket mode:

| Key | Action |
| --- | --- |
| printable text / Backspace | Edit the active field (`epic`, `desc`, or `priority`). |
| Tab, `↑/↓` | Cycle active field. |
| Enter | Create the ticket. |
| Esc | Cancel. |

Create fields: `epic` is the ticket id prefix and is prefilled from the selected epic unless the selection is `Ungrouped`; `desc` is required; `priority` is shown as the current epic's max priority + 1 but is only written when edited, otherwise wf-pi recomputes the default under the file lock. The new row is intentionally minimal and is appended as `pending`, with `depends_on: []`, `created_at`, and `epic` set; add dependencies, references, steps, `it_works_when`, or other metadata later in the ticket session or planning flow.

Filter mode:

| Key | Action |
| --- | --- |
| printable text / Backspace | Edit the active filter field. |
| Tab, `↑/↓` | Cycle `search`, `status`, and `model` fields. |
| Enter | Apply the filters. |
| `x` | Clear filters. |
| Esc | Cancel draft changes. |

The filter preserves the dashboard's stable ticket order; it narrows the existing list rather than adding sort modes. When possible, the selected ticket stays selected by id across filtering, refreshes, and resizes; if it is hidden by the filter, the dashboard moves to the nearest visible ticket.

Prompt mode:

| Key | Action |
| --- | --- |
| printable text / Backspace | Edit the one-line prompt. |
| Enter | Send the prompt. |
| Esc | Cancel. |

Workflow dispatch mode:

| Key | Action |
| --- | --- |
| printable text / Backspace | Edit the optional one-line custom message. |
| Tab, `↑/↓` | Cycle the workflow action. |
| Enter | Send non-confirmation actions, or arm confirmation for `commit`. |
| `y` after Enter | Confirm and send `commit`. |
| Esc | Cancel. |

Dashboard `w` opens with the default next action for the selected ticket's durable workflow stage and loaded workflow definition. With no config, the mapping remains `init → prime`, `prime/plan → plan-md`, `execute → review`, `review → reflect`, and `reflect/commit → commit`; the timeline labels are `PR PL EX RV RF CM`. `next-feature`/`NX` is intentionally not part of the default per-ticket dashboard progression. The footer shows the ticket id, selected action, and optional message before sending. If the selected ticket has no sendable live session, the footer keeps the dashboard path primary by suggesting Enter to open or `r` to restart. The optional custom message is appended to the generated workflow prompt; it does not replace the standard workflow instructions. Dashboard dispatch records pending dispatch state in `session.json` only; it does not mutate `features.yaml`, update plan/history metadata, archive work, or mark tickets done.

Restart choice mode:

| Key | Action |
| --- | --- |
| `Enter`, `r`, `1` | Restart the selected ticket session by resuming saved Pi history. |
| `n`, `2` | Restart the selected ticket session with a new Pi conversation. |
| Esc | Cancel. |

Forget confirmation mode:

| Key | Action |
| --- | --- |
| `y` | Confirm forgetting the selected ticket session. |
| `n`, Esc | Cancel without changing session state. |
| Enter | Does not confirm. |

Skills/MCP picker mode:

| Key | Action |
| --- | --- |
| `↑/↓`, `j/k` | Move selection. |
| `←/→`, Tab | Switch enabled/available columns. |
| Space | Toggle the selected Skill or MCP server. |
| printable text / Backspace | Edit the picker filter. |
| Enter | Apply the selection. |
| Esc | Cancel. |

The live TUI hides the terminal cursor while it owns the terminal and restores it on exit. Enter and `r` use the same safe session open/restart behavior as the CLI helpers, temporarily release raw terminal control when attaching outside tmux, and return from ticket sessions to the dashboard with `Ctrl-Q` inside tmux. Uppercase `R` is separate from selected-ticket `r`: it requires `y` confirmation, restarts only visible affected/stale main sessions without switching away from the dashboard, skips running/starting sessions, reports per-ticket failures, and does not retry a failed resume as a new conversation. The `f` forget action is deliberately confirmation-gated because it looks destructive: only `y` confirms, Enter does not, and the confirmed cleanup clears operational `session.json`/`heartbeat.json` state while preserving `features.yaml`, plans, history, and ticket scratch artifacts. The `o` artifact shortcut uses the same safe artifact action resolution as the CLI helpers and leaves artifact paths in the right-pane `ARTIFACTS` section rather than duplicating them in footer messages. When a selected epic has more tickets than fit in the terminal, the middle pane keeps the selected ticket visible and shows a concise `showing start-end/total` overflow affordance with hidden counts.

## CLI command reference

```text
wf-pi              open/switch/attach the stable dashboard tmux session
wf-pi dashboard    same as default
wf-pi tui          run the dashboard directly in this terminal
wf-pi open-ticket <ticket-id>    open or attach the ticket Pi tmux session
wf-pi restart-ticket <ticket-id> <resume|new>  restart a ticket session with saved history or a new conversation
wf-pi dispatch <ticket-id> <action> [--yes]  send a workflow prompt to a live ticket session
wf-pi send <ticket-id> <prompt...>  send a one-line ad hoc prompt to a live ticket session
wf-pi open-plan <ticket-id>      print the resolved active plan path
wf-pi open-archive <ticket-id>   print the resolved history/archive path
wf-pi doctor       diagnose project, package, tmux, Pi, and ticket-session prerequisites
wf-pi --version    print the package version
wf-pi help         print usage
```

## Workflow actions

Workflow actions are user-driven and phase-limited:

```bash
wf-pi dispatch <ticket-id> prime
wf-pi dispatch <ticket-id> plan-md
wf-pi dispatch <ticket-id> execute
wf-pi dispatch <ticket-id> review
wf-pi dispatch <ticket-id> reflect
wf-pi dispatch <ticket-id> commit --yes
```

Dashboard `w` is the primary interactive way to dispatch workflow actions. CLI `dispatch` is available for scripts and explicit shell use. Both require an existing workflow session registry row and a live/sendable tmux session. They send a generated prompt to that session and record the last pending dispatch in `session.json`. They do not start or restart sessions, select Skills/MCP, archive work, mark tickets done, mutate `features.yaml`, or mutate plan/history metadata. Actions marked `requiresConfirmation` are confirmation-sensitive: dashboard dispatch requires Enter then `y`, and CLI dispatch requires `--yes`.

A project may replace the default action list with `agent-work/workflow.json`:

```json
{
  "version": 1,
  "actions": [
    { "id": "discover", "skill": "discover", "label": "discover", "short": "DS", "defaultForStages": ["init", "prime"] },
    { "id": "spec", "skill": "spec-md", "label": "spec", "short": "SP", "defaultForStages": ["plan"] },
    { "id": "ship", "skill": "ship", "label": "ship", "short": "SH", "requiresConfirmation": true, "defaultForStages": ["reflect", "commit"] }
  ]
}
```

Custom workflow config is intentionally narrow: action id, skill name, dashboard label/short label, confirmation metadata, and fixed-stage `defaultForStages`. It does not add arbitrary durable stages or custom prompt templates. User defaults can also be set as `workflow.actions` in `$PI_CODING_AGENT_DIR/wf-pi/config.json` (or `~/.pi/agent/wf-pi/config.json`), but project-local `agent-work/workflow.json` takes precedence. The live dashboard watches `agent-work/workflow.json`; user-global `workflow.actions` changes are picked up on the next dashboard data refresh or process restart but are not watched as their own file-change trigger.

## Ticket session lifecycle

### Open or attach

From the dashboard, select a ticket and press Enter. From a script or shell, use:

```bash
wf-pi open-ticket <ticket-id>
```

On first launch, wf-pi reads the selected ticket, creates `agent-work/tickets/<ticket-id>/session.json`, starts a `wf-pi-ticket-*` tmux session in the project root, and launches Pi with the workflow extension. It snapshots current project Skills/MCP state into the registry and environment.

If the recorded tmux session is live, `Enter` or `open-ticket` attaches/switches to it. Attaching does not reload changed Skills or MCP servers.

### Restart

If the registry exists but the tmux session is missing, wf-pi does not silently relaunch it. From the dashboard, select the ticket and press `r`, then choose resume or new. From a script or shell, use:

```bash
wf-pi restart-ticket <ticket-id> resume
wf-pi restart-ticket <ticket-id> new
```

`resume` relaunches with saved Pi session history and requires readable saved session metadata. `new` keeps the workflow session ID/tmux name but clears Pi conversation metadata and starts a new conversation. Both modes refresh the project Skills/MCP snapshot and clear stale heartbeat data. Neither mode deletes `features.yaml`, plans, history, or ticket scratch artifacts.

### Forget stale state

If the selected ticket's recorded session is stale, unwanted, or points at a missing tmux session, press `f` in the dashboard. The footer explains the preservation boundary and requires `y`; `n`, Esc, or Enter cancel/avoid confirmation. When confirmed, wf-pi stops the recorded live `wf-pi-ticket-*` tmux session when tmux is available, writes an empty session registry for that ticket, and removes `heartbeat.json`. It does not delete the ticket row, active plan, archived history, summaries, visual QA files, notes, logs, or other ticket scratch artifacts.

### Return to the dashboard

Inside tmux, ticket sessions install a guarded `Ctrl-Q` return binding for `wf-pi-ticket-*` sessions. The binding switches back to the stable `wf-pi` dashboard session and preserves/restores any prior binding owner rather than overwriting foreign tmux configuration.

### Direct send

```bash
wf-pi send <ticket-id> "summarize current status"
```

`send` sends one non-empty, single-line prompt to an existing sendable session (`running`, `waiting`, or `idle`). It does not create, attach, restart, dispatch workflow actions, or mutate workflow files.

### Artifact path helpers

```bash
wf-pi open-plan <ticket-id>
wf-pi open-archive <ticket-id>
```

These print safe resolved project-relative paths for the active plan or archive/history artifact. They are read-only helpers for shell/editor integration.

## Project Skills

The `s` picker edits project-scoped Pi Skills for the checkout, not per-ticket Skills.

State and config:

```text
<project>/.pi/sessions/skills.json
<project>/.pi/skills/<name>/
$PI_CODING_AGENT_DIR/wf-pi/config.json
~/.pi/agent/wf-pi/config.json
```

Config example:

```json
{
  "version": 1,
  "skills": {
    "poolDirs": ["/path/to/skills"]
  }
}
```

When no pool directory is configured, discovery uses `$PI_CODING_AGENT_DIR/wf-pi/skills/pool` or `~/.pi/agent/wf-pi/skills/pool`. Enabled Skills are materialized under `<project>/.pi/skills/<name>` by symlink where possible, with copy fallback.

New and explicitly restarted ticket sessions snapshot enabled Skill names. Running sessions do not hot-reload Skills; restart the ticket session when the dashboard shows `restart to apply`.

## Project MCP servers

The `m` picker edits project-scoped MCP server enablement for the checkout, not per-ticket MCP state.

State and config:

```text
<project>/.pi/sessions/mcp.json
$PI_CODING_AGENT_DIR/wf-pi/config.json
~/.pi/agent/wf-pi/config.json
$PI_CODING_AGENT_DIR/wf-pi/mcp.json
~/.pi/agent/wf-pi/mcp.json
```

Workflow config points to the MCP catalog when you do not want the default path:

```json
{
  "version": 1,
  "mcp": {
    "catalogPath": "/path/to/mcp.json"
  }
}
```

Catalog example:

```json
{
  "version": 1,
  "servers": {
    "filesystem": {
      "type": "stdio",
      "command": "mcp-filesystem",
      "args": ["."]
    },
    "docs": {
      "type": "http",
      "url": "https://example.test/mcp"
    }
  }
}
```

New and explicitly restarted ticket sessions snapshot enabled MCP server IDs into `WF_PI_MCP_*` env and the ticket registry. Running sessions do not hot-reload MCP tools; restart when the dashboard shows `restart to apply`.

wf-pi supports direct stdio and HTTP MCP registration through the Pi extension. It does not manage pooled MCP daemon lifecycle; `pool: true` servers are unsupported rather than started. The dashboard shows server IDs/counts only and avoids displaying commands, headers, env values, or tool details.

## Doctor and troubleshooting

Run:

```bash
wf-pi doctor
```

`doctor` is read-only. It checks:

- `agent-work/features.yaml` exists and parses correctly.
- built package files are present for the running CLI package root.
- tmux and Pi availability.
- stale or inconsistent ticket-session registry/heartbeat state.

Common issues:

| Symptom | What to check |
| --- | --- |
| `No agent-work/features.yaml found` | Run wf-pi from a workflow project checkout or create the minimal feature file above. |
| tmux required error | Install tmux, or use `wf-pi tui` for direct rendering. |
| dispatch not sent | Open the selected ticket from the dashboard with Enter, or run `open-ticket`, and ensure the recorded tmux session is live. |
| Skills/MCP changed but session lacks tools | Restart the ticket session with `resume` or `new`. |
| missing archive/plan path | Check the ticket's `plan_file` and whether the referenced file exists under `agent-work/plans/` or `agent-work/history/`. |

## Validation commands

Normal deterministic checks:

```bash
npm test
npm run package:check
```

Optional live tmux smoke:

```bash
npm run test:tmux-smoke
```

The tmux smoke creates one uniquely named detached tmux session, configures wf-pi chrome, sends text, and removes the session in cleanup. It does not attach or switch clients.

## Visual QA

Visual QA applies to dashboard/TUI/UI visual-change tickets. Those tickets should preserve reference/current/result artifacts under `agent-work/tickets/<ticket-id>/` and run:

```bash
npm run visual:check -- <ticket-id>
```

Docs-only Markdown changes do not need new visual QA captures because they do not alter dashboard/TUI visuals. See [`DASHBOARD_REFERENCE.md`](DASHBOARD_REFERENCE.md#mandatory-visual-qa-gate) and [`STRUCTURE.md`](STRUCTURE.md#mandatory-visual-qa-gate) for the full gate.
