import assert from "node:assert/strict";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp } from "node:fs/promises";
import { test } from "node:test";
import { openTicketSession, type TicketSessionRunner } from "../src/app/ticket-session.js";
import { PROJECT_ROOT_ENV, WORKFLOW_SESSION_ID_ENV, WORKFLOW_TICKET_ID_ENV, ticketTmuxSessionName } from "../src/core/names.js";
import { ticketSessionPath } from "../src/core/paths.js";
import { createWorkflowSessionRecord, loadTicketSessionRegistry, saveTicketSessionRegistry } from "../src/core/registry.js";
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
  assert.doesNotMatch(command, /--session|--fork|Run ONLY|MCP|Skills/);
  assert.deepEqual(runner.calls, [{ command: "tmux", args: ["attach-session", "-t", record.tmuxSession] }]);
});

test("openTicketSession reuses existing live registry session without creating another tmux session", async () => {
  const project = await tempProject();
  const record = createWorkflowSessionRecord({ ticketId: "sess-002", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "sess-002", { version: 1, session: record });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));
  const runner = fakeRunner();

  const opened = await openTicketSession({ cwd: project, ticketId: "sess-002", insideTmux: false, dashboardCommand: "dashboard" }, tmux, runner);

  assert.equal(opened.id, record.id);
  assert.equal(tmux.calls.filter((call) => call.args[0] === "new-session").length, 0);
  assert.ok(tmux.calls.some((call) => call.args[0] === "set-option"));
  assert.deepEqual(runner.calls, [{ command: "tmux", args: ["attach-session", "-t", record.tmuxSession] }]);
});

test("openTicketSession restarts missing tmux with the existing workflow session id", async () => {
  const project = await tempProject();
  const record = createWorkflowSessionRecord({ ticketId: "sess-002", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "sess-002", { version: 1, session: { ...record, status: "waiting", updatedAt: 20 } });
  const tmux = fakeTmux((call) => {
    if (call.args[0] === "has-session") throw new Error("missing");
    return { stdout: "", stderr: "" };
  });

  const opened = await openTicketSession({ cwd: project, ticketId: "sess-002", insideTmux: false, dashboardCommand: "dashboard", now: () => 50 }, tmux, fakeRunner());

  assert.equal(opened.id, record.id);
  assert.equal(tmux.calls.find((call) => call.args[0] === "new-session")?.args[3], record.tmuxSession);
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
