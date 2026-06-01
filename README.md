# pi-workflow-hub

Ticket-first workflow dashboard for Pi, `agent-work/features.yaml`, tmux sessions, Skills, and MCP.

Use `wf-pi` to see your feature backlog, open the right ticket-scoped Pi session, dispatch workflow steps, and keep project Skills/MCP state visible from one terminal dashboard.

New here? See the [User Guide](docs/USER_GUIDE.md) for setup, dashboard usage, workflow actions, session lifecycle, Skills/MCP, doctor checks, and troubleshooting.

## Why pi-workflow-hub?

Feature-driven agent work often spreads across YAML tickets, plan files, history archives, scratch directories, tmux sessions, and active Pi conversations. `pi-workflow-hub` keeps the model small: `agent-work/features.yaml` remains the source of truth, Pi runs the agents, tmux keeps sessions alive, and `wf-pi` gives you one dashboard to operate the workflow.

| Feature | Why it matters |
| --- | --- |
| Ticket-first | Reads `agent-work/features.yaml` and organizes work around feature IDs, status, priority, dependencies, and epics. |
| Workflow-aware | Surfaces stages like prime, plan, execute, review, reflect, commit, blocked, and done from durable project evidence. |
| Pi-native | Opens ticket-scoped Pi sessions and provides the `/wf` command when installed as a Pi package. |
| tmux-native | Dashboard and ticket agents are normal tmux sessions you can attach, switch, restart, or recover manually. |
| Stable dashboard | `wf-pi` brings you back to the same project dashboard session. |
| Project Skills/MCP | Pick project-scoped Skills and MCP servers; new/restarted ticket sessions snapshot enabled selections. |
| Workflow dispatch | Send generated prompts for the default `prime`, `plan-md`, `execute`, `review`, `reflect`, and guarded `commit` steps, or configured custom workflow actions, to live ticket sessions. |
| Read-only diagnostics | `wf-pi doctor` checks feature-file validity, package files, tmux/Pi availability, and stale session state. |

## Quick start

Requirements: Pi, Node.js `>=22.19.0`, npm, and tmux for dashboard/session commands.

From a source checkout:

```bash
npm install
npm test
npm run build
node dist/cli.js doctor
node dist/cli.js
```

From a project checkout, run `wf-pi` where `agent-work/features.yaml` exists:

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

Install or load it through Pi when you want the `/wf` command:

```bash
pi install npm:pi-workflow-hub --local
# or while developing from this repo:
pi -e ./dist/src/extension/index.js
```

## Dashboard keys

| Key | Action |
| --- | --- |
| `↑↓` / `j` / `k` | Move selected ticket within the visible epic. |
| `←→` | Move selected epic. |
| `c` | Toggle completed tickets. |
| `/` | Open the compact ticket filter footer for search, status/stage, and model filters. |
| `x` | Clear active ticket filters. |
| `Enter` | Open, switch to, or attach the selected ticket's Pi/tmux session. |
| `r` | Restart the selected ticket session: resume saved history or start a new conversation. |
| `f` | Forget the selected ticket session after confirmation: stop live tmux when present and clear only operational session/heartbeat state. |
| `o` | Open the selected ticket artifact, preferring an active plan and otherwise an archive/history artifact. |
| `p` | Send a one-line prompt to the selected ticket's existing live session. |
| `w` | Send the selected ticket's next workflow step to its existing live session, with an optional custom message. |
| `s` / `m` | Open the project Skills or MCP picker. |
| `?` | Show help and status legend. |
| `q` / `Ctrl-C` | Quit the dashboard. |

The CLI still supports ticket/session commands, but the dashboard is the primary open/resume/restart and workflow-dispatch surface. Use CLI commands for non-interactive scripts.

## Common commands

```bash
wf-pi                                      # create/attach/switch to the dashboard tmux session
wf-pi tui                                  # run the TUI directly in this terminal
wf-pi doctor                               # diagnose project/package/tmux/Pi/session prerequisites
wf-pi open-ticket <ticket-id>              # open or attach the ticket Pi tmux session
wf-pi restart-ticket <ticket-id> resume    # relaunch with saved Pi session history
wf-pi restart-ticket <ticket-id> new       # relaunch with a fresh Pi conversation
wf-pi dispatch <ticket-id> execute         # send a workflow-step prompt to a live ticket session
wf-pi dispatch <ticket-id> commit --yes    # guarded commit dispatch
wf-pi send <ticket-id> '<prompt>'          # send a one-line ad hoc prompt to a live session
wf-pi open-plan <ticket-id>                # print the resolved active plan path
wf-pi open-archive <ticket-id>             # print the resolved history/archive path
wf-pi --version
wf-pi help
```

Default workflow actions are `prime`, `plan-md`, `execute`, `review`, `reflect`, and `commit`, with dashboard timeline labels `PR PL EX RV RF CM`. `next-feature`/`NX` is not part of the default per-ticket progression. Dashboard `w` defaults to the selected ticket's next configured action, shows the outgoing action/message before sending, and prompts you to press Enter to open or `r` to restart when no sendable session is available. Dashboard and CLI dispatch require an existing live ticket session; they do not create, attach, restart, mutate `features.yaml`, or mark work complete. `send` is for one-line ad hoc prompts and does not mutate workflow dispatch state.

Projects can replace the dispatchable action list with `agent-work/workflow.json`:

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

Custom workflows are intentionally small: action id, skill, label, short dashboard label, confirmation metadata, and fixed-stage `defaultForStages`. Durable stage names remain the built-in wf-pi stages. User defaults can also be set as `workflow.actions` in `$PI_CODING_AGENT_DIR/wf-pi/config.json` (or `~/.pi/agent/wf-pi/config.json`); project-local `agent-work/workflow.json` takes precedence.

## How sessions work

- In the dashboard, Enter creates or attaches one workflow-owned Pi/tmux session for the selected ticket; `wf-pi open-ticket <ticket-id>` provides the same behavior from scripts.
- First launch snapshots current project Skills/MCP state into the ticket registry and launch environment.
- Running sessions do not hot-reload Skills or MCP changes; restart the ticket when the dashboard says `restart to apply`.
- If registry state exists but tmux is gone, restart explicitly with dashboard `r` (`resume` or `new`) or `wf-pi restart-ticket`.
- If a selected ticket session is stale or unwanted, dashboard `f` asks for explicit `y` confirmation, stops the recorded live tmux session when present, and clears only `session.json`/`heartbeat.json`; it preserves ticket metadata, plans, history, and ticket scratch artifacts.
- Workflow-owned Pi sessions write heartbeat/status data under `agent-work/tickets/<ticket-id>/`.

## Development and package checks

```bash
npm test
npm run test:tmux-smoke     # optional live tmux smoke
npm run package:check       # test, package-content check, packed-package smoke
```

For deterministic packed-package smoke details and maintainer guidance, see [Developer Guide](docs/DEVELOPER_GUIDE.md).

## Documentation

- [User Guide](docs/USER_GUIDE.md): installation, operation, dashboard usage, workflow actions, session lifecycle, Skills/MCP, and troubleshooting.
- [Dashboard Reference](docs/DASHBOARD_REFERENCE.md): layout, keybindings, status/stage semantics, and visual QA expectations.
- [Developer Guide](docs/DEVELOPER_GUIDE.md): architecture seams, validation, package checks, and maintainer workflow.
- [Structure](docs/STRUCTURE.md): detailed project architecture, data models, state files, and design patterns.
- [Agent Hub Features to Borrow](docs/AGENT_HUB_FEATURES_TO_BORROW.md): comparison and adaptation notes from `pi-agent-hub`.
