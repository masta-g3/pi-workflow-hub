import { buildWorkflowSnapshot, parseFeaturesYaml, type BuildWorkflowSnapshotOptions, type FeatureTicket } from "../../src/core/features.js";

export const fixtureTicketIds = {
  completedTui: "tui-001",
  activeSession: "agents-001",
  blockedTelemetry: "telemetry-001",
  readyAction: "planner-001",
} as const;

export const workflowFeaturesYaml = `
- id: tui-001
  status: done
  description: Build dashboard shell and render layout
  priority: 1
  depends_on: []
  created_at: '2026-05-30'
  completed_at: '2026-05-31'
  epic: tui
  plan_file: agent-work/history/20260531_tui-001.md
  references:
  - docs/DASHBOARD_REFERENCE.md
- id: agents-001
  status: in_progress
  description: Keep ticket Pi session state visible from the dashboard
  priority: 1
  depends_on:
  - tui-001
  created_at: '2026-05-30'
  completed_at: null
  epic: agents
  plan_file: agent-work/plans/agents-001.md
  references:
  - agent-work/plans/sess-000.md
- id: telemetry-001
  status: pending
  description: Show heartbeat, model, and stale session indicators
  priority: 2
  depends_on:
  - agents-001
  created_at: '2026-05-30'
  completed_at: null
  epic: telemetry
  steps:
  - It works when stale session metadata is visible.
- id: planner-001
  status: pending
  description: Dispatch plan and execute workflow actions safely
  priority: 1
  depends_on:
  - tui-001
  created_at: '2026-05-31'
  completed_at: null
  epic: planner
  plan_file: agent-work/plans/planner-001.md
  it_works_when: Dashboard actions send prompts to the selected ticket session.
`;

export function workflowFeatureTickets(): FeatureTicket[] {
  return parseFeaturesYaml(workflowFeaturesYaml);
}

export function workflowSnapshot(options: BuildWorkflowSnapshotOptions = {}) {
  return buildWorkflowSnapshot(workflowFeatureTickets(), options);
}

export function fullWorkflowSnapshot() {
  return workflowSnapshot({ showCompleted: true });
}
