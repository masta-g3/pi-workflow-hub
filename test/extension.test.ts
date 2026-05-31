import assert from "node:assert/strict";
import { mkdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdtemp } from "node:fs/promises";
import { test } from "node:test";
import type { OpenDashboardInput } from "../src/cli.js";
import { createWorkflowDashboardExtension, type WorkflowDashboardExtensionDeps } from "../src/extension/index.js";
import { PROJECT_ROOT_ENV, WORKFLOW_MCP_ENV, WORKFLOW_SESSION_ID_ENV, WORKFLOW_TICKET_ID_ENV, ticketTmuxSessionName } from "../src/core/names.js";
import { ticketHeartbeatPath, ticketSessionPath } from "../src/core/paths.js";
import {
  loadTicketSessionRegistry,
  readWorkflowHeartbeat,
  saveTicketSessionRegistry,
  type WorkflowSessionRecord,
} from "../src/core/registry.js";

type Handler = (event: unknown, ctx: Record<string, unknown>) => unknown | Promise<unknown>;

interface FakePi {
  commands: Map<string, { description?: string; handler: (args: string, ctx: Record<string, unknown>) => Promise<void> }>;
  handlers: Map<string, Handler[]>;
  registerCommand(name: string, command: { description?: string; handler: (args: string, ctx: Record<string, unknown>) => Promise<void> }): void;
  on(event: string, handler: Handler): void;
  getSessionName(): string | undefined;
}

async function tempProject(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "wf-pi-extension-"));
  await mkdir(join(dir, "agent-work"), { recursive: true });
  return dir;
}

function fakePi(sessionName = "infra work"): FakePi {
  return {
    commands: new Map(),
    handlers: new Map(),
    registerCommand(name, command) {
      this.commands.set(name, command);
    },
    on(event, handler) {
      const handlers = this.handlers.get(event) ?? [];
      handlers.push(handler);
      this.handlers.set(event, handlers);
    },
    getSessionName() {
      return sessionName;
    },
  };
}

function fakeTimers() {
  const intervals: Array<{ fn: () => void; delay: number; cleared: boolean }> = [];
  const timeouts: Array<{ fn: () => void; delay: number; cleared: boolean }> = [];
  return {
    intervals,
    timeouts,
    timers: {
      setInterval(fn: () => void, delay: number) {
        const timer = { fn, delay, cleared: false };
        intervals.push(timer);
        return timer;
      },
      clearInterval(timer: unknown) {
        (timer as { cleared: boolean }).cleared = true;
      },
      setTimeout(fn: () => void, delay: number) {
        const timer = { fn, delay, cleared: false };
        timeouts.push(timer);
        return timer;
      },
      clearTimeout(timer: unknown) {
        (timer as { cleared: boolean }).cleared = true;
      },
    },
  };
}

function extensionDeps(overrides: Partial<WorkflowDashboardExtensionDeps> = {}) {
  let time = 1_000;
  const timers = fakeTimers();
  const dashboards: OpenDashboardInput[] = [];
  const deps: WorkflowDashboardExtensionDeps & {
    dashboards: OpenDashboardInput[];
    intervals: typeof timers.intervals;
    timeouts: typeof timers.timeouts;
    setTime(value: number): void;
  } = {
    env: {},
    nodePath: "/node path",
    extensionUrl: pathToFileURL("/pkg/wf pi/dist/src/extension/index.js").href,
    timers: timers.timers,
    now: () => time,
    async openDashboard(input) {
      dashboards.push(input);
    },
    dashboards,
    intervals: timers.intervals,
    timeouts: timers.timeouts,
    setTime(value) {
      time = value;
    },
    ...overrides,
  };
  return deps;
}

async function emit(pi: FakePi, event: string, ctx: Record<string, unknown>): Promise<void> {
  for (const handler of pi.handlers.get(event) ?? []) await handler({ type: event }, ctx);
}

function session(overrides: Partial<WorkflowSessionRecord> = {}): WorkflowSessionRecord {
  const id = overrides.id ?? "wf-session-1";
  return {
    id,
    ticketId: "infra-005",
    projectCwd: "/repo",
    tmuxSession: ticketTmuxSessionName(id),
    status: "starting",
    createdAt: 10,
    updatedAt: 10,
    ...overrides,
  };
}

function piContext(project: string): Record<string, unknown> {
  return {
    cwd: project,
    hasUI: true,
    model: { id: "gpt-5.5", provider: "openai" },
    ui: {
      theme: {
        name: "night",
        sourcePath: "/themes/night.json",
        getFgAnsi(token: string) {
          return token === "accent" ? "\u001b[38;2;1;2;3m" : "\u001b[39m";
        },
      },
    },
    sessionManager: {
      getSessionFile() {
        return "/tmp/pi-session.json";
      },
      getSessionId() {
        return "pi-session-1";
      },
    },
  };
}

test("extension registers /wf and lifecycle handlers once until shutdown", async () => {
  const first = fakePi();
  const deps = extensionDeps();
  const extension = createWorkflowDashboardExtension(deps);

  extension(first as never);

  assert.equal(first.commands.size, 1);
  assert.ok(first.commands.has("wf"));
  assert.deepEqual([...first.handlers.keys()].sort(), ["agent_end", "agent_start", "session_shutdown", "session_start"]);

  const second = fakePi();
  extension(second as never);
  assert.equal(second.commands.size, 0);
  assert.equal(second.handlers.size, 0);

  await emit(first, "session_shutdown", { cwd: "/repo" });

  const third = fakePi();
  extension(third as never);
  assert.equal(third.commands.size, 1);
  await emit(third, "session_shutdown", { cwd: "/repo" });
});

test("session lifecycle writes heartbeat state and clears timers on shutdown", async () => {
  const project = await tempProject();
  const pi = fakePi();
  const deps = extensionDeps({
    env: {
      [WORKFLOW_TICKET_ID_ENV]: "infra-005",
      [WORKFLOW_SESSION_ID_ENV]: "wf-session-1",
      [PROJECT_ROOT_ENV]: project,
    },
  });
  createWorkflowDashboardExtension(deps)(pi as never);

  await emit(pi, "session_start", piContext("/ignored"));

  assert.equal(deps.intervals.length, 1);
  assert.deepEqual(deps.timeouts.map((timer) => timer.delay), [250, 1_000, 3_000]);
  assert.deepEqual(await readWorkflowHeartbeat(project, "infra-005"), {
    version: 1,
    workflowSessionId: "wf-session-1",
    ticketId: "infra-005",
    projectCwd: project,
    piSessionFile: "/tmp/pi-session.json",
    piSessionId: "pi-session-1",
    state: "waiting",
    stateSince: 1_000,
    updatedAt: 1_000,
    model: "gpt-5.5",
    provider: "openai",
    sessionName: "infra work",
    activeTheme: {
      name: "night",
      sourcePath: "/themes/night.json",
      tokens: { accent: "#010203", success: "", warning: "", error: "", muted: "", dim: "", text: "", border: "" },
    },
  });

  deps.setTime(2_000);
  await emit(pi, "agent_start", piContext(project));
  const running = await readWorkflowHeartbeat(project, "infra-005");
  assert.equal(running?.state, "running");
  assert.equal(running?.stateSince, 2_000);

  deps.setTime(3_000);
  await emit(pi, "agent_end", piContext(project));
  const waiting = await readWorkflowHeartbeat(project, "infra-005");
  assert.equal(waiting?.state, "waiting");
  assert.equal(waiting?.stateSince, 3_000);

  deps.setTime(4_000);
  await emit(pi, "session_shutdown", piContext(project));
  const shutdown = await readWorkflowHeartbeat(project, "infra-005");
  assert.equal(shutdown?.state, "shutdown");
  assert.equal(shutdown?.stateSince, 4_000);
  assert.ok(deps.intervals.every((timer) => timer.cleared));
  assert.ok(deps.timeouts.every((timer) => timer.cleared));
});

test("session lifecycle registers MCP tools from launch env and cleans them up", async () => {
  const project = await tempProject();
  const pi = fakePi();
  const calls: unknown[] = [];
  let cleaned = false;
  const deps = extensionDeps({
    env: {
      [WORKFLOW_TICKET_ID_ENV]: "infra-005",
      [WORKFLOW_SESSION_ID_ENV]: "wf-session-1",
      [PROJECT_ROOT_ENV]: project,
      [WORKFLOW_MCP_ENV]: "filesystem,github",
    },
    async registerMcpTools(api, projectRoot, options) {
      calls.push({ api, projectRoot, enabledServerIdsEnv: options?.enabledServerIdsEnv });
      return async () => {
        cleaned = true;
      };
    },
  });
  createWorkflowDashboardExtension(deps)(pi as never);

  await emit(pi, "session_start", piContext(project));
  await emit(pi, "session_shutdown", piContext(project));

  assert.equal(calls.length, 1);
  assert.equal((calls[0] as { projectRoot: string }).projectRoot, project);
  assert.equal((calls[0] as { enabledServerIdsEnv: string }).enabledServerIdsEnv, "filesystem,github");
  assert.equal(cleaned, true);
});

test("MCP cleanup failure still writes shutdown heartbeat", async () => {
  const project = await tempProject();
  const pi = fakePi();
  const deps = extensionDeps({
    env: {
      [WORKFLOW_TICKET_ID_ENV]: "infra-005",
      [WORKFLOW_SESSION_ID_ENV]: "wf-session-1",
      [PROJECT_ROOT_ENV]: project,
    },
    async registerMcpTools() {
      return async () => {
        throw new Error("cleanup failed");
      };
    },
  });
  createWorkflowDashboardExtension(deps)(pi as never);

  await emit(pi, "session_start", piContext(project));
  deps.setTime(2_000);
  await assert.rejects(() => emit(pi, "session_shutdown", piContext(project)), /cleanup failed/);

  assert.equal((await readWorkflowHeartbeat(project, "infra-005"))?.state, "shutdown");
});

test("missing workflow env skips heartbeat and MCP registration writes and ignores Agent Hub env", async () => {
  const project = await tempProject();
  const pi = fakePi();
  let registeredMcp = false;
  const deps = extensionDeps({
    env: {
      [PROJECT_ROOT_ENV]: project,
      PI_AGENT_HUB_DIR: "/tmp/pi-agent-hub",
      PI_AGENT_HUB_SESSION_ID: "hub-session",
    },
    async registerMcpTools() {
      registeredMcp = true;
      return async () => {};
    },
  });
  createWorkflowDashboardExtension(deps)(pi as never);

  await emit(pi, "session_start", piContext(project));

  assert.equal(deps.intervals.length, 0);
  assert.equal(deps.timeouts.length, 0);
  assert.equal(registeredMcp, false);
  await assert.rejects(() => stat(ticketHeartbeatPath(project, "infra-005")), /ENOENT/);
  await emit(pi, "session_shutdown", piContext(project));
});

test("heartbeat updates only an existing matching registry session", async () => {
  const project = await tempProject();
  await saveTicketSessionRegistry(project, "infra-005", { version: 1, session: session({ projectCwd: project }) });
  const pi = fakePi();
  const deps = extensionDeps({
    env: {
      [WORKFLOW_TICKET_ID_ENV]: "infra-005",
      [WORKFLOW_SESSION_ID_ENV]: "wf-session-1",
      [PROJECT_ROOT_ENV]: project,
    },
  });
  createWorkflowDashboardExtension(deps)(pi as never);

  await emit(pi, "session_start", piContext(project));

  const registry = await loadTicketSessionRegistry(project, "infra-005");
  assert.equal(registry.session?.status, "waiting");
  assert.equal(registry.session?.updatedAt, 1_000);
  assert.equal(registry.session?.piSessionFile, "/tmp/pi-session.json");
  assert.equal(registry.session?.piSessionId, "pi-session-1");
  assert.equal(registry.session?.model, "gpt-5.5");
  assert.equal(registry.session?.provider, "openai");

  await emit(pi, "session_shutdown", piContext(project));
});

test("heartbeat does not create or mutate mismatched registry sessions", async () => {
  const missingProject = await tempProject();
  const missingPi = fakePi();
  const missingDeps = extensionDeps({
    env: {
      [WORKFLOW_TICKET_ID_ENV]: "infra-005",
      [WORKFLOW_SESSION_ID_ENV]: "wf-session-1",
      [PROJECT_ROOT_ENV]: missingProject,
    },
  });
  createWorkflowDashboardExtension(missingDeps)(missingPi as never);
  await emit(missingPi, "session_start", piContext(missingProject));
  await assert.rejects(() => stat(ticketSessionPath(missingProject, "infra-005")), /ENOENT/);
  await emit(missingPi, "session_shutdown", piContext(missingProject));

  const mismatchProject = await tempProject();
  const original = { version: 1 as const, session: session({ id: "other-session", projectCwd: mismatchProject }) };
  await saveTicketSessionRegistry(mismatchProject, "infra-005", original);
  const mismatchPi = fakePi();
  const mismatchDeps = extensionDeps({
    env: {
      [WORKFLOW_TICKET_ID_ENV]: "infra-005",
      [WORKFLOW_SESSION_ID_ENV]: "wf-session-1",
      [PROJECT_ROOT_ENV]: mismatchProject,
    },
  });
  createWorkflowDashboardExtension(mismatchDeps)(mismatchPi as never);
  await emit(mismatchPi, "session_start", piContext(mismatchProject));

  assert.deepEqual(await loadTicketSessionRegistry(mismatchProject, "infra-005"), original);
  await emit(mismatchPi, "session_shutdown", piContext(mismatchProject));
});

test("/wf opens the dashboard through the shared launcher", async () => {
  const pi = fakePi();
  const deps = extensionDeps({
    env: {
      [PROJECT_ROOT_ENV]: "/repo/project",
      PI_CODING_AGENT_DIR: "/tmp/pi agent",
      PI_AGENT_HUB_DIR: "/tmp/pi-agent-hub",
      PI_AGENT_HUB_SESSION_ID: "hub-session",
      TMUX: "/tmp/tmux",
    },
  });
  createWorkflowDashboardExtension(deps)(pi as never);

  await pi.commands.get("wf")?.handler("", { cwd: "/ignored", ui: { notify() {} } });

  assert.deepEqual(deps.dashboards, [
    {
      cwd: "/repo/project",
      command: "'/node path' '/pkg/wf pi/dist/cli.js' tui",
      insideTmux: true,
      env: { PI_CODING_AGENT_DIR: "/tmp/pi agent", [PROJECT_ROOT_ENV]: "/repo/project" },
    },
  ]);

  await emit(pi, "session_shutdown", { cwd: "/repo/project" });
});
