import assert from "node:assert/strict";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp } from "node:fs/promises";
import { test } from "node:test";
import { forgetTicketSession, openTicketSession, restartTicketSession, type TicketSessionRunner } from "../src/app/ticket-session.js";
import {
  PROJECT_ROOT_ENV,
  WORKFLOW_MCP_COUNT_ENV,
  WORKFLOW_MCP_ENV,
  WORKFLOW_MCP_STATE_PATH_ENV,
  WORKFLOW_SESSION_ID_ENV,
  WORKFLOW_SKILLS_COUNT_ENV,
  WORKFLOW_SKILLS_ENV,
  WORKFLOW_SKILLS_STATE_PATH_ENV,
  WORKFLOW_TICKET_ID_ENV,
  ticketTmuxSessionName,
} from "../src/core/names.js";
import { projectMcpStatePath, projectSkillsStatePath, ticketHeartbeatPath, ticketSessionPath } from "../src/core/paths.js";
import { createWorkflowSessionRecord, loadTicketSessionRegistry, saveTicketSessionRegistry, writeWorkflowHeartbeat } from "../src/core/registry.js";
import { setProjectSkills } from "../src/skills/attach.js";
import { setProjectMcpServers } from "../src/mcp/config.js";
import type { CommandResult, TmuxExec } from "../src/core/tmux.js";

interface Call {
  command: string;
  args: string[];
}

function fakeTmux(handler: (call: Call) => CommandResult | Promise<CommandResult>): TmuxExec & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    async exec(command, args) {
      const call = { command, args };
      calls.push(call);
      return handler(call);
    },
  };
}

function fakeRunner(): TicketSessionRunner & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    async run(command, args) {
      calls.push({ command, args });
    },
  };
}

async function makeSkill(root: string, name: string): Promise<string> {
  const path = join(root, name);
  await mkdir(path, { recursive: true });
  await writeFile(join(path, "SKILL.md"), `---\nname: ${name}\n---\n`, "utf8");
  return path;
}

async function tempProject(features = featureYaml()): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "wf-pi-ticket-session-"));
  await mkdir(join(dir, "agent-work"), { recursive: true });
  await writeFile(join(dir, "agent-work", "features.yaml"), features, "utf8");
  return dir;
}

function featureYaml(): string {
  return `- id: sess-002
  status: in_progress
  description: Spawn ticket session
  priority: 2
  depends_on: []
  plan_file: agent-work/plans/sess-002.md
`;
}

test("openTicketSession rejects unknown tickets before writing session state", async () => {
  const project = await tempProject();
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  await assert.rejects(
    () => openTicketSession({ cwd: project, ticketId: "missing-001", insideTmux: false, dashboardCommand: "dashboard" }, tmux, fakeRunner()),
    /Unknown ticket: missing-001/,
  );
  await assert.rejects(() => stat(ticketSessionPath(project, "missing-001")), /ENOENT/);
  assert.deepEqual(tmux.calls, []);
});

test("openTicketSession creates registry, starts Pi tmux session, and attaches outside tmux", async () => {
  const project = await tempProject();
  const tmux = fakeTmux((call) => {
    if (call.args[0] === "has-session") throw new Error("missing");
    return { stdout: "", stderr: "" };
  });
  const runner = fakeRunner();

  const record = await openTicketSession(
    {
      cwd: project,
      ticketId: "sess-002",
      insideTmux: false,
      dashboardCommand: "'/node' '/pkg/cli.js' tui",
      env: { PI_CODING_AGENT_DIR: "/tmp/pi" },
      now: () => 1000,
    },
    tmux,
    runner,
  );

  assert.equal(record.ticketId, "sess-002");
  assert.equal(record.tmuxSession, ticketTmuxSessionName(record.id));
  assert.deepEqual(await loadTicketSessionRegistry(project, "sess-002"), { version: 1, session: record });
  const newSession = tmux.calls.find((call) => call.args[0] === "new-session");
  assert.ok(newSession);
  assert.deepEqual(newSession.args.slice(0, 7), ["new-session", "-d", "-s", record.tmuxSession, "-c", project, newSession.args[6]]);
  const command = newSession.args[6] ?? "";
  assert.match(command, /PI_CODING_AGENT_DIR='\/tmp\/pi'/);
  assert.match(command, new RegExp(`${PROJECT_ROOT_ENV}='${project.replaceAll("/", "\\/")}'`));
  assert.match(command, new RegExp(`${WORKFLOW_TICKET_ID_ENV}='sess-002'`));
  assert.match(command, new RegExp(`${WORKFLOW_SESSION_ID_ENV}='${record.id}'`));
  assert.match(command, / pi |^pi |pi --extension/);
  assert.match(command, /--extension/);
  assert.doesNotMatch(command, /--session|--fork|Run ONLY|Skills/);
  assert.deepEqual(runner.calls, [{ command: "tmux", args: ["attach-session", "-t", record.tmuxSession] }]);
});

test("openTicketSession snapshots project skills into launch env and registry", async () => {
  const project = await tempProject();
  const docs = await makeSkill(project, "docs");
  const tests = await makeSkill(project, "tests");
  await setProjectSkills(project, [
    { name: "tests", sourcePath: tests, enabled: true },
    { name: "docs", sourcePath: docs, enabled: true },
  ]);
  const tmux = fakeTmux((call) => {
    if (call.args[0] === "has-session") throw new Error("missing");
    return { stdout: "", stderr: "" };
  });

  const record = await openTicketSession(
    { cwd: project, ticketId: "sess-002", insideTmux: false, dashboardCommand: "dashboard", now: () => 1000 },
    tmux,
    fakeRunner(),
  );

  assert.deepEqual(record.skills, { statePath: projectSkillsStatePath(project), names: ["docs", "tests"] });
  assert.deepEqual((await loadTicketSessionRegistry(project, "sess-002")).session?.skills, record.skills);
  const command = tmux.calls.find((call) => call.args[0] === "new-session")?.args[6] ?? "";
  assert.match(command, new RegExp(`${WORKFLOW_SKILLS_STATE_PATH_ENV}='${projectSkillsStatePath(project).replaceAll("/", "\\/")}'`));
  assert.match(command, new RegExp(`${WORKFLOW_SKILLS_COUNT_ENV}='2'`));
  assert.match(command, new RegExp(`${WORKFLOW_SKILLS_ENV}='docs,tests'`));
});

test("openTicketSession snapshots project MCP state into launch env and registry", async () => {
  const project = await tempProject();
  await setProjectMcpServers(project, ["filesystem", "github"]);
  const tmux = fakeTmux((call) => {
    if (call.args[0] === "has-session") throw new Error("missing");
    return { stdout: "", stderr: "" };
  });

  const record = await openTicketSession(
    { cwd: project, ticketId: "sess-002", insideTmux: false, dashboardCommand: "dashboard", now: () => 1000 },
    tmux,
    fakeRunner(),
  );

  assert.deepEqual(record.mcp, { statePath: projectMcpStatePath(project), names: ["filesystem", "github"] });
  assert.deepEqual((await loadTicketSessionRegistry(project, "sess-002")).session?.mcp, record.mcp);
  const command = tmux.calls.find((call) => call.args[0] === "new-session")?.args[6] ?? "";
  assert.match(command, new RegExp(`${WORKFLOW_MCP_STATE_PATH_ENV}='${projectMcpStatePath(project).replaceAll("/", "\\/")}'`));
  assert.match(command, new RegExp(`${WORKFLOW_MCP_COUNT_ENV}='2'`));
  assert.match(command, new RegExp(`${WORKFLOW_MCP_ENV}='filesystem,github'`));
  assert.doesNotMatch(command, /--mcp|MCP servers/);
});

test("openTicketSession reuses existing live registry session without reading current skills or MCP state", async () => {
  const project = await tempProject();
  const record = createWorkflowSessionRecord({ ticketId: "sess-002", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "sess-002", { version: 1, session: record });
  await mkdir(join(project, ".pi", "sessions"), { recursive: true });
  await writeFile(projectSkillsStatePath(project), "{", "utf8");
  await writeFile(projectMcpStatePath(project), "{", "utf8");
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));
  const runner = fakeRunner();

  const opened = await openTicketSession({ cwd: project, ticketId: "sess-002", insideTmux: false, dashboardCommand: "dashboard" }, tmux, runner);

  assert.equal(opened.id, record.id);
  assert.equal(tmux.calls.filter((call) => call.args[0] === "new-session").length, 0);
  assert.ok(tmux.calls.some((call) => call.args[0] === "set-option"));
  assert.deepEqual(runner.calls, [{ command: "tmux", args: ["attach-session", "-t", record.tmuxSession] }]);
});

test("openTicketSession applies matching live active theme to ticket tmux chrome", async () => {
  const project = await tempProject();
  await mkdir(join(project, ".pi"), { recursive: true });
  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ theme: "light" }), "utf8");
  const record = createWorkflowSessionRecord({ ticketId: "sess-002", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "sess-002", { version: 1, session: { ...record, status: "running", updatedAt: 20 } });
  await writeWorkflowHeartbeat(project, "sess-002", {
    version: 1,
    workflowSessionId: record.id,
    ticketId: "sess-002",
    projectCwd: project,
    state: "waiting",
    stateSince: 25,
    updatedAt: 30,
    activeTheme: { tokens: { text: "#111111", statusLineBg: "#eeeeee", muted: "#777777" } },
  });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  await openTicketSession({ cwd: project, ticketId: "sess-002", insideTmux: false, dashboardCommand: "dashboard" }, tmux, fakeRunner());

  const args = tmux.calls.find((call) => call.args[0] === "set-option")?.args.join("\n") ?? "";
  assert.match(args, /status-style\nbg=#eeeeee,fg=#111111/);
  assert.match(args, /#\[fg=#777777\]ctrl\+q return#\[default\]/);
});

test("openTicketSession falls back to project theme when heartbeat theme is mismatched", async () => {
  const project = await tempProject();
  await mkdir(join(project, ".pi"), { recursive: true });
  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ theme: "light" }), "utf8");
  const record = createWorkflowSessionRecord({ ticketId: "sess-002", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "sess-002", { version: 1, session: { ...record, status: "running", updatedAt: 20 } });
  await writeWorkflowHeartbeat(project, "sess-002", {
    version: 1,
    workflowSessionId: "other-session",
    ticketId: "sess-002",
    projectCwd: project,
    state: "waiting",
    stateSince: 25,
    updatedAt: 30,
    activeTheme: { tokens: { text: "#111111", statusLineBg: "#eeeeee" } },
  });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  await openTicketSession({ cwd: project, ticketId: "sess-002", insideTmux: false, dashboardCommand: "dashboard" }, tmux, fakeRunner());

  const args = tmux.calls.find((call) => call.args[0] === "set-option")?.args.join("\n") ?? "";
  assert.match(args, /status-style\nbg=#dce0e8,fg=#5a8080/);
  assert.doesNotMatch(args, /#eeeeee/);
});

test("openTicketSession reports restart choices when an existing registry session is not running", async () => {
  const project = await tempProject();
  const record = createWorkflowSessionRecord({ ticketId: "sess-002", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "sess-002", { version: 1, session: { ...record, status: "waiting", updatedAt: 20 } });
  const tmux = fakeTmux((call) => {
    if (call.args[0] === "has-session") throw new Error("missing");
    return { stdout: "", stderr: "" };
  });

  await assert.rejects(
    () => openTicketSession({ cwd: project, ticketId: "sess-002", insideTmux: false, dashboardCommand: "dashboard", now: () => 50 }, tmux, fakeRunner()),
    /not running.*restart-ticket sess-002 resume.*restart-ticket sess-002 new/s,
  );

  assert.equal(tmux.calls.filter((call) => call.args[0] === "new-session").length, 0);
  assert.equal((await loadTicketSessionRegistry(project, "sess-002")).session?.id, record.id);
});

test("openTicketSession switches inside tmux with dashboard return binding", async () => {
  const project = await tempProject();
  const piDir = await mkdtemp(join(tmpdir(), "wf-pi-state-"));
  const tmux = fakeTmux((call) => {
    if (call.args[0] === "display-message" && call.args.at(-1) === "#{session_name}") return { stdout: "other\n", stderr: "" };
    if (call.args[0] === "display-message" && call.args.at(-1) === "#{client_name}") return { stdout: "client-1\n", stderr: "" };
    if (call.args[0] === "list-keys") return { stdout: "", stderr: "" };
    return { stdout: "", stderr: "" };
  });
  const runner = fakeRunner();

  const record = await openTicketSession(
    {
      cwd: project,
      ticketId: "sess-002",
      insideTmux: true,
      dashboardCommand: "'/node' '/pkg/cli.js' tui",
      env: { PI_CODING_AGENT_DIR: piDir },
    },
    tmux,
    runner,
  );

  const bind = tmux.calls.find((call) => call.args[0] === "bind-key");
  assert.ok(bind);
  assert.match(bind.args[4] ?? "", /tmux switch-client -t 'wf-pi'/);
  assert.deepEqual(tmux.calls.at(-1), { command: "tmux", args: ["switch-client", "-c", "client-1", "-t", record.tmuxSession] });
  assert.deepEqual(runner.calls, []);
});

test("openTicketSession marks registry error when tmux creation fails", async () => {
  const project = await tempProject();
  const tmux = fakeTmux((call) => {
    if (call.args[0] === "has-session") throw new Error("missing");
    if (call.args[0] === "new-session") throw new Error("tmux create failed");
    return { stdout: "", stderr: "" };
  });

  await assert.rejects(
    () => openTicketSession({ cwd: project, ticketId: "sess-002", insideTmux: false, dashboardCommand: "dashboard", now: () => 100 }, tmux, fakeRunner()),
    /tmux create failed/,
  );
  const registry = await loadTicketSessionRegistry(project, "sess-002");
  assert.equal(registry.session?.status, "error");
  assert.equal(registry.session?.error, "tmux create failed");
});

test("forgetTicketSession rejects unknown tickets before writing session state", async () => {
  const project = await tempProject();
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  await assert.rejects(() => forgetTicketSession({ cwd: project, ticketId: "missing-001" }, tmux), /Unknown ticket: missing-001/);
  await assert.rejects(() => stat(ticketSessionPath(project, "missing-001")), /ENOENT/);
  assert.deepEqual(tmux.calls, []);
});

test("forgetTicketSession kills live tmux session and clears only session registry and heartbeat", async () => {
  const project = await tempProject();
  await mkdir(join(project, "agent-work", "plans"), { recursive: true });
  await mkdir(join(project, "agent-work", "history"), { recursive: true });
  await mkdir(join(project, "agent-work", "tickets", "sess-002", "logs"), { recursive: true });
  const durableFiles = [
    join(project, "agent-work", "features.yaml"),
    join(project, "agent-work", "plans", "sess-002.md"),
    join(project, "agent-work", "history", "sess-002-summary.md"),
    join(project, "agent-work", "tickets", "sess-002", "notes.md"),
    join(project, "agent-work", "tickets", "sess-002", "visual-notes.md"),
    join(project, "agent-work", "tickets", "sess-002", "logs", "log.txt"),
  ];
  for (const path of durableFiles.slice(1)) await writeFile(path, "keep", "utf8");
  const record = createWorkflowSessionRecord({ ticketId: "sess-002", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "sess-002", { version: 1, session: { ...record, status: "waiting", updatedAt: 20 } });
  await writeWorkflowHeartbeat(project, "sess-002", {
    version: 1,
    workflowSessionId: record.id,
    ticketId: "sess-002",
    projectCwd: project,
    state: "waiting",
    stateSince: 20,
    updatedAt: 20,
  });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  const result = await forgetTicketSession({ cwd: project, ticketId: "sess-002" }, tmux);

  assert.deepEqual(result, {
    ticketId: "sess-002",
    hadRegistrySession: true,
    tmuxAvailable: true,
    stoppedTmuxSession: true,
    tmuxSession: record.tmuxSession,
    removedHeartbeat: true,
  });
  assert.ok(tmux.calls.some((call) => call.args[0] === "kill-session" && call.args[2] === record.tmuxSession));
  assert.deepEqual(await loadTicketSessionRegistry(project, "sess-002"), { version: 1, session: null });
  await assert.rejects(() => stat(ticketHeartbeatPath(project, "sess-002")), /ENOENT/);
  for (const path of durableFiles) await stat(path);
});

test("forgetTicketSession clears stale state when tmux is unavailable", async () => {
  const project = await tempProject();
  const record = createWorkflowSessionRecord({ ticketId: "sess-002", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "sess-002", { version: 1, session: record });
  await writeWorkflowHeartbeat(project, "sess-002", {
    version: 1,
    workflowSessionId: record.id,
    ticketId: "sess-002",
    projectCwd: project,
    state: "error",
    stateSince: 20,
    updatedAt: 20,
  });
  const tmux = fakeTmux((call) => {
    if (call.args[0] === "-V") throw new Error("tmux missing");
    throw new Error("should not inspect sessions without tmux");
  });

  const result = await forgetTicketSession({ cwd: project, ticketId: "sess-002" }, tmux);

  assert.equal(result.tmuxAvailable, false);
  assert.equal(result.hadRegistrySession, true);
  assert.equal(result.stoppedTmuxSession, false);
  assert.deepEqual(tmux.calls, [{ command: "tmux", args: ["-V"] }]);
  assert.deepEqual(await loadTicketSessionRegistry(project, "sess-002"), { version: 1, session: null });
  await assert.rejects(() => stat(ticketHeartbeatPath(project, "sess-002")), /ENOENT/);
});

test("forgetTicketSession clears stale state when recorded tmux session is missing", async () => {
  const project = await tempProject();
  const record = createWorkflowSessionRecord({ ticketId: "sess-002", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "sess-002", { version: 1, session: record });
  const tmux = fakeTmux((call) => {
    if (call.args[0] === "has-session") throw new Error("missing");
    return { stdout: "", stderr: "" };
  });

  const result = await forgetTicketSession({ cwd: project, ticketId: "sess-002" }, tmux);

  assert.equal(result.tmuxAvailable, true);
  assert.equal(result.hadRegistrySession, true);
  assert.equal(result.stoppedTmuxSession, false);
  assert.equal(result.removedHeartbeat, false);
  assert.equal(tmux.calls.filter((call) => call.args[0] === "kill-session").length, 0);
  assert.deepEqual(await loadTicketSessionRegistry(project, "sess-002"), { version: 1, session: null });
});

test("forgetTicketSession handles no recorded session while removing orphan heartbeat", async () => {
  const project = await tempProject();
  await mkdir(join(project, "agent-work", "tickets", "sess-002"), { recursive: true });
  await writeFile(ticketHeartbeatPath(project, "sess-002"), JSON.stringify({
    version: 1,
    workflowSessionId: "orphan",
    ticketId: "sess-002",
    projectCwd: project,
    state: "waiting",
    stateSince: 20,
    updatedAt: 20,
  }), "utf8");
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  const result = await forgetTicketSession({ cwd: project, ticketId: "sess-002" }, tmux);

  assert.equal(result.hadRegistrySession, false);
  assert.equal(result.stoppedTmuxSession, false);
  assert.equal(result.removedHeartbeat, true);
  assert.deepEqual(tmux.calls, [{ command: "tmux", args: ["-V"] }]);
  assert.deepEqual(await loadTicketSessionRegistry(project, "sess-002"), { version: 1, session: null });
  await assert.rejects(() => stat(ticketHeartbeatPath(project, "sess-002")), /ENOENT/);
});

test("forgetTicketSession rejects invalid registry without clearing heartbeat", async () => {
  const project = await tempProject();
  await mkdir(join(project, "agent-work", "tickets", "sess-002"), { recursive: true });
  await writeFile(ticketSessionPath(project, "sess-002"), "{", "utf8");
  await writeFile(ticketHeartbeatPath(project, "sess-002"), JSON.stringify({
    version: 1,
    workflowSessionId: "orphan",
    ticketId: "sess-002",
    projectCwd: project,
    state: "waiting",
    stateSince: 20,
    updatedAt: 20,
  }), "utf8");
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  await assert.rejects(() => forgetTicketSession({ cwd: project, ticketId: "sess-002" }, tmux), /session\.json contains invalid JSON/);

  assert.deepEqual(tmux.calls, []);
  await stat(ticketHeartbeatPath(project, "sess-002"));
});

test("forgetTicketSession keeps registry and heartbeat when live tmux kill fails", async () => {
  const project = await tempProject();
  const record = createWorkflowSessionRecord({ ticketId: "sess-002", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "sess-002", { version: 1, session: record });
  await writeWorkflowHeartbeat(project, "sess-002", {
    version: 1,
    workflowSessionId: record.id,
    ticketId: "sess-002",
    projectCwd: project,
    state: "waiting",
    stateSince: 20,
    updatedAt: 20,
  });
  const tmux = fakeTmux((call) => {
    if (call.args[0] === "kill-session") throw new Error("kill failed");
    return { stdout: "", stderr: "" };
  });

  await assert.rejects(() => forgetTicketSession({ cwd: project, ticketId: "sess-002" }, tmux), /kill failed/);

  assert.deepEqual(await loadTicketSessionRegistry(project, "sess-002"), { version: 1, session: record });
  await stat(ticketHeartbeatPath(project, "sess-002"));
});

test("restartTicketSession resumes a saved Pi conversation with the existing registry row", async () => {
  const project = await tempProject();
  const savedSession = join(project, "saved pi session.jsonl");
  await writeFile(savedSession, "{}\n", "utf8");
  const record = createWorkflowSessionRecord({
    ticketId: "sess-002",
    projectCwd: project,
    sessionId: "session-1",
    piSessionFile: savedSession,
    piSessionId: "pi-session-1",
    now: 10,
  });
  await saveTicketSessionRegistry(project, "sess-002", {
    version: 1,
    session: { ...record, status: "stopped", model: "opus", provider: "anthropic", error: "old error", updatedAt: 20 },
  });
  await writeWorkflowHeartbeat(project, "sess-002", {
    version: 1,
    workflowSessionId: record.id,
    ticketId: "sess-002",
    projectCwd: project,
    state: "shutdown",
    stateSince: 20,
    updatedAt: 20,
  });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));
  const runner = fakeRunner();

  const restarted = await restartTicketSession(
    { cwd: project, ticketId: "sess-002", mode: "resume", insideTmux: false, dashboardCommand: "dashboard", now: () => 50 },
    tmux,
    runner,
  );

  assert.equal(restarted.id, record.id);
  assert.equal(restarted.tmuxSession, record.tmuxSession);
  assert.equal(restarted.status, "starting");
  assert.equal(restarted.piSessionFile, savedSession);
  assert.equal(restarted.piSessionId, "pi-session-1");
  assert.equal(restarted.model, "opus");
  assert.equal(restarted.provider, "anthropic");
  assert.equal(restarted.error, undefined);
  await assert.rejects(() => stat(ticketHeartbeatPath(project, "sess-002")), /ENOENT/);
  assert.ok(tmux.calls.some((call) => call.args[0] === "kill-session" && call.args[2] === record.tmuxSession));
  const command = tmux.calls.find((call) => call.args[0] === "new-session")?.args[6] ?? "";
  assert.match(command, /--session/);
  assert.match(command, /saved pi session\.jsonl/);
  assert.deepEqual(runner.calls, [{ command: "tmux", args: ["attach-session", "-t", record.tmuxSession] }]);
});

test("restartTicketSession can relaunch without activating the ticket tmux session", async () => {
  const project = await tempProject();
  const savedSession = join(project, "saved pi session.jsonl");
  await writeFile(savedSession, "{}\n", "utf8");
  const record = createWorkflowSessionRecord({
    ticketId: "sess-002",
    projectCwd: project,
    sessionId: "session-1",
    piSessionFile: savedSession,
    now: 10,
  });
  await saveTicketSessionRegistry(project, "sess-002", { version: 1, session: { ...record, status: "stopped", updatedAt: 20 } });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));
  const runner = fakeRunner();

  await restartTicketSession(
    { cwd: project, ticketId: "sess-002", mode: "resume", activate: false, insideTmux: false, dashboardCommand: "dashboard", now: () => 50 },
    tmux,
    runner,
  );

  assert.ok(tmux.calls.some((call) => call.args[0] === "new-session"));
  assert.ok(tmux.calls.some((call) => call.args[0] === "set-option" || call.args[0] === "set"));
  assert.deepEqual(runner.calls, []);
});

test("restartTicketSession refreshes project skills snapshot", async () => {
  const project = await tempProject();
  const docs = await makeSkill(project, "docs");
  await setProjectSkills(project, [{ name: "docs", sourcePath: docs, enabled: true }]);
  const savedSession = join(project, "saved pi session.jsonl");
  await writeFile(savedSession, "{}\n", "utf8");
  const record = createWorkflowSessionRecord({
    ticketId: "sess-002",
    projectCwd: project,
    sessionId: "session-1",
    piSessionFile: savedSession,
    now: 10,
    skills: { statePath: projectSkillsStatePath(project), names: [] },
  });
  await saveTicketSessionRegistry(project, "sess-002", { version: 1, session: { ...record, status: "stopped", updatedAt: 20 } });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  const restarted = await restartTicketSession(
    { cwd: project, ticketId: "sess-002", mode: "resume", insideTmux: false, dashboardCommand: "dashboard", now: () => 50 },
    tmux,
    fakeRunner(),
  );

  assert.deepEqual(restarted.skills, { statePath: projectSkillsStatePath(project), names: ["docs"] });
  const command = tmux.calls.find((call) => call.args[0] === "new-session")?.args[6] ?? "";
  assert.match(command, new RegExp(`${WORKFLOW_SKILLS_COUNT_ENV}='1'`));
  assert.match(command, new RegExp(`${WORKFLOW_SKILLS_ENV}='docs'`));
});

test("restartTicketSession refreshes project MCP snapshot", async () => {
  const project = await tempProject();
  await setProjectMcpServers(project, ["filesystem"]);
  const savedSession = join(project, "saved pi session.jsonl");
  await writeFile(savedSession, "{}\n", "utf8");
  const record = createWorkflowSessionRecord({
    ticketId: "sess-002",
    projectCwd: project,
    sessionId: "session-1",
    piSessionFile: savedSession,
    now: 10,
    mcp: { statePath: projectMcpStatePath(project), names: [] },
  });
  await saveTicketSessionRegistry(project, "sess-002", { version: 1, session: { ...record, status: "stopped", updatedAt: 20 } });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  const restarted = await restartTicketSession(
    { cwd: project, ticketId: "sess-002", mode: "resume", insideTmux: false, dashboardCommand: "dashboard", now: () => 50 },
    tmux,
    fakeRunner(),
  );

  assert.deepEqual(restarted.mcp, { statePath: projectMcpStatePath(project), names: ["filesystem"] });
  const command = tmux.calls.find((call) => call.args[0] === "new-session")?.args[6] ?? "";
  assert.match(command, new RegExp(`${WORKFLOW_MCP_COUNT_ENV}='1'`));
  assert.match(command, new RegExp(`${WORKFLOW_MCP_ENV}='filesystem'`));
});

test("restartTicketSession starts a new conversation without replacing the registry row", async () => {
  const project = await tempProject();
  await setProjectMcpServers(project, ["filesystem"]);
  const savedSession = join(project, "saved.jsonl");
  await writeFile(savedSession, "{}\n", "utf8");
  const record = createWorkflowSessionRecord({
    ticketId: "sess-002",
    projectCwd: project,
    sessionId: "session-1",
    piSessionFile: savedSession,
    piSessionId: "pi-session-1",
    now: 10,
  });
  await saveTicketSessionRegistry(project, "sess-002", {
    version: 1,
    session: {
      ...record,
      status: "error",
      acknowledgedAt: 11,
      model: "opus",
      provider: "anthropic",
      error: "old error",
      lastDispatch: { action: "execute", status: "pending", dispatchedAt: 12, promptSummary: "sent execute; awaiting response" },
      updatedAt: 20,
    },
  });
  await writeWorkflowHeartbeat(project, "sess-002", {
    version: 1,
    workflowSessionId: record.id,
    ticketId: "sess-002",
    projectCwd: project,
    state: "error",
    stateSince: 20,
    updatedAt: 20,
  });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  const restarted = await restartTicketSession(
    { cwd: project, ticketId: "sess-002", mode: "new-conversation", insideTmux: false, dashboardCommand: "dashboard", now: () => 50 },
    tmux,
    fakeRunner(),
  );

  assert.equal(restarted.id, record.id);
  assert.equal(restarted.status, "starting");
  assert.equal(restarted.piSessionFile, undefined);
  assert.equal(restarted.piSessionId, undefined);
  assert.equal(restarted.acknowledgedAt, undefined);
  assert.equal(restarted.model, undefined);
  assert.equal(restarted.provider, undefined);
  assert.equal(restarted.error, undefined);
  assert.equal(restarted.lastDispatch, undefined);
  assert.deepEqual(restarted.mcp, { statePath: projectMcpStatePath(project), names: ["filesystem"] });
  await assert.rejects(() => stat(ticketHeartbeatPath(project, "sess-002")), /ENOENT/);
  const command = tmux.calls.find((call) => call.args[0] === "new-session")?.args[6] ?? "";
  assert.doesNotMatch(command, /--session/);
});

test("restartTicketSession resume requires saved Pi history before tmux mutation", async () => {
  const project = await tempProject();
  const record = createWorkflowSessionRecord({ ticketId: "sess-002", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "sess-002", { version: 1, session: { ...record, status: "stopped", updatedAt: 20 } });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  await assert.rejects(
    () => restartTicketSession({ cwd: project, ticketId: "sess-002", mode: "resume", insideTmux: false, dashboardCommand: "dashboard" }, tmux, fakeRunner()),
    /Pi session history is not saved yet/,
  );

  assert.deepEqual(tmux.calls, []);
});

test("restartTicketSession resume rejects empty saved Pi history before tmux mutation", async () => {
  const project = await tempProject();
  const savedSession = join(project, "empty.jsonl");
  await writeFile(savedSession, "", "utf8");
  const record = createWorkflowSessionRecord({ ticketId: "sess-002", projectCwd: project, sessionId: "session-1", piSessionFile: savedSession, now: 10 });
  await saveTicketSessionRegistry(project, "sess-002", { version: 1, session: { ...record, status: "stopped", updatedAt: 20 } });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  await assert.rejects(
    () => restartTicketSession({ cwd: project, ticketId: "sess-002", mode: "resume", insideTmux: false, dashboardCommand: "dashboard" }, tmux, fakeRunner()),
    /Pi session history is not saved yet/,
  );

  assert.deepEqual(tmux.calls, []);
});

test("restartTicketSession reports missing registry rows", async () => {
  const project = await tempProject();

  await assert.rejects(
    () => restartTicketSession({ cwd: project, ticketId: "sess-002", mode: "new-conversation", insideTmux: false, dashboardCommand: "dashboard" }, fakeTmux(() => ({ stdout: "", stderr: "" })), fakeRunner()),
    /no existing session; use open-ticket first/,
  );
});

test("restartTicketSession marks registry error when relaunch fails", async () => {
  const project = await tempProject();
  const record = createWorkflowSessionRecord({ ticketId: "sess-002", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "sess-002", { version: 1, session: { ...record, status: "stopped", updatedAt: 20 } });
  const tmux = fakeTmux((call) => {
    if (call.args[0] === "has-session") throw new Error("missing");
    if (call.args[0] === "new-session") throw new Error("tmux create failed");
    return { stdout: "", stderr: "" };
  });

  await assert.rejects(
    () => restartTicketSession({ cwd: project, ticketId: "sess-002", mode: "new-conversation", insideTmux: false, dashboardCommand: "dashboard", now: () => 50 }, tmux, fakeRunner()),
    /tmux create failed/,
  );

  const registry = await loadTicketSessionRegistry(project, "sess-002");
  assert.equal(registry.session?.id, record.id);
  assert.equal(registry.session?.status, "error");
  assert.equal(registry.session?.error, "tmux create failed");
});

test("restartTicketSession switches inside tmux with dashboard return binding", async () => {
  const project = await tempProject();
  const savedSession = join(project, "saved.jsonl");
  await writeFile(savedSession, "{}\n", "utf8");
  const piDir = await mkdtemp(join(tmpdir(), "wf-pi-state-"));
  const record = createWorkflowSessionRecord({ ticketId: "sess-002", projectCwd: project, sessionId: "session-1", piSessionFile: savedSession, now: 10 });
  await saveTicketSessionRegistry(project, "sess-002", { version: 1, session: { ...record, status: "stopped", updatedAt: 20 } });
  const tmux = fakeTmux((call) => {
    if (call.args[0] === "display-message" && call.args.at(-1) === "#{session_name}") return { stdout: "other\n", stderr: "" };
    if (call.args[0] === "display-message" && call.args.at(-1) === "#{client_name}") return { stdout: "client-1\n", stderr: "" };
    if (call.args[0] === "list-keys") return { stdout: "", stderr: "" };
    return { stdout: "", stderr: "" };
  });
  const runner = fakeRunner();

  await restartTicketSession(
    {
      cwd: project,
      ticketId: "sess-002",
      mode: "resume",
      insideTmux: true,
      dashboardCommand: "'/node' '/pkg/cli.js' tui",
      env: { PI_CODING_AGENT_DIR: piDir },
    },
    tmux,
    runner,
  );

  const bind = tmux.calls.find((call) => call.args[0] === "bind-key");
  assert.ok(bind);
  assert.match(bind.args[4] ?? "", /tmux switch-client -t 'wf-pi'/);
  assert.deepEqual(tmux.calls.at(-1), { command: "tmux", args: ["switch-client", "-c", "client-1", "-t", record.tmuxSession] });
  assert.deepEqual(runner.calls, []);
});
