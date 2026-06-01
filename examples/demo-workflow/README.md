# Pi Workflow Hub Demo Workflow Project

This is a tiny `agent-work` project for trying the packaged `wf-pi` dashboard from Pi Workflow Hub without using the package repository's own backlog.

It includes:

- `demo-001` — completed dashboard work with a history artifact.
- `demo-002` — active session work with an active plan.
- `demo-003` — blocked shipping work that depends on `demo-002`.
- `demo-004` — ready dashboard QA work.

## From a source checkout

Build the extension first from the repository root:

```bash
npm run build
```

Then run non-interactive checks from this demo directory:

```bash
cd examples/demo-workflow
node ../../dist/cli.js help
node ../../dist/cli.js open-plan demo-002
node ../../dist/cli.js doctor
```

`wf-pi tui` is interactive. Use it manually when you want to inspect the terminal dashboard:

```bash
node ../../dist/cli.js tui
```

## From a packed package

From the repository root:

```bash
tmp=$(mktemp -d)
npm pack --pack-destination "$tmp"
cp -R examples/demo-workflow "$tmp/project"
cd "$tmp/project"
npm install "$tmp"/pi-workflow-hub-*.tgz
./node_modules/.bin/wf-pi help
./node_modules/.bin/wf-pi open-plan demo-002
./node_modules/.bin/wf-pi doctor
```

The automated package smoke uses fake `tmux` and `pi` binaries for deterministic `doctor` output. If you want to smoke the real Pi package lifecycle, keep it isolated:

```bash
PI_CODING_AGENT_DIR="$tmp/pi-home" pi install "$tmp"/pi-workflow-hub-*.tgz --local
PI_CODING_AGENT_DIR="$tmp/pi-home" pi list
PI_CODING_AGENT_DIR="$tmp/pi-home" pi uninstall "$tmp"/pi-workflow-hub-*.tgz --local
```

Visual QA artifacts are not included in this demo. Use the source repository's `dash-008` evidence and `npm run visual:check -- dash-008` as the maintained visual-gate example for dashboard/TUI visual changes.
