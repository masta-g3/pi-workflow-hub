# wf-pi-extension Structure

`wf-pi-extension` is a Pi package for managing feature-driven agent work from a terminal dashboard. It reads the project-local `agent-work/features.yaml`, renders ticket/workflow state, opens a stable dashboard tmux session, spawns ticket-scoped Pi/tmux sessions, and persists heartbeat data for workflow-owned Pi sessions.

## Vision

### Problem

Feature-driven agent workflows currently spread state across `agent-work/features.yaml`, plan/history files, ad-hoc tmux sessions, and active Pi conversations. Engineers need a single operational surface that answers:

- What tickets exist and which one should I work on next?
- Which workflow stage is each ticket in: prime, plan, execute, review, reflect, commit?
- Which Pi/tmux sessions are alive for active tickets?
- How do I attach, restart, or hand off to the right ticket session without remembering tmux names?

### Target users

- Developers using Pi with the `agent-work/` feature workflow.
- Maintainers running several ticket-scoped coding agents in parallel.
- Agents or humans who need a dashboard-first way to resume work safely.

### Core experience

```text
Project checkout
  └─ wf-pi dashboard tmux session
       ├─ reads agent-work/features.yaml
       ├─ shows backlog, active ticket, workflow stage, and session state
       ├─ provides ticket actions and session controls
       └─ opens selected ticket -> dedicated Pi tmux session
```

The dashboard is conceptually related to the existing Agent Hub package in `../pi-command-center` (`package.json` name: `pi-agent-hub`): both use Pi as the agent runtime and tmux as the process substrate. This project is different because the primary model is **tickets and workflow state**, not generic session launching.

## Tech stack

| Area | Choice | Why |
| --- | --- | --- |
| Runtime | Node.js `>=22.19.0` | Matches current Pi runtime expectations and modern ESM support. |
| Language | TypeScript strict ESM | Pi extensions are TypeScript-friendly, and strict types keep ticket/session data explicit. |
| Pi integration | Pi package extension manifest | Allows `pi install` / `pi -e` loading without patching Pi core. |
| Terminal substrate | tmux | User-requested session model; reuses proven Agent Hub patterns. |
| YAML parsing | `yaml@2.9.0` | Minimal dependency for `agent-work/features.yaml`. |
| Tests | Node built-in test runner | Keeps dependencies small. |

Pi core packages (`@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui`, `@earendil-works/pi-ai`, `typebox`) are peer dependencies for package runtime compatibility and exact dev dependencies for local compilation.

## Architecture

```mermaid
flowchart TD
    User[User in terminal] --> Dashboard[wf-pi dashboard tmux session]
    Dashboard --> Features[agent-work/features.yaml]
    Dashboard --> Artifacts[agent-work/plans/history/tickets]
    Dashboard --> Registry[workflow session registry]
    Dashboard --> Skills[project .pi Skills state]
    Dashboard --> Tmux[tmux controller]
    Skills --> TicketPi[Ticket-scoped Pi session]
    Tmux --> TicketPi
    TicketPi --> Extension[wf Pi extension]
    Extension --> Heartbeat[session heartbeat/status]
    Heartbeat --> Dashboard
```

### Components

```text
wf-pi-extension/
├── src/
│   ├── app/              # Dashboard/session orchestration that composes pure core helpers
│   ├── core/             # Pure parsing, workflow state persistence, names, and tmux command helpers
│   ├── extension/        # Pi extension entrypoint and commands
│   ├── skills/           # Project-scoped Skills catalog, state, and materialization helpers
│   ├── tui/              # Pure terminal dashboard layout/rendering helpers
│   ├── cli.ts            # wf-pi CLI dispatch and stable dashboard launcher entrypoint
│   └── index.ts          # Public exports
├── test/                 # Node test-runner tests
├── docs/STRUCTURE.md     # Living architecture and onboarding guide
├── agent-work/
│   ├── features.yaml     # This project's backlog; starts empty
│   ├── wf-pi-extension.png # Reference dashboard screenshot
│   ├── plans/
│   ├── history/
│   └── tickets/
├── package.json          # Pi package and npm scripts
└── tsconfig.json
```

### Data flow

1. Dashboard starts from a project checkout.
2. It reads `<project>/agent-work/features.yaml` as the ticket source of truth.
3. It derives a view model: status counts, dependency blockers, selected ticket, workflow stage, and related artifacts.
4. It reconciles ticket rows with tmux/Pi session state and project Skills state.
5. Ticket-session actions attach to existing ticket Pi sessions or create them with ticket-scoped context and a snapshot of enabled project Skills.
6. Workflow-owned Pi sessions report heartbeat/status data back to the dashboard extension layer when launched with the workflow session env contract.

## Data models

### Feature ticket

Source: `agent-work/features.yaml` root-level YAML sequence, parsed by `src/core/features.ts`. The reader validates the root shape, required fields, status values, duplicate IDs, dependency references, and known optional fields before returning typed tickets.

```ts
export type FeatureStatus =
  | "pending"
  | "in_progress"
  | "done"
  | "abandoned"
  | "superseded";

export interface FeatureTicket {
  id: string;
  status: FeatureStatus;
  description: string;
  priority: number;
  depends_on: string[];
  created_at?: string | null;
  completed_at?: string | null;
  epic?: string;
  plan_file?: string;
  references?: string[];
  steps?: string[];
  it_works_when?: string;
}
```

### Workflow view model

`src/core/features.ts` also derives dashboard-ready workflow data without reading tmux/session state:

- missing or blank epics normalize to `Ungrouped`
- terminal statuses are `done`, `abandoned`, and `superseded`
- only `done` satisfies dependencies; `abandoned` and `superseded` are terminal but still block dependents
- `blocked` is derived from incomplete dependencies and is not a canonical feature status
- blocker reasons include direct dependency IDs plus missing/status/description details for dashboard detail models
- `nextWork` summarizes active, ready, blocked, and recommended next ticket data; recommendations prefer `in_progress` work over ready work and use the workflow helper's integer-priority/date/id ordering
- default completed filtering hides terminal tickets and fully terminal epics
- ticket sorting is stable: non-terminal, status rank, unblocked, priority, original file order
- artifact source is classified as feature metadata, active plan, or archived history from `plan_file`
- workflow stage is derived from feature rows plus optional artifact evidence supplied by callers
- richer ticket artifact inventories are resolved separately and injected into dashboard view models when available

Key exported types are `WorkflowTicket`, `WorkflowEpic`, `WorkflowSnapshot`, and `WorkflowArtifact`; build snapshots with `buildWorkflowSnapshot(tickets, { showCompleted, stageArtifactsByTicketId })`.

### Workflow stage model

`src/core/workflow-stage.ts` derives the durable workflow stage shown by the dashboard. Stages are evidence-based project state, not live Pi/tmux session state. The canonical stages are:

```ts
type WorkflowStage =
  | "init"
  | "prime"
  | "plan"
  | "execute"
  | "review"
  | "reflect"
  | "commit"
  | "done"
  | "blocked";
```

Stage precedence is deterministic:

1. terminal feature statuses (`done`, `abandoned`, `superseded`) → `done`
2. incomplete or missing dependencies → `blocked`
3. explicit ticket artifact hints under `agent-work/tickets/<ticket-id>/` → highest hinted phase (`commit` > `reflect` > `review` > `execute` > `plan` > `prime` > `init`)
4. normalized `plan_file` paths under `agent-work/history/` with no `.`/`..` segments → `commit`
5. existing non-history `plan_file` → `execute`
6. missing or unchecked `plan_file` → `plan`
7. no durable workflow evidence → `init`

`completed_at` on a non-terminal row is inconsistency evidence; it does not override `status`. `references`, `steps`, and `it_works_when` do not imply `prime` because they can exist from backlog creation.

The tiny artifact reader `readWorkflowStageArtifactState(projectRoot, ticket)` checks only the ticket's `plan_file` and direct children of `agent-work/tickets/<ticket-id>/`. Recognized hint filenames/directories are exact phase names (`init`, `prime`, `plan`, `execute`, `review`, `reflect`, `commit`) with `.md`, `.json`, or `.log` file extensions; `plan-md` maps to `plan`. Paths are resolved as project-relative and must stay inside the project root. Preview content and repair/discovery of alternate paths belong to later flow work.

### Feature file mutation helpers

`src/core/feature-mutations.ts` is the narrow TypeScript write boundary for `agent-work/features.yaml`. `readFeatureFileSnapshot(path)` returns parsed tickets plus a SHA-256 hash of the exact file contents. `mutateFeatureFile(path, ticketId, mutation, { expectedSourceHash })` edits one YAML row through the `yaml` AST, preserving unrelated rows, fields, and comments where practical.

Supported mutations are intentionally limited to `status` and `plan_file`; `completed_at` is derived from status transitions and stamped as a local `YYYY-MM-DD` date. Plan files must be canonical forward-slash paths under `agent-work/plans/` or `agent-work/history/` with no empty, `.`, or `..` segments; `plan_file: null` removes the field. Writes are serialized with a same-directory `features.yaml.lock`, validate the file before and after mutation, and write through a temp-file rename. Passing a stale `expectedSourceHash` fails before writing.

Dashboard UI actions and workflow dispatch do not live in this module; they should call these helpers after separately deciding which workflow operation is allowed.

### Ticket artifact inventory

`src/core/artifacts.ts` resolves dashboard links for existing workflow artifacts without reading artifact contents. `readTicketArtifactInventory(projectRoot, ticket)` always includes `agent-work/features.yaml`, validates safe ticket ids, and accepts `plan_file` links only under `agent-work/plans/` or `agent-work/history/`; supported missing files are reported, while other project-relative `plan_file` values are reported as unsupported instead of linked.

The resolver scans only direct convention locations:

- `agent-work/plans/<ticket-id>.md`
- direct files in `agent-work/history/` whose basename contains the ticket id as a token
- direct children of `agent-work/tickets/<ticket-id>/`

Ticket scratch inventory excludes reserved operational entries (`session.json`, `heartbeat.json`, `session.lock`, `logs`). Summary files (`summary.md`, `summary.json`, `summary.log`) appear both as ticket scratch links and as summary links. The pure dashboard view model can receive inventories through `ResolveDashboardViewOptions.artifactsByTicketId`; session discovery, session actions, and workflow mutations are separate concerns.

`src/core/outcomes.ts` parses outcome summaries from selected history or summary artifacts without changing inventory resolution. It prefers the current existing history artifact, then the newest existing history link; if the current history path is missing and no other history exists, it reports that missing archive, otherwise it can use an existing summary link. It recognizes conservative Markdown headings such as `Outcome`, `Summary`, `Implemented*`, `Tests`, `Validation`, `Deferred`, and `Follow-up*`, ignores fenced code blocks, and returns parsed `outcome`, `completed`, and `deferred` lines or an explicit unparsed message. The dashboard receives this through `outcomeByTicketId`; render helpers never read artifact files.

`resolveTicketArtifactActions(inventory)` returns pure read-only action descriptors for `open-plan` and `open-archive`. Descriptors contain safe project-relative paths or disabled reasons only; unsupported absolute/traversing paths stay disabled. They do not include shell commands and do not mutate workflow state.

### Project-local session persistence

`src/core/atomic-json.ts`, `src/core/paths.ts`, and `src/core/registry.ts` define the minimal persistence substrate for ticket-scoped Pi/tmux sessions. The state is operational only; `agent-work/features.yaml` remains the source of truth for ticket description, status, priority, epic, dependencies, plan/history metadata, and completion.

The chosen v1 layout is project-local:

```text
agent-work/tickets/<ticket-id>/
├── session.json       # versioned active session registry for this ticket
├── session.lock/      # transient lock directory during registry updates
├── heartbeat.json     # latest persisted heartbeat for the active session
└── logs/              # reserved operational log directory
```

Ticket IDs used in this path must be safe flat labels: `[A-Za-z0-9][A-Za-z0-9._-]*`. Path helpers reject blank IDs, `.`/`..`, and slash/backslash traversal. `ticketSessionPaths(projectRoot, ticketId)` bundles the ticket-local state, registry, heartbeat, lock, and log paths for session helpers. The guarded tmux return-key binding is the exception to project-local paths because `bind-key -n C-q` is global to the tmux server; its owner/restore state lives under `$PI_CODING_AGENT_DIR/wf-pi/return-key` or `~/.pi/agent/wf-pi/return-key`.

Atomic JSON helpers create parent directories, write pretty JSON with a trailing newline to a unique temp file, then rename it into place. Registry updates use a ticket-local lock directory around read-modify-write operations. Missing `session.json` loads as an empty v1 registry; corrupt JSON, unsupported versions, malformed records, unknown schema keys, ticket ID mismatches, and tmux names not derived from the workflow session ID fail loudly with path context.

```ts
type WorkflowSessionStatus =
  | "starting"
  | "running"
  | "waiting"
  | "idle"
  | "error"
  | "stopped";

interface WorkflowSessionRecord {
  id: string;
  ticketId: string;
  agent?: string;
  projectCwd: string;
  tmuxSession: string;
  status: WorkflowSessionStatus;
  planFile?: string;
  piSessionFile?: string;
  piSessionId?: string;
  acknowledgedAt?: number;
  model?: string;
  provider?: string;
  createdAt: number;
  updatedAt: number;
  error?: string;
  lastDispatch?: {
    action: "prime" | "plan-md" | "execute" | "review" | "reflect" | "commit";
    status: "pending";
    dispatchedAt: number;
    promptSummary: string;
  };
  skills?: {
    statePath: string;
    names: string[];
    updatedAt?: number;
  };
}

interface WorkflowTicketSessionRegistry {
  version: 1;
  session: WorkflowSessionRecord | null;
}

interface WorkflowHeartbeat {
  version: 1;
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
  sessionName?: string;
  activeTheme?: {
    name?: string;
    sourcePath?: string;
    tokens?: Record<string, string | number>;
  };
}
```

The v1 registry supports one active session per ticket. `createWorkflowSessionRecord()` creates minimal operational rows with `status: "starting"`, resolved `projectCwd`, optional `agent`, and a tmux name derived from the workflow session ID. Registry rows deliberately do not copy canonical feature metadata such as description, priority, epic, dependencies, or workflow status; display titles are derived at render/launch time with `ticketSessionDisplayTitle({ ticketId, agent, description })`.

`lastDispatch` is operational delivery state for workflow prompts sent to an existing ticket session. It records only the last action, pending delivery status, timestamp, and compact summary; it does not mutate canonical feature status, plan paths, history archives, or completion fields.

`skills` is a launch snapshot of project-scoped Skills for that session: the project Skills state path and sorted enabled Skill names. It is used for dashboard visibility and restart-to-apply comparisons; Skills remain project state, not canonical ticket data.

`heartbeat.json` helpers validate schema, state vocabulary, ticket ID, optional session name, and optional active theme metadata. The Pi extension writes heartbeats only when `WF_PI_TICKET_ID` and `WF_PI_SESSION_ID` are present; it also maps heartbeats onto `session.json` only when an existing registry row has the matching workflow session ID. The extension never creates registry sessions because ticket-session launch owns tmux/session creation.

### Project Skills attachment

`src/core/config.ts`, `src/skills/catalog.ts`, and `src/skills/attach.ts` implement the project-scoped Skills picker substrate. Workflow Skills config is stored under `$PI_CODING_AGENT_DIR/wf-pi/config.json` or `~/.pi/agent/wf-pi/config.json`:

```json
{
  "version": 1,
  "skills": {
    "poolDirs": ["/path/to/pi-skills"]
  }
}
```

When `skills.poolDirs` is missing or blank, discovery reads the default pool `$PI_CODING_AGENT_DIR/wf-pi/skills/pool` (or `~/.pi/agent/wf-pi/skills/pool`). Pool entries are directories containing `SKILL.md`; missing pool directories are treated as empty, while malformed config fails with path context.

Enabled project Skills live in the checkout, not in `agent-work/features.yaml` and not in individual ticket directories:

```text
<project>/.pi/sessions/skills.json   # v1 state: enabled names, source paths, materialized paths
<project>/.pi/skills/<name>/          # symlink or copied Skill directory consumed by Pi
```

`setProjectSkills(projectRoot, selections)` applies the picker state in one write. It prefers symlinks into the source Skill directory and falls back to recursive copy only when symlink creation is unavailable. Replacing or disabling a Skill refuses to remove paths outside `<project>/.pi/skills/<name>` and refuses unmanaged symlink targets, so a corrupt `skills.json` cannot delete arbitrary user files. Existing enabled Skills still appear in the picker even when their source pool is not currently configured, so users can inspect or remove stale attachments.

Skills are project-scoped in v1. The dashboard labels them as `(project)`, and all ticket sessions launched from the checkout see the same materialized `.pi/skills` directory. Running Pi sessions do not hot-reload Skills; changing the project selection shows `restart to apply` for live sessions whose launch snapshot differs from current project state.

### Terminal dashboard rendering

`src/tui/layout.ts`, `src/tui/theme.ts`, `src/tui/dashboard-state.ts`, `src/tui/workflow-view.ts`, and `src/tui/two-column-picker.ts` contain the pure terminal dashboard model, renderer, and Skills picker primitive. `dashboard-state.ts` is the home for UI-only dashboard state: completed visibility, text/status/model filters, selected epic/ticket ids, semantic navigation reducers, and resolved epic/ticket card rows. It consumes an existing `WorkflowSnapshot` plus optional injected model labels, artifact inventories, outcome summaries, preview lines, ticket session rows, and project Skills summaries; it does not read files, inspect tmux, discover sessions, handle keyboard input, or run a live TUI loop.

`ResolveDashboardViewOptions` keeps runtime labels and detail data injectable. `modelByTicketId` supplies model labels used by ticket cards and model/text filters. `artifactsByTicketId`, `outcomeByTicketId`, `previewLinesByTicketId`, `sessionsByTicketId`, and `skillsByTicketId` supply selected-ticket detail data; `actionsByTicketId` can override artifact-derived actions for callers that already resolved them. Dashboard view totals include workflow-scope active/ready/blocked counts and state-scope hidden-completed/filter counts; epic rows keep workflow-scope ready/blocked counts alongside visible/hidden/filtered row counts. Selected ticket cards expose direct blocker reasons, parsed outcome data, Skills summaries, and pure artifact action descriptors for detail panes. Session rows use `WorkflowSessionStatus` values and render their injected `modelLabel`, falling back to the ticket model label and then `—`. Preview, outcome, action, session, and Skills text is shown in the selected-ticket detail pane but does not affect dashboard filtering.

The renderer consumes the resolved dashboard view plus injected chrome values such as source path, sync label, live count, optional footer mode, and optional picker overlay. It targets large terminals with a top status strip, responsive `xl`/`lg` three-pane body, compact epic rows, dense ticket cards, filter/completed affordances, CLI-oriented footer hints, and resize banners for unsupported or too-short sizes. The selected-ticket detail pane is a compact stack: ticket summary, current artifact/outcome, compact artifact actions, workflow explanation, injected preview lines, artifact inventory summary, injected agent session rows, project Skills summary, and metadata. Footer hints advertise implemented dashboard send (`p send`) plus CLI seams such as `open-ticket`, `restart-ticket`, and `dispatch`; artifact actions are rendered as CLI labels (`CLI open-plan`, `CLI open-archive`) instead of shortcut keys. Width-sensitive code is centralized through Pi TUI helpers (`visibleWidth`, `truncateToWidth`, `wrapTextWithAnsi`) and is tested with structural invariants instead of a live terminal.

### Dashboard refresh loop

`src/core/refresh.ts`, `src/app/dashboard-refresh.ts`, `src/app/refresh-watch.ts`, and `src/app/dashboard-tui.ts` connect project files to the renderer and currently implement direct-send and Skills-picker keyboard flows. The pure refresh reducer tracks `init`, `synced`, `stale`, and `error` states and formats monochrome-safe sync labels such as `synced now`, `stale 1s`, and `error: <message>`. It has no filesystem or timer dependencies.

`readDashboardRefreshData(projectRoot, state)` reads one render-ready dashboard snapshot from the project: `agent-work/features.yaml`, workflow-stage artifact hints, ticket artifact inventories, outcome summaries, session registries, heartbeats, and project Skills state. It returns injected maps for the pure TUI state resolver and normalizes selection through `resolveDashboardView(...)`, so selected ticket IDs and filters survive refreshes when still visible and move only through existing nearest-visible rules. It compares each live session's Skills launch snapshot with current project Skills names to derive the `restart to apply` hint.

`refresh-watch.ts` uses deterministic polling instead of recursive `fs.watch`. It fingerprints `agent-work/features.yaml`, `.pi/sessions/skills.json`, direct files in `agent-work/plans/` and `agent-work/history/`, direct ticket directories under `agent-work/tickets/`, and direct children of each discovered ticket directory. Fingerprint changes mark the dashboard stale immediately and debounce reloads by default (`1000ms` poll interval, `250ms` debounce). Missing optional artifact directories and missing Skills state are allowed; scanner errors surface as sync errors.

`dashboard-tui.ts` is a minimal redraw runner for `wf-pi tui`. It starts the watcher before the first data load so the fingerprint baseline covers startup edits, serializes refresh loads so older reloads cannot overwrite newer state, keeps the current `DashboardState`, retains the last successful dashboard data during reload failures, renders an initial error screen when no snapshot has loaded yet, and clears/redraws stdout on successful, stale, or error state changes. Implemented keyboard interactions are direct send and project Skills editing: `p` opens a footer prompt for the currently selected ticket when that ticket has a sendable live session row; `s` loads the Skills catalog/state for the selected ticket's project and opens a full-body two-column picker. Enter sends or applies, Esc cancels, and Ctrl-C exits. Raw terminal mode is restored when stopped, when startup fails, and when Ctrl-C/SIGINT/SIGTERM closes the runner. Escape sequences are tokenized so arrow keys move/switch picker selections and do not leak into prompts.

### Tmux command substrate and dashboard launcher

`src/core/names.ts`, `src/core/cli-command.ts`, `src/core/chrome.ts`, `src/core/tmux.ts`, `src/core/pi-process.ts`, and `src/core/extension-path.ts` define the workflow-specific terminal substrate. The stable dashboard tmux session is named `wf-pi`; ticket session names use the reserved `wf-pi-ticket-` prefix followed by the full stable workflow session ID, not the ticket ID and not a truncated ID. Ticket description changes only affect derived display titles; ticket ID migration is treated as a different ticket path in v1. The v1 registry enforces one active session per ticket and validates the recorded tmux name for that row; it does not scan other ticket registries or live tmux sessions. Tmux command generation is centralized and tested with fake executors, not live tmux:

- `cliTuiCommand({ nodePath, cliPath })` builds a quoted `node <current-cli> tui` command so dashboard creation does not recurse through a stale global `wf-pi` binary.
- `extensionDashboardCommand({ nodePath, extensionUrl })` derives `dist/cli.js` from the packaged extension path for the `/wf` command.
- `TmuxExec` is the injectable boundary for non-interactive tmux calls such as `hasTmux`, `sessionExists`, `newSession`, `killSession`, `switchClient`, return-key binding, chrome configuration, workflow prompt delivery, and direct prompt delivery.
- `attachSessionArgs(name)` centralizes outside-tmux attach arguments; `src/app/dashboard.ts` and `src/app/ticket-session.ts` own interactive spawn boundaries so tests can fake them.
- `sendTextToSession(name, text)` sends prompt text through a tmux buffer (`set-buffer`, `paste-buffer`, `send-keys Enter`) so prompts are not shell-quoted. Workflow dispatch may send multiline generated prompts; direct user sends are validated as one-line prompts before reaching tmux.
- Dashboard and ticket chrome use tmux-safe labels and escape `#` format markers before placing project/ticket names in the status bar.
- `buildPiArgs({ extensionPath, sessionFile })` launches ticket sessions with `pi --extension <path>` and adds `--session <file>` only for explicit saved-conversation resume restarts; Skills are attached through project `.pi/skills` materialization plus launch env/registry snapshots, not extra Pi args.
- `extensionPath(importMetaUrl)` resolves the built/linked workflow extension path used by ticket Pi launches.

`src/app/dashboard.ts` opens the stable dashboard session. If the session is missing, it creates a detached tmux session in the project checkout running the current CLI file in `tui` mode. From inside tmux it switches clients to `wf-pi`; outside tmux it runs `tmux attach-session -t wf-pi`. `dashboardEnv()` preserves `PI_CODING_AGENT_DIR` and sets `WF_PI_PROJECT_ROOT` for the dashboard process.

`src/app/ticket-session.ts` opens and restarts ticket-scoped Pi sessions. `openTicketSession()` reads the selected ticket from `agent-work/features.yaml`, creates the first active `session.json` record for that ticket when missing, attaches to a live recorded `wf-pi-ticket-<workflow-session-id>` tmux session, and launches first-time Pi sessions in the project root with:

```text
WF_PI_PROJECT_ROOT=<project root>
WF_PI_TICKET_ID=<ticket id>
WF_PI_SESSION_ID=<workflow session id>
WF_PI_SKILLS_STATE_PATH=<project>/.pi/sessions/skills.json
WF_PI_SKILLS_COUNT=<enabled skill count>
WF_PI_SKILLS=<comma-separated enabled names, when non-empty>
PI_CODING_AGENT_DIR=<preserved when present>
pi --extension <resolved extension path>
```

First launch and explicit restarts read current project Skills state and store a sorted name snapshot in the registry row. Attaching to an already-live recorded tmux session uses the stored row and does not reread current Skills state or hot-reload Skills.

If a registry row exists but its tmux session is missing, `openTicketSession()` does not silently relaunch it; users must choose an explicit restart mode. `restartTicketSession()` keeps the existing registry row id/tmux name, stops any live tmux session, clears stale heartbeat data, refreshes the Skills snapshot, marks the row `starting`, and relaunches. Resume mode requires a readable saved Pi session file and runs `pi --extension <resolved extension path> --session <saved file>` while keeping Pi metadata. New-conversation mode clears `piSessionFile`, `piSessionId`, `acknowledgedAt`, model/provider, error, and pending dispatch metadata, then runs without `--session`. Launch failures mark the retained row `error` and keep the row available for the next explicit restart.

Outside tmux ticket-session open/restart attaches with `tmux attach-session -t <ticket session>`. Inside tmux it installs a guarded root `C-q` binding only for `wf-pi-ticket-*` sessions, switches the current client to the ticket session, and returns explicitly to the stable `wf-pi` dashboard session, recreating it with the current CLI `tui` command if needed. The binding stores and restores any previous `C-q` binding and refuses to replace a live foreign owner.

`src/core/workflow-actions.ts` defines the six user-driven workflow actions (`prime`, `plan-md`, `execute`, `review`, `reflect`, `commit`) and builds phase-limited prompts that tell the receiving Pi session which skill to run, including explicit guards against non-selected phases, unsafe status completion, and unintended archive/commit work. `src/app/workflow-dispatch.ts` is the app seam for selected-ticket workflow actions: it reads the ticket, requires an existing registry row and live tmux session, gates confirmation-required actions such as `commit`, sends the prompt, and records `lastDispatch` as pending. It deliberately does not start/restart sessions, select skills/MCP, or auto-advance workflow phases.

`src/app/session-send.ts` is the separate app seam for direct ad hoc prompts. It trims and rejects blank or multiline prompt text, reads the selected ticket, requires an existing ticket session registry row, requires a sendable status (`running`, `waiting`, or `idle`), verifies the recorded tmux session exists, and then uses the same tmux buffer delivery helper. It does not create, attach, restart, mutate `features.yaml`, or write `lastDispatch`; immediate CLI/dashboard feedback is the delivery result.

`src/cli.ts` dispatches:

```text
wf-pi              open/switch/attach the stable dashboard tmux session
wf-pi dashboard    same as default
wf-pi tui          run the direct dashboard renderer in this terminal
wf-pi open-ticket <ticket-id>    open or attach the ticket Pi tmux session
wf-pi restart-ticket <ticket-id> <resume|new>  restart a ticket session with saved history or a new conversation
wf-pi dispatch <ticket-id> <action> [--yes]  send a workflow prompt to a live ticket session
wf-pi send <ticket-id> <prompt...>  send a one-line ad hoc prompt to a live ticket session
wf-pi open-plan <ticket-id>      print the resolved active plan path
wf-pi open-archive <ticket-id>   print the resolved history/archive path
wf-pi help         print usage
```

The built package binary at `dist/cli.js` is a tiny ESM wrapper generated by `scripts/link-cli.mjs`; it imports `dist/src/cli.js` and calls `main()`. Running `wf-pi dashboard`, `wf-pi open-ticket`, `wf-pi restart-ticket`, `wf-pi dispatch`, and `wf-pi send` requires tmux and reports a clear `wf-pi tui` alternative when tmux is unavailable. `wf-pi tui` runs without tmux for rendering and reads `agent-work/features.yaml` from the project checkout; its direct-send key still targets only already-live ticket tmux sessions.

## Navigation and flows

### Dashboard flow

```mermaid
stateDiagram-v2
    [*] --> Dashboard
    Dashboard --> TicketDetails: select ticket
    TicketDetails --> TicketSession: attach/open
    TicketSession --> Dashboard: tmux return key
    TicketDetails --> WorkflowAction: run stage action
    WorkflowAction --> Dashboard: refresh features/session state
```

### Implemented and planned keyboard model

Implemented in `wf-pi tui`:

| Key | Action |
| --- | --- |
| `p` | Open a one-line direct-send footer prompt for the selected ticket when it has a sendable live session. |
| `s` | Open the project Skills picker for the selected ticket's checkout. |
| `↑/↓`, `j/k` | Move within the Skills picker. |
| `←/→`, `Tab` | Switch Skills picker columns. |
| `Space` | Toggle the selected Skill. |
| printable text / Backspace | Filter or edit the Skills picker search. |
| `Enter` | Send the footer prompt or apply the Skills picker selection. |
| `Esc` | Cancel the footer prompt or Skills picker. |
| `Ctrl-C` | Exit the dashboard runner and restore raw terminal mode. |

Future dashboard direction, subject to refinement during UI implementation:

| Key | Action |
| --- | --- |
| `↑/↓` | Move ticket selection outside picker mode |
| `/` | Filter tickets |
| `enter` | Open or attach selected ticket session |
| `n` | Create ticket session |
| `r` | Restart selected ticket session |
| workflow keys | Dispatch selected workflow actions such as prime/execute/review |

## Design direction

The reference image lives at `agent-work/wf-pi-extension.png`. The dashboard should feel Pi-native but workflow-specific:

- Dense terminal UI optimized for ticket scanning.
- Left-heavy backlog list with visible status and priority.
- Right-side details panel for selected ticket, plan file, dependencies, and active session.
- Footer hints for tmux/session actions.
- Clear status colors:
  - pending: muted/neutral
  - in progress: accent/blue
  - blocked: warning/yellow
  - done: success/green
  - abandoned/superseded: dim

## Key patterns

- Keep parsing and view-model code pure and testable under `src/core/`.
- Keep terminal rendering pure and testable under `src/tui/`; pass in already-derived snapshots and runtime chrome values instead of doing I/O in render helpers.
- Keep tmux shelling centralized when introduced; do not scatter `tmux` command strings through UI code.
- Reuse Agent Hub infrastructure patterns from `../pi-command-center` where practical: tmux lifecycle, restart behavior, heartbeat extension, and dashboard return bindings. Use `docs/AGENT_HUB_FEATURES_TO_BORROW.md` as the detailed reuse map before porting Agent Hub-derived infrastructure.
- Do not extract a shared package until duplication with Agent Hub is concrete and stable.
- Prefer project-local workflow state. Global state should only store cross-project dashboard/session metadata.
- Let errors surface with clear messages; avoid silent fallbacks when workflow files are malformed.
- Keep UI rendering pure and width-safe; use Pi TUI helpers for truncation and keyboard matching.

## Build and test

```bash
npm install
npm test
npm run build
pi -e ./dist/src/extension/index.js
```

Pi extension command:

```text
/wf
```

`/wf` opens or refreshes the stable dashboard tmux session through the same launcher as `wf-pi dashboard`. When the extension runs inside a workflow-owned ticket session with `WF_PI_TICKET_ID` and `WF_PI_SESSION_ID`, Pi lifecycle events update `agent-work/tickets/<ticket-id>/heartbeat.json` and the existing matching `session.json` row.
