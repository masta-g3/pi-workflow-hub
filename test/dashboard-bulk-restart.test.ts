import assert from "node:assert/strict";
import { test } from "node:test";
import { planBulkRestart } from "../src/tui/bulk-restart.js";
import type { DashboardTicketSessionRow } from "../src/tui/dashboard-state.js";

function row(overrides: Partial<DashboardTicketSessionRow>): DashboardTicketSessionRow {
  return {
    id: "session-1",
    kind: "main",
    status: "waiting",
    tmuxSession: "wf-pi-ticket-session-1",
    ...overrides,
  };
}

test("planBulkRestart selects visible affected main sessions and puts selected ticket first", () => {
  const plan = planBulkRestart({
    visibleTicketIds: ["flow-007", "flow-008", "ops-001"],
    selectedTicketId: "flow-008",
    sessionsByTicketId: new Map([
      ["flow-007", [row({ id: "session-a", restartToApplySkills: true, piSessionFile: "/tmp/flow-007.jsonl" })]],
      ["flow-008", [row({ id: "session-b", restartToApplyMcp: true })]],
      ["ops-001", [row({ id: "session-c", freshness: "stale" })]],
    ]),
  });

  assert.deepEqual(plan.targets, [
    { ticketId: "flow-008", mode: "new-conversation", reasons: ["mcp"] },
    { ticketId: "flow-007", mode: "resume", reasons: ["skills"] },
    { ticketId: "ops-001", mode: "new-conversation", reasons: ["stale"] },
  ]);
  assert.deepEqual(plan.skipped, []);
});

test("planBulkRestart skips running and starting affected rows and ignores subagents", () => {
  const plan = planBulkRestart({
    visibleTicketIds: ["flow-007", "flow-008", "ops-001", "ops-002"],
    selectedTicketId: "flow-007",
    sessionsByTicketId: new Map([
      ["flow-007", [row({ status: "running", restartToApplySkills: true })]],
      ["flow-008", [row({ status: "starting", restartToApplyMcp: true })]],
      ["ops-001", [{ ...row({ kind: "subagent", freshness: "stale" }), parentId: "session-parent", depth: 1 }]],
      ["ops-002", [row({ restartToApplyTheme: true })]],
    ]),
  });

  assert.deepEqual(plan.targets, [{ ticketId: "ops-002", mode: "new-conversation", reasons: ["theme"] }]);
  assert.deepEqual(plan.skipped, [
    { ticketId: "flow-007", reason: "busy", status: "running" },
    { ticketId: "flow-008", reason: "busy", status: "starting" },
  ]);
});
