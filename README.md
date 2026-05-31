# wf-pi-extension

Pi workflow dashboard for managing `agent-work/features.yaml` tickets and ticket-scoped Pi/tmux sessions.

## Install and smoke test

From a source checkout:

```bash
npm install
npm test
npm run build
node dist/cli.js help
node dist/cli.js --version
node dist/cli.js doctor
pi -e ./dist/src/extension/index.js
```

To smoke the packed npm package without a global install:

```bash
tmp=$(mktemp -d)
npm pack --pack-destination "$tmp"
mkdir "$tmp/project" && cd "$tmp/project"
npm install "$tmp"/wf-pi-extension-*.tgz
./node_modules/.bin/wf-pi help
./node_modules/.bin/wf-pi --version
./node_modules/.bin/wf-pi doctor
```

To smoke Pi package installation without global settings changes, run from the temporary project above:

```bash
PI_CODING_AGENT_DIR="$tmp/pi-home" pi install "$tmp"/wf-pi-extension-*.tgz --local
PI_CODING_AGENT_DIR="$tmp/pi-home" pi list
```

`pi install --local` writes project-local Pi settings under the temp project's `.pi/` directory; `PI_CODING_AGENT_DIR="$tmp/pi-home"` keeps Pi agent config outside your real home directory for this smoke test. Pi records the package source path in `.pi/settings.json`, so use a stable checkout or tarball path for real project-local installs. Use `/wf` from Pi after loading the installed package, or use `pi -e ./dist/src/extension/index.js` while developing from source.

The package provides a `wf-pi` CLI and a Pi `/wf` command that opens or refreshes the stable dashboard tmux session. Use the CLI for ticket/session actions:

```text
wf-pi
wf-pi dashboard
wf-pi tui
wf-pi open-ticket <ticket-id>
wf-pi restart-ticket <ticket-id> <resume|new>
wf-pi dispatch <ticket-id> <action> [--yes]
wf-pi send <ticket-id> <prompt...>
wf-pi open-plan <ticket-id>
wf-pi open-archive <ticket-id>
wf-pi doctor
wf-pi --version
wf-pi help
```

`dispatch` sends a generated workflow-step prompt (`prime`, `plan-md`, `execute`, `review`, `reflect`, or `commit`) and records pending dispatch state. `send` sends a one-line ad hoc prompt exactly to an existing live ticket session; it does not create, restart, attach, or mutate workflow files. `doctor` is read-only and reports project feature-file validity, built package files, tmux/Pi availability, and stale ticket-session state with remediation.

`wf-pi tui` currently implements `?` help, `p` direct send to the selected ticket's live session, `s` project Skills picker, and `m` project MCP server picker. The help overlay lists the implemented keys plus status/timeline legends; on narrow or too-short terminals the dashboard shows resize guidance instead. In the send prompt, printable text edits the one-line prompt, Enter sends, and Esc cancels. In pickers, arrows/`j`/`k` move, left/right/Tab switches columns, Space toggles, printable text filters, Enter applies, and Esc cancels. Ctrl-C exits while restoring raw terminal mode. Normal-mode ticket navigation, completed toggling, filtering, open/restart/session keys, and workflow dispatch hotkeys are not implemented; use the CLI commands above for those operations.

`restart-ticket ... resume` requires saved Pi session history and relaunches with that conversation. `restart-ticket ... new` keeps the ticket registry row but clears Pi conversation metadata and starts fresh. When a workflow-owned Pi session is launched with `WF_PI_TICKET_ID` and `WF_PI_SESSION_ID`, the extension writes project-local heartbeat data under `agent-work/tickets/<ticket-id>/`.

Live tmux smoke coverage is opt-in so normal tests do not require tmux:

```bash
npm run test:tmux-smoke
```

The smoke test creates one uniquely named detached tmux session, configures wf-pi chrome, sends text, and removes the session in cleanup. It uses short command timeouts and does not attach or switch clients.

## Project Skills

The `s` picker edits project-scoped Pi Skills for the current checkout, not per-ticket Skills. State is stored at `<project>/.pi/sessions/skills.json`; enabled Skills are materialized under `<project>/.pi/skills/<name>` using symlinks where possible. Skill pool directories come from `$PI_CODING_AGENT_DIR/wf-pi/config.json` (or `~/.pi/agent/wf-pi/config.json`) as `{"version":1,"skills":{"poolDirs":["/path/to/skills"]}}`; when unset, the default pool is `$PI_CODING_AGENT_DIR/wf-pi/skills/pool` if `PI_CODING_AGENT_DIR` is set, otherwise `~/.pi/agent/wf-pi/skills/pool`.

New or restarted ticket sessions launch from the project root and snapshot the enabled Skill names into their session registry/env. Running sessions do not hot-reload Skills; after changing Skills, restart the ticket session with `wf-pi restart-ticket <ticket-id> <resume|new>` when the dashboard shows `restart to apply`.

## Project MCP servers

The `m` picker edits project-scoped MCP server enablement for the current checkout, not per-ticket MCP state. State is stored at `<project>/.pi/sessions/mcp.json` as enabled server IDs. Available servers come from `$PI_CODING_AGENT_DIR/wf-pi/config.json` (or `~/.pi/agent/wf-pi/config.json`) as `{"version":1,"mcp":{"catalogPath":"/path/to/mcp.json"}}`; when unset, the default catalog is `$PI_CODING_AGENT_DIR/wf-pi/mcp.json` if `PI_CODING_AGENT_DIR` is set, otherwise `~/.pi/agent/wf-pi/mcp.json`.

Catalog entries support direct stdio and HTTP MCP servers. Pooled MCP is intentionally not managed by wf-pi: `pool: true` servers are visible as config errors/unsupported at runtime rather than starting a daemon. New or restarted ticket sessions snapshot enabled MCP IDs into `WF_PI_MCP_*` env and the ticket session registry; running sessions do not hot-reload MCP tools, so restart when the dashboard shows `restart to apply`. The dashboard shows only server IDs/counts and never displays command args, headers, env values, or tool details.
