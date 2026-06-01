import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildWorkflowSnapshot,
  deriveWorkflowTickets,
  isSuccessfulStatus,
  isTerminalStatus,
  parseFeaturesYaml,
  selectWorkflowArtifact,
} from "../src/core/features.js";
import { fixtureTicketIds, fullWorkflowSnapshot, workflowFeatureTickets, workflowSnapshot } from "./fixtures/features.js";

test("parses an empty feature backlog", () => {
  assert.deepEqual(parseFeaturesYaml("[]\n"), []);
  assert.deepEqual(parseFeaturesYaml("\n"), []);
});

test("parses canonical feature rows with known optional fields", () => {
  const features = parseFeaturesYaml(`
- id: wf-001
  status: pending
  description: Build dashboard shell
  priority: 1
  depends_on:
  - infra-001
  created_at: '2026-05-30'
  completed_at: null
  epic: dash
  plan_file: agent-work/plans/wf-001.md
  references:
  - docs/STRUCTURE.md
  steps:
  - It works when the shell loads.
  it_works_when: It works when the shell loads.
- id: infra-001
  status: done
  description: Foundation
  priority: 2
  depends_on: []
`);

  assert.deepEqual(features[0], {
    id: "wf-001",
    status: "pending",
    description: "Build dashboard shell",
    priority: 1,
    depends_on: ["infra-001"],
    created_at: "2026-05-30",
    completed_at: null,
    epic: "dash",
    plan_file: "agent-work/plans/wf-001.md",
    references: ["docs/STRUCTURE.md"],
    steps: ["It works when the shell loads."],
    it_works_when: "It works when the shell loads.",
  });
});

test("parses null plan_file as missing", () => {
  const features = parseFeaturesYaml(`
- id: wf-001
  status: pending
  description: Build dashboard shell
  priority: 1
  depends_on: []
  plan_file: null
`);

  assert.equal(features[0]?.plan_file, undefined);
});

test("rejects syntactically malformed YAML with the source label", () => {
  assert.throws(
    () => parseFeaturesYaml("- id: wf-001\n  status: [pending\n", { path: "custom/features.yaml" }),
    /custom\/features\.yaml.*YAML/i,
  );
});

test("rejects non-sequence feature files", () => {
  assert.throws(() => parseFeaturesYaml("id: wf-001\n"), /root-level sequence/);
});

test("rejects non-object feature rows", () => {
  assert.throws(() => parseFeaturesYaml("- wf-001\n"), /agent-work\/features\.yaml\[0\] must be an object/);
});

test("rejects missing and invalid required fields with field-specific messages", () => {
  assert.throws(
    () =>
      parseFeaturesYaml(`
- status: pending
  description: Missing id
  priority: 1
  depends_on: []
`),
    /\[0\]\.id must be a non-empty string/,
  );

  assert.throws(
    () =>
      parseFeaturesYaml(`
- id: wf-001
  status: pending
  description: Missing depends_on
  priority: 1
`),
    /\[0\]\.depends_on must be an array of strings/,
  );

  assert.throws(
    () =>
      parseFeaturesYaml(`
- id: wf-001
  status: pending
  description: Bad priority
  priority: high
  depends_on: []
`),
    /\[0\]\.priority must be a finite number/,
  );
});

test("rejects invalid status values with accepted statuses", () => {
  assert.throws(
    () =>
      parseFeaturesYaml(`
- id: wf-001
  status: blocked
  description: Bad status
  priority: 1
  depends_on: []
`),
    /status must be one of pending, in_progress, done, abandoned, superseded/,
  );
});

test("rejects duplicate ids", () => {
  assert.throws(
    () =>
      parseFeaturesYaml(`
- id: wf-001
  status: pending
  description: First
  priority: 1
  depends_on: []
- id: wf-001
  status: pending
  description: Duplicate
  priority: 2
  depends_on: []
`),
    /duplicate feature id "wf-001"/,
  );
});

test("rejects unknown dependency ids", () => {
  assert.throws(
    () =>
      parseFeaturesYaml(`
- id: wf-001
  status: pending
  description: Unknown dependency
  priority: 1
  depends_on:
  - missing-001
`),
    /depends_on\[0\] references unknown feature id "missing-001"/,
  );
});

test("derives terminal, successful, and blocked ticket state", () => {
  assert.equal(isTerminalStatus("done"), true);
  assert.equal(isTerminalStatus("abandoned"), true);
  assert.equal(isTerminalStatus("superseded"), true);
  assert.equal(isTerminalStatus("pending"), false);
  assert.equal(isSuccessfulStatus("done"), true);
  assert.equal(isSuccessfulStatus("abandoned"), false);
  assert.equal(isSuccessfulStatus("superseded"), false);

  const snapshot = buildWorkflowSnapshot(
    parseFeaturesYaml(`
- id: done-001
  status: done
  description: Done dependency
  priority: 1
  depends_on: []
- id: pending-001
  status: pending
  description: Pending dependency
  priority: 1
  depends_on: []
- id: abandoned-001
  status: abandoned
  description: Abandoned dependency
  priority: 1
  depends_on: []
- id: child-001
  status: pending
  description: Child
  priority: 1
  depends_on:
  - done-001
  - pending-001
  - abandoned-001
`),
  );

  const child = snapshot.tickets.find((ticket) => ticket.ticket.id === "child-001");
  assert.deepEqual(child?.blockedBy, ["pending-001", "abandoned-001"]);
  assert.equal(child?.blocked, true);
  assert.equal(child?.blockedByMissing.length, 0);
});

test("derives empty next work summary for an empty snapshot", () => {
  assert.deepEqual(buildWorkflowSnapshot([]).nextWork, {
    activeCount: 0,
    readyCount: 0,
    blockedCount: 0,
    recommendedTicketId: undefined,
    suggestedPlanFile: undefined,
  });
});

test("derives helper-compatible next work counts, recommendations, and blocker reasons", () => {
  const snapshot = buildWorkflowSnapshot(
    parseFeaturesYaml(`
- id: done-dep
  status: done
  description: Done dependency
  priority: 1
  depends_on: []
  completed_at: '2026-05-31'
  epic: flow
- id: pending-dep
  status: pending
  description: Pending dependency
  priority: 9
  depends_on: []
  created_at: '2026-05-30'
  epic: flow
- id: active-dep
  status: in_progress
  description: Active dependency
  priority: 9
  depends_on: []
  created_at: '2026-05-30'
  epic: flow
- id: abandoned-dep
  status: abandoned
  description: Abandoned dependency
  priority: 1
  depends_on: []
  completed_at: '2026-05-31'
  epic: flow
- id: superseded-dep
  status: superseded
  description: Superseded dependency
  priority: 1
  depends_on: []
  completed_at: '2026-05-31'
  epic: flow
- id: ready-ticket
  status: pending
  description: Ready despite done dependency
  priority: 1
  depends_on:
  - done-dep
  created_at: '2026-05-29'
  epic: flow
- id: active-current
  status: in_progress
  description: Active work beats ready work
  priority: 8
  depends_on: []
  created_at: '2026-05-30'
  epic: flow
- id: blocked-child
  status: pending
  description: Blocked by direct dependency states
  priority: 1
  depends_on:
  - done-dep
  - pending-dep
  - active-dep
  - abandoned-dep
  - superseded-dep
  created_at: '2026-05-30'
  epic: flow
`),
  );

  assert.deepEqual(snapshot.nextWork, {
    activeCount: 2,
    readyCount: 2,
    blockedCount: 1,
    recommendedTicketId: "active-current",
    suggestedPlanFile: "agent-work/plans/active-current.md",
  });

  const flow = snapshot.epics.find((epic) => epic.id === "flow");
  assert.equal(flow?.readyCount, 2);
  assert.equal(flow?.blockedCount, 1);

  const blocked = snapshot.tickets.find((ticket) => ticket.ticket.id === "blocked-child");
  assert.deepEqual(blocked?.blockedBy, ["pending-dep", "active-dep", "abandoned-dep", "superseded-dep"]);
  assert.deepEqual(blocked?.blockerReasons, [
    { id: "pending-dep", missing: false, status: "pending", description: "Pending dependency" },
    { id: "active-dep", missing: false, status: "in_progress", description: "Active dependency" },
    { id: "abandoned-dep", missing: false, status: "abandoned", description: "Abandoned dependency" },
    { id: "superseded-dep", missing: false, status: "superseded", description: "Superseded dependency" },
  ]);
});

test("preserves missing dependency blocker reasons for programmatic tickets", () => {
  const tickets = deriveWorkflowTickets([
    {
      id: "missing-child",
      status: "pending",
      description: "Blocked by missing dependency",
      priority: 1,
      depends_on: ["missing-dep"],
    },
  ]);

  assert.deepEqual(tickets[0]?.blockedByMissing, ["missing-dep"]);
  assert.deepEqual(tickets[0]?.blockerReasons, [{ id: "missing-dep", missing: true }]);
});

test("sorts ready recommendations like the workflow helper", () => {
  const snapshot = buildWorkflowSnapshot(
    parseFeaturesYaml(`
- id: ready-b
  status: pending
  description: Same key sorts by id second
  priority: 2
  depends_on: []
  created_at: '2026-05-30'
- id: ready-float
  status: pending
  description: Float priority falls back after integer priorities
  priority: 1.5
  depends_on: []
  created_at: '2026-05-01'
- id: ready-a
  status: pending
  description: Same key sorts by id first
  priority: 2
  depends_on: []
  created_at: '2026-05-30'
`),
  );

  assert.deepEqual(snapshot.nextWork, {
    activeCount: 0,
    readyCount: 3,
    blockedCount: 0,
    recommendedTicketId: "ready-a",
    suggestedPlanFile: "agent-work/plans/ready-a.md",
  });
});

test("groups tickets into epics, filters completed work, and sorts visible rows", () => {
  const tickets = parseFeaturesYaml(`
- id: infra-done
  status: done
  description: Completed infra
  priority: 1
  depends_on: []
  epic: infra
- id: infra-blocker
  status: pending
  description: Pending dependency
  priority: 9
  depends_on: []
  epic: infra
- id: infra-blocked
  status: pending
  description: Blocked infra
  priority: 1
  depends_on:
  - infra-blocker
  epic: infra
- id: infra-active
  status: in_progress
  description: Active infra
  priority: 5
  depends_on: []
  epic: infra
- id: infra-ready
  status: pending
  description: Ready infra
  priority: 2
  depends_on: []
  epic: infra
- id: docs-done
  status: superseded
  description: Terminal docs
  priority: 1
  depends_on: []
  epic: docs
- id: misc-001
  status: pending
  description: Missing epic
  priority: 1
  depends_on: []
- id: misc-002
  status: pending
  description: Blank epic
  priority: 2
  depends_on: []
  epic: "   "
`);

  const snapshot = buildWorkflowSnapshot(tickets);
  assert.deepEqual(
    snapshot.epics.map((epic) => epic.id),
    ["infra", "Ungrouped"],
  );

  const infra = snapshot.epics.find((epic) => epic.id === "infra");
  assert.equal(infra?.totalCount, 5);
  assert.equal(infra?.visibleCount, 4);
  assert.equal(infra?.terminalCount, 1);
  assert.equal(infra?.activeCount, 1);
  assert.equal(infra?.pendingCount, 3);
  assert.deepEqual(
    infra?.visibleTickets.map((ticket) => ticket.ticket.id),
    ["infra-active", "infra-ready", "infra-blocker", "infra-blocked"],
  );

  const ungrouped = snapshot.epics.find((epic) => epic.id === "Ungrouped");
  assert.deepEqual(
    ungrouped?.visibleTickets.map((ticket) => ticket.ticket.id),
    ["misc-001", "misc-002"],
  );

  const withCompleted = buildWorkflowSnapshot(tickets, { showCompleted: true });
  assert.deepEqual(
    withCompleted.epics.map((epic) => epic.id),
    ["infra", "docs", "Ungrouped"],
  );
  assert.deepEqual(
    withCompleted.epics.find((epic) => epic.id === "docs")?.visibleTickets.map((ticket) => ticket.ticket.id),
    ["docs-done"],
  );
});

test("fixture workflow backlog parses realistic epics and progression", () => {
  const tickets = workflowFeatureTickets();
  assert.deepEqual(tickets.map((ticket) => ticket.id), [
    fixtureTicketIds.completedTui,
    fixtureTicketIds.activeSession,
    fixtureTicketIds.blockedTelemetry,
    fixtureTicketIds.readyAction,
  ]);

  const hiddenCompleted = workflowSnapshot();
  assert.deepEqual(
    hiddenCompleted.epics.map((epic) => epic.id),
    ["agents", "telemetry", "planner"],
  );
  assert.deepEqual(hiddenCompleted.nextWork, {
    activeCount: 1,
    readyCount: 1,
    blockedCount: 1,
    recommendedTicketId: fixtureTicketIds.activeSession,
    suggestedPlanFile: `agent-work/plans/${fixtureTicketIds.activeSession}.md`,
  });

  const full = fullWorkflowSnapshot();
  assert.deepEqual(
    full.epics.map((epic) => epic.id),
    ["tui", "agents", "telemetry", "planner"],
  );
  assert.equal(full.tickets.find((ticket) => ticket.ticket.id === fixtureTicketIds.completedTui)?.artifact.kind, "history");
  assert.equal(full.tickets.find((ticket) => ticket.ticket.id === fixtureTicketIds.activeSession)?.artifact.kind, "plan");
  assert.deepEqual(full.tickets.find((ticket) => ticket.ticket.id === fixtureTicketIds.blockedTelemetry)?.blockedBy, [fixtureTicketIds.activeSession]);
  assert.equal(full.tickets.find((ticket) => ticket.ticket.id === fixtureTicketIds.readyAction)?.blocked, false);
});

test("selects the basic workflow artifact source", () => {
  assert.deepEqual(selectWorkflowArtifact({ status: "pending" }), {
    kind: "features",
    path: "agent-work/features.yaml",
  });
  assert.deepEqual(selectWorkflowArtifact({ status: "in_progress", plan_file: "agent-work/plans/wf-001.md" }), {
    kind: "plan",
    path: "agent-work/plans/wf-001.md",
  });
  assert.deepEqual(selectWorkflowArtifact({ status: "done", plan_file: "agent-work/history/wf-001.md" }), {
    kind: "history",
    path: "agent-work/history/wf-001.md",
  });
  assert.deepEqual(selectWorkflowArtifact({ status: "done", plan_file: "agent-work/plans/wf-001.md" }), {
    kind: "plan",
    path: "agent-work/plans/wf-001.md",
  });
});
