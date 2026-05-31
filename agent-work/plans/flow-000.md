# flow-000 Ticket Workflow Functionality
Goal: make the dashboard understand and operate the feature workflow from `agent-work/` artifacts.
Scope: stage detection, artifact resolution, workflow actions, status mutation, blockers, completed filtering inputs, and refresh/sync.
Constraints: use existing workflow file conventions; avoid hidden fallback paths; preserve human-readable YAML.
Reference: `docs/DASHBOARD_REFERENCE.md` defines artifact preview and completed-work semantics.
Features:
- flow-001: derive workflow stage from feature rows, plan files, history files, and ticket artifacts.
- flow-002: resolve plan/history/ticket artifact paths and expose them to the dashboard.
- flow-003: dispatch prime→plan→execute→review→reflect→commit prompts into ticket sessions.
- flow-004: safely mutate `features.yaml` status and plan fields through deterministic helpers.
- flow-005: compute dependency blockers and next-ticket recommendations.
- flow-006: render archive/outcome data and wire open-plan/open-archive actions.
- flow-007: implement file watching/refresh sync with stale/error indicators.
