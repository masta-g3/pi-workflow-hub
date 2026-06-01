# Pi Workflow Hub

Pi Workflow Hub (`pi-workflow-hub`) manages `agent-work/features.yaml` tickets and ticket-scoped Pi/tmux sessions from a terminal dashboard.

## Quick start

Prerequisites:

- Node.js `>=22.19.0`
- npm
- Pi (`pi`) for extension/package usage
- tmux for dashboard and ticket-session commands (`wf-pi tui`, `help`, `--version`, and `doctor` can run without tmux)

Install and smoke test from a source checkout:

```bash
npm install
npm test
npm run build
node dist/cli.js help
node dist/cli.js --version
node dist/cli.js doctor
pi -e ./dist/src/extension/index.js
```

Run wf-pi commands from a project checkout that contains `agent-work/features.yaml`. Minimal project state:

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

See [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md) for setup, install, dashboard usage, workflow actions, session lifecycle, Skills/MCP, doctor/smoke checks, and troubleshooting.

## Package smoke tests

Smoke the packed npm package without a global install. The maintained demo workflow project lives at `examples/demo-workflow` and includes completed, active, ready, and blocked tickets:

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

From the repository root, run either deterministic check. `package:check` includes `package:smoke`.

```bash
npm run package:smoke
# or
npm run package:check
```

From the same temp project, smoke Pi package installation without changing global Pi settings:

```bash
PI_CODING_AGENT_DIR="$tmp/pi-home" pi install "$tmp"/pi-workflow-hub-*.tgz --local
PI_CODING_AGENT_DIR="$tmp/pi-home" pi list
PI_CODING_AGENT_DIR="$tmp/pi-home" pi uninstall "$tmp"/pi-workflow-hub-*.tgz --local
```

`pi install --local` writes project-local Pi settings under the temp project's `.pi/` directory; `PI_CODING_AGENT_DIR="$tmp/pi-home"` keeps Pi agent config outside your real home directory. `pi uninstall` is the cleanup alias for `pi remove`. Pi records the package source path in `.pi/settings.json`, so use a stable checkout or tarball path for real project-local installs. Use `/wf` from Pi after loading the installed package, or `pi -e ./dist/src/extension/index.js` while developing from source.

## CLI cheat sheet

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

Workflow actions are `prime`, `plan-md`, `execute`, `review`, `reflect`, and `commit`. `dispatch` sends a generated workflow-step prompt to an existing live ticket session and records pending dispatch state; it does not create, attach, restart, or mark work complete. `commit` requires `--yes`.

`send` sends one trimmed one-line prompt to an existing sendable ticket session; it does not create sessions or mutate workflow files.

## Dashboard usage

The package provides a `wf-pi` CLI and a Pi `/wf` command. Both open or refresh the stable dashboard tmux session. `wf-pi tui` runs the dashboard renderer directly in the current terminal.

Implemented live TUI keys:

| Key | Action |
| --- | --- |
| `?` | Toggle help/legend; close with `?` or Esc. |
| `↑/↓`, `j/k` | Move selected ticket within the current visible epic. |
| `←/→` | Move selected epic. |
| `c` | Toggle completed visibility and refresh dashboard data so completed-only epics can appear. |
| `p` | Open a one-line prompt for the selected ticket's existing sendable live session. |
| `s` | Open the project Skills picker. |
| `m` | Open the project MCP server picker. |
| `q`, `Ctrl-C` | Exit and restore raw terminal mode. |

The live TUI hides the terminal cursor while it owns the terminal and restores it on exit. Picker mode supports arrows/`j`/`k`, left/right/Tab, Space, printable filtering, Enter, and Esc. Prompt mode supports printable text, Backspace, Enter, and Esc.

Text filtering, Enter-to-open, open/restart keys, and workflow dispatch hotkeys are not implemented in the live TUI. Use the CLI commands above for those operations.

## Ticket session lifecycle

- `wf-pi open-ticket <ticket-id>` opens or attaches the ticket's workflow-owned Pi/tmux session.
- First launch snapshots current project Skills/MCP state into the ticket registry and launch environment.
- Attaching to an already-live session does not hot-reload Skills or MCP changes.
- If the registry exists but tmux is missing, restart explicitly:
  - `wf-pi restart-ticket <ticket-id> resume` relaunches with saved Pi session history and requires readable saved session metadata.
  - `wf-pi restart-ticket <ticket-id> new` keeps the registry row but clears Pi conversation metadata and starts fresh.
- Workflow-owned Pi sessions write heartbeat data under `agent-work/tickets/<ticket-id>/` through the extension.

## Project Skills and MCP

Skills and MCP selections are project-scoped, not per-ticket.

- Skills state: `<project>/.pi/sessions/skills.json`
- Materialized Skills: `<project>/.pi/skills/<name>/`
- Skills pool config: `$PI_CODING_AGENT_DIR/wf-pi/config.json` or `~/.pi/agent/wf-pi/config.json`
- MCP enabled state: `<project>/.pi/sessions/mcp.json`
- MCP catalog config: `$PI_CODING_AGENT_DIR/wf-pi/config.json` or `~/.pi/agent/wf-pi/config.json`
- Default MCP catalog: `$PI_CODING_AGENT_DIR/wf-pi/mcp.json` or `~/.pi/agent/wf-pi/mcp.json`

New and explicitly restarted ticket sessions snapshot enabled Skill names and MCP server IDs. Running sessions do not hot-reload either one; restart the ticket session when the dashboard shows `restart to apply`. MCP supports direct stdio and HTTP servers. Pooled MCP daemon lifecycle is intentionally not managed by wf-pi.

## Doctor, smoke, and package checks

`wf-pi doctor` is read-only. It checks project feature-file validity, built package files, tmux/Pi availability, and stale ticket-session registry/heartbeat state.

Live tmux smoke coverage is opt-in so normal tests do not require tmux:

```bash
npm run test:tmux-smoke
```

Release/package validation:

```bash
npm run package:check
```

`package:check` runs the test suite and verifies the dry-run package contains the CLI wrapper, built source, Pi extension metadata targets, docs, and the reference image while excluding source, tests, `node_modules`, and ticket work artifacts.

## Documentation map

- [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md) — practical installation and operation guide.
- [`docs/DEVELOPER_GUIDE.md`](docs/DEVELOPER_GUIDE.md) — maintainer guide, architecture seams, validation, and Agent Hub reuse summary.
- [`docs/STRUCTURE.md`](docs/STRUCTURE.md) — detailed architecture, data models, state files, and design patterns.
- [`docs/DASHBOARD_REFERENCE.md`](docs/DASHBOARD_REFERENCE.md) — dashboard layout, implemented TUI affordances, status/stage semantics, and visual QA gate.
- [`docs/AGENT_HUB_FEATURES_TO_BORROW.md`](docs/AGENT_HUB_FEATURES_TO_BORROW.md) — exact Agent Hub reuse/adaptation map.

Visual QA applies to dashboard/TUI/UI visual-change tickets. Docs-only changes like README/Markdown guide updates do not need new visual QA captures.
