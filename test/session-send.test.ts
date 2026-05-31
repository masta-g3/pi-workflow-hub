import assert from "node:assert/strict";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { sendPromptToTicketSession } from "../src/app/session-send.js";
import { ticketSessionPath } from "../src/core/paths.js";
import {
  createWorkflowSessionRecord,
  loadTicketSessionRegistry,
  saveTicketSessionRegistry,
  writeWorkflowHeartbeat,
  type WorkflowSessionStatus,
} from "../src/core/registry.js";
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

async function tempProject(features = featureYaml()): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "wf-pi-send-"));
  await mkdir(join(dir, "agent-work"), { recursive: true });
  await writeFile(join(dir, "agent-work", "features.yaml"), features, "utf8");
  return dir;
}

function featureYaml(): string {
  return `- id: sess-004
  status: in_progress
  description: Send prompt to a ticket session.
  priority: 2
  depends_on: []
`;
}

async function saveSession(project: string, status: WorkflowSessionStatus = "running") {
  const record = createWorkflowSessionRecord({ ticketId: "sess-004", projectCwd: project, sessionId: "session-1", now: 10 });
  await saveTicketSessionRegistry(project, "sess-004", { version: 1, session: { ...record, status } });
  return { ...record, status };
}

test("sendPromptToTicketSession rejects blank and multiline prompts before tmux checks", async () => {
  const project = await tempProject();
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  assert.deepEqual(await sendPromptToTicketSession({ cwd: project, ticketId: "sess-004", prompt: "  " }, tmux), {
    sent: false,
    ticketId: "sess-004",
    reason: "blank-prompt",
  });
  assert.deepEqual(await sendPromptToTicketSession({ cwd: project, ticketId: "sess-004", prompt: "hello\nthere" }, tmux), {
    sent: false,
    ticketId: "sess-004",
    reason: "multiline-prompt",
  });
  assert.deepEqual(tmux.calls, []);
});

test("sendPromptToTicketSession rejects unknown tickets before reading session state", async () => {
  const project = await tempProject();
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  await assert.rejects(() => sendPromptToTicketSession({ cwd: project, ticketId: "missing-001", prompt: "hello" }, tmux), /Unknown ticket: missing-001/);
  await assert.rejects(() => stat(ticketSessionPath(project, "missing-001")), /ENOENT/);
  assert.deepEqual(tmux.calls, []);
});

test("sendPromptToTicketSession returns no-session without sending", async () => {
  const project = await tempProject();
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  assert.deepEqual(await sendPromptToTicketSession({ cwd: project, ticketId: "sess-004", prompt: "hello" }, tmux), {
    sent: false,
    ticketId: "sess-004",
    reason: "no-session",
  });
  assert.deepEqual(tmux.calls, []);
});

test("sendPromptToTicketSession blocks non-sendable session statuses without tmux checks", async () => {
  for (const status of ["starting", "stopped", "error"] as const) {
    const project = await tempProject();
    await saveSession(project, status);
    const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

    assert.deepEqual(await sendPromptToTicketSession({ cwd: project, ticketId: "sess-004", prompt: "hello" }, tmux), {
      sent: false,
      ticketId: "sess-004",
      reason: "session-not-live",
      status,
    });
    assert.deepEqual(tmux.calls, []);
  }
});

test("sendPromptToTicketSession respects matching shutdown and error heartbeats", async () => {
  for (const [state, status] of [["shutdown", "stopped"], ["error", "error"]] as const) {
    const project = await tempProject();
    const record = await saveSession(project, "running");
    await writeWorkflowHeartbeat(project, "sess-004", {
      version: 1,
      workflowSessionId: record.id,
      ticketId: "sess-004",
      projectCwd: project,
      state,
      stateSince: 20,
      updatedAt: 20,
    });
    const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

    assert.deepEqual(await sendPromptToTicketSession({ cwd: project, ticketId: "sess-004", prompt: "hello" }, tmux), {
      sent: false,
      ticketId: "sess-004",
      reason: "session-not-live",
      status,
    });
    assert.deepEqual(tmux.calls, []);
  }
});

test("sendPromptToTicketSession returns session-not-running without starting or sending", async () => {
  const project = await tempProject();
  const record = await saveSession(project, "running");
  const tmux = fakeTmux((call) => {
    if (call.args[0] === "has-session") throw new Error("missing");
    return { stdout: "", stderr: "" };
  });

  const result = await sendPromptToTicketSession({ cwd: project, ticketId: "sess-004", prompt: "hello" }, tmux);

  assert.deepEqual(result, { sent: false, ticketId: "sess-004", reason: "session-not-running", status: "running" });
  assert.deepEqual(tmux.calls, [{ command: "tmux", args: ["has-session", "-t", record.tmuxSession] }]);
});

test("sendPromptToTicketSession sends trimmed prompt to live session without mutating dispatch state", async () => {
  const project = await tempProject();
  const record = await saveSession(project, "waiting");
  const tmux = fakeTmux(() => ({ stdout: "", stderr: "" }));

  const result = await sendPromptToTicketSession({ cwd: project, ticketId: "sess-004", prompt: "  fix it  " }, tmux);

  assert.deepEqual(result, { sent: true, ticketId: "sess-004", tmuxSession: record.tmuxSession, prompt: "fix it" });
  assert.deepEqual(tmux.calls, [
    { command: "tmux", args: ["has-session", "-t", record.tmuxSession] },
    { command: "tmux", args: ["set-buffer", "-b", `wf-pi-send-${process.pid}`, "--", "fix it"] },
    { command: "tmux", args: ["paste-buffer", "-d", "-b", `wf-pi-send-${process.pid}`, "-t", record.tmuxSession] },
    { command: "tmux", args: ["send-keys", "-t", record.tmuxSession, "Enter"] },
  ]);
  assert.equal((await loadTicketSessionRegistry(project, "sess-004")).session?.lastDispatch, undefined);
});

test("sendPromptToTicketSession leaves registry unchanged when tmux send fails", async () => {
  const project = await tempProject();
  await saveSession(project, "idle");
  const tmux = fakeTmux((call) => {
    if (call.args[0] === "paste-buffer") throw new Error("paste failed");
    return { stdout: "", stderr: "" };
  });

  await assert.rejects(() => sendPromptToTicketSession({ cwd: project, ticketId: "sess-004", prompt: "hello" }, tmux), /paste failed/);
  assert.equal((await loadTicketSessionRegistry(project, "sess-004")).session?.lastDispatch, undefined);
});
