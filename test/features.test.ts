import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildWorkflowSnapshot,
  isSuccessfulStatus,
  isTerminalStatus,
  parseFeaturesYaml,
  selectWorkflowArtifact,
} from "../src/core/features.js";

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
