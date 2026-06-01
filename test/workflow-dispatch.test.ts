import assert from "node:assert/strict";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp } from "node:fs/promises";
import { test } from "node:test";
import { dispatchWorkflowAction } from "../src/app/workflow-dispatch.js";
import { ticketSessionPath } from "../src/core/paths.js";
import { createWorkflowSessionRecord, loadTicketSessionRegistry, saveTicketSessionRegistry, writeWorkflowHeartbeat } from "../src/core/registry.js";
import type { CommandResult, TmuxExec } from "../src/core/tmux.js";
import { successfulTmux } from "./fixtures/fakes.js";
import { createWorkflowProjectFixture, writePlan, writeSession } from "./fixtures/project.js";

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

async function tempProject(features = featureYaml()): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "wf-pi-dispatch-"));
  await mkdir(join(dir, "agent-work"), { recursive: true });
  await writeFile(join(dir, "agent-work", "features.yaml"), features, "utf8");
  return dir;
}

function featureYaml(): string {
  return `- id: flow-003
  status: pending
  description: Dispatch workflow skill actions into the selected ticket session.
  priority: 2
  depends_on: []
  plan_file: agent-work/plans/flow-003.md
`;
}

test("dispatchWorkflowAction rejects unknown tickets before reading session state", async () => {
  const project = await tempProject();
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  await assert.rejects(() => dispatchWorkflowAction({ cwd: project, ticketId: "missing-001", action: "plan-md" }, tmux), /Unknown ticket: missing-001/);
  await assert.rejects(() => stat(ticketSessionPath(project, "missing-001")), /ENOENT/);
  assert.deepEqual(tmux.calls, []);
});

test("dispatchWorkflowAction returns no-session without sending", async () => {
  const project = await tempProject();
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  assert.deepEqual(await dispatchWorkflowAction({ cwd: project, ticketId: "flow-003", action: "execute" }, tmux), {
    sent: false,
    ticketId: "flow-003",
    action: "execute",
    reason: "no-session",
  });
  assert.deepEqual(tmux.calls, []);
});

test("dispatchWorkflowAction returns session-not-running without starting or sending", async () => {
  const project = await tempProject();
  const record = createWorkflowSessionRecord({ ticketId: "flow-003", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "flow-003", { version: 1, session: { ...record, status: "running" } });
  const tmux = fakeTmux((call) => {
    if (call.args[0] === "has-session") throw new Error("missing");
    return { stdout: "", stderr: "" };
  });

  const result = await dispatchWorkflowAction({ cwd: project, ticketId: "flow-003", action: "execute" }, tmux);

  assert.deepEqual(result, { sent: false, ticketId: "flow-003", action: "execute", reason: "session-not-running" });
  assert.deepEqual(tmux.calls, [{ command: "tmux", args: ["has-session", "-t", record.tmuxSession] }]);
  assert.equal((await loadTicketSessionRegistry(project, "flow-003")).session?.lastDispatch, undefined);
});

test("dispatchWorkflowAction sends fixture plan-md prompt and records pending delivery", async (t) => {
  const { projectRoot, tickets, cleanup } = await createWorkflowProjectFixture();
  t.after(cleanup);
  await writePlan(projectRoot, tickets.readyAction, "# planner plan\n");
  const record = await writeSession(projectRoot, tickets.readyAction, { now: 10 });
  const tmux = successfulTmux();

  const result = await dispatchWorkflowAction({ cwd: projectRoot, ticketId: tickets.readyAction, action: "plan-md", now: () => 500 }, tmux);

  assert.equal(result.sent, true);
  if (result.sent) {
    assert.equal(result.tmuxSession, record.tmuxSession);
    assert.match(result.prompt, /Run ONLY the plan-md workflow step/);
    assert.match(result.prompt, /Create\/update exactly this tracked plan path: agent-work\/plans\/planner-001\.md/);
  }
  assert.equal(tmux.calls.find((call) => call.args[0] === "set-buffer")?.args.at(-1)?.includes("Run ONLY the plan-md workflow step"), true);
  assert.deepEqual((await loadTicketSessionRegistry(projectRoot, tickets.readyAction)).session?.lastDispatch, {
    action: "plan-md",
    status: "pending",
    dispatchedAt: 500,
    promptSummary: "sent plan-md; awaiting response",
  });
});

test("dispatchWorkflowAction sends configured custom action prompts and records pending delivery", async () => {
  const project = await tempProject();
  await writeFile(join(project, "agent-work", "workflow.json"), JSON.stringify({
    version: 1,
    actions: [{ id: "ship", skill: "ship-it", label: "ship", short: "SH", requiresConfirmation: true, confirmationReason: "ship finalizes work", defaultForStages: ["commit"] }],
  }), "utf8");
  const record = createWorkflowSessionRecord({ ticketId: "flow-003", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "flow-003", { version: 1, session: { ...record, status: "running" } });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  assert.deepEqual(await dispatchWorkflowAction({ cwd: project, ticketId: "flow-003", action: "ship", customMessage: "release notes" }, tmux), {
    sent: false,
    ticketId: "flow-003",
    action: "ship",
    reason: "confirmation-required",
  });

  const result = await dispatchWorkflowAction({ cwd: project, ticketId: "flow-003", action: "ship", customMessage: "release notes", confirmed: true, now: () => 300 }, tmux);

  assert.equal(result.sent, true);
  if (result.sent) {
    assert.match(result.prompt, /Run ONLY the ship-it workflow step/);
    assert.match(result.prompt, /Use and follow: \$SKILLS_ROOT\/ship-it\/SKILL\.md/);
    assert.match(result.prompt, /Run only this ship phase/);
    assert.match(result.prompt, /Additional caller message:\nrelease notes/);
  }
  assert.deepEqual((await loadTicketSessionRegistry(project, "flow-003")).session?.lastDispatch, {
    action: "ship",
    status: "pending",
    dispatchedAt: 300,
    promptSummary: "sent ship; awaiting response",
  });
});

test("dispatchWorkflowAction loads user workflow config from provided env", async () => {
  const project = await tempProject();
  const piDir = await mkdtemp(join(tmpdir(), "wf-pi-dispatch-env-"));
  await mkdir(join(piDir, "wf-pi"), { recursive: true });
  await writeFile(join(piDir, "wf-pi", "config.json"), JSON.stringify({ version: 1, workflow: { actions: [{ id: "ship", skill: "ship-it", label: "ship", short: "SH" }] } }), "utf8");
  const record = createWorkflowSessionRecord({ ticketId: "flow-003", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "flow-003", { version: 1, session: { ...record, status: "running" } });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  const result = await dispatchWorkflowAction({ cwd: project, ticketId: "flow-003", action: "ship", env: { PI_CODING_AGENT_DIR: piDir } }, tmux);

  assert.equal(result.sent, true);
  if (result.sent) assert.match(result.prompt, /Run ONLY the ship-it workflow step/);
});

test("dispatchWorkflowAction rejects actions outside the loaded workflow definition", async () => {
  const project = await tempProject();
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  await assert.rejects(() => dispatchWorkflowAction({ cwd: project, ticketId: "flow-003", action: "ship" }, tmux), /Unknown workflow action: ship/);
  assert.deepEqual(tmux.calls, []);
});

test("dispatchWorkflowAction appends optional custom messages and ignores blank ones", async () => {
  const project = await tempProject();
  const record = createWorkflowSessionRecord({ ticketId: "flow-003", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "flow-003", { version: 1, session: { ...record, status: "running" } });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  const result = await dispatchWorkflowAction({ cwd: project, ticketId: "flow-003", action: "review", customMessage: "Please check footer copy.", now: () => 100 }, tmux);

  assert.equal(result.sent, true);
  if (result.sent) {
    assert.match(result.prompt, /Run ONLY the review workflow step/);
    assert.match(result.prompt, /Additional caller message:\nPlease check footer copy\./);
  }
  assert.equal(tmux.calls.find((call) => call.args[0] === "set-buffer")?.args.at(-1)?.includes("Please check footer copy."), true);

  const blank = await dispatchWorkflowAction({ cwd: project, ticketId: "flow-003", action: "review", customMessage: "   ", now: () => 200 }, tmux);
  assert.equal(blank.sent, true);
  if (blank.sent) assert.doesNotMatch(blank.prompt, /Additional caller message/);
});

test("dispatchWorkflowAction rejects multiline custom messages before sending", async () => {
  const project = await tempProject();
  const record = createWorkflowSessionRecord({ ticketId: "flow-003", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "flow-003", { version: 1, session: { ...record, status: "running" } });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  assert.deepEqual(await dispatchWorkflowAction({ cwd: project, ticketId: "flow-003", action: "review", customMessage: "one\ntwo" }, tmux), {
    sent: false,
    ticketId: "flow-003",
    action: "review",
    reason: "multiline-custom-message",
  });
  assert.deepEqual(tmux.calls, []);
  assert.equal((await loadTicketSessionRegistry(project, "flow-003")).session?.lastDispatch, undefined);
});

test("dispatchWorkflowAction requires live sendable session status", async () => {
  const project = await tempProject();
  const record = createWorkflowSessionRecord({ ticketId: "flow-003", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "flow-003", { version: 1, session: { ...record, status: "running" } });
  await writeWorkflowHeartbeat(project, "flow-003", { version: 1, workflowSessionId: record.id, ticketId: "flow-003", projectCwd: project, state: "shutdown", stateSince: 20, updatedAt: 20 });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  assert.deepEqual(await dispatchWorkflowAction({ cwd: project, ticketId: "flow-003", action: "execute" }, tmux), {
    sent: false,
    ticketId: "flow-003",
    action: "execute",
    reason: "session-not-live",
    status: "stopped",
  });
  assert.deepEqual(tmux.calls, []);
  assert.equal((await loadTicketSessionRegistry(project, "flow-003")).session?.lastDispatch, undefined);
});

test("dispatchWorkflowAction sends prompt to live tmux session and records pending delivery", async () => {
  const project = await tempProject();
  const record = createWorkflowSessionRecord({ ticketId: "flow-003", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "flow-003", { version: 1, session: { ...record, status: "running" } });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  const result = await dispatchWorkflowAction({ cwd: project, ticketId: "flow-003", action: "execute", now: () => 100 }, tmux);

  assert.equal(result.sent, true);
  if (result.sent) {
    assert.equal(result.tmuxSession, record.tmuxSession);
    assert.match(result.prompt, /Run ONLY the execute workflow step/);
    assert.match(result.prompt, /Use the tracked plan at agent-work\/plans\/flow-003\.md\./);
  }
  assert.equal(tmux.calls.find((call) => call.args[0] === "set-buffer")?.args.at(-1)?.includes("Run ONLY the execute workflow step"), true);
  const registry = await loadTicketSessionRegistry(project, "flow-003");
  assert.deepEqual(registry.session?.lastDispatch, {
    action: "execute",
    status: "pending",
    dispatchedAt: 100,
    promptSummary: "sent execute; awaiting response",
  });
  assert.equal(registry.session?.updatedAt, 100);
});

test("dispatchWorkflowAction gates commit until confirmation", async () => {
  const project = await tempProject();
  const record = createWorkflowSessionRecord({ ticketId: "flow-003", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "flow-003", { version: 1, session: { ...record, status: "running" } });
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  assert.deepEqual(await dispatchWorkflowAction({ cwd: project, ticketId: "flow-003", action: "commit", customMessage: "archive after visual QA" }, tmux), {
    sent: false,
    ticketId: "flow-003",
    action: "commit",
    reason: "confirmation-required",
  });
  assert.deepEqual(tmux.calls, []);

  const sent = await dispatchWorkflowAction({ cwd: project, ticketId: "flow-003", action: "commit", confirmed: true, now: () => 200 }, tmux);
  assert.equal(sent.sent, true);
  assert.equal((await loadTicketSessionRegistry(project, "flow-003")).session?.lastDispatch?.action, "commit");
});

test("dispatchWorkflowAction leaves registry unchanged when tmux send fails", async () => {
  const project = await tempProject();
  const record = createWorkflowSessionRecord({ ticketId: "flow-003", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "flow-003", { version: 1, session: { ...record, status: "running" } });
  const tmux = fakeTmux((call) => {
    if (call.args[0] === "paste-buffer") throw new Error("paste failed");
    return { stdout: "", stderr: "" };
  });

  await assert.rejects(() => dispatchWorkflowAction({ cwd: project, ticketId: "flow-003", action: "execute" }, tmux), /paste failed/);
  assert.equal((await loadTicketSessionRegistry(project, "flow-003")).session?.lastDispatch, undefined);
});
