import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { buildWorkflowSnapshot, parseFeaturesYaml, type FeatureTicket } from "../src/core/features.js";
import { renderWorkflowDashboard, renderWorkflowDashboardLines } from "../src/tui/workflow-view.js";

const demoRoot = join(process.cwd(), "examples", "demo-workflow");
const demoFeaturesPath = join(demoRoot, "agent-work", "features.yaml");

async function readDemoTickets(): Promise<FeatureTicket[]> {
  const source = await readFile(demoFeaturesPath, "utf8");
  return parseFeaturesYaml(source, { path: "examples/demo-workflow/agent-work/features.yaml" });
}

test("demo workflow project is parseable and covers dashboard-ready states", async () => {
  await access(join(demoRoot, "README.md"));
  await access(join(demoRoot, "agent-work", "plans", "demo-002.md"));
  await access(join(demoRoot, "agent-work", "history", "20260531_demo-001.md"));

  const tickets = await readDemoTickets();
  const snapshot = buildWorkflowSnapshot(tickets, { showCompleted: true });
  const byId = new Map(snapshot.tickets.map((ticket) => [ticket.ticket.id, ticket]));

  assert.equal(byId.get("demo-001")?.ticket.status, "done");
  assert.equal(byId.get("demo-002")?.ticket.status, "in_progress");
  assert.equal(byId.get("demo-003")?.ticket.status, "pending");
  assert.equal(byId.get("demo-003")?.blocked, true);
  assert.equal(byId.get("demo-004")?.ticket.status, "pending");
  assert.equal(byId.get("demo-004")?.blocked, false);
  assert.equal(snapshot.nextWork.activeCount, 1);
  assert.equal(snapshot.nextWork.blockedCount, 1);
  assert.equal(snapshot.nextWork.readyCount, 1);
});

test("demo workflow project renders a semantic dashboard preview", async () => {
  const snapshot = buildWorkflowSnapshot(await readDemoTickets(), { showCompleted: true });
  const lines = renderWorkflowDashboardLines({
    snapshot,
    columns: 120,
    rows: 32,
    sourcePath: "agent-work/features.yaml",
    projectName: "demo-workflow",
    syncLabel: "synced now",
    selectedEpicId: "shipping",
    selectedTicketId: "demo-003",
  });

  assert.equal(lines.length, 32);
  const rendered = lines.join("\n");
  assert.match(rendered, /project: demo-workflow/);
  assert.doesNotMatch(rendered, /source: agent-work\/features\.yaml/);
  assert.match(rendered, /sync: ✓ synced now/);
  assert.match(rendered, /demo-002/);
  assert.match(rendered, /demo-003/);
  assert.match(rendered, /BLOCKED/);
  assert.match(rendered, /\? help/);
  assert.match(rendered, /p send/);

  const ready = renderWorkflowDashboard({
    snapshot,
    columns: 120,
    rows: 32,
    selectedEpicId: "dashboard",
    selectedTicketId: "demo-004",
  });
  assert.match(ready, /demo-004/);
  assert.match(ready, /PENDING/);
});
