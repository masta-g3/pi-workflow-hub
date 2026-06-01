# Pi Workflow Hub Structure

Pi Workflow Hub (`pi-workflow-hub`) is a Pi package for managing feature-driven agent work from a terminal dashboard. It reads the project-local `agent-work/features.yaml`, renders ticket/workflow state, opens a stable dashboard tmux session, spawns ticket-scoped Pi/tmux sessions, and persists heartbeat data for workflow-owned Pi sessions.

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
| MCP client | `@modelcontextprotocol/sdk` | Direct stdio/HTTP MCP tool registration inside ticket-scoped Pi sessions. |
| Tests | Node built-in test runner | Keeps dependencies small. |

Pi core packages (`@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui`, `@earendil-works/pi-ai`, `typebox`) are peer dependencies for package runtime compatibility and exact dev dependencies for local compilation.

## Architecture

```mermaid
flowchart TD
    User[User in terminal] --> Dashboard[wf-pi dashboard tmux session]
    Dashboard --> Features[agent-work/features.yaml]
    Dashboard --> Artifacts[agent-work/plans/history/tickets]
    Dashboard --> Registry[workflow session registry]
    Dashboard --> SubagentJobs[pi-tmux-subagents job metadata]
    Dashboard --> Skills[project .pi Skills state]
    Dashboard --> Mcp[project .pi MCP state]
    Dashboard --> Tmux[tmux controller]
    Skills --> TicketPi[Ticket-scoped Pi session]
    Mcp --> TicketPi
    Tmux --> TicketPi
    TicketPi --> Extension[wf Pi extension]
    Extension --> Heartbeat[session heartbeat/status]
    Heartbeat --> Dashboard
```

### Components

```text
pi-workflow-hub/
├── src/
│   ├── app/              # Dashboard/session orchestration that composes pure core helpers
│   ├── core/             # Pure parsing, workflow state persistence, names, and tmux command helpers
│   ├── extension/        # Pi extension entrypoint and commands
│   ├── skills/           # Project-scoped Skills catalog, state, and materialization helpers
│   ├── mcp/              # Project-scoped MCP catalog/state and direct tool registration helpers
│   ├── tui/              # Pure terminal dashboard layout/rendering helpers
│   ├── cli.ts            # wf-pi CLI dispatch and stable dashboard launcher entrypoint
│   └── index.ts          # Public exports
├── test/                 # Node test-runner tests
│   └── fixtures/         # Reusable realistic workflow/project/fake-boundary test fixtures
├── examples/
│   └── demo-workflow/    # Packaged minimal agent-work project for demo and smoke checks
├── docs/
│   ├── STRUCTURE.md      # Living architecture and onboarding guide
│   ├── USER_GUIDE.md     # Practical install, dashboard, workflow, session, Skills/MCP guide
│   ├── DEVELOPER_GUIDE.md # Maintainer guide, validation, and Agent Hub reuse summary
│   ├── DASHBOARD_REFERENCE.md
│   └── AGENT_HUB_FEATURES_TO_BORROW.md
├── agent-work/
│   ├── features.yaml     # This project's backlog; starts empty
│   ├── pi-workflow-hub.png # Reference dashboard screenshot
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
4. It reconciles ticket rows with workflow session state, safe subagent job metadata, project Skills, and project MCP state.
5. Ticket-session actions attach to existing ticket Pi sessions or create them with ticket-scoped context and snapshots of enabled project Skills/MCP IDs.
6. Workflow-owned Pi sessions report heartbeat/status data back to the dashboard extension layer when launched with the workflow session env contract, and the extension registers enabled direct MCP tools from the launch snapshot.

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

`plan_file: null` in YAML is treated the same as a missing plan file because backlog/workflow helpers can emit null for unplanned tickets; once parsed, the TypeScript model keeps `plan_file` as an optional string only.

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

Supported row mutations are intentionally limited to `status` and `plan_file`; `completed_at` is derived from status transitions and stamped as a local `YYYY-MM-DD` date. Plan files must be canonical forward-slash paths under `agent-work/plans/` or `agent-work/history/` with no empty, `.`, or `..` segments; `plan_file: null` removes the field.

`createFeatureTicket(path, { epic, description, priority? }, { expectedSourceHash? })` is the append boundary used by the dashboard create form. It validates a safe epic label, trims the required description, allocates the next `<epic>-NNN` id by parsing existing ids and comparing the captured epic exactly, defaults priority to max priority for that epic prefix + 1 when omitted, and appends a `pending` row with `depends_on: []`, `created_at`, and `epic`. It creates the parent directory before taking the lock so a fresh project can create its first backlog file. Writes are serialized with a same-directory `features.yaml.lock`, validate the file before and after mutation, and write through a temp-file rename. Passing a stale `expectedSourceHash` fails before writing.

Dashboard UI actions and workflow dispatch do not live in this module; they should call these helpers after separately deciding which workflow operation is allowed.

### Ticket artifact inventory

`src/core/artifacts.ts` resolves dashboard links for existing workflow artifacts without reading artifact contents. `readTicketArtifactInventory(projectRoot, ticket)` always includes `agent-work/features.yaml`, validates safe ticket ids, and accepts `plan_file` links only under `agent-work/plans/` or `agent-work/history/`; supported missing files are reported, while other project-relative `plan_file` values are reported as unsupported instead of linked.

The resolver scans only direct convention locations:

- `agent-work/plans/<ticket-id>.md`
- direct files in `agent-work/history/` whose basename contains the ticket id as a token
- direct children of `agent-work/tickets/<ticket-id>/`

Ticket scratch inventory excludes reserved operational entries (`session.json`, `heartbeat.json`, `session.lock`, `logs`). Summary files (`summary.md`, `summary.json`, `summary.log`) appear both as ticket scratch links and as summary links. The pure dashboard view model can receive inventories through `ResolveDashboardViewOptions.artifactsByTicketId`; session discovery, session actions, and workflow mutations are separate concerns.

`src/core/outcomes.ts` parses outcome summaries from selected history or summary artifacts without changing inventory resolution. It prefers the current existing history artifact, then the newest existing history link; if the current history path is missing and no other history exists, it reports that missing archive, otherwise it can use an existing summary link. It recognizes conservative Markdown headings such as `Outcome`, `Summary`, `Implemented*`, `Tests`, `Validation`, `Deferred`, and `Follow-up*`, ignores fenced code blocks, and returns parsed `outcome`, `completed`, and `deferred` lines or an explicit unparsed message. The dashboard receives this through `outcomeByTicketId`; render helpers never read artifact files.

`resolveTicketArtifactActions(inventory)` returns pure read-only action descriptors for `open-plan` and `open-archive`. Descriptors contain safe project-relative paths or disabled reasons only; unsupported absolute/traversing paths stay disabled. They do not include shell commands, do not mutate workflow state, and are used by CLI artifact commands rather than rendered as right-pane action labels.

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
    action: string; // safe workflow action id; may be a configured custom action
    status: "pending";
    dispatchedAt: number;
    promptSummary: string;
  };
  skills?: {
    statePath: string;
    names: string[];
    updatedAt?: number;
  };
  mcp?: {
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

`mcp` is the equivalent launch snapshot for project-scoped MCP servers: the project MCP state path and sorted enabled server IDs. The extension uses the launch env snapshot (`WF_PI_MCP`) as the authoritative runtime list, so changing project MCP state affects existing sessions only after an explicit restart.

`heartbeat.json` helpers validate schema, state vocabulary, ticket ID, optional session name, and optional active theme metadata. The Pi extension writes heartbeats only when `WF_PI_TICKET_ID` and `WF_PI_SESSION_ID` are present; it also maps heartbeats onto `session.json` only when an existing registry row has the matching workflow session ID. The extension never creates registry sessions because ticket-session launch owns tmux/session creation.

### Subagent job display rows

`src/core/subagent-jobs.ts` is the read-only compatibility boundary for optional `pi-tmux-subagents` control-plane artifacts. It is used only to display nested rows under an existing workflow-owned main session; it does not create, mutate, stop, restart, or clean up subagent jobs.

The jobs root is `$PI_TMUX_SUBAGENTS_DIR/jobs` when configured; otherwise it falls back to `<PI_CODING_AGENT_DIR or ~/.pi/agent>/pi-tmux-subagents/jobs`. The reader scans only immediate job directories and consumes only:

- `metadata.json` for safe row identity and explicit parent relationships
- `heartbeat.json` for live state when present and parseable
- `result.md` existence for completion hints; its contents are never read

Rows are project-scoped and relationship-scoped. A job is eligible only when `job.cwd` resolves to the dashboard project root, `job.id` and `job.parentId` are safe flat IDs, and the parent chain links explicitly to the selected ticket's main workflow session (`session.id` or `piSessionId`) or to another included subagent ID. The dashboard never attaches subagents by matching prompt text, task text, tmux names, ticket IDs in strings, result content, or cwd alone. Malformed external job files are skipped so optional global subagent state cannot break the project dashboard; project-local workflow registry and heartbeat files remain strict.

Subagent freshness is computed during dashboard refresh, not render. Fresh heartbeats (`starting`, `running`, `waiting`, `error`) are live for 60 seconds; older heartbeats are `stale` and are not counted live. `shutdown` is `done`. Missing heartbeat is `missing` unless a non-persistent job has a `result.md`, in which case it is shown as `done`; persistent jobs (`autoStopOnComplete: false`) are not marked done from `result.md` alone because the result can belong to an earlier turn. `liveSessionCount` counts only live statuses with `freshness: "fresh"`.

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

The same user config may define `workflow.actions` as a user-default workflow action list. A checked-in `agent-work/workflow.json` has higher precedence for that project. Workflow config is replacement-based, not deep-merged, so a configured `actions` array fully replaces the built-in default. Dashboard refresh watches project-local `agent-work/workflow.json`; user-global config changes are read on the next dashboard refresh or process restart but are not watched as an independent project fingerprint source.

When `skills.poolDirs` is missing or blank, discovery reads the default pool `$PI_CODING_AGENT_DIR/wf-pi/skills/pool` (or `~/.pi/agent/wf-pi/skills/pool`). Pool entries are directories containing `SKILL.md`; missing pool directories are treated as empty, while malformed config fails with path context.

Enabled project Skills live in the checkout, not in `agent-work/features.yaml` and not in individual ticket directories:

```text
<project>/.pi/sessions/skills.json   # v1 state: enabled names, source paths, materialized paths
<project>/.pi/skills/<name>/          # symlink or copied Skill directory consumed by Pi
```

`setProjectSkills(projectRoot, selections)` applies the picker state in one write. It prefers symlinks into the source Skill directory and falls back to recursive copy only when symlink creation is unavailable. Replacing or disabling a Skill refuses to remove paths outside `<project>/.pi/skills/<name>` and refuses unmanaged symlink targets, so a corrupt `skills.json` cannot delete arbitrary user files. Existing enabled Skills still appear in the picker even when their source pool is not currently configured, so users can inspect or remove stale attachments.

Skills are project-scoped in v1. The dashboard labels them as `(project)`, and all ticket sessions launched from the checkout see the same materialized `.pi/skills` directory. Running Pi sessions do not hot-reload Skills; changing the project selection shows `restart to apply` for live sessions whose launch snapshot differs from current project state.

### Project MCP attachment

`src/core/config.ts` and `src/mcp/config.ts` implement project-scoped MCP catalog and enablement state. Workflow MCP config is stored in the same workflow config file as Skills:

```json
{
  "version": 1,
  "mcp": {
    "catalogPath": "/path/to/mcp.json"
  }
}
```

When `mcp.catalogPath` is missing or blank, discovery reads the default catalog `$PI_CODING_AGENT_DIR/wf-pi/mcp.json` (or `~/.pi/agent/wf-pi/mcp.json`). Missing catalogs load as an empty catalog; malformed config/catalog/state fails with path context. Catalog server IDs and enabled IDs must be safe flat labels (`[A-Za-z0-9][A-Za-z0-9._-]*`) because they are displayed and passed in comma-separated launch env.

The MCP catalog is user-managed and read-only to the dashboard:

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

Enabled project MCP state lives in the checkout, not in `agent-work/features.yaml` and not in individual ticket directories:

```text
<project>/.pi/sessions/mcp.json   # v1 state: enabledServers[]
```

`setProjectMcpServers(projectRoot, enabledServers)` writes one sorted, de-duplicated state file and never removes filesystem content. Existing enabled server IDs still appear in the picker even when missing from the current catalog so users can inspect/remove stale selections; extension registration fails clearly if an enabled launch snapshot ID is absent from the catalog.

MCP is project-scoped in v1, parallel to Skills. The dashboard labels it as `(project)`, shows only server IDs/counts (not commands, args, env, headers, URLs, or tool details), and opens the picker with `m`. First ticket launch and explicit restarts snapshot enabled IDs into `session.json` and `WF_PI_MCP_*` env. Running Pi sessions do not hot-reload MCP tools; changing project MCP state shows `restart to apply` for live sessions whose launch snapshot differs from current project state. Direct stdio/HTTP MCP is supported through `@modelcontextprotocol/sdk`; pooled MCP daemon lifecycle is intentionally not part of wf-pi and `pool: true` servers are rejected/unsupported rather than started.

### Terminal dashboard rendering

`src/tui/layout.ts`, `src/tui/theme.ts`, `src/tui/dashboard-state.ts`, `src/tui/compose.ts`, `src/tui/workflow-view.ts`, and `src/tui/two-column-picker.ts` contain the pure terminal dashboard model, composition primitives, renderer, theme adapter, and shared Skills/MCP picker primitive. `dashboard-state.ts` is the home for UI-only dashboard state: completed visibility, text/status/model filters, selected epic/ticket ids, semantic navigation reducers, and resolved epic/ticket card rows. It consumes an existing `WorkflowSnapshot` plus optional injected model labels, artifact inventories, outcome summaries, ticket session rows, project Skills summaries, and project MCP summaries; it does not read files, inspect tmux, discover sessions, handle keyboard input, or run a live TUI loop.

`ResolveDashboardViewOptions` keeps runtime labels and detail data injectable. `modelByTicketId` supplies model labels used by ticket cards and model/text filters. `artifactsByTicketId`, `outcomeByTicketId`, `sessionsByTicketId`, `skillsByTicketId`, and `mcpByTicketId` supply selected-ticket detail data; `actionsByTicketId` can override artifact-derived actions for callers that already resolved them. Dashboard view totals include workflow-scope active/ready/blocked counts and state-scope hidden-completed/filter counts; epic rows keep workflow-scope ready/blocked counts alongside visible/hidden/filtered row counts. Selected ticket cards expose direct blocker reasons, parsed outcome data, Skills/MCP summaries, and pure artifact action descriptors for non-rendered open handling. Session rows use `WorkflowSessionStatus` plus UI-only `kind`, `depth`, `freshness`, and `statusNote` fields. Main rows may fall back to the ticket model label; subagent rows show their own model label or `—` so the dashboard does not invent child models. Outcome, session, Skills, and MCP text is shown in the selected-ticket detail pane but does not affect dashboard filtering; action descriptors are not rendered as right-pane labels.

The renderer consumes the resolved dashboard view plus injected chrome values such as source path, sync label, live count, optional footer mode, optional picker overlay, optional help overlay, optional workflow definition, and optional semantic `DashboardStyles`. It targets large terminals with a framed top status strip, responsive `xl`/`lg` three-pane body, padded epic rows, rounded selected ticket cards, filter/completed state indicators, evenly distributed footer hints, and resize banners for unsupported or too-short sizes. Supported dashboard body widths are `lg` (`96–119` columns) and `xl` (`>=120` columns) with at least 12 rows; narrower or shorter terminals render resize guidance rather than a compact dashboard. `compose.ts` centralizes width-safe rendering primitives: gutters, wrapped inner text, split rows, boxes, tables, checklists, bullets, and the fixed-width node timeline. Ticket cards use numbered rows, wrapped description previews with an ellipsis when clipped, a right metadata column, and a two-line `●/○` workflow timeline with default `PR PL EX RV RF CM` labels or configured action shorts injected by the app layer. The ticket pane derives its visible card viewport from current pane rows and selected ticket id; no scroll offset is persisted, so resizes and refreshes recompute a selected-visible slice and render a concise `showing start-end/total` hidden-count affordance when rows are clipped. The selected-ticket detail pane is a compact stack: ticket summary, parsed completed/deferred summary when available, artifact inventory summary, injected agent session table, project Skills/MCP summaries or compact empty integrations, and metadata. Footer hints advertise only implemented dashboard keys (`? help`, `↑↓/jk move`, `←→ epic`, `c completed`, `/ filter` or compact `/ find`, `x clear` when filters are active, `Enter open`, `r restart`, `R bulk`, `f forget`, `n new`, `o artifact`, `p send`, `s skills`, `m mcp`, `q/Ctrl-C quit` or compact `q quit`); unsupported resize screens show resize guidance instead of suppressed keys. `src/tui/theme.ts` maps Pi theme tokens to semantic dashboard styles; status/timeline tones remain text-backed and must stay readable when ANSI is stripped. Width-sensitive code is centralized through composition helpers and Pi TUI helpers (`visibleWidth`, `wrapTextWithAnsi`) and is tested with structural invariants, styled output, and CJK text instead of a live terminal.

### Dashboard refresh loop

`src/core/refresh.ts`, `src/app/dashboard-refresh.ts`, `src/app/refresh-watch.ts`, and `src/app/dashboard-tui.ts` connect project files to the renderer and implement normal dashboard navigation, direct-send, and project Skills/MCP picker keyboard flows. The pure refresh reducer tracks `init`, `synced`, `stale`, and `error` states and formats monochrome-safe sync labels such as `synced now`, `stale 1s`, and `error: <message>`. It has no filesystem or timer dependencies.

`readDashboardRefreshData(projectRoot, state)` reads one render-ready dashboard snapshot from the project: `agent-work/features.yaml`, workflow-stage artifact hints, ticket artifact inventories, outcome summaries, session registries, heartbeats, project Skills state, and project MCP state. It returns injected maps for the pure TUI state resolver and normalizes selection through `resolveDashboardView(...)`, so selected ticket IDs and filters survive refreshes when still visible and move only through existing nearest-visible rules. It compares each live session's Skills/MCP launch snapshots with current project state to derive `restart to apply` hints; pre-MCP live sessions without an MCP snapshot are stale when project MCP state is non-empty. Theme snapshots drive live dashboard/chrome styling but refresh does not derive theme restart-to-apply state; bulk restart can consume an injected `restartToApplyTheme` row flag if a future narrow theme comparison supplies one. When the selected ticket has a matching non-shutdown heartbeat, its `activeTheme` snapshot is exposed for dashboard styling; mismatched or shutdown heartbeat themes are ignored.

`refresh-watch.ts` uses deterministic polling instead of recursive `fs.watch`. It fingerprints `agent-work/features.yaml`, `.pi/sessions/skills.json`, `.pi/sessions/mcp.json`, direct files in `agent-work/plans/` and `agent-work/history/`, direct ticket directories under `agent-work/tickets/`, direct children of each discovered ticket directory, and safe subagent job files (`metadata.json`, `heartbeat.json`, and `result.md` stats) for jobs whose metadata resolves to the project root. Fingerprint changes mark the dashboard stale immediately and debounce reloads by default (`1000ms` poll interval, `250ms` debounce). Missing optional artifact directories, missing Skills/MCP state, and missing/malformed external subagent job roots are allowed; scanner errors for project-local workflow files surface as sync errors.

`dashboard-tui.ts` is a minimal redraw runner for `wf-pi tui`. It starts the watcher before the first data load so the fingerprint baseline covers startup edits, serializes refresh loads, preserves newer local navigation if an in-flight refresh completes after keyboard movement, keeps the current `DashboardState`, retains the last successful dashboard data during reload failures, renders an initial error screen when no snapshot has loaded yet, resolves Pi theme styling from the selected ticket's live `activeTheme` before project/global settings, runs a lightweight theme refresh interval that compares effective theme token keys and rerenders only when tokens change, periodically refreshes while session rows are present so live rows can become stale even when files stop changing, and clears/redraws stdout on successful or error state changes. File changes mark the internal refresh state stale, but once a good frame has rendered the runner keeps the last synced frame visible during the debounce window instead of flashing `stale 0s`. Implemented keyboard interactions are normal-mode ticket/epic navigation, selected-ticket session open/restart/forget, bulk restart for visible affected stale/apply-needed main sessions, completed visibility, ticket filtering, ticket creation, selected artifact opening, help, direct send, and project Skills/MCP editing: `↑/↓` and `j/k` move the selected ticket, `←/→` moves the selected epic, `c` toggles completed visibility and requests a refresh so completed-only epics can appear, `/` opens a compact filter footer for text/status/stage/model filters, `x` clears active filters, `Enter` opens/switches/attaches the selected ticket session through `openTicketSession`, `r` opens selected-ticket restart choices for saved-history resume or new conversation through `restartTicketSession`, `R` opens a confirmation for visible affected stale/apply-needed main sessions and restarts them without switching away from the dashboard while skipping running/starting sessions and reporting per-ticket failures without retrying failed resumes as new conversations, `f` opens a selected-ticket forget confirmation that requires `y` and clears only operational session/heartbeat state through `forgetTicketSession`, `n` opens a footer create-ticket form (`epic`, required `desc`, editable `priority`) that appends through `createFeatureTicket`, refreshes, and selects/confirms the created ticket, `o` opens the selected ticket artifact in `$VISUAL` or `$EDITOR` by preferring an enabled active plan action and otherwise an enabled archive action while keeping artifact paths in the `ARTIFACTS` section, `?` toggles a help/legend overlay on supported dashboard sizes, `p` opens a footer prompt for the currently selected ticket when that ticket has a sendable live session row, `s` loads the Skills catalog/state and opens a full-body two-column picker, `m` loads the MCP catalog/project state and opens the same picker titled `MCP servers for project`, and `q` exits. Help mode closes with `?` or Esc and suppresses normal dashboard actions while open. `Enter` creates/sends/applies in create/send/filter/picker modes but deliberately does not confirm forget or bulk restart; Tab or `↑/↓` cycles create/filter fields, Esc cancels forms/pickers/restart/bulk-restart/forget choices, and Ctrl-C exits globally. The runner hides the terminal cursor while active and restores cursor/raw terminal mode when stopped, when startup fails, when releasing terminal control to the editor opener or default session attach/switch operations, and when `q`/Ctrl-C/SIGINT/SIGTERM closes the runner. Escape sequences are tokenized so arrow keys drive normal navigation, create/filter field cycling, or picker selection and do not leak into prompts.

### Tmux command substrate and dashboard launcher

`src/core/names.ts`, `src/core/cli-command.ts`, `src/core/chrome.ts`, `src/core/tmux.ts`, `src/core/pi-process.ts`, and `src/core/extension-path.ts` define the workflow-specific terminal substrate. The stable dashboard tmux session is named `wf-pi`; ticket session names use the reserved `wf-pi-ticket-` prefix followed by the full stable workflow session ID, not the ticket ID and not a truncated ID. Ticket description changes only affect derived display titles; ticket ID migration is treated as a different ticket path in v1. The v1 registry enforces one active session per ticket and validates the recorded tmux name for that row; it does not scan other ticket registries or live tmux sessions. Tmux command generation is centralized and tested with fake executors, not live tmux:

- `cliTuiCommand({ nodePath, cliPath })` builds a quoted `node <current-cli> tui` command so dashboard creation does not recurse through a stale global `wf-pi` binary.
- `extensionDashboardCommand({ nodePath, extensionUrl })` derives `dist/cli.js` from the packaged extension path for the `/wf` command.
- `TmuxExec` is the injectable boundary for non-interactive tmux calls such as `hasTmux`, `sessionExists`, `newSession`, `killSession`, `switchClient`, return-key binding, chrome configuration, workflow prompt delivery, and direct prompt delivery.
- `attachSessionArgs(name)` centralizes outside-tmux attach arguments; `src/app/dashboard.ts` and `src/app/ticket-session.ts` own interactive spawn boundaries so tests can fake them.
- `sendTextToSession(name, text)` sends prompt text through a tmux buffer (`set-buffer`, `paste-buffer`, `send-keys Enter`) so prompts are not shell-quoted. Workflow dispatch may send multiline generated prompts; direct user sends are validated as one-line prompts before reaching tmux.
- Dashboard and ticket chrome use tmux-safe labels, derive colors from the same Pi theme tokens used by the TUI when available, and escape `#` format markers before placing project/ticket names in the status bar. While the dashboard TUI is alive inside tmux, theme token changes refresh dashboard and selected-ticket chrome from the same effective theme used for rendering.
- `buildPiArgs({ extensionPath, sessionFile })` launches ticket sessions with `pi --extension <path>` and adds `--session <file>` only for explicit saved-conversation resume restarts; Skills and MCP are attached through project state plus launch env/registry snapshots, not extra Pi args.
- `extensionPath(importMetaUrl)` resolves the built/linked workflow extension path used by ticket Pi launches.

`src/app/dashboard.ts` opens the stable dashboard session. If the session is missing, it creates a detached tmux session in the project checkout running the current CLI file in `tui` mode. From inside tmux it switches clients to `wf-pi`; outside tmux it runs `tmux attach-session -t wf-pi`. `dashboardEnv()` preserves `PI_CODING_AGENT_DIR` and sets `WF_PI_PROJECT_ROOT` for the dashboard process. Dashboard tmux chrome is initialized from project/global Pi theme settings before the TUI starts; once `dashboard-tui.ts` is alive it refreshes chrome from the full effective source order: selected live heartbeat `activeTheme`, project settings, global settings, built-in light/dark, and finally the dark token map.

`src/app/ticket-session.ts` opens and restarts ticket-scoped Pi sessions. `openTicketSession()` reads the selected ticket from `agent-work/features.yaml`, creates the first active `session.json` record for that ticket when missing, attaches to a live recorded `wf-pi-ticket-<workflow-session-id>` tmux session, and launches first-time Pi sessions in the project root with:

```text
WF_PI_PROJECT_ROOT=<project root>
WF_PI_TICKET_ID=<ticket id>
WF_PI_SESSION_ID=<workflow session id>
WF_PI_SKILLS_STATE_PATH=<project>/.pi/sessions/skills.json
WF_PI_SKILLS_COUNT=<enabled skill count>
WF_PI_SKILLS=<comma-separated enabled names, when non-empty>
WF_PI_MCP_STATE_PATH=<project>/.pi/sessions/mcp.json
WF_PI_MCP_COUNT=<enabled MCP server count>
WF_PI_MCP=<comma-separated enabled MCP server IDs, when non-empty>
PI_CODING_AGENT_DIR=<preserved when present>
pi --extension <resolved extension path>
```

First launch and explicit restarts read current project Skills/MCP state and store sorted name snapshots in the registry row. Attaching to an already-live recorded tmux session uses the stored row and does not reread current Skills/MCP state or hot-reload tools.

If a registry row exists but its tmux session is missing, `openTicketSession()` does not silently relaunch it; users must choose an explicit restart mode. `restartTicketSession()` keeps the existing registry row id/tmux name, stops any live tmux session, clears stale heartbeat data, refreshes the Skills/MCP snapshots, marks the row `starting`, and relaunches. Resume mode requires a readable saved Pi session file and runs `pi --extension <resolved extension path> --session <saved file>` while keeping Pi metadata. New-conversation mode clears `piSessionFile`, `piSessionId`, `acknowledgedAt`, model/provider, error, and pending dispatch metadata, then runs without `--session`. Launch failures mark the retained row `error` and keep the row available for the next explicit restart.

`forgetTicketSession()` is the selected-ticket recovery path for stale or unwanted operational state. It validates the ticket, takes the ticket session lock, stops the recorded live `wf-pi-ticket-*` tmux session when tmux is available and the session exists, writes an empty v1 registry, and removes `heartbeat.json`. Missing tmux or a missing recorded tmux session is non-fatal for local cleanup; malformed registry JSON and failed live tmux kill surface as errors without clearing state. It never deletes `agent-work/features.yaml`, active plans, archived history, Skills/MCP state, summaries, logs, visual QA files, notes, or other ticket scratch artifacts.

Outside tmux ticket-session open/restart attaches with `tmux attach-session -t <ticket session>`. Inside tmux it installs a guarded root `C-q` binding only for `wf-pi-ticket-*` sessions, switches the current client to the ticket session, and returns explicitly to the stable `wf-pi` dashboard session, recreating it with the current CLI `tui` command if needed. The binding stores and restores any previous `C-q` binding and refuses to replace a live foreign owner. Ticket session tmux chrome uses the centralized effective theme source order: matching live heartbeat `activeTheme`, then project settings, global settings, built-in light/dark, and finally the dark token map.

`src/core/workflow-definition.ts` centralizes the workflow action definition consumed by dispatch and dashboard rendering. The built-in default keeps the six rules-compatible ticket actions (`prime`, `plan-md`, `execute`, `review`, `reflect`, `commit`) with dashboard abbreviations `PR`, `PL`, `EX`, `RV`, `RF`, `CM`; `next-feature`/`NX` is intentionally not part of the default per-ticket dashboard progression. Optional config may replace the action list through `agent-work/workflow.json` or the user config's `workflow.actions`, using only action id, skill, label, short abbreviation, confirmation metadata, and `defaultForStages`. Durable workflow stages remain fixed (`init`, `prime`, `plan`, `execute`, `review`, `reflect`, `commit`, `done`, `blocked`) in this slice.

`src/core/workflow-actions.ts` builds phase-limited prompts from the loaded workflow definition. Default actions keep their explicit guards against non-selected phases, unsafe status completion, and unintended archive/commit work; custom actions use a conservative generic guard and do not support custom prompt templates. Optional caller messages are appended under a separate heading instead of replacing standard instructions. `src/app/workflow-dispatch.ts` is the app seam for selected-ticket workflow actions: it reads the loaded definition and ticket, rejects unknown actions and multiline custom messages, requires an existing registry row plus a sendable live session, gates confirmation-required actions, sends the prompt, and records `lastDispatch` as pending. It deliberately does not start/restart sessions, select skills/MCP, mutate `features.yaml`, mutate plan/history metadata, or auto-advance workflow phases.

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
wf-pi doctor       diagnose project, package, tmux, Pi, and ticket-session prerequisites
wf-pi --version    print the package version
wf-pi help         print usage
```

The workflow extension also registers MCP tools during workflow-owned ticket session startup. Registration is skipped outside workflow env (`WF_PI_TICKET_ID` and `WF_PI_SESSION_ID`). For workflow sessions, it reads enabled server IDs from `WF_PI_MCP`, loads the configured/default MCP catalog, opens direct stdio/HTTP clients for those IDs, registers namespaced Pi tools, closes opened clients on partial failure, and closes all clients on `session_shutdown`. MCP cleanup errors do not prevent the shutdown heartbeat from being written; they still surface after heartbeat cleanup.

The built package binary at `dist/cli.js` is a tiny ESM wrapper generated by `scripts/link-cli.mjs`; it imports `dist/src/cli.js`, calls `main()`, and reports CLI errors as concise `wf-pi: <message>` lines. Running `wf-pi dashboard`, `wf-pi open-ticket`, `wf-pi restart-ticket`, `wf-pi dispatch`, and `wf-pi send` requires tmux and reports a clear `wf-pi tui` alternative when tmux is unavailable. `wf-pi tui`, `wf-pi help`, `wf-pi --version`, and `wf-pi doctor` run without a tmux preflight. Artifact path commands read `agent-work/features.yaml` from the project checkout and report a clear missing-project diagnostic when it is absent; the direct-send key still targets only already-live ticket tmux sessions. `src/core/doctor.ts` powers the read-only diagnostic command: it checks project feature-file validity, built package files from the running CLI's package root, tmux/Pi availability, and stale ticket-session registry/heartbeat state without creating, killing, attaching, or switching tmux sessions.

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
| `?` | Toggle the help/legend overlay on supported dashboard sizes; close it with `?` or Esc. |
| `↑/↓`, `j/k` | Move selected ticket within the current visible epic. |
| `←/→` | Move selected epic. |
| `c` | Toggle completed visibility and refresh dashboard data so completed-only epics can appear. |
| `/` | Open the compact ticket filter footer for search, status/stage, and model filters. |
| `x` | Clear active ticket filters. |
| `Enter` | Open, switch to, or attach the selected ticket's Pi/tmux session. |
| `r` | Open restart choices for the selected ticket: resume saved Pi history or start a new conversation. |
| `R` | Confirm bulk restart of visible affected stale/apply-needed main sessions; running/starting sessions and subagent rows are skipped. |
| `f` | Open forget confirmation for the selected ticket session; `y` stops live tmux when present and clears only operational session/heartbeat state. |
| `n` | Open a footer create-ticket form; fields are `epic` (id prefix), `desc` (required), and `priority` (displayed default max+1 unless edited). |
| `o` | Open the selected ticket artifact in `$VISUAL` or `$EDITOR`, preferring an active plan and otherwise an archive/history artifact. |
| `p` | Open a one-line direct-send footer prompt for the selected ticket when it has a sendable live session. |
| `s` | Open the project Skills picker for the selected ticket's checkout. |
| `m` | Open the project MCP server picker for the selected ticket's checkout. |
| `q`, `Ctrl-C` | Exit the dashboard runner and restore cursor/raw terminal mode. |
| `↑/↓`, `j/k` | Move within the Skills/MCP picker. |
| `←/→`, `Tab` | Switch Skills/MCP picker columns. |
| `Space` | Toggle the selected Skill or MCP server. |
| printable text / Backspace | Edit the active create/send/filter footer field or filter the active picker search. |
| `Tab`, `↑/↓` | Cycle create-ticket or filter footer fields while that footer is active. |
| `Enter` | Create the ticket, send the footer prompt, apply filters, or apply the active picker selection. |
| `Esc` | Close help, cancel the create/send/workflow/filter/restart/bulk-restart/forget footer prompt, or cancel the active picker. |

No future dashboard key ideas are listed as implemented until they have live TUI support and tests.

## Design direction

The reference image lives at `agent-work/pi-workflow-hub.png`. The dashboard should feel Pi-native but workflow-specific:

- Dense terminal UI optimized for ticket scanning.
- Left-heavy backlog list with visible status and priority.
- Right-side details panel for selected ticket, plan file, dependencies, and active session.
- Footer hints only for implemented live TUI actions; future-key ideas stay documented separately until interactive support exists.
- The renderer paints its own dark app surface across the full terminal body so screenshots do not drift with a user's terminal background.
- Clear status colors:
  - pending: muted/neutral
  - in progress: accent/blue
  - blocked: warning/yellow
  - done: success/green
  - abandoned/superseded: dim

### Mandatory visual QA gate

Dashboard/TUI/UI workflow tickets require visual QA evidence under `agent-work/tickets/<ticket-id>/`: preserve a target/reference artifact, a before/current capture, an after/result capture, and `visual-notes.md` comparing the result with intentional differences. Accepted capture formats include PNG/JPG/WebP/GIF plus ANSI/text tmux captures when a non-interactive image capture is not practical. Before review or commit handoff, run:

```bash
npm run visual:check -- <ticket-id>
```

The gate fails if required artifact groups or comparison notes are missing. `dash-008` is the reference example. The default non-hanging terminal capture recipe is:

```bash
npm run build
SESSION=wf-pi-<ticket-id>-after
tmux kill-session -t "$SESSION" 2>/dev/null || true
tmux new-session -d -x 150 -y 45 -s "$SESSION" 'node dist/cli.js tui'
sleep 2
tmux capture-pane -t "$SESSION" -e -p -S -45 > agent-work/tickets/<ticket-id>/after-live.ansi
tmux capture-pane -t "$SESSION" -p -S -45 > agent-work/tickets/<ticket-id>/after-live.txt
tmux kill-session -t "$SESSION"
```

Use `before-*` filenames with the same recipe before visual changes when needed. Reviews should compare against the reference without overclaiming parity; intentional differences include not advertising unimplemented keys from the reference screenshot.

## Documentation map

- `README.md` is the front door: quick start, command cheat sheet, and links.
- `docs/USER_GUIDE.md` is the operator guide for install, dashboard usage, workflow actions, session lifecycle, Skills/MCP, doctor/smoke checks, and visual QA applicability.
- `docs/DEVELOPER_GUIDE.md` is the maintainer guide for module boundaries, state ownership, validation, and Agent Hub reuse summary.
- `docs/DASHBOARD_REFERENCE.md` is the dashboard layout/status/stage reference and visual QA gate.
- `docs/AGENT_HUB_FEATURES_TO_BORROW.md` is the detailed current/historical Agent Hub reuse map.

## Key patterns

- Keep parsing and view-model code pure and testable under `src/core/`.
- Keep terminal rendering pure and testable under `src/tui/`; pass in already-derived snapshots and runtime chrome values instead of doing I/O in render helpers.
- Keep tmux shelling centralized when introduced; do not scatter `tmux` command strings through UI code.
- Reuse Agent Hub infrastructure patterns from `../pi-command-center` where practical: tmux lifecycle, restart behavior, heartbeat extension, and dashboard return bindings. Use `docs/AGENT_HUB_FEATURES_TO_BORROW.md` as the detailed reuse map before porting Agent Hub-derived infrastructure.
- Do not extract a shared package until duplication with Agent Hub is concrete and stable.
- Prefer project-local workflow state. Global state should only store cross-project dashboard/session metadata.
- Let errors surface with clear messages; avoid silent fallbacks when workflow files are malformed.
- Keep UI rendering pure and width-safe; use Pi TUI helpers for truncation and keyboard matching.
- For TUI visual changes, verify both semantic renderer tests and a preserved before/after render artifact; exact full-screen golden snapshots are discouraged.

## Build and test

Tests use Node's built-in test runner. Durable helpers under `test/fixtures/` provide a compact representative workflow backlog (`tui`, `agents`, `telemetry`, `planner`), temporary project builders, and fake tmux boundaries. Fixture project helpers write under `mkdtemp(...)` and expose cleanup for tests to register with `t.after`; prefer these helpers for cross-boundary dashboard/session/CLI tests, and keep render assertions semantic rather than full-screen snapshots. Live tmux smoke coverage lives in `test/tmux-smoke.test.ts`, skips during normal `npm test`, and runs only through `npm run test:tmux-smoke` / `WF_PI_TMUX_SMOKE=1` with short command timeouts.

```bash
npm install
npm test
npm run build
npm run package:check
npm run package:smoke    # included in package:check; uses fake tmux/pi
npm run test:tmux-smoke  # optional; requires tmux
node dist/cli.js help
node dist/cli.js --version
node dist/cli.js doctor
pi -e ./dist/src/extension/index.js
```

Pi extension command:

```text
/wf
```

`npm run package:check` runs the test suite, asserts the dry-run packed package contains the CLI wrapper, built source, Pi extension metadata targets, docs, `examples/demo-workflow`, and reference image while excluding source, tests, node_modules, and root ticket work artifacts, then runs deterministic packed-package smoke with fake `tmux`/`pi` binaries. The smoke installs the tarball into a temporary copy of `examples/demo-workflow` and checks `wf-pi help`, `--version`, `open-plan demo-002`, and `doctor`.

`/wf` opens or refreshes the stable dashboard tmux session through the same launcher as `wf-pi dashboard`. When the extension runs inside a workflow-owned ticket session with `WF_PI_TICKET_ID` and `WF_PI_SESSION_ID`, Pi lifecycle events update `agent-work/tickets/<ticket-id>/heartbeat.json` and the existing matching `session.json` row.
