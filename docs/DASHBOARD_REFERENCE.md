# Workflow Dashboard UI Reference

This document explains the intended dashboard layout shown in `agent-work/pi-workflow-hub.png`. It is the durable reference for future epics that implement the Pi workflow dashboard.

Companion reference: [`AGENT_HUB_FEATURES_TO_BORROW.md`](AGENT_HUB_FEATURES_TO_BORROW.md) records which `pi-agent-hub` infrastructure should be ported, adapted, shared, deferred, or skipped.

## Purpose

The dashboard is a project-local command center for `agent-work/features.yaml`. It should let a developer or agent quickly answer:

- Which epics exist in the current project?
- Which tickets are pending, active, blocked, or complete?
- What is the selected ticket about?
- Which workflow artifact should be read next: feature metadata, active plan, or archived history?
- Which Pi/tmux sessions are active for the selected ticket?
- How do I attach, restart, or continue work on the selected ticket?

The UI borrows infrastructure ideas from Agent Hub (`../pi-command-center`, package name `pi-agent-hub`) but has a different product model: the primary navigation unit is the **workflow ticket**, grouped by **epic**, backed by `agent-work/features.yaml`.

## High-level layout

```text
┌──────────────┬──────────────────────────────┬──────────────────────────────────────┐
│ Epic sidebar │ Ticket list / epic tickets   │ Selected ticket detail column        │
│              │                              │                                      │
│              │                              │ ┌ General ticket info + artifact ┐  │
│              │                              │ ├ Feature/plan/history preview   ┤  │
│              │                              │ ├ Active agent session summary   ┤  │
│              │                              │ └ Ticket metadata summary        ┘  │
└──────────────┴──────────────────────────────┴──────────────────────────────────────┘
```

The screenshot currently contains some inherited Agent Hub labels. During implementation, remove dashboard labels that do not vary or do not add workflow meaning, especially the redundant `Agent` heading shown at the top of multiple panels.

## Current visual language

The live TUI should render as a cohesive dark, full-screen dashboard: the app surface spans every body cell, top/bottom chrome is dark, panes use subtle separators, and selected work is emphasized with a blue accent plus an elevated fill. Ticket rows should read as dense terminal cards rather than raw tables; the selected ticket gets a visible border/card treatment, while the detail pane uses compact section dividers for Summary, Workflow, Preview, Artifacts, Agent Sessions, Skills, MCP, and Metadata.

Semantic color remains an enhancement over readable text labels: ACTIVE/PENDING/BLOCKED/COMMITTED labels, workflow timelines, dependency state, and session state must still make sense when ANSI is stripped. Renderer styling should preserve background layers across foreground-color changes; foreground tokens should not reset the selected/card/app background unexpectedly.

## Current implemented TUI affordances

`wf-pi tui` currently supports the three-pane dashboard only on terminals at least 96 columns wide and 12 rows tall. Wider layouts use the `xl` tier at 120+ columns; 96–119 columns use the `lg` tier. Narrower or shorter terminals show resize guidance rather than a compact one-column dashboard.

Implemented normal-mode keys:

| Key | Behavior |
| --- | --- |
| `?` | Toggle the help/legend overlay; `?` or Esc closes it. |
| `↑/↓`, `j/k` | Move selected ticket within the current visible epic. |
| `←/→` | Move selected epic. |
| `c` | Toggle completed visibility and refresh dashboard data so completed-only epics can appear. |
| `/` | Open the compact ticket filter footer for search, status/stage, and model filters. |
| `x` | Clear active ticket filters. |
| `Enter` | Open, switch to, or attach the selected ticket's Pi/tmux session. |
| `r` | Open restart choices for the selected ticket: resume saved Pi history or start a new conversation. |
| `f` | Forget the selected ticket session after explicit `y` confirmation, clearing only operational session/heartbeat state. |
| `n` | Open a footer form to create a new pending ticket in `agent-work/features.yaml`. |
| `o` | Open the selected ticket's artifact in `$VISUAL` or `$EDITOR`, preferring an active plan and otherwise an archive/history artifact. |
| `p` | Open a one-line send prompt for the selected ticket's existing sendable live session. |
| `w` | Open workflow dispatch for the selected ticket's existing sendable live session. |
| `s` | Open the project Skills picker. |
| `m` | Open the project MCP server picker. |
| `q`, `Ctrl-C` | Exit the dashboard and restore raw terminal mode. |

The help overlay documents only implemented TUI keys, status labels, and workflow timeline grammar, including the compact filter footer.

The live TUI hides the terminal cursor while it owns the terminal and restores it on exit. `Enter` and `r` are dashboard-first session controls backed by the same open/restart session seams as the CLI; restart choices apply only to the selected ticket. `f` opens a selected-ticket forget confirmation footer for stale or unwanted sessions; only `y` confirms, Enter does not confirm, and cleanup stops the recorded live tmux session when possible while clearing only `session.json`/`heartbeat.json`. Ticket metadata, active plans, archived history, summaries, visual QA files, notes, logs, and other ticket scratch artifacts remain intact. The `o` artifact shortcut uses existing artifact action descriptors, prefers an enabled active plan over an enabled archive, and reports missing artifacts only as concise footer messages. Artifact paths remain in the selected-ticket `ARTIFACTS` section; the detail pane does not render persistent open/unavailable action labels. Create-ticket mode uses a compact footer form: `epic` is the id prefix and defaults to the selected epic unless the selection is `Ungrouped`, `desc` is required, and `priority` is displayed as max priority for that epic prefix + 1 unless edited. Enter appends an intentionally minimal `pending` row with `depends_on: []`, `created_at`, and `epic`, refreshes, and selects/confirms the created ticket; dependencies, references, steps, `it_works_when`, and other metadata are refined later in the ticket session or planning flow. Esc cancels. Workflow dispatch mode opens with the selected ticket's default next action from durable stage evidence and the loaded workflow definition, displays the action and optional one-line custom message before sending, and appends that custom message to the standard workflow prompt without replacing it. Actions marked `requiresConfirmation` in the workflow definition require Enter to arm confirmation, then `y` to confirm. If no sendable live session is available, footer copy points back to dashboard actions such as Enter to open or `r` to restart. Dispatch records pending session dispatch state only; it does not mutate `features.yaml`, plan/history metadata, or terminal ticket statuses. Filter mode uses printable text/Backspace to edit the active `search`, `status`, or `model` field, Tab or `↑/↓` to cycle fields, Enter to apply, `x` to clear filters, and Esc to cancel draft changes. Picker mode uses `↑/↓` or `j/k` to move, `←/→` or Tab to switch columns, Space to toggle, printable text/Backspace to filter, Enter to apply, and Esc to cancel. Send prompt mode uses printable text/Backspace to edit the one-line prompt, Enter to send, and Esc to cancel. In filter, picker, workflow dispatch, send, create, restart, and forget modes, normal dashboard keys are scoped to the active mode rather than firing global actions.

Empty and filtered states render explicit empty copy in the same three-pane structure: no epics, completed-hidden, filter-no-match, no visible tickets, missing preview/artifacts, and no active session are shown as section-level messages rather than blank panels.

## Panel 1: Epic sidebar

The leftmost bar lists epics available in the current project.

### Source

- `agent-work/features.yaml`
- `feature.epic` groups tickets into epics.
- Tickets without an `epic` value should appear in a clear fallback group such as `No epic` or `Ungrouped`.

### Default filtering

By default, hide epics where every ticket is complete or terminal.

Terminal statuses:

- `done`
- `abandoned`
- `superseded`

Recommended default:

- Hide fully terminal epics.
- Hide terminal tickets inside visible epics unless the user toggles completed visibility on.

Rationale: the dashboard should emphasize active decision-making. Completed work should be available but not consume default scan space.

### Completed visibility control

The live TUI exposes `c` as the normal-mode completed-toggle hotkey. Toggling completed visibility refreshes dashboard data so terminal tickets and completed-only epics can appear immediately.

Behavior:

| Mode | Epic visibility | Ticket visibility |
| --- | --- | --- |
| Default | Hide epics where all tickets are terminal | Hide terminal tickets inside visible epics |
| Show completed | Show all epics | Show all tickets |

### Epic row content

Each epic row should communicate enough state without becoming crowded:

- Epic name.
- Count of visible tickets.
- Active/in-progress count when nonzero.
- Optional done/total progress indicator when completed visibility is enabled.

Example:

```text
▶ auth        3 active  7 total
  workflow    1 active  4 total
  docs        2 pending
```

## Panel 2: Ticket list

The middle panel shows tickets for the selected epic, including status and operational state.

### Source

- `agent-work/features.yaml`
- Derived session registry or heartbeat state once implemented.
- Optional plan/history file existence checks.

### Ticket row content

The ticket list keeps the stable core order (`non-terminal`, status rank, unblocked, priority, original file order). Search/status/model filters narrow this ordered list; the live dashboard does not expose alternate sort modes.

When the selected epic has more ticket cards than fit in the available terminal height, the middle pane derives a viewport from the current row count and selected ticket id. The selected ticket remains visible when it is still in the filtered list, and an overflow line such as `showing 10-10/12  ↑9 ↓2` communicates hidden tickets without adding a scroll bar.

Each row should show:

- Selection marker.
- Ticket id.
- Status.
- Priority.
- Short description.
- Dependency/blocker signal if dependencies are incomplete.
- Current Pi session/model signal if a ticket session is active.
- Workflow artifact indicator when useful: has plan, has history, missing plan, etc.

The screenshot uses labels such as `codex` or `claude` as agent names. In this dashboard those labels should represent the **main model used by the Pi session**, not a generic agent identity. Examples:

- `opus`
- `sonnet`
- `gpt-5.5`
- `gpt-5.2`
- `o3`

If no live Pi session exists for the ticket, leave the model field empty or show a muted placeholder such as `—`.

### Status semantics

Status rendering uses user-facing grammar labels rather than raw `features.yaml` values:

| Status input | Display label | Meaning | Default visual tone |
| --- | --- | --- | --- |
| `pending` | `PENDING` | Ready or waiting to be started | neutral/muted |
| `in_progress` | `ACTIVE` | Active workflow ticket | accent/blue |
| `done` | `COMMITTED` | Completed and committed | success/green |
| `abandoned` | `ABANDONED` | Intentionally dropped | dim |
| `superseded` | `SUPERSEDED` | Replaced by another ticket | dim |
| blocked derived state | `BLOCKED` | Dependencies incomplete | warning/yellow |

`blocked` is not a canonical `features.yaml` status. It should be derived from `depends_on` references whose tickets are not terminal-successful. Terminal statuses take display precedence over derived blockers, so a terminal ticket never renders as `BLOCKED`.

Status filters and summary text should use the same display labels (`ACTIVE`, `COMMITTED`, etc.) to avoid leaking raw values such as `in_progress` into the UI. The filter parser accepts canonical feature statuses, workflow stages, and concise aliases such as `active` for `in_progress` and `committed` for `done`; ambiguous tokens are rejected instead of broadened silently.

Dashboard color is semantic rather than hard-coded per label. The TUI maps Pi theme tokens to status/timeline tones (`accent`, `success`, `warning`, `error`, `muted`, `dim`, `border`, `statusLineBg`) and preserves text labels so the dashboard remains understandable when ANSI styling is stripped. The live dashboard TUI can use the selected ticket's matching live-session `activeTheme`; dashboard tmux chrome uses project/global Pi theme settings, and ticket tmux chrome prefers the matching live heartbeat theme before project/global settings.

### Workflow stage semantics

The displayed workflow stage should come from durable project evidence, not live tmux/Pi session activity. Use the core stage model to classify tickets as `init`, `prime`, `plan`, `execute`, `review`, `reflect`, `commit`, `done`, or `blocked` from feature status, dependency blockers, `plan_file`, history paths, and explicit ticket-local phase hints. Show live session state separately in the active agent session summary.

### Workflow progress timeline

Ticket rows render the workflow stage as a deterministic node timeline with labels on the following row. The default labels match the rules workflow rail and intentionally exclude `NX`/`next-feature` because the dashboard timeline is per selected ticket, after work selection. Configured workflow actions may replace the label text/order, but the durable stage model remains the built-in wf-pi stage set:

```text
●────●────●────○────○────○
PR  PL  EX  RV  RF  CM
```

Default slot meanings:

| Slot | Meaning | Core stage mapping |
| --- | --- | --- |
| `PR` | Prime | `init`, `prime` |
| `PL` | Plan | `plan` |
| `EX` | Execute | `execute` |
| `RV` | Review | `review` |
| `RF` | Reflect | `reflect` |
| `CM` | Commit | `commit`, successful terminal `done` |

Rendering grammar:

- Filled nodes (`●`) show reached stages, including the current durable stage.
- Empty/dim nodes (`○`) show future, blocked, or dropped stages.
- Pending work with no durable artifact fills only the first/default `PR` node.
- Committed work fills all six nodes and shows a `✓` status badge.
- Abandoned or superseded work shows dim empty nodes and a `×` status badge.
- Blocked work shows dim empty nodes and a `!` status badge because blocked interrupts progress before the next durable phase.

Blocked timeline rendering does not show a separate last-durable-stage position.

### Sorting

Initial recommendation:

1. Non-terminal tickets first.
2. `in_progress` before `pending`.
3. Unblocked before blocked.
4. Lower `priority` number first.
5. Stable by feature file order as tie-breaker.

Do not reorder rows unexpectedly while the user is navigating. If live data refreshes, preserve selection by ticket id.

## Panel 3: Selected ticket detail column

The rightmost column is a stack of boxes for the selected ticket.

```text
┌ General ticket info + current artifact path ┐
├ Feature / plan / history preview            ┤
├ Active agent session summary                ┤
└ Ticket metadata summary                     ┘
```

### Box 3.1: General ticket info and artifact path

The top box shows high-signal identity and navigation information for the selected ticket.

It should include:

- Ticket id.
- Short description/title.
- Epic.
- Current status.
- Derived workflow stage.
- Current model/session label if active.
- Relevant artifact path.

Artifact path rules:

| Workflow moment | Path to show |
| --- | --- |
| Before planning | `agent-work/features.yaml` or no plan yet indicator |
| Planning / execution / review / reflect | `feature.plan_file`, usually under `agent-work/plans/` |
| Done / commit archive | archived history path, usually under `agent-work/history/` |

If the feature points at a missing file, show the expected path with a warning state instead of silently hiding it.

The selected-ticket detail keeps workflow status near the summary through the ticket header status chip and metadata/dependency rows. Live agent session state remains separate in the agent sessions section, so durable workflow status is not confused with tmux/Pi activity.

### Box 3.2: Feature / plan / history preview

The second box previews the content that best explains what the ticket is about and what should happen next.

Preview source depends on workflow stage:

| Stage | Preview content |
| --- | --- |
| Before `plan-md` | Feature YAML metadata from `agent-work/features.yaml`: description, dependencies, references, acceptance hints, notes, or other ticket-local fields. |
| During planning or implementation | Active Markdown plan from `feature.plan_file`. |
| During review/reflect | Active Markdown plan, preferably scrolled or summarized around current progress/checklist sections. |
| After commit/done | Archived historical plan or workflow record under `agent-work/history/`. |

This box is about **ticket substance**: what the work is, the plan, and implementation context. Avoid duplicating metadata that belongs in the bottom metadata box.

### Box 3.3: Active agent session summary

The third box summarizes live or recent activity for ticket-scoped Pi/tmux sessions.

It should include:

- Whether a ticket session exists.
- tmux session name.
- Pi session file if known.
- Main model name used by the session.
- Runtime state: stopped, starting, idle, running, waiting, error.
- Last heartbeat/update time.
- Optional unread/waiting indicator.
- Recent action summary if available.
- Project Skills summary when loaded: enabled count/names, `(project)` scope label, and `restart to apply` when a live session's launch snapshot differs from current project Skills.

This box answers: **what are the agents currently doing for this ticket, and do project Skills changes require a restart?**

For multi-session support, render one compact row per active session. If only one ticket-scoped Pi session is supported initially, keep the UI shaped so multiple rows can be added later without redesigning the whole detail column.

### Box 3.4: Ticket metadata summary

The bottom box contains operational metadata, not the full ticket story.

It should include:

- Priority.
- Created date.
- Completed date when present.
- Dependencies.
- Blocking / blocked-by state.
- References.
- Plan file path.
- History/archive path when present.
- Files touched or related files if known in future metadata.
- Project Skills state path or compact Skills count if it is more useful there than in the session summary.
- Any custom feature fields that are metadata-like rather than narrative.

This box should not repeat the full description, plan text, or step-by-step implementation content already shown in the preview box.

## Model labels vs agent labels

The dashboard should not present `codex`, `claude`, or similar strings as fixed agent identities unless they are truly the active runtime identity. In normal usage, the visible label should be the Pi session's primary model.

Examples:

```text
model: opus
model: sonnet
model: gpt-5.5
model: gpt-5.2
```

If provider and model are both useful, prefer a compact form:

```text
anthropic/opus
openai/gpt-5.5
```

Avoid redundant static `Agent` labels at panel tops.

## Completed-work visibility

Completed-work visibility is a first-class dashboard state.

### Default

```text
showCompleted = false
```

- Fully completed epics are hidden.
- Completed tickets are hidden within mixed epics.
- Counts should make hidden work discoverable, for example `3 visible · 5 done hidden` when space allows.

### Toggle on

```text
showCompleted = true
```

- All epics are shown.
- All tickets are shown.
- Terminal tickets should be visually dimmer than active work.

### Persistence

Initial implementation can keep this as in-memory UI state. Later versions may persist it in project-local dashboard state if users expect it to survive restarts.

## Selection and data refresh rules

- Preserve selected epic by epic id/name across refreshes.
- Preserve selected ticket by ticket id across refreshes.
- If the selected ticket becomes hidden due to completed filtering, move selection to the nearest visible ticket and show a short notification.
- If `features.yaml` changes on disk, refresh the dashboard without requiring restart.
- Malformed YAML should show an explicit error panel and keep the last valid snapshot visible if available.

## Mandatory visual QA gate

Future dashboard/TUI/UI workflow tickets must preserve visual evidence under `agent-work/tickets/<ticket-id>/` and pass the repo-local gate before review or commit handoff:

```bash
npm run visual:check -- <ticket-id>
```

Required evidence:

- a reference/target artifact, usually `agent-work/pi-workflow-hub.png` copied into `agent-work/tickets/<ticket-id>/` as a supported file such as `reference-target.png`;
- a before/current capture;
- an after/result capture;
- `visual-notes.md` describing the reference inspected, baseline/current state, after capture, comparison result, and intentional differences.

Prefer a real terminal PNG or equivalent image for visual-parity tickets. When native screenshot capture is unavailable in an automation environment, document the exact blocker and provide the closest image artifact, such as a PNG rendered from the tmux ANSI capture. Keep the ANSI/text captures too because they are useful diagnostics, but do not use ANSI/text alone to claim screenshot-level parity.

A non-hanging after-capture recipe is:

```bash
npm run build
SESSION=wf-pi-<ticket-id>-after
tmux kill-session -t "$SESSION" 2>/dev/null || true
tmux new-session -d -s "$SESSION" 'node dist/cli.js tui'
tmux resize-window -t "$SESSION" -x 150 -y 45
sleep 2
tmux capture-pane -t "$SESSION" -e -p > agent-work/tickets/<ticket-id>/after-live.ansi
tmux capture-pane -t "$SESSION" -p > agent-work/tickets/<ticket-id>/after-live.txt
tmux kill-session -t "$SESSION"
```

If a rendered PNG fallback is used, keep the renderer script or command in the ticket scratch directory and explain that it is fallback evidence, not proof that native screenshots always work.

If the gate is missing, was not run, or exits non-zero for a UI ticket, report `BLOCKED` instead of approving, committing, or marking the ticket done.

## Implementation notes for future epics

- Build a pure view model before building terminal rendering.
- Keep completed filtering and ticket sorting in pure functions with tests.
- Keep artifact-source selection in a pure function with tests:
  - feature metadata vs active plan vs archived history.
- Keep session/model labels separate from ticket data; they come from Pi/tmux heartbeat or registry state.
- Keep panel rendering width-safe with Pi TUI truncation helpers.
- Prefer small composable render functions for each box in the right column.
