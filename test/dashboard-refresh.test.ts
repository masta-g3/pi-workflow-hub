import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp } from "node:fs/promises";
import { test } from "node:test";
import { projectMcpStatePath, projectSkillsStatePath, ticketHeartbeatPath } from "../src/core/paths.js";
import { createWorkflowSessionRecord, saveTicketSessionRegistry, writeWorkflowHeartbeat } from "../src/core/registry.js";
import { readDashboardRefreshData } from "../src/app/dashboard-refresh.js";
import { writeJsonAtomic } from "../src/core/atomic-json.js";
import { defaultDashboardState } from "../src/tui/dashboard-state.js";
import { setProjectSkills } from "../src/skills/attach.js";
import { setProjectMcpServers } from "../src/mcp/config.js";
import {
  createWorkflowProjectFixture,
  writeEnabledMcp,
  writeEnabledSkills,
  writeHeartbeat,
  writeHistory,
  writePlan,
  writeSession,
  writeTicketSummary,
} from "./fixtures/project.js";

async function makeSkill(root: string, name: string): Promise<string> {
  const path = join(root, name);
  await mkdir(path, { recursive: true });
  await writeFile(join(path, "SKILL.md"), `---\nname: ${name}\n---\n`, "utf8");
  return path;
}

async function tempProject(features: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "wf-pi-refresh-"));
  await mkdir(join(dir, "agent-work"), { recursive: true });
  await writeFile(join(dir, "agent-work", "features.yaml"), features, "utf8");
  return dir;
}

test("dashboard refresh data reads realistic fixture project artifacts, actions, session rows, and workflow definition", async (t) => {
  const { projectRoot, tickets, cleanup } = await createWorkflowProjectFixture();
  t.after(cleanup);
  await writeFile(join(projectRoot, "agent-work", "workflow.json"), JSON.stringify({ version: 1, actions: [{ id: "ship", skill: "ship", label: "ship", short: "SH", defaultForStages: ["commit"] }] }), "utf8");
  await writePlan(projectRoot, tickets.activeSession, "# agents plan\n");
  await writePlan(projectRoot, tickets.readyAction, "# planner plan\n");
  await mkdir(join(projectRoot, "agent-work", "tickets", tickets.activeSession), { recursive: true });
  await writeFile(join(projectRoot, "agent-work", "tickets", tickets.activeSession, "review.md"), "# review hint\n", "utf8");
  await writeHistory(projectRoot, "agent-work/history/20260531_tui-001.md", "# Outcome\nDashboard shell shipped\n");
  await writeTicketSummary(projectRoot, tickets.activeSession, "# Outcome\nSession data is visible\n# Completed\nRendered heartbeat rows\n");
  await writeEnabledSkills(projectRoot, ["docs", "tests"]);
  await writeEnabledMcp(projectRoot, ["filesystem", "github"]);

  const session = await writeSession(projectRoot, tickets.activeSession, {
    model: "sonnet",
    skills: { statePath: projectSkillsStatePath(projectRoot), names: ["docs"] },
    mcp: { statePath: projectMcpStatePath(projectRoot), names: ["filesystem"] },
  });
  await writeHeartbeat(projectRoot, tickets.activeSession, session, { model: "opus", message: "waiting for review" });

  const data = await readDashboardRefreshData({
    projectRoot,
    state: { ...defaultDashboardState, selectedEpicId: "telemetry", selectedTicketId: tickets.blockedTelemetry },
    now: 2_000,
  });

  assert.equal(data.sourcePath, "agent-work/features.yaml");
  assert.equal(data.state.selectedTicketId, tickets.blockedTelemetry);
  assert.equal(data.snapshot.tickets.find((ticket) => ticket.ticket.id === tickets.activeSession)?.stage.stage, "review");
  assert.equal(data.artifactsByTicketId.get(tickets.activeSession)?.current.path, "agent-work/plans/agents-001.md");
  assert.deepEqual(data.actionsByTicketId.get(tickets.activeSession)?.map((action) => [action.id, action.enabled]), [
    ["open-plan", true],
    ["open-archive", false],
  ]);
  assert.equal(data.outcomeByTicketId.get(tickets.activeSession)?.sections.outcome[0], "Session data is visible");
  assert.equal(data.modelByTicketId.get(tickets.activeSession), "opus");
  assert.equal(data.liveSessionCount, 1);
  assert.deepEqual(data.workflowDefinition?.actions.map((action) => [action.id, action.short]), [["ship", "SH"]]);
  assert.deepEqual(data.skillsByTicketId.get(tickets.activeSession), {
    statePath: projectSkillsStatePath(projectRoot),
    names: ["docs", "tests"],
    count: 2,
    loaded: true,
  });
  assert.deepEqual(data.mcpByTicketId.get(tickets.activeSession), {
    statePath: projectMcpStatePath(projectRoot),
    names: ["filesystem", "github"],
    count: 2,
    loaded: true,
  });
  assert.deepEqual(data.sessionsByTicketId.get(tickets.activeSession), [
    {
      id: session.id,
      kind: "main",
      depth: 0,
      status: "waiting",
      tmuxSession: session.tmuxSession,
      modelLabel: "opus",
      updatedAt: 2_000,
      freshness: "fresh",
      statusNote: "fresh",
      message: "waiting for review",
      skills: { statePath: projectSkillsStatePath(projectRoot), names: ["docs"] },
      restartToApplySkills: true,
      mcp: { statePath: projectMcpStatePath(projectRoot), names: ["filesystem"] },
      restartToApplyMcp: true,
    },
  ]);
});

test("dashboard refresh data loads artifacts, outcomes, stage hints, and session rows", async () => {
  const projectRoot = await tempProject(`- id: flow-007
  status: in_progress
  description: Refresh dashboard files
  priority: 3
  depends_on: []
  epic: flow
  plan_file: agent-work/plans/flow-007.md
- id: flow-008
  status: pending
  description: Filter preserving work
  priority: 4
  depends_on: []
  epic: flow
`);
  await mkdir(join(projectRoot, "agent-work", "plans"), { recursive: true });
  await mkdir(join(projectRoot, "agent-work", "tickets", "flow-007"), { recursive: true });
  await writeFile(join(projectRoot, "agent-work", "plans", "flow-007.md"), "# flow-007 plan\n", "utf8");
  await writeFile(join(projectRoot, "agent-work", "tickets", "flow-007", "review.md"), "# review hint\n", "utf8");
  await writeFile(join(projectRoot, "agent-work", "tickets", "flow-007", "summary.md"), "# Outcome\nRefreshed dashboard\n", "utf8");

  const docs = await makeSkill(projectRoot, "docs");
  await setProjectSkills(projectRoot, [{ name: "docs", sourcePath: docs, enabled: true }]);
  await setProjectMcpServers(projectRoot, ["filesystem"]);

  const session = createWorkflowSessionRecord({
    ticketId: "flow-007",
    projectCwd: projectRoot,
    sessionId: "session-1",
    now: 10,
    skills: { statePath: projectSkillsStatePath(projectRoot), names: [] },
    mcp: { statePath: projectMcpStatePath(projectRoot), names: [] },
  });
  await saveTicketSessionRegistry(projectRoot, "flow-007", { version: 1, session: { ...session, status: "running", model: "sonnet", updatedAt: 20 } });
  await writeWorkflowHeartbeat(projectRoot, "flow-007", {
    version: 1,
    workflowSessionId: "session-1",
    ticketId: "flow-007",
    projectCwd: projectRoot,
    state: "waiting",
    stateSince: 25,
    updatedAt: 30,
    message: "idle for review",
    model: "opus",
  });

  const data = await readDashboardRefreshData({
    projectRoot,
    state: { ...defaultDashboardState, selectedEpicId: "flow", selectedTicketId: "flow-007", filter: { ...defaultDashboardState.filter, text: "refresh" } },
    now: 30,
  });

  assert.equal(data.sourcePath, "agent-work/features.yaml");
  assert.equal(data.snapshot.tickets.find((ticket) => ticket.ticket.id === "flow-007")?.stage.stage, "review");
  assert.equal(data.state.selectedTicketId, "flow-007");
  assert.equal(data.state.filter.text, "refresh");
  assert.equal(data.artifactsByTicketId.get("flow-007")?.current.path, "agent-work/plans/flow-007.md");
  assert.deepEqual(data.actionsByTicketId.get("flow-007")?.map((action) => action.id), ["open-plan", "open-archive"]);
  assert.equal(data.outcomeByTicketId.get("flow-007")?.message, "summary parsed");
  assert.equal(data.modelByTicketId.get("flow-007"), "opus");
  assert.equal(data.liveSessionCount, 1);
  assert.deepEqual(data.skillsByTicketId.get("flow-007"), { statePath: projectSkillsStatePath(projectRoot), names: ["docs"], count: 1, loaded: true });
  assert.deepEqual(data.mcpByTicketId.get("flow-007"), { statePath: projectMcpStatePath(projectRoot), names: ["filesystem"], count: 1, loaded: true });
  assert.deepEqual(data.sessionsByTicketId.get("flow-007"), [
    {
      id: "session-1",
      kind: "main",
      depth: 0,
      status: "waiting",
      tmuxSession: session.tmuxSession,
      modelLabel: "opus",
      updatedAt: 30,
      freshness: "fresh",
      statusNote: "fresh",
      message: "idle for review",
      skills: { statePath: projectSkillsStatePath(projectRoot), names: [] },
      restartToApplySkills: true,
      mcp: { statePath: projectMcpStatePath(projectRoot), names: [] },
      restartToApplyMcp: true,
    },
  ]);
});

test("dashboard refresh data exposes selected live heartbeat active theme only when it matches the selected session", async (t) => {
  const { projectRoot, tickets, cleanup } = await createWorkflowProjectFixture();
  t.after(cleanup);
  const session = await writeSession(projectRoot, tickets.activeSession, { status: "running" });
  await writeHeartbeat(projectRoot, tickets.activeSession, session, {
    activeTheme: { name: "night", tokens: { accent: "#123456", statusLineBg: "#010203" } },
  });

  const selected = await readDashboardRefreshData({
    projectRoot,
    state: { ...defaultDashboardState, selectedEpicId: "agents", selectedTicketId: tickets.activeSession },
  });
  assert.deepEqual(selected.activeTheme, { name: "night", tokens: { accent: "#123456", statusLineBg: "#010203" } });

  await writeHeartbeat(projectRoot, tickets.activeSession, session, {
    workflowSessionId: "other-session",
    activeTheme: { name: "wrong", tokens: { accent: "#654321" } },
  });
  const mismatched = await readDashboardRefreshData({
    projectRoot,
    state: { ...defaultDashboardState, selectedEpicId: "agents", selectedTicketId: tickets.activeSession },
  });
  assert.equal(mismatched.activeTheme, undefined);

  await writeHeartbeat(projectRoot, tickets.activeSession, session, {
    state: "shutdown",
    activeTheme: { name: "stale", tokens: { accent: "#abcdef" } },
  });
  const shutdown = await readDashboardRefreshData({
    projectRoot,
    state: { ...defaultDashboardState, selectedEpicId: "agents", selectedTicketId: tickets.activeSession },
  });
  assert.equal(shutdown.activeTheme, undefined);
});

test("dashboard refresh data treats pre-MCP live session snapshots as stale when MCP is enabled", async () => {
  const projectRoot = await tempProject(`- id: flow-007
  status: pending
  description: Refresh dashboard files
  priority: 3
  depends_on: []
  epic: flow
`);
  await setProjectMcpServers(projectRoot, ["filesystem"]);
  const session = createWorkflowSessionRecord({ ticketId: "flow-007", projectCwd: projectRoot, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(projectRoot, "flow-007", { version: 1, session: { ...session, status: "running", updatedAt: 20 } });

  const data = await readDashboardRefreshData({ projectRoot, state: defaultDashboardState });

  assert.equal(data.sessionsByTicketId.get("flow-007")?.[0]?.restartToApplyMcp, true);
});

test("dashboard refresh data moves invisible selections through existing dashboard state rules", async () => {
  const projectRoot = await tempProject(`- id: flow-008
  status: pending
  description: Remaining work
  priority: 1
  depends_on: []
  epic: flow
`);

  const data = await readDashboardRefreshData({
    projectRoot,
    state: { ...defaultDashboardState, selectedEpicId: "flow", selectedTicketId: "flow-007" },
  });

  assert.equal(data.state.selectedEpicId, "flow");
  assert.equal(data.state.selectedTicketId, "flow-008");
});

test("dashboard refresh data reports corrupt heartbeat with path context", async () => {
  const projectRoot = await tempProject(`- id: flow-007
  status: pending
  description: Refresh dashboard files
  priority: 3
  depends_on: []
  epic: flow
`);
  await mkdir(join(projectRoot, "agent-work", "tickets", "flow-007"), { recursive: true });
  await writeJsonAtomic(ticketHeartbeatPath(projectRoot, "flow-007"), { version: 2 });

  await assert.rejects(
    () => readDashboardRefreshData({ projectRoot, state: defaultDashboardState }),
    /heartbeat\.json.*unsupported/,
  );
});

test("dashboard refresh data nests explicitly linked subagent rows and counts only fresh live sessions", async () => {
  const projectRoot = await tempProject(`- id: flow-007
  status: in_progress
  description: Refresh dashboard files
  priority: 3
  depends_on: []
  epic: flow
`);
  const jobsRoot = join(projectRoot, "subagent-jobs");
  const session = createWorkflowSessionRecord({ ticketId: "flow-007", projectCwd: projectRoot, sessionId: "session-1", piSessionFile: ".pi/sessions/session-1.json", piSessionId: "pi-session-1", now: 1_000 });
  await saveTicketSessionRegistry(projectRoot, "flow-007", { version: 1, session: { ...session, status: "running", model: "sonnet", updatedAt: 1_000 } });
  await writeWorkflowHeartbeat(projectRoot, "flow-007", {
    version: 1,
    workflowSessionId: "session-1",
    ticketId: "flow-007",
    projectCwd: projectRoot,
    piSessionId: "pi-session-1",
    state: "running",
    stateSince: 1_000,
    updatedAt: 2_000,
    model: "opus",
  });
  await mkdir(join(jobsRoot, "designer"), { recursive: true });
  await writeFile(join(jobsRoot, "designer", "metadata.json"), JSON.stringify({ job: { id: "designer", parentId: "pi-session-1", cwd: projectRoot, agentName: "frontend-designer", taskPreview: "compact rows", tmuxSession: "tmux-designer", model: "opus", createdAt: 1_500 } }), "utf8");
  await writeFile(join(jobsRoot, "designer", "heartbeat.json"), JSON.stringify({ jobId: "designer", cwd: projectRoot, state: "waiting", stateSince: 2_000, updatedAt: 2_500 }), "utf8");
  await mkdir(join(jobsRoot, "critic"), { recursive: true });
  await writeFile(join(jobsRoot, "critic", "metadata.json"), JSON.stringify({ job: { id: "critic", parentId: "designer", cwd: projectRoot, agentName: "critic", tmuxSession: "tmux-critic", createdAt: 2_000 } }), "utf8");
  await writeFile(join(jobsRoot, "critic", "result.md"), "# done without row text\n", "utf8");
  await mkdir(join(jobsRoot, "orphan"), { recursive: true });
  await writeFile(join(jobsRoot, "orphan", "metadata.json"), JSON.stringify({ job: { id: "orphan", parentId: "missing", cwd: projectRoot, agentName: "orphan", tmuxSession: "tmux-orphan" } }), "utf8");

  const data = await readDashboardRefreshData({ projectRoot, state: defaultDashboardState, subagentJobsRoot: jobsRoot, now: 3_000 });

  assert.equal(data.liveSessionCount, 2);
  assert.deepEqual(data.sessionsByTicketId.get("flow-007")?.map((row) => [row.id, row.kind, row.depth, row.status, row.freshness, row.statusNote]), [
    ["session-1", "main", 0, "running", "fresh", "fresh"],
    ["designer", "subagent", 1, "waiting", "fresh", "fresh"],
    ["critic", "subagent", 2, "stopped", "done", "done"],
  ]);
});

test("dashboard refresh data does not count stale main rows as live", async () => {
  const projectRoot = await tempProject(`- id: flow-007
  status: in_progress
  description: Refresh dashboard files
  priority: 3
  depends_on: []
  epic: flow
`);
  const session = createWorkflowSessionRecord({ ticketId: "flow-007", projectCwd: projectRoot, sessionId: "session-1", now: 1_000 });
  await saveTicketSessionRegistry(projectRoot, "flow-007", { version: 1, session: { ...session, status: "running", updatedAt: 1_000 } });
  await writeWorkflowHeartbeat(projectRoot, "flow-007", {
    version: 1,
    workflowSessionId: "session-1",
    ticketId: "flow-007",
    projectCwd: projectRoot,
    state: "running",
    stateSince: 1_000,
    updatedAt: 1_000,
  });

  const data = await readDashboardRefreshData({ projectRoot, state: defaultDashboardState, now: 62_000 });

  assert.equal(data.liveSessionCount, 0);
  assert.equal(data.sessionsByTicketId.get("flow-007")?.[0]?.freshness, "stale");
  assert.equal(data.sessionsByTicketId.get("flow-007")?.[0]?.statusNote, "stale 1m");
});
