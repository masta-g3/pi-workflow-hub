import assert from "node:assert/strict";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  agentWorkDir,
  assertSafeTicketId,
  ticketHeartbeatPath,
  ticketLogsDir,
  ticketSessionLockPath,
  ticketSessionPath,
  ticketSessionPaths,
  ticketStateDir,
  ticketsStateDir,
  defaultMcpCatalogPath,
  defaultSkillPoolDir,
  projectMcpStatePath,
  projectSessionsDir,
  projectWorkflowConfigPath,
  projectSkillsDir,
  projectSkillsStatePath,
  workflowConfigPath,
  workflowReturnKeyStateDir,
} from "../src/core/paths.js";

test("derives project-local ticket state paths", () => {
  const root = join(tmpdir(), "wf-pi-project");
  const paths = [
    agentWorkDir(root),
    ticketsStateDir(root),
    ticketStateDir(root, "infra-003"),
    ticketSessionPath(root, "infra-003"),
    ticketHeartbeatPath(root, "infra-003"),
    ticketSessionLockPath(root, "infra-003"),
    ticketLogsDir(root, "infra-003"),
  ];

  assert.equal(agentWorkDir(root), join(root, "agent-work"));
  assert.equal(ticketsStateDir(root), join(root, "agent-work", "tickets"));
  assert.equal(ticketStateDir(root, "infra-003"), join(root, "agent-work", "tickets", "infra-003"));
  assert.equal(ticketSessionPath(root, "infra-003"), join(root, "agent-work", "tickets", "infra-003", "session.json"));
  assert.equal(ticketHeartbeatPath(root, "infra-003"), join(root, "agent-work", "tickets", "infra-003", "heartbeat.json"));
  assert.equal(ticketSessionLockPath(root, "infra-003"), join(root, "agent-work", "tickets", "infra-003", "session.lock"));
  assert.equal(ticketLogsDir(root, "infra-003"), join(root, "agent-work", "tickets", "infra-003", "logs"));
  assert.ok(paths.every((path) => path.startsWith(join(root, "agent-work"))));
  assert.doesNotMatch(paths.join("\n"), /\.pi|pi-agent-hub|pi-hub|PI_AGENT_HUB|AGENT_HUB/);
});

test("resolves relative project roots", () => {
  assert.equal(agentWorkDir("relative-project"), join(resolve("relative-project"), "agent-work"));
});

test("bundles ticket session paths for session helpers", () => {
  const root = join(tmpdir(), "wf-pi-project");

  assert.deepEqual(ticketSessionPaths(root, "sess-001"), {
    stateDir: join(root, "agent-work", "tickets", "sess-001"),
    sessionPath: join(root, "agent-work", "tickets", "sess-001", "session.json"),
    heartbeatPath: join(root, "agent-work", "tickets", "sess-001", "heartbeat.json"),
    lockPath: join(root, "agent-work", "tickets", "sess-001", "session.lock"),
    logsDir: join(root, "agent-work", "tickets", "sess-001", "logs"),
  });
});

test("accepts safe flat ticket ids", () => {
  assert.equal(assertSafeTicketId("infra-003"), "infra-003");
  assert.equal(assertSafeTicketId("dash.001"), "dash.001");
  assert.equal(assertSafeTicketId("flow_alpha"), "flow_alpha");
});

test("derives project-local skill, MCP, and workflow config paths", () => {
  const root = join(tmpdir(), "wf-pi-project");
  assert.equal(projectSessionsDir(root), join(root, ".pi", "sessions"));
  assert.equal(projectSkillsStatePath(root), join(root, ".pi", "sessions", "skills.json"));
  assert.equal(projectMcpStatePath(root), join(root, ".pi", "sessions", "mcp.json"));
  assert.equal(projectSkillsDir(root), join(root, ".pi", "skills"));
  assert.equal(projectWorkflowConfigPath(root), join(root, "agent-work", "workflow.json"));
});

test("derives workflow config, skill pool, and MCP catalog paths", () => {
  assert.equal(workflowConfigPath({ PI_CODING_AGENT_DIR: "/tmp/pi-agent" }), join("/tmp/pi-agent", "wf-pi", "config.json"));
  assert.equal(defaultSkillPoolDir({ PI_CODING_AGENT_DIR: "/tmp/pi-agent" }), join("/tmp/pi-agent", "wf-pi", "skills", "pool"));
  assert.equal(defaultMcpCatalogPath({ PI_CODING_AGENT_DIR: "/tmp/pi-agent" }), join("/tmp/pi-agent", "wf-pi", "mcp.json"));
});

test("derives tmux-server-global return key state path", () => {
  assert.equal(workflowReturnKeyStateDir({ PI_CODING_AGENT_DIR: "/tmp/pi-agent" }), join("/tmp/pi-agent", "wf-pi", "return-key"));
  assert.equal(workflowReturnKeyStateDir({}), join(homedir(), ".pi", "agent", "wf-pi", "return-key"));
});

test("rejects unsafe ticket ids", () => {
  for (const ticketId of ["", ".", "..", "../x", "x/y", "x\\y"]) {
    assert.throws(() => assertSafeTicketId(ticketId), /safe ticket id/);
  }
});
