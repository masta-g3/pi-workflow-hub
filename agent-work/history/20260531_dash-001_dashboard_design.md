**Feature:** dash-001 → Design the workflow dashboard information architecture and terminal component plan with `frontend-designer`.

## Outcome

Created an implementation-ready design package for the `wf-pi` workflow dashboard. The ticket stayed design-only: no production TUI, controller, source, or test modules were implemented.

The design defines how future dashboard tickets should render and test the terminal experience for `agent-work/features.yaml` tickets, using ticket-first workflow state and optional session/runtime overlays.

## Delivered design contract

### Information architecture

- Dashboard state is ticket-first:
  - `WorkflowSnapshot` from `src/core/features.ts` is the canonical ticket/epic input.
  - Future session/heartbeat rows are injected by ticket id and are not stored in `features.yaml`.
  - Artifact preview text is read by a controller and passed into pure render functions.
- Selection is preserved by stable ids:
  - selected epic by `epic.id`
  - selected ticket by `ticket.ticket.id`
  - detail preview scroll/box state separately
- Refresh behavior keeps selection where possible and shows a notice when filtering/completion state hides the selected row.

### Responsive terminal layout

Defined width tiers and behavior:

| Tier | Width | Layout |
| --- | --- | --- |
| `xl` | `>= 120` | 3-pane: epic sidebar, ticket list, detail column |
| `lg` | `96..119` | compressed 3-pane |
| `md` | `72..95` | 2-pane: tickets + detail, epic breadcrumb |
| `sm` | `48..71` | 1-pane paged view, `tab` cycles panes |
| `xs` | `< 48` | resize banner |

Height below 12 rows renders a “Resize taller” banner. If width and height both fail, width takes precedence. Fixture coverage includes both `44x10` and `80x10` resize cases.

### Component plan

Planned pure render functions and component contracts:

- `renderTopStrip` — dashboard title, source path, sync status, live session count.
- `renderEpicList` — epic rows, active counts, terminal dimming, completed visibility.
- `renderTicketList` / ticket cards — ordinal, id, priority, description, workflow timeline, model/date right rail, blocked signal, selected accent bar.
- `renderDetail` — identity/artifact, feature/plan/history preview, agent sessions table, metadata summary.
- `renderFooter` — keyboard hints with width-based degradation.

Render functions should be pure and width-safe. File I/O, session registry reads, and artifact existence checks belong in controller/refresh code. `WorkflowArtifact.missing` is a future controller overlay, not currently produced by `selectWorkflowArtifact()`.

### Status and workflow grammar

Ticket statuses:

| Status | Badge | Tone |
| --- | --- | --- |
| `pending` | `PENDING` | muted |
| `in_progress` | `ACTIVE` | accent |
| `done` | `COMMITTED ✓` | success |
| `abandoned` | `ABANDONED` | dim |
| `superseded` | `SUPERSEDED` | dim |
| derived blocked | `BLOCKED` | warning |

Session runtime statuses use compact symbols: running `●`, waiting `◐`, idle `○`, starting `◌`, error `×`, stopped `–`.

Workflow timeline contract:

```text
I──P──E──R──F──C
```

Mapping: `I` = prime/init, `P` = plan-md, `E` = execute, `R` = review, `F` = reflect, `C` = commit. Full stage derivation is deferred to `dash-005`.

### Keyboard model

Planned keys:

| Key | Action |
| --- | --- |
| `↑/↓`, `k/j` | move selection in focused list |
| `←/→`, `tab` / `shift+tab` | move pane focus |
| `enter` | open/attach selected ticket session |
| `a` / `n` | spawn/create ticket session |
| `e` | continue selected ticket’s next workflow action |
| `/` | filter |
| `esc` | clear/exit filter |
| `c` | toggle completed visibility |
| `r` | refresh dashboard snapshot |
| `[`/`]`, `pgup`/`pgdn` | scroll detail preview |
| `o` | open archive when available |
| `p` | open plan / context plan-stage action |
| `?` | help overlay |
| `q` | quit / return |

### Theme contract

Use Pi-native theme tokens only; no raw ANSI or scattered hex values in render code.

Tokens: `accent`, `success`, `warning`, `error`, `muted`, `dim`, `text`, `border`, `statusLineBg`.

Rendering should provide `plainStyles()` for snapshot tests.

### Acceptance fixture matrix

Planned fixture coverage for downstream render tests includes:

- 3-pane, compressed 3-pane, 2-pane, 1-pane, and resize banners.
- Empty, missing, malformed, all-terminal, completed-visible, filtered, and no-match states.
- Blocked dependencies, missing artifacts, active sessions, Unicode/CJK long descriptions, and selection reconciliation after refresh.

## Downstream handoff

- `dash-002`: shell/grid/top strip/footer.
- `dash-003`: epic list, ticket cards, navigation/filter/completed toggle.
- `dash-004`: detail boxes and injected previews/session rows.
- `dash-005`: timeline/status grammar and stage derivation.
- `dash-006`: help, legends, empty/error/narrow states.
- `dash-007`: theme/chrome polish and optional selected-card box frame.

Future module placement:

```text
src/
  app/controller.ts          # selection, filter, refresh, stale snapshot handling
  core/workflow-model.ts     # pure derivations if split from features.ts
  tui/layout.ts              # width-safe helpers only
  tui/theme.ts               # dashboardStyles/plainStyles token mapping
  tui/workflow-view.ts       # pure dashboard rendering

test/
  workflow-model.test.ts
  workflow-view.test.ts
  dashboard-controller.test.ts
```

## Specialist involvement

- `frontend-designer` was used during plan-md for UI/UX planning.
  - Job: `56a96792-6b51-42c9-9375-c822c5181ce2`
  - Accepted: information architecture, responsive grid, component contracts, status grammar, keyboard model, theme plan, resize behavior, fixture matrix, and deferred/polish tradeoffs.
- `plan-critic` reviewed the draft plan.
  - Job: `fc4ff7ce-99e7-4628-8048-ea35493af51e`
  - Accepted: context-file scope correction, `src/core/` placement for pure model derivation, and reserving `e` for future continue workflow action.
- `frontend-designer` was re-involved during execute for implementation-readiness verification.
  - Successful job: `13c7f248-8477-4270-8071-1d0b6aa40ca1`
  - Sign-off: yes, implementation-ready and design-only.
  - Accepted: resize precedence, controller-owned artifact missing checks, future `WorkflowSession` ownership, concrete pre-plan preview fields, and workflow stage label mapping.

## Validation

- `features_yaml.sh get dash-001 --output json` confirmed `status: in_progress` during execute and the tracked plan file.
- `npm run build` passed during execute and review.
- `git diff --check` passed.
- Review confirmed only `agent-work/features.yaml` and this design package changed before commit.
- Reflection made no durable docs changes because this archive is the durable design deliverable and current docs already describe the product direction at the right level.
