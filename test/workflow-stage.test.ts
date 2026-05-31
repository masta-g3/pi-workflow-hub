import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildWorkflowSnapshot, parseFeaturesYaml } from "../src/core/features.js";
import {
  WORKFLOW_STAGES,
  deriveWorkflowStage,
  readWorkflowStageArtifactState,
  type WorkflowStageArtifactState,
} from "../src/core/workflow-stage.js";

test("declares the canonical workflow stages", () => {
  assert.deepEqual(WORKFLOW_STAGES, ["init", "prime", "plan", "execute", "review", "reflect", "commit", "done", "blocked"]);
});

test("derives pure workflow stages from feature rows, blockers, and artifact evidence", () => {
  const tickets = parseFeaturesYaml(`
- id: finished-001
  status: done
  description: Finished
  priority: 1
  depends_on: []
  plan_file: agent-work/history/finished-001.md
- id: blocker-001
  status: pending
  description: Blocker
  priority: 1
  depends_on: []
- id: blocked-001
  status: pending
  description: Blocked
  priority: 1
  depends_on:
  - blocker-001
- id: init-001
  status: pending
  description: No evidence
  priority: 1
  depends_on: []
- id: plan-001
  status: pending
  description: Missing plan
  priority: 1
  depends_on: []
  plan_file: agent-work/plans/plan-001.md
- id: execute-001
  status: pending
  description: Has plan
  priority: 1
  depends_on: []
  plan_file: agent-work/plans/execute-001.md
- id: commit-001
  status: in_progress
  description: Archived before completion
  priority: 1
  depends_on: []
  plan_file: agent-work/history/commit-001.md
- id: inconsistent-001
  status: pending
  description: Completed date without terminal status
  priority: 1
  depends_on: []
  completed_at: '2026-05-31'
`);

  const artifacts: Record<string, WorkflowStageArtifactState> = {
    "plan-001": { planFile: { path: "agent-work/plans/plan-001.md", exists: false, kind: "plan" } },
    "execute-001": { planFile: { path: "agent-work/plans/execute-001.md", exists: true, kind: "plan" } },
    "commit-001": { planFile: { path: "agent-work/history/commit-001.md", exists: true, kind: "history" } },
  };

  const snapshot = buildWorkflowSnapshot(tickets, { stageArtifactsByTicketId: artifacts });
  const stages = Object.fromEntries(snapshot.tickets.map((ticket) => [ticket.ticket.id, ticket.stage.stage]));

  assert.equal(stages["finished-001"], "done");
  assert.equal(stages["blocked-001"], "blocked");
  assert.equal(stages["init-001"], "init");
  assert.equal(stages["plan-001"], "plan");
  assert.equal(stages["execute-001"], "execute");
  assert.equal(stages["commit-001"], "commit");
  assert.equal(stages["inconsistent-001"], "init");
  assert.equal(
    deriveWorkflowStage({
      ticket: { id: "tricky-history", status: "pending", plan_file: "agent-work/history/../plans/tricky.md" },
      blockedBy: [],
      blockedByMissing: [],
    }).stage,
    "plan",
  );

  const blocked = snapshot.tickets.find((ticket) => ticket.ticket.id === "blocked-001");
  assert.deepEqual(blocked?.stage.blockedBy, ["blocker-001"]);
  assert.match(blocked?.stage.evidence[0]?.detail ?? "", /blocked/i);

  const missingPlan = snapshot.tickets.find((ticket) => ticket.ticket.id === "plan-001");
  assert.deepEqual(missingPlan?.stage.evidence[0], {
    source: "plan_file",
    path: "agent-work/plans/plan-001.md",
    detail: "plan_file is set but the file is missing",
  });

  const inconsistent = snapshot.tickets.find((ticket) => ticket.ticket.id === "inconsistent-001");
  assert.equal(
    inconsistent?.stage.evidence.some((item) => item.source === "feature" && /completed_at/.test(item.detail)),
    true,
  );
});

test("ticket artifact hints choose the highest explicit phase", () => {
  assert.equal(
    deriveWorkflowStage({
      ticket: { id: "hinted-001", status: "pending" },
      blockedBy: [],
      blockedByMissing: [],
      artifactState: {
        ticketHints: [
          { stage: "execute", path: "agent-work/tickets/hinted-001/execute.log" },
          { stage: "review", path: "agent-work/tickets/hinted-001/review.md" },
        ],
      },
    }).stage,
    "review",
  );
});

test("reads narrow workflow-stage artifact state from plan files and ticket hints", async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), "wf-stage-"));

  try {
    await mkdir(join(projectRoot, "agent-work", "plans"), { recursive: true });
    await mkdir(join(projectRoot, "agent-work", "history"), { recursive: true });
    await mkdir(join(projectRoot, "agent-work", "tickets", "flow-001"), { recursive: true });
    await writeFile(join(projectRoot, "agent-work", "plans", "flow-001.md"), "# plan\n");
    await writeFile(join(projectRoot, "agent-work", "history", "flow-002.md"), "# history\n");
    await writeFile(join(projectRoot, "agent-work", "tickets", "flow-001", "review.md"), "review\n");
    await writeFile(join(projectRoot, "agent-work", "tickets", "flow-001", "execute.log"), "execute\n");
    await writeFile(join(projectRoot, "agent-work", "tickets", "flow-001", "notes.md"), "ignore\n");
    await mkdir(join(projectRoot, "agent-work", "tickets", "flow-001", "reflect"));

    assert.deepEqual(
      await readWorkflowStageArtifactState(projectRoot, { id: "flow-001", plan_file: "agent-work/plans/flow-001.md" }),
      {
        planFile: { path: "agent-work/plans/flow-001.md", exists: true, kind: "plan" },
        ticketHints: [
          { stage: "execute", path: "agent-work/tickets/flow-001/execute.log" },
          { stage: "review", path: "agent-work/tickets/flow-001/review.md" },
          { stage: "reflect", path: "agent-work/tickets/flow-001/reflect" },
        ],
      },
    );

    assert.deepEqual(await readWorkflowStageArtifactState(projectRoot, { id: "flow-002", plan_file: "agent-work/history/flow-002.md" }), {
      planFile: { path: "agent-work/history/flow-002.md", exists: true, kind: "history" },
      ticketHints: [],
    });

    assert.deepEqual(await readWorkflowStageArtifactState(projectRoot, { id: "flow-003", plan_file: "agent-work/plans/missing.md" }), {
      planFile: { path: "agent-work/plans/missing.md", exists: false, kind: "plan" },
      ticketHints: [],
    });

    await assert.rejects(
      readWorkflowStageArtifactState(projectRoot, { id: "flow-004", plan_file: "../outside.md" }),
      /outside the project root/,
    );
    await assert.rejects(readWorkflowStageArtifactState(projectRoot, { id: "../flow-005" }), /safe ticket id/);
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});
