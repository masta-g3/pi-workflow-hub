import assert from "node:assert/strict";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { mkdtemp } from "node:fs/promises";
import { writeJsonAtomic } from "../src/core/atomic-json.js";
import { ticketTmuxSessionName } from "../src/core/names.js";
import { ticketHeartbeatPath, ticketSessionLockPath, ticketSessionPath } from "../src/core/paths.js";
import {
  createWorkflowSessionRecord,
  emptyTicketSessionRegistry,
  loadTicketSessionRegistry,
  readWorkflowHeartbeat,
  removeWorkflowSession,
  saveTicketSessionRegistry,
  updateTicketSessionRegistry,
  upsertWorkflowSession,
  withTicketSessionLock,
  writeWorkflowHeartbeat,
  type WorkflowHeartbeat,
  type WorkflowSessionRecord,
} from "../src/core/registry.js";

async function tempProject(): Promise<string> {
  return mkdtemp(join(tmpdir(), "wf-pi-registry-"));
}

function session(overrides: Partial<WorkflowSessionRecord> = {}): WorkflowSessionRecord {
  const id = overrides.id ?? "session-1";
  return {
    id,
    ticketId: "infra-003",
    projectCwd: "/tmp/project",
    tmuxSession: ticketTmuxSessionName(id),
    status: "starting",
    createdAt: 10,
    updatedAt: 10,
    ...overrides,
  };
}

function heartbeat(overrides: Partial<WorkflowHeartbeat> = {}): WorkflowHeartbeat {
  return {
    version: 1,
    workflowSessionId: "session-1",
    ticketId: "infra-003",
    projectCwd: "/tmp/project",
    state: "waiting",
    stateSince: 20,
    updatedAt: 30,
    ...overrides,
  };
}

test("missing session registry loads as empty v1 registry", async () => {
  assert.deepEqual(await loadTicketSessionRegistry(await tempProject(), "infra-003"), emptyTicketSessionRegistry());
});

test("session registry save/load round trips a session record", async () => {
  const projectRoot = await tempProject();
  const registry = { version: 1 as const, session: session({ agent: "worker", planFile: "agent-work/plans/infra-003.md" }) };

  await saveTicketSessionRegistry(projectRoot, "infra-003", registry);

  assert.deepEqual(await loadTicketSessionRegistry(projectRoot, "infra-003"), registry);
});



test("session registry save/load round trips skills and MCP snapshots", async () => {
  const projectRoot = await tempProject();
  const registry = {
    version: 1 as const,
    session: session({
      skills: { statePath: join(projectRoot, ".pi", "sessions", "skills.json"), names: ["docs", "tests"], updatedAt: 50 },
      mcp: { statePath: join(projectRoot, ".pi", "sessions", "mcp.json"), names: ["filesystem"], updatedAt: 51 },
    }),
  };

  await saveTicketSessionRegistry(projectRoot, "infra-003", registry);

  assert.deepEqual(await loadTicketSessionRegistry(projectRoot, "infra-003"), registry);
});

test("session registry save/load round trips pending workflow dispatch state", async () => {
  const projectRoot = await tempProject();
  const registry = {
    version: 1 as const,
    session: session({
      lastDispatch: {
        action: "plan-md",
        status: "pending",
        dispatchedAt: 50,
        promptSummary: "sent plan-md; awaiting response",
      },
    }),
  };
  const customRegistry = {
    version: 1 as const,
    session: session({
      lastDispatch: {
        action: "ship",
        status: "pending" as const,
        dispatchedAt: 60,
        promptSummary: "sent ship; awaiting response",
      },
    }),
  };

  await saveTicketSessionRegistry(projectRoot, "infra-003", registry);
  assert.deepEqual(await loadTicketSessionRegistry(projectRoot, "infra-003"), registry);

  await saveTicketSessionRegistry(projectRoot, "infra-003", customRegistry);
  assert.deepEqual(await loadTicketSessionRegistry(projectRoot, "infra-003"), customRegistry);
});

test("createWorkflowSessionRecord derives stable identity and minimal operational fields", () => {
  assert.deepEqual(
    createWorkflowSessionRecord({
      ticketId: "sess-001",
      agent: "worker",
      projectCwd: "relative-project",
      planFile: "agent-work/plans/sess-001.md",
      sessionId: "0191f2c0-1234-4abc-9def-000000000001",
      now: 1710000000000,
    }),
    {
      id: "0191f2c0-1234-4abc-9def-000000000001",
      ticketId: "sess-001",
      agent: "worker",
      projectCwd: resolve("relative-project"),
      tmuxSession: "wf-pi-ticket-0191f2c0-1234-4abc-9def-000000000001",
      status: "starting",
      planFile: "agent-work/plans/sess-001.md",
      createdAt: 1710000000000,
      updatedAt: 1710000000000,
    },
  );
});

test("createWorkflowSessionRecord generates a stable tmux name from a new session id", () => {
  const record = createWorkflowSessionRecord({ ticketId: "sess-001", projectCwd: "/tmp/project", now: 20 });

  assert.match(record.id, /^[0-9a-f-]{36}$/);
  assert.equal(record.tmuxSession, ticketTmuxSessionName(record.id));
  assert.equal(record.status, "starting");
  assert.equal(record.createdAt, 20);
  assert.equal(record.updatedAt, 20);
});

test("session registry rejects unsupported versions, corrupt JSON, and ticket mismatches with path context", async () => {
  const projectRoot = await tempProject();
  const path = ticketSessionPath(projectRoot, "infra-003");

  await writeJsonAtomic(path, { version: 2, session: null });
  await assert.rejects(() => loadTicketSessionRegistry(projectRoot, "infra-003"), /session\.json.*unsupported/);

  await writeJsonAtomic(path, { version: 1, session: session({ ticketId: "other-001" }) });
  await assert.rejects(() => loadTicketSessionRegistry(projectRoot, "infra-003"), /session\.json.*ticketId/);

  await writeJsonAtomic(path, { version: 1, session: session({ tmuxSession: "wf-pi-ticket-stale" }) });
  await assert.rejects(() => loadTicketSessionRegistry(projectRoot, "infra-003"), /session\.json.*tmuxSession/);

  for (const [field, value] of Object.entries({
    description: "canonical feature data does not belong here",
    priority: 1,
    epic: "infra",
    depends_on: ["infra-001"],
    group: "generic hub grouping does not belong here",
    stateDir: "/tmp/pi-agent-hub",
  })) {
    await writeJsonAtomic(path, { version: 1, session: { ...session(), [field]: value } });
    await assert.rejects(() => loadTicketSessionRegistry(projectRoot, "infra-003"), new RegExp(`session\\.json.*${field}`));
  }

  for (const agent of ["", " ", 42]) {
    await writeJsonAtomic(path, { version: 1, session: session({ agent: agent as string }) });
    await assert.rejects(() => loadTicketSessionRegistry(projectRoot, "infra-003"), /session\.json.*agent/);
  }

  await rm(path, { force: true });
  await writeJsonAtomic(path, { version: 1, session: {} });
  await assert.rejects(() => loadTicketSessionRegistry(projectRoot, "infra-003"), /session\.json.*id/);

  await rm(path, { force: true });
  await mkdir(join(projectRoot, "agent-work", "tickets", "infra-003"), { recursive: true });
  await writeFile(path, "{", "utf8");
  await assert.rejects(() => loadTicketSessionRegistry(projectRoot, "infra-003"), /session\.json.*JSON/);
});



test("session registry rejects invalid skills and MCP snapshots", async () => {
  const projectRoot = await tempProject();
  const path = ticketSessionPath(projectRoot, "infra-003");

  await writeJsonAtomic(path, { version: 1, session: session({ skills: { statePath: "", names: ["docs"] } }) });
  await assert.rejects(() => loadTicketSessionRegistry(projectRoot, "infra-003"), /session\.json.*skills\.statePath/);

  await writeJsonAtomic(path, { version: 1, session: session({ skills: { statePath: "/tmp/skills.json", names: [""] } }) });
  await assert.rejects(() => loadTicketSessionRegistry(projectRoot, "infra-003"), /session\.json.*skills\.names/);

  await writeJsonAtomic(path, { version: 1, session: session({ mcp: { statePath: "/tmp/mcp.json", names: ["bad,id"] } }) });
  await assert.rejects(() => loadTicketSessionRegistry(projectRoot, "infra-003"), /safe MCP server id/);

  await writeJsonAtomic(path, { version: 1, session: session({ mcp: { statePath: "/tmp/mcp.json", names: ["filesystem"], extra: true } as never }) });
  await assert.rejects(() => loadTicketSessionRegistry(projectRoot, "infra-003"), /mcp\.extra.*not supported/);
});

test("session registry rejects invalid workflow dispatch state", async () => {
  const projectRoot = await tempProject();
  const path = ticketSessionPath(projectRoot, "infra-003");

  await writeJsonAtomic(path, { version: 1, session: session({ lastDispatch: { action: "bad/action", status: "pending", dispatchedAt: 50, promptSummary: "sent" } as never }) });
  await assert.rejects(() => loadTicketSessionRegistry(projectRoot, "infra-003"), /session\.json.*lastDispatch\.action/);

  await writeJsonAtomic(path, { version: 1, session: session({ lastDispatch: { action: "execute", status: "done", dispatchedAt: 50, promptSummary: "sent" } as never }) });
  await assert.rejects(() => loadTicketSessionRegistry(projectRoot, "infra-003"), /session\.json.*lastDispatch\.status/);

  await writeJsonAtomic(path, { version: 1, session: session({ lastDispatch: { action: "execute", status: "pending", dispatchedAt: Number.NaN, promptSummary: "sent" } }) });
  await assert.rejects(() => loadTicketSessionRegistry(projectRoot, "infra-003"), /session\.json.*lastDispatch\.dispatchedAt/);

  await writeJsonAtomic(path, { version: 1, session: session({ lastDispatch: { action: "execute", status: "pending", dispatchedAt: 50, promptSummary: 42 } as never }) });
  await assert.rejects(() => loadTicketSessionRegistry(projectRoot, "infra-003"), /session\.json.*lastDispatch\.promptSummary/);
});

test("updateTicketSessionRegistry serializes concurrent-like updates without losing mutations", async () => {
  const projectRoot = await tempProject();
  await saveTicketSessionRegistry(projectRoot, "infra-003", { version: 1, session: session({ error: "" }) });

  const tokens = Array.from({ length: 10 }, (_, index) => `token-${index}`);
  await Promise.all(
    tokens.map((token, index) =>
      updateTicketSessionRegistry(projectRoot, "infra-003", (registry) => {
        assert.ok(registry.session);
        return {
          ...registry,
          session: {
            ...registry.session,
            error: registry.session.error ? `${registry.session.error},${token}` : token,
            updatedAt: 100 + index,
          },
        };
      }),
    ),
  );

  const final = await loadTicketSessionRegistry(projectRoot, "infra-003");
  assert.deepEqual(new Set(final.session?.error?.split(",")), new Set(tokens));
});

test("ticket session locks time out and successful operations clean up", async () => {
  const projectRoot = await tempProject();
  const lockPath = ticketSessionLockPath(projectRoot, "infra-003");

  await mkdir(lockPath, { recursive: true });
  await assert.rejects(
    () => withTicketSessionLock(projectRoot, "infra-003", async () => undefined, { timeoutMs: 20 }),
    /session\.lock/,
  );
  await rm(lockPath, { recursive: true, force: true });

  await updateTicketSessionRegistry(projectRoot, "infra-003", (registry) => registry);
  await assert.rejects(() => stat(lockPath), /ENOENT/);
});

test("upsertWorkflowSession enforces one matching ticket session", () => {
  const first = session();
  const second = session({ updatedAt: 20 });

  assert.deepEqual(upsertWorkflowSession(emptyTicketSessionRegistry(), "infra-003", first), { version: 1, session: first });
  assert.deepEqual(upsertWorkflowSession({ version: 1, session: first }, "infra-003", second), { version: 1, session: second });
  assert.throws(() => upsertWorkflowSession({ version: 1, session: first }, "infra-003", session({ id: "session-2" })), /one active session/);
  assert.throws(() => upsertWorkflowSession(emptyTicketSessionRegistry(), "infra-003", session({ ticketId: "other-001" })), /ticketId/);
  assert.throws(() => upsertWorkflowSession(emptyTicketSessionRegistry(), "infra-003", session({ tmuxSession: "wf-pi-ticket-stale" })), /tmuxSession/);
});

test("saveTicketSessionRegistry rejects session ticket mismatches", async () => {
  const projectRoot = await tempProject();
  await assert.rejects(
    () => saveTicketSessionRegistry(projectRoot, "infra-003", { version: 1, session: session({ ticketId: "other-001" }) }),
    /ticketId/,
  );
});

test("removeWorkflowSession clears the matching session and rejects unknown ids", () => {
  const record = session();
  assert.deepEqual(removeWorkflowSession({ version: 1, session: record }, record.id), {
    registry: emptyTicketSessionRegistry(),
    removed: record,
  });
  assert.throws(() => removeWorkflowSession(emptyTicketSessionRegistry(), "missing"), /Unknown session: missing/);
});

test("missing heartbeat returns undefined and heartbeat round trips", async () => {
  const projectRoot = await tempProject();
  assert.equal(await readWorkflowHeartbeat(projectRoot, "infra-003"), undefined);

  const beat = heartbeat({ model: "gpt-5.5", provider: "openai" });
  await writeWorkflowHeartbeat(projectRoot, "infra-003", beat);

  assert.deepEqual(await readWorkflowHeartbeat(projectRoot, "infra-003"), beat);
});

test("heartbeat accepts strict optional session and active theme metadata", async () => {
  const projectRoot = await tempProject();
  const beat = heartbeat({
    sessionName: "infra work",
    activeTheme: {
      name: "night",
      sourcePath: "/themes/night.json",
      tokens: { accent: "#010203", muted: 245, text: "" },
    },
  });

  await writeWorkflowHeartbeat(projectRoot, "infra-003", beat);

  assert.deepEqual(await readWorkflowHeartbeat(projectRoot, "infra-003"), beat);
});

test("heartbeat persistence rejects unsupported, corrupt, incomplete, invalid, and mismatched state", async () => {
  const projectRoot = await tempProject();
  const path = ticketHeartbeatPath(projectRoot, "infra-003");

  await writeJsonAtomic(path, { ...heartbeat(), version: 2 });
  await assert.rejects(() => readWorkflowHeartbeat(projectRoot, "infra-003"), /heartbeat\.json.*unsupported/);

  await writeJsonAtomic(path, { ...heartbeat(), workflowSessionId: undefined });
  await assert.rejects(() => readWorkflowHeartbeat(projectRoot, "infra-003"), /heartbeat\.json.*workflowSessionId/);

  await writeJsonAtomic(path, { ...heartbeat(), state: "idle" });
  await assert.rejects(() => readWorkflowHeartbeat(projectRoot, "infra-003"), /heartbeat\.json.*state/);

  await writeJsonAtomic(path, { ...heartbeat(), ticketId: "other-001" });
  await assert.rejects(() => readWorkflowHeartbeat(projectRoot, "infra-003"), /heartbeat\.json.*ticketId/);

  await writeJsonAtomic(path, { ...heartbeat(), sessionName: 42 });
  await assert.rejects(() => readWorkflowHeartbeat(projectRoot, "infra-003"), /heartbeat\.json.*sessionName/);

  for (const [field, value] of Object.entries({
    agentHubSessionId: "hub-session",
    group: "generic hub grouping does not belong here",
    stateDir: "/tmp/pi-agent-hub",
  })) {
    await writeJsonAtomic(path, { ...heartbeat(), [field]: value });
    await assert.rejects(() => readWorkflowHeartbeat(projectRoot, "infra-003"), new RegExp(`heartbeat\\.json.*${field}`));
  }

  await writeJsonAtomic(path, { ...heartbeat(), activeTheme: { name: "night", extra: true } });
  await assert.rejects(() => readWorkflowHeartbeat(projectRoot, "infra-003"), /heartbeat\.json.*activeTheme\.extra/);

  await writeJsonAtomic(path, { ...heartbeat(), activeTheme: { tokens: { unknown: "#fff" } } });
  await assert.rejects(() => readWorkflowHeartbeat(projectRoot, "infra-003"), /heartbeat\.json.*activeTheme\.tokens\.unknown/);

  await assert.rejects(() => writeWorkflowHeartbeat(projectRoot, "infra-003", heartbeat({ ticketId: "other-001" })), /ticketId/);

  await rm(path, { force: true });
  await mkdir(join(projectRoot, "agent-work", "tickets", "infra-003"), { recursive: true });
  await writeFile(path, "{", "utf8");
  await assert.rejects(() => readWorkflowHeartbeat(projectRoot, "infra-003"), /heartbeat\.json.*JSON/);
});
