import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp } from "node:fs/promises";
import { test } from "node:test";
import type { DashboardRefreshData } from "../src/app/dashboard-refresh.js";
import { startDashboardTui, type DashboardTuiInputStream, type DashboardTuiWatcherInput } from "../src/app/dashboard-tui.js";
import type { ForgetTicketSessionResult } from "../src/app/ticket-session.js";
import type { TicketArtifactAction } from "../src/core/artifacts.js";
import { buildWorkflowSnapshot, parseFeaturesYaml } from "../src/core/features.js";
import { defaultDashboardState, type DashboardState } from "../src/tui/dashboard-state.js";
import { stripAnsi } from "../src/tui/theme.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

class FakeTimers {
  intervals: Array<() => void> = [];
  cleared: unknown[] = [];

  setInterval(callback: () => void): unknown {
    this.intervals.push(callback);
    return Symbol(`interval-${this.intervals.length}`);
  }

  clearInterval(handle: unknown): void {
    this.cleared.push(handle);
  }
}

class FakeInput extends EventEmitter implements DashboardTuiInputStream {
  isTTY = true;
  rawModes: boolean[] = [];
  resumed = false;
  paused = false;

  setRawMode(enabled: boolean): void {
    this.rawModes.push(enabled);
  }

  resume(): void {
    this.resumed = true;
  }

  pause(): void {
    this.paused = true;
  }

  send(value: string): void {
    this.emit("data", value);
  }
}

async function waitUntil(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function data(description = "Refresh dashboard files", sessions: DashboardRefreshData["sessionsByTicketId"] = new Map(), activeTheme?: DashboardRefreshData["activeTheme"]): DashboardRefreshData {
  return dashboardData(
    `- id: flow-007
  status: in_progress
  description: ${description}
  priority: 3
  depends_on: []
  epic: flow
`,
    { ...defaultDashboardState, selectedEpicId: "flow", selectedTicketId: "flow-007" },
    sessions,
    activeTheme,
  );
}

function dashboardData(
  yaml: string,
  state: DashboardState,
  sessions: DashboardRefreshData["sessionsByTicketId"] = new Map(),
  activeTheme?: DashboardRefreshData["activeTheme"],
): DashboardRefreshData {
  return {
    snapshot: buildWorkflowSnapshot(parseFeaturesYaml(yaml), { showCompleted: state.showCompleted }),
    state,
    sourcePath: "agent-work/features.yaml",
    artifactsByTicketId: new Map(),
    outcomeByTicketId: new Map(),
    actionsByTicketId: new Map(),
    sessionsByTicketId: sessions,
    skillsByTicketId: new Map(),
    mcpByTicketId: new Map(),
    modelByTicketId: new Map(),
    liveSessionCount: 0,
    ...(activeTheme ? { activeTheme } : {}),
  };
}

function dataWithActions(actions: readonly TicketArtifactAction[]): DashboardRefreshData {
  const result = data("Open artifact target");
  result.actionsByTicketId = new Map([["flow-007", actions]]);
  return result;
}

function workflowDispatchData(sessions: DashboardRefreshData["sessionsByTicketId"], planFile = "agent-work/plans/flow-007.md", workflowDefinition?: DashboardRefreshData["workflowDefinition"]): DashboardRefreshData {
  const state = { ...defaultDashboardState, selectedEpicId: "flow", selectedTicketId: "flow-007" };
  const yaml = `- id: flow-007
  status: in_progress
  description: Workflow dispatch target
  priority: 3
  depends_on: []
  epic: flow
  plan_file: ${planFile}
`;
  return {
    ...dashboardData(yaml, state, sessions),
    snapshot: buildWorkflowSnapshot(parseFeaturesYaml(yaml), {
      showCompleted: state.showCompleted,
      stageArtifactsByTicketId: { "flow-007": { planFile: { path: planFile, exists: true, kind: "plan" } } },
    }),
    ...(workflowDefinition ? { workflowDefinition } : {}),
  };
}

function navigationData(state: DashboardState, sessions: DashboardRefreshData["sessionsByTicketId"] = new Map()): DashboardRefreshData {
  return dashboardData(
    `- id: flow-007
  status: in_progress
  description: First flow ticket
  priority: 1
  depends_on: []
  epic: flow
- id: flow-008
  status: pending
  description: Second flow ticket
  priority: 2
  depends_on: []
  epic: flow
- id: ops-001
  status: pending
  description: Ops ticket
  priority: 3
  depends_on: []
  epic: ops
- id: done-001
  status: done
  description: Completed only ticket
  priority: 4
  depends_on: []
  epic: done
  completed_at: 2026-06-01
`,
    state,
    sessions,
  );
}

test("dashboard TUI starts the watcher before initial load and renders synced label", async () => {
  const chunks: string[] = [];
  const order: string[] = [];
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    now: () => 1_000,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => {
      order.push("load");
      return data();
    },
    createWatcher: () => ({
      async start() {
        order.push("watch");
      },
      stop() {},
    }),
  });

  await controller.ready;
  assert.deepEqual(order, ["watch", "load"]);
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /sync: ✓ synced now/);
  assert.match(chunks.at(-1) ?? "", /flow-007/);
  controller.stop();
});

test("dashboard TUI applies active heartbeat theme before project settings", async () => {
  const project = await mkdtemp(join(tmpdir(), "wf-pi-dashboard-tui-theme-"));
  await mkdir(join(project, ".pi"), { recursive: true });
  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ theme: "light" }), "utf8");
  const chunks: string[] = [];
  const controller = startDashboardTui({
    cwd: project,
    columns: 120,
    rows: 30,
    now: () => 1_000,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => data("Refresh dashboard files", new Map(), { tokens: { accent: "#123456", statusLineBg: "#010203" } }),
    createWatcher: () => ({ async start() {}, stop() {} }),
  });

  await controller.ready;
  const output = chunks.at(-1) ?? "";
  assert.match(output, /\u001b\[48;2;1;2;3m/);
  assert.match(output, /\u001b\[38;2;18;52;86mACTIVE\u001b\[39m/);
  assert.doesNotMatch(output, /\u001b\[38;2;90;128;128mACTIVE\u001b\[39m/);
  controller.stop();
});

test("dashboard TUI renders initial load failure without a snapshot", async () => {
  const chunks: string[] = [];
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 100,
    rows: 20,
    now: () => 2_000,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => {
      throw new Error("features.yaml contains invalid YAML");
    },
    createWatcher: () => ({ async start() {}, stop() {} }),
  });

  await controller.ready;
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /sync: error: features\.yaml contains invalid YAML/);
  assert.match(chunks.at(-1) ?? "", /Unable to load dashboard/);
  controller.stop();
});

test("dashboard TUI serializes refresh loads", async () => {
  let callbacks: DashboardTuiWatcherInput | undefined;
  let calls = 0;
  const first = deferred<DashboardRefreshData>();
  const second = deferred<DashboardRefreshData>();
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    output: { write: () => undefined },
    readData: async () => {
      calls += 1;
      return calls === 1 ? first.promise : second.promise;
    },
    createWatcher(input) {
      callbacks = input;
      return { async start() {}, stop() {} };
    },
  });

  await Promise.resolve();
  assert.ok(callbacks);
  callbacks.onChange();
  await callbacks.onRefresh();
  assert.equal(calls, 1);

  first.resolve(data("First refresh"));
  await waitUntil(() => calls === 2);
  assert.equal(calls, 2);
  second.resolve(data("Second refresh"));
  await controller.ready;
  assert.equal(calls, 2);
  controller.stop();
});

test("dashboard TUI cleans up raw mode when watcher startup fails", async () => {
  const input = new FakeInput();
  const controller = startDashboardTui({
    cwd: "/repo",
    input,
    output: { write: () => undefined },
    createWatcher: () => ({
      async start() {
        throw new Error("watch failed");
      },
      stop() {},
    }),
  });

  await assert.rejects(() => controller.ready, /watch failed/);
  assert.deepEqual(input.rawModes, [true, false]);
  assert.equal(input.paused, true);
});

test("dashboard TUI sends a prompt from raw footer input and cleans up raw mode", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const sent: Array<{ ticketId: string; prompt: string }> = [];
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () =>
      data(
        "Prompt target",
        new Map([
          [
            "flow-007",
            [
              {
                id: "session-1",
                status: "waiting",
                tmuxSession: "wf-pi-ticket-session-1",
              },
            ],
          ],
        ]),
      ),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async sendPromptToTicketSession(options) {
      sent.push({ ticketId: options.ticketId, prompt: options.prompt });
      return { sent: true, ticketId: options.ticketId, tmuxSession: "wf-pi-ticket-session-1", prompt: options.prompt };
    },
  });

  await controller.ready;
  input.send("p");
  assert.match(chunks.at(-1) ?? "", /send to flow-007: █/);
  input.send("fix it");
  assert.match(chunks.at(-1) ?? "", /send to flow-007: fix it█/);
  input.send("\r");
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(sent, [{ ticketId: "flow-007", prompt: "fix it" }]);
  assert.match(chunks.at(-1) ?? "", /sent → flow-007/);
  assert.deepEqual(input.rawModes, [true]);
  assert.equal(input.resumed, true);

  controller.stop();
  assert.deepEqual(input.rawModes, [true, false]);
  assert.equal(input.paused, true);
});

test("dashboard TUI opens selected active plan artifact before archive", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const opened: Array<{ cwd: string; ticketId: string; actionId: string; path: string }> = [];
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () =>
      dataWithActions([
        { id: "open-plan", label: "open plan", enabled: true, path: "agent-work/plans/flow-007.md" },
        { id: "open-archive", label: "open archive", enabled: true, path: "agent-work/history/20260531_flow-007.md" },
      ]),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async openArtifactPath(request) {
      opened.push(request);
    },
  });

  await controller.ready;
  input.send("o");
  await waitUntil(() => opened.length === 1);

  assert.deepEqual(opened, [{ cwd: "/repo", ticketId: "flow-007", actionId: "open-plan", path: "agent-work/plans/flow-007.md" }]);
  assert.doesNotMatch(stripAnsi(chunks.at(-1) ?? ""), /agent-work\/plans\/flow-007\.md/);
  controller.stop();
});

test("dashboard TUI opens selected archive when active plan is unavailable", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const opened: Array<{ cwd: string; ticketId: string; actionId: string; path: string }> = [];
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () =>
      dataWithActions([
        { id: "open-plan", label: "open plan", enabled: false, disabledReason: "no active plan linked" },
        { id: "open-archive", label: "open archive", enabled: true, path: "agent-work/history/20260531_flow-007.md" },
      ]),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async openArtifactPath(request) {
      opened.push(request);
    },
  });

  await controller.ready;
  input.send("o");
  await waitUntil(() => opened.length === 1);

  assert.deepEqual(opened, [{ cwd: "/repo", ticketId: "flow-007", actionId: "open-archive", path: "agent-work/history/20260531_flow-007.md" }]);
  assert.doesNotMatch(stripAnsi(chunks.at(-1) ?? ""), /agent-work\/history\/20260531_flow-007\.md/);
  controller.stop();
});

test("dashboard TUI reports unavailable selected artifact without persistent labels", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  let opened = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () =>
      dataWithActions([
        { id: "open-plan", label: "open plan", enabled: false, disabledReason: "no active plan linked" },
        { id: "open-archive", label: "open archive", enabled: false, disabledReason: "no archive linked" },
      ]),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async openArtifactPath() {
      opened += 1;
    },
  });

  await controller.ready;
  input.send("o");

  const rendered = stripAnsi(chunks.at(-1) ?? "");
  assert.equal(opened, 0);
  assert.match(rendered, /open unavailable: no plan or archive artifact for flow-007/);
  assert.doesNotMatch(rendered, /no active plan linked|no archive linked/);
  controller.stop();
});

test("dashboard TUI default artifact opener requires an editor without printing paths", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const previousVisual = process.env.VISUAL;
  const previousEditor = process.env.EDITOR;
  delete process.env.VISUAL;
  delete process.env.EDITOR;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => dataWithActions([{ id: "open-plan", label: "open plan", enabled: true, path: "agent-work/plans/flow-007.md" }]),
    createWatcher: () => ({ async start() {}, stop() {} }),
  });

  try {
    await controller.ready;
    input.send("o");
    await waitUntil(() => /VISUAL or EDITOR/.test(stripAnsi(chunks.at(-1) ?? "")));

    const rendered = stripAnsi(chunks.at(-1) ?? "");
    assert.match(rendered, /open unavailable: VISUAL or EDITOR is required/);
    assert.doesNotMatch(rendered, /agent-work\/plans\/flow-007\.md/);
  } finally {
    controller.stop();
    if (previousVisual === undefined) delete process.env.VISUAL;
    else process.env.VISUAL = previousVisual;
    if (previousEditor === undefined) delete process.env.EDITOR;
    else process.env.EDITOR = previousEditor;
  }
});

test("dashboard TUI default artifact opener rejects paths outside the project", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const previousVisual = process.env.VISUAL;
  const previousEditor = process.env.EDITOR;
  process.env.VISUAL = `${process.execPath} -e "process.exit(0)"`;
  delete process.env.EDITOR;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => dataWithActions([{ id: "open-plan", label: "open plan", enabled: true, path: "../outside.md" }]),
    createWatcher: () => ({ async start() {}, stop() {} }),
  });

  try {
    await controller.ready;
    input.send("o");
    await waitUntil(() => /outside project/.test(stripAnsi(chunks.at(-1) ?? "")));

    const rendered = stripAnsi(chunks.at(-1) ?? "");
    assert.match(rendered, /open unavailable: artifact path resolves outside project/);
    assert.doesNotMatch(rendered, /\.\.\/outside\.md/);
  } finally {
    controller.stop();
    if (previousVisual === undefined) delete process.env.VISUAL;
    else process.env.VISUAL = previousVisual;
    if (previousEditor === undefined) delete process.env.EDITOR;
    else process.env.EDITOR = previousEditor;
  }
});

test("dashboard TUI send prompt validates blank, escape cancels, and blocks unavailable sessions", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => data("No session"),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async sendPromptToTicketSession() {
      throw new Error("should not send");
    },
  });

  await controller.ready;
  input.send("p");
  assert.match(chunks.at(-1) ?? "", /send unavailable: no session/);

  controller.stop();

  const stoppedChunks: string[] = [];
  const stoppedInput = new FakeInput();
  const stopped = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input: stoppedInput,
    output: { write: (chunk) => stoppedChunks.push(chunk) },
    readData: async () =>
      data(
        "Stopped session",
        new Map([["flow-007", [{ id: "session-1", status: "stopped", tmuxSession: "wf-pi-ticket-session-1" }]]]),
      ),
    createWatcher: () => ({ async start() {}, stop() {} }),
  });

  await stopped.ready;
  stoppedInput.send("p");
  assert.match(stoppedChunks.at(-1) ?? "", /send unavailable: session is stopped/);
  stopped.stop();

  const blankChunks: string[] = [];
  const blankInput = new FakeInput();
  const blank = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input: blankInput,
    output: { write: (chunk) => blankChunks.push(chunk) },
    readData: async () =>
      data(
        "Prompt target",
        new Map([["flow-007", [{ id: "session-1", status: "idle", tmuxSession: "wf-pi-ticket-session-1" }]]]),
      ),
    createWatcher: () => ({ async start() {}, stop() {} }),
  });

  await blank.ready;
  blankInput.send("p");
  blankInput.send("\r");
  assert.match(blankChunks.at(-1) ?? "", /message is required/);
  blankInput.send("\u001b");
  assert.doesNotMatch(blankChunks.at(-1) ?? "", /send to flow-007/);
  blank.stop();
});

test("dashboard TUI dispatches the default workflow action with optional custom message", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const dispatches: Array<{ ticketId: string; action: string; customMessage?: string; confirmed?: boolean }> = [];
  let sendCalls = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 150,
    rows: 34,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () =>
      workflowDispatchData(new Map([["flow-007", [{ id: "session-1", status: "waiting", tmuxSession: "wf-pi-ticket-session-1" }]]])),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async dispatchWorkflowAction(options) {
      dispatches.push({ ticketId: options.ticketId, action: options.action, customMessage: options.customMessage, confirmed: options.confirmed });
      return { sent: true, ticketId: options.ticketId, action: options.action, tmuxSession: "wf-pi-ticket-session-1", prompt: "prompt" };
    },
    async sendPromptToTicketSession() {
      sendCalls += 1;
      throw new Error("should not use generic send");
    },
  });

  await controller.ready;
  input.send("w");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /workflow flow-007: action review/);
  input.send("please inspect footer");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /msg: please inspect footer█/);
  input.send("\r");
  await waitUntil(() => dispatches.length === 1);

  assert.deepEqual(dispatches, [{ ticketId: "flow-007", action: "review", customMessage: "please inspect footer", confirmed: undefined }]);
  assert.equal(sendCalls, 0);
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /sent review → flow-007/);
  controller.stop();
});

test("dashboard TUI cycles configured workflow actions and honors configured confirmation", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const dispatches: Array<{ action: string; customMessage?: string; confirmed?: boolean; env?: Record<string, string | undefined> }> = [];
  const refreshEnvs: Array<Record<string, string | undefined> | undefined> = [];
  const env = { PI_CODING_AGENT_DIR: "/configured-pi" };
  const workflowDefinition = {
    version: 1 as const,
    actions: [
      { id: "spec", label: "spec", skill: "spec", short: "SP", requiresConfirmation: false, defaultForStages: ["execute" as const] },
      { id: "ship", label: "ship", skill: "ship", short: "SH", requiresConfirmation: true, defaultForStages: ["commit" as const] },
    ],
  };
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 150,
    rows: 34,
    input,
    env,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async (input) => {
      refreshEnvs.push(input.env);
      return workflowDispatchData(new Map([["flow-007", [{ id: "session-1", status: "idle", tmuxSession: "wf-pi-ticket-session-1" }]]]), "agent-work/plans/flow-007.md", workflowDefinition);
    },
    createWatcher: () => ({ async start() {}, stop() {} }),
    async dispatchWorkflowAction(options) {
      dispatches.push({ action: options.action, customMessage: options.customMessage, confirmed: options.confirmed, env: options.env });
      return { sent: true, ticketId: options.ticketId, action: options.action, tmuxSession: "wf-pi-ticket-session-1", prompt: "prompt" };
    },
  });

  await controller.ready;
  input.send("w");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /action spec/);
  input.send("\t");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /action ship/);
  input.send("release");
  input.send("\r");
  assert.equal(dispatches.length, 0);
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /press y to confirm/);
  input.send("y");
  await waitUntil(() => dispatches.length === 1);

  assert.deepEqual(refreshEnvs, [env]);
  assert.deepEqual(dispatches, [{ action: "ship", customMessage: "release", confirmed: true, env }]);
  controller.stop();
});

test("dashboard TUI cycles workflow action and preserves commit confirmation", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const dispatches: Array<{ action: string; customMessage?: string; confirmed?: boolean }> = [];
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 150,
    rows: 34,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () =>
      workflowDispatchData(new Map([["flow-007", [{ id: "session-1", status: "idle", tmuxSession: "wf-pi-ticket-session-1" }]]])),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async dispatchWorkflowAction(options) {
      dispatches.push({ action: options.action, customMessage: options.customMessage, confirmed: options.confirmed });
      return { sent: true, ticketId: options.ticketId, action: options.action, tmuxSession: "wf-pi-ticket-session-1", prompt: "prompt" };
    },
  });

  await controller.ready;
  input.send("w");
  input.send("\u001b[B");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /action reflect/);
  input.send("\t");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /action commit/);
  input.send("yes please");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /msg: yes please█/);
  input.send("\r");
  assert.equal(dispatches.length, 0);
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /press y to confirm/);
  input.send("y");
  await waitUntil(() => dispatches.length === 1);

  assert.deepEqual(dispatches, [{ action: "commit", customMessage: "yes please", confirmed: true }]);
  controller.stop();
});

test("dashboard TUI blocks unavailable workflow dispatch and cancels workflow footer", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  let dispatches = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 150,
    rows: 34,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => workflowDispatchData(new Map()),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async dispatchWorkflowAction() {
      dispatches += 1;
      throw new Error("should not dispatch");
    },
  });

  await controller.ready;
  input.send("w");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /workflow unavailable: no session; press Enter to open flow-007/);
  assert.equal(dispatches, 0);
  controller.stop();

  const stoppedChunks: string[] = [];
  const stoppedInput = new FakeInput();
  const stopped = startDashboardTui({
    cwd: "/repo",
    columns: 150,
    rows: 34,
    input: stoppedInput,
    output: { write: (chunk) => stoppedChunks.push(chunk) },
    readData: async () => workflowDispatchData(new Map([["flow-007", [{ id: "session-1", status: "stopped", tmuxSession: "wf-pi-ticket-session-1" }]]])),
    createWatcher: () => ({ async start() {}, stop() {} }),
  });

  await stopped.ready;
  stoppedInput.send("w");
  assert.match(stripAnsi(stoppedChunks.at(-1) ?? ""), /workflow unavailable: session is stopped; press r to restart flow-007/);
  stopped.stop();

  const cancelChunks: string[] = [];
  const cancelInput = new FakeInput();
  const cancel = startDashboardTui({
    cwd: "/repo",
    columns: 150,
    rows: 34,
    input: cancelInput,
    output: { write: (chunk) => cancelChunks.push(chunk) },
    readData: async () => workflowDispatchData(new Map([["flow-007", [{ id: "session-1", status: "waiting", tmuxSession: "wf-pi-ticket-session-1" }]]])),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async dispatchWorkflowAction() {
      dispatches += 1;
      return { sent: true, ticketId: "flow-007", action: "review", tmuxSession: "wf-pi-ticket-session-1", prompt: "prompt" };
    },
  });

  await cancel.ready;
  cancelInput.send("w");
  cancelInput.send("\u001b");
  assert.doesNotMatch(stripAnsi(cancelChunks.at(-1) ?? ""), /workflow flow-007/);
  assert.equal(dispatches, 0);
  cancel.stop();
});

test("dashboard TUI reports workflow dispatch failures and suppresses other modes while workflow footer is open", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  let dispatches = 0;
  let opens = 0;
  let sends = 0;
  let creates = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 150,
    rows: 34,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => workflowDispatchData(new Map([["flow-007", [{ id: "session-1", status: "waiting", tmuxSession: "wf-pi-ticket-session-1" }]]])),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async dispatchWorkflowAction(options) {
      dispatches += 1;
      if (dispatches === 1) return { sent: false, ticketId: options.ticketId, action: options.action, reason: "session-not-live", status: "stopped" };
      throw new Error("paste failed");
    },
    async openTicketSession() {
      opens += 1;
    },
    async sendPromptToTicketSession() {
      sends += 1;
      throw new Error("should not send");
    },
    async createFeatureTicket(request) {
      creates += 1;
      return { ticket: { id: "flow-008", epic: request.epic } };
    },
  });

  await controller.ready;
  input.send("w");
  input.send("p");
  input.send("n");
  input.send("\r");
  await waitUntil(() => dispatches === 1);
  assert.equal(opens, 0);
  assert.equal(sends, 0);
  assert.equal(creates, 0);
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /workflow unavailable: session is stopped; press r to restart flow-007/);

  input.send("w");
  input.send("\r");
  await waitUntil(() => /workflow send failed: paste failed/.test(stripAnsi(chunks.at(-1) ?? "")));
  controller.stop();
});

test("dashboard TUI creates a ticket from the footer form", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const calls: Array<{ cwd: string; epic: string; description: string; priority?: number }> = [];
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 150,
    rows: 34,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async ({ state }) => navigationData({ ...state, selectedEpicId: state.selectedEpicId ?? "flow", selectedTicketId: state.selectedTicketId ?? "flow-007" }),
    createWatcher: () => ({ async start() {}, stop() {} }),
    createFeatureTicket: async (request) => {
      calls.push(request);
      return { ticket: { id: "flow-009", epic: request.epic } };
    },
  });

  await controller.ready;
  input.send("n");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /new ticket/);
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /epic: flow/);
  input.send("New item");
  input.send("\t");
  input.send("\u007f");
  input.send("9");
  input.send("\r");
  await waitUntil(() => calls.length === 1);
  await waitUntil(() => /created flow-009/.test(stripAnsi(chunks.at(-1) ?? "")));

  assert.deepEqual(calls, [{ cwd: "/repo", epic: "flow", description: "New item", priority: 9 }]);
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /created flow-009/);
  controller.stop();
});

test("dashboard TUI defers unedited priority to core and validates create input", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const calls: Array<{ cwd: string; epic: string; description: string; priority?: number }> = [];
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 150,
    rows: 34,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async ({ state }) => navigationData({ ...state, selectedEpicId: state.selectedEpicId ?? "flow", selectedTicketId: state.selectedTicketId ?? "flow-007" }),
    createWatcher: () => ({ async start() {}, stop() {} }),
    createFeatureTicket: async (request) => {
      calls.push(request);
      return { ticket: { id: "flow-009", epic: request.epic } };
    },
  });

  await controller.ready;
  input.send("n");
  input.send("\r");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /description is required/);
  assert.equal(calls.length, 0);

  input.send("Write docs");
  input.send("\r");
  await waitUntil(() => calls.length === 1);
  assert.deepEqual(calls[0], { cwd: "/repo", epic: "flow", description: "Write docs", priority: undefined });
  controller.stop();
});

test("dashboard TUI cancels create form and reports create unavailable without a snapshot", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 24,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => data(),
    createWatcher: () => ({ async start() {}, stop() {} }),
  });

  await controller.ready;
  input.send("n");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /new ticket/);
  input.send("\u001b");
  assert.doesNotMatch(stripAnsi(chunks.at(-1) ?? ""), /new ticket/);
  controller.stop();

  const errorChunks: string[] = [];
  const errorInput = new FakeInput();
  const errorController = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 24,
    input: errorInput,
    output: { write: (chunk) => errorChunks.push(chunk) },
    readData: async () => {
      throw new Error("features.yaml contains invalid YAML");
    },
    createWatcher: () => ({ async start() {}, stop() {} }),
  });

  await errorController.ready;
  errorInput.send("n");
  assert.match(stripAnsi(errorChunks.at(-1) ?? ""), /create unavailable: dashboard not loaded/);
  errorController.stop();
});

test("dashboard TUI toggles dashboard help and suppresses normal actions while open", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () =>
      data(
        "Prompt target",
        new Map([["flow-007", [{ id: "session-1", status: "waiting", tmuxSession: "wf-pi-ticket-session-1" }]]]),
      ),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async openTicketSession() {
      throw new Error("should not open while help is visible");
    },
    async restartTicketSession() {
      throw new Error("should not restart while help is visible");
    },
    async forgetTicketSession() {
      throw new Error("should not forget while help is visible");
    },
  });

  await controller.ready;
  assert.doesNotMatch(chunks.at(-1) ?? "", /WF DASHBOARD HELP/);

  input.send("?");
  assert.match(chunks.at(-1) ?? "", /WF DASHBOARD HELP/);
  input.send("p");
  assert.match(chunks.at(-1) ?? "", /WF DASHBOARD HELP/);
  assert.doesNotMatch(chunks.at(-1) ?? "", /send to flow-007/);
  input.send("r");
  input.send("\r");
  input.send("f");
  input.send("y");
  assert.match(chunks.at(-1) ?? "", /WF DASHBOARD HELP/);
  assert.doesNotMatch(chunks.at(-1) ?? "", /opening flow-007|restart flow-007|forget flow-007/);

  input.send("?");
  assert.doesNotMatch(chunks.at(-1) ?? "", /WF DASHBOARD HELP/);
  input.send("?");
  assert.match(chunks.at(-1) ?? "", /WF DASHBOARD HELP/);
  input.send("\u001b");
  assert.doesNotMatch(chunks.at(-1) ?? "", /WF DASHBOARD HELP/);
  controller.stop();
});

test("dashboard TUI opens selected ticket session with Enter", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const openReady = deferred<unknown>();
  const calls: unknown[] = [];
  let restartCalls = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    env: { TMUX: "/tmp/tmux" },
    dashboardCommand: "node /cli.js tui",
    readData: async () => data("Open target"),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async openTicketSession(request) {
      calls.push(request);
      return openReady.promise;
    },
    async restartTicketSession() {
      restartCalls += 1;
    },
  });

  await controller.ready;
  input.send("\r");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /opening flow-007/);
  input.send("r");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /open already in progress/);
  assert.equal(restartCalls, 0);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    cwd: "/repo",
    ticketId: "flow-007",
    insideTmux: true,
    dashboardCommand: "node /cli.js tui",
    env: { TMUX: "/tmp/tmux" },
  });

  openReady.resolve({ id: "session-1" });
  await waitUntil(() => /opened flow-007/.test(stripAnsi(chunks.at(-1) ?? "")));
  controller.stop();
});

test("dashboard TUI reports open unavailable without a selected ticket", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  let calls = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => ({
      ...data("No ticket"),
      snapshot: buildWorkflowSnapshot([], { showCompleted: false }),
      state: { ...defaultDashboardState },
    }),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async openTicketSession() {
      calls += 1;
    },
  });

  await controller.ready;
  input.send("\r");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /open unavailable: no selected ticket/);
  assert.equal(calls, 0);
  controller.stop();
});

test("dashboard TUI reports open failures and allows retry", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  let calls = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => data("Open target"),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async openTicketSession() {
      calls += 1;
      if (calls === 1) throw new Error("ticket session is not running; choose `wf-pi restart-ticket flow-007 resume` or `wf-pi restart-ticket flow-007 new`");
      return { id: "session-1" };
    },
  });

  await controller.ready;
  input.send("\r");
  await waitUntil(() => /open failed: ticket session is not running; press r then resume or new/.test(stripAnsi(chunks.at(-1) ?? "")));
  input.send("\r");
  await waitUntil(() => /opened flow-007/.test(stripAnsi(chunks.at(-1) ?? "")));
  assert.equal(calls, 2);
  controller.stop();
});

test("dashboard TUI restarts selected ticket session from footer choices", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const calls: unknown[] = [];
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    env: { TMUX: "/tmp/tmux" },
    dashboardCommand: "node /cli.js tui",
    readData: async () => data("Restart target"),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async restartTicketSession(request) {
      calls.push(request);
      return { id: "session-1" };
    },
  });

  await controller.ready;
  input.send("r");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /restart flow-007: r\/enter resume saved history/);
  input.send("\u001b");
  assert.doesNotMatch(stripAnsi(chunks.at(-1) ?? ""), /restart flow-007/);
  assert.equal(calls.length, 0);

  input.send("r");
  input.send("\r");
  await waitUntil(() => /restarted flow-007 from saved history/.test(stripAnsi(chunks.at(-1) ?? "")));
  input.send("r");
  input.send("n");
  await waitUntil(() => /restarted flow-007 with new conversation/.test(stripAnsi(chunks.at(-1) ?? "")));

  assert.deepEqual(calls, [
    {
      cwd: "/repo",
      ticketId: "flow-007",
      mode: "resume",
      insideTmux: true,
      dashboardCommand: "node /cli.js tui",
      env: { TMUX: "/tmp/tmux" },
    },
    {
      cwd: "/repo",
      ticketId: "flow-007",
      mode: "new-conversation",
      insideTmux: true,
      dashboardCommand: "node /cli.js tui",
      env: { TMUX: "/tmp/tmux" },
    },
  ]);
  controller.stop();
});

test("dashboard TUI bulk restarts affected visible sessions only after confirmation", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const calls: unknown[] = [];
  let readCalls = 0;
  const sessions = new Map([
    ["flow-007", [{ id: "session-1", kind: "main" as const, status: "waiting" as const, tmuxSession: "wf-pi-ticket-session-1", restartToApplySkills: true, piSessionFile: "/tmp/flow-007.jsonl" }]],
    ["flow-008", [{ id: "session-2", kind: "main" as const, status: "idle" as const, tmuxSession: "wf-pi-ticket-session-2", restartToApplyMcp: true }]],
    ["ops-001", [{ id: "session-3", kind: "main" as const, status: "running" as const, tmuxSession: "wf-pi-ticket-session-3", restartToApplyMcp: true }]],
  ]);
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 150,
    rows: 40,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    env: { TMUX: "/tmp/tmux" },
    dashboardCommand: "node /cli.js tui",
    readData: async () => {
      readCalls += 1;
      return navigationData({ ...defaultDashboardState, selectedEpicId: "flow", selectedTicketId: "flow-007" }, sessions);
    },
    createWatcher: () => ({ async start() {}, stop() {} }),
    async restartTicketSession(request) {
      calls.push(request);
      return { id: request.ticketId };
    },
  });

  await controller.ready;
  input.send("R");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /bulk restart 2 tickets/);
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /resume flow-007/);
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /new flow-008/);
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /skip 1 busy/);
  input.send("\r");
  assert.equal(calls.length, 0);
  input.send("n");
  assert.doesNotMatch(stripAnsi(chunks.at(-1) ?? ""), /bulk restart 2 tickets/);

  input.send("R");
  input.send("y");
  await waitUntil(() => /bulk restart: restarted 2 tickets \(1 resume, 1 new\); skipped 1 busy/.test(stripAnsi(chunks.at(-1) ?? "")));

  assert.deepEqual(calls, [
    { cwd: "/repo", ticketId: "flow-007", mode: "resume", activate: false, insideTmux: true, dashboardCommand: "node /cli.js tui", env: { TMUX: "/tmp/tmux" } },
    { cwd: "/repo", ticketId: "flow-008", mode: "new-conversation", activate: false, insideTmux: true, dashboardCommand: "node /cli.js tui", env: { TMUX: "/tmp/tmux" } },
  ]);
  assert.equal(readCalls, 2);
  controller.stop();
});

test("dashboard TUI bulk restart reports partial failures without retrying as new conversation", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const calls: unknown[] = [];
  const sessions = new Map([
    ["flow-007", [{ id: "session-1", kind: "main" as const, status: "waiting" as const, tmuxSession: "wf-pi-ticket-session-1", restartToApplySkills: true, piSessionFile: "/tmp/flow-007.jsonl" }]],
    ["flow-008", [{ id: "session-2", kind: "main" as const, status: "idle" as const, tmuxSession: "wf-pi-ticket-session-2", restartToApplyMcp: true }]],
  ]);
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 150,
    rows: 40,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    env: { TMUX: "/tmp/tmux" },
    dashboardCommand: "node /cli.js tui",
    readData: async () => navigationData({ ...defaultDashboardState, selectedEpicId: "flow", selectedTicketId: "flow-007" }, sessions),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async restartTicketSession(request) {
      calls.push(request);
      if (request.ticketId === "flow-007") throw new Error("Pi session history is not saved yet");
      return { id: request.ticketId };
    },
  });

  await controller.ready;
  input.send("R");
  input.send("y");
  await waitUntil(() => /bulk restart: restarted 1, failed 1 \(flow-007: Pi session history is not saved yet\)/.test(stripAnsi(chunks.at(-1) ?? "")));

  assert.deepEqual(calls, [
    { cwd: "/repo", ticketId: "flow-007", mode: "resume", activate: false, insideTmux: true, dashboardCommand: "node /cli.js tui", env: { TMUX: "/tmp/tmux" } },
    { cwd: "/repo", ticketId: "flow-008", mode: "new-conversation", activate: false, insideTmux: true, dashboardCommand: "node /cli.js tui", env: { TMUX: "/tmp/tmux" } },
  ]);
  controller.stop();
});

test("dashboard TUI forgets selected ticket session only after explicit confirmation", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const calls: unknown[] = [];
  let readCalls = 0;
  const sessionRow = { id: "session-1", status: "waiting" as const, tmuxSession: "wf-pi-ticket-session-1" };
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => {
      readCalls += 1;
      return data("Forget target", readCalls === 1 ? new Map([["flow-007", [sessionRow]]]) : new Map());
    },
    createWatcher: () => ({ async start() {}, stop() {} }),
    async forgetTicketSession(request) {
      calls.push(request);
      return {
        ticketId: request.ticketId,
        hadRegistrySession: true,
        tmuxAvailable: true,
        stoppedTmuxSession: true,
        tmuxSession: "wf-pi-ticket-session-1",
        removedHeartbeat: true,
      };
    },
  });

  await controller.ready;
  input.send("f");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /forget flow-007 session\? y confirm/);
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /artifacts preserved/);
  assert.equal(calls.length, 0);

  input.send("\r");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /forget flow-007 session\? y confirm/);
  assert.equal(calls.length, 0);

  input.send("\u001b");
  assert.doesNotMatch(stripAnsi(chunks.at(-1) ?? ""), /forget flow-007 session/);
  input.send("f");
  input.send("n");
  assert.doesNotMatch(stripAnsi(chunks.at(-1) ?? ""), /forget flow-007 session/);
  assert.equal(calls.length, 0);

  input.send("f");
  input.send("y");
  await waitUntil(() => /forgot flow-007 session; stopped wf-pi-ticket-session-1; artifacts preserved/.test(stripAnsi(chunks.at(-1) ?? "")));

  assert.deepEqual(calls, [{ cwd: "/repo", ticketId: "flow-007" }]);
  assert.equal(readCalls, 2);
  controller.stop();
});

test("dashboard TUI reports forget unavailable and retries helper failures", async () => {
  const emptyChunks: string[] = [];
  const emptyInput = new FakeInput();
  let emptyCalls = 0;
  const emptyController = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input: emptyInput,
    output: { write: (chunk) => emptyChunks.push(chunk) },
    readData: async () => ({
      ...data("No ticket"),
      snapshot: buildWorkflowSnapshot([], { showCompleted: false }),
      state: { ...defaultDashboardState },
    }),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async forgetTicketSession() {
      emptyCalls += 1;
      throw new Error("should not forget");
    },
  });

  await emptyController.ready;
  emptyInput.send("f");
  assert.match(stripAnsi(emptyChunks.at(-1) ?? ""), /forget unavailable: no selected ticket/);
  assert.equal(emptyCalls, 0);
  emptyController.stop();

  const chunks: string[] = [];
  const input = new FakeInput();
  let calls = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => data("Forget target"),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async forgetTicketSession(request) {
      calls += 1;
      if (calls === 1) throw new Error("agent-work/tickets/flow-007/session.json contains invalid JSON");
      return {
        ticketId: request.ticketId,
        hadRegistrySession: false,
        tmuxAvailable: true,
        stoppedTmuxSession: false,
        removedHeartbeat: false,
      };
    },
  });

  await controller.ready;
  input.send("f");
  input.send("y");
  await waitUntil(() => /forget failed: agent-work\/tickets\/flow-007\/session\.json contains invalid JSON/.test(stripAnsi(chunks.at(-1) ?? "")));
  input.send("f");
  input.send("y");
  await waitUntil(() => /forgot flow-007 session state; no recorded session; artifacts preserved/.test(stripAnsi(chunks.at(-1) ?? "")));
  assert.equal(calls, 2);
  controller.stop();
});

test("dashboard TUI blocks open and restart while forget is in progress", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const forgetReady = deferred<ForgetTicketSessionResult>();
  let forgetCalls = 0;
  let openCalls = 0;
  let restartCalls = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => data("Forget target"),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async forgetTicketSession() {
      forgetCalls += 1;
      return forgetReady.promise;
    },
    async openTicketSession() {
      openCalls += 1;
    },
    async restartTicketSession() {
      restartCalls += 1;
    },
  });

  await controller.ready;
  input.send("f");
  input.send("y");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /forgetting flow-007 session/);
  input.send("\r");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /forget already in progress/);
  input.send("r");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /forget already in progress/);
  input.send("f");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /forget already in progress/);
  assert.equal(forgetCalls, 1);
  assert.equal(openCalls, 0);
  assert.equal(restartCalls, 0);

  forgetReady.resolve({
    ticketId: "flow-007",
    hadRegistrySession: true,
    tmuxAvailable: false,
    stoppedTmuxSession: false,
    removedHeartbeat: true,
  });
  await waitUntil(() => /forgot flow-007 session state; tmux unavailable; artifacts preserved/.test(stripAnsi(chunks.at(-1) ?? "")));
  controller.stop();
});

test("dashboard TUI keeps forget scoped out of create and restart modes", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  let forgetCalls = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => data("Scoped forget target"),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async forgetTicketSession() {
      forgetCalls += 1;
      throw new Error("should not forget from create or restart modes");
    },
  });

  await controller.ready;
  input.send("n");
  input.send("f");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /desc: f█/);
  input.send("\u001b");

  input.send("r");
  input.send("f");
  input.send("y");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /restart flow-007: r\/enter resume saved history/);
  assert.equal(forgetCalls, 0);
  controller.stop();
});

test("dashboard TUI does not open while restart is in progress", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const restartReady = deferred<unknown>();
  let restartCalls = 0;
  let openCalls = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => data("Restart target"),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async restartTicketSession() {
      restartCalls += 1;
      return restartReady.promise;
    },
    async openTicketSession() {
      openCalls += 1;
    },
  });

  await controller.ready;
  input.send("r");
  input.send("\r");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /restarting flow-007 from saved history/);
  input.send("\r");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /restart already in progress/);
  assert.equal(restartCalls, 1);
  assert.equal(openCalls, 0);

  restartReady.resolve({ id: "session-1" });
  await waitUntil(() => /restarted flow-007 from saved history/.test(stripAnsi(chunks.at(-1) ?? "")));
  controller.stop();
});

test("dashboard TUI reports restart unavailable and missing saved history", async () => {
  const emptyChunks: string[] = [];
  const emptyInput = new FakeInput();
  let emptyCalls = 0;
  const emptyController = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input: emptyInput,
    output: { write: (chunk) => emptyChunks.push(chunk) },
    readData: async () => ({
      ...data("No ticket"),
      snapshot: buildWorkflowSnapshot([], { showCompleted: false }),
      state: { ...defaultDashboardState },
    }),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async restartTicketSession() {
      emptyCalls += 1;
    },
  });

  await emptyController.ready;
  emptyInput.send("r");
  assert.match(stripAnsi(emptyChunks.at(-1) ?? ""), /restart unavailable: no selected ticket/);
  assert.equal(emptyCalls, 0);
  emptyController.stop();

  const chunks: string[] = [];
  const input = new FakeInput();
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => data("Restart target"),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async restartTicketSession() {
      throw new Error("Pi session history is not saved yet");
    },
  });

  await controller.ready;
  input.send("r");
  input.send("r");
  await waitUntil(() => /restart unavailable: Pi session history is not saved yet/.test(stripAnsi(chunks.at(-1) ?? "")));
  assert.doesNotMatch(stripAnsi(chunks.at(-1) ?? ""), /restarted flow-007/);
  controller.stop();
});

test("dashboard TUI keeps question mark scoped to send prompt and picker filters", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () =>
      data(
        "Prompt target",
        new Map([["flow-007", [{ id: "session-1", status: "waiting", tmuxSession: "wf-pi-ticket-session-1" }]]]),
      ),
    createWatcher: () => ({ async start() {}, stop() {} }),
    skills: {
      async listSkillPool() {
        return [{ name: "docs", path: "/pool/docs" }];
      },
      async loadProjectSkillsState() {
        return { version: 1, attached: [] };
      },
      async setProjectSkills() {
        throw new Error("should not apply skills");
      },
    },
  });

  await controller.ready;
  input.send("p");
  input.send("?");
  assert.match(chunks.at(-1) ?? "", /send to flow-007: \?█/);
  assert.doesNotMatch(chunks.at(-1) ?? "", /WF DASHBOARD HELP/);
  input.send("\u001b");

  input.send("s");
  await new Promise((resolve) => setImmediate(resolve));
  input.send("?");
  assert.match(chunks.at(-1) ?? "", /search: \?█/);
  assert.doesNotMatch(chunks.at(-1) ?? "", /WF DASHBOARD HELP/);
  input.send("\u001b");
  controller.stop();
});

test("dashboard TUI ignores arrow escape sequences without printing them into the prompt", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () =>
      data(
        "Prompt target",
        new Map([["flow-007", [{ id: "session-1", status: "waiting", tmuxSession: "wf-pi-ticket-session-1" }]]]),
      ),
    createWatcher: () => ({ async start() {}, stop() {} }),
  });

  await controller.ready;
  input.send("\u001b[A");
  assert.doesNotMatch(chunks.at(-1) ?? "", /\[A/);
  input.send("p");
  input.send("fix");
  input.send("\u001b[A");

  const rendered = chunks.at(-1) ?? "";
  assert.doesNotMatch(rendered, /\[A/);
  assert.doesNotMatch(rendered, /send to flow-007/);
  controller.stop();
});

test("dashboard TUI moves normal-mode ticket and epic selection with arrows and j/k", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 34,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async ({ state }) => navigationData({ ...state, selectedEpicId: state.selectedEpicId ?? "flow", selectedTicketId: state.selectedTicketId ?? "flow-007" }),
    createWatcher: () => ({ async start() {}, stop() {} }),
  });

  await controller.ready;
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /TICKET flow-007/);

  input.send("j");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /TICKET flow-008/);
  input.send("\u001b[A");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /TICKET flow-007/);
  input.send("k");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /TICKET flow-007/);

  input.send("\u001b[C");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /EPIC: ops/);
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /TICKET ops-001/);
  input.send("\u001b[D");
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /EPIC: flow/);
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /TICKET flow-007/);

  controller.stop();
});


test("dashboard TUI filters tickets from a compact footer and clears in normal mode", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 34,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async ({ state }) => navigationData({ ...state, selectedEpicId: state.selectedEpicId ?? "flow", selectedTicketId: state.selectedTicketId ?? "flow-007" }),
    createWatcher: () => ({ async start() {}, stop() {} }),
  });

  try {
    await controller.ready;
    input.send("/");
    assert.match(stripAnsi(chunks.at(-1) ?? ""), /filter\s+search: █/);

    input.send("Second");
    assert.match(stripAnsi(chunks.at(-1) ?? ""), /search: Second█/);
    input.send("\r");
    const filtered = stripAnsi(chunks.at(-1) ?? "");
    assert.match(filtered, /filter: Second/);
    assert.match(filtered, /TICKET flow-008/);
    assert.doesNotMatch(filtered, /TICKET flow-007/);

    input.send("/");
    assert.match(stripAnsi(chunks.at(-1) ?? ""), /search: Second█/);
    input.send("X");
    input.send("\u001b");
    assert.match(stripAnsi(chunks.at(-1) ?? ""), /filter: Second/);
    assert.doesNotMatch(stripAnsi(chunks.at(-1) ?? ""), /SecondX/);

    input.send("x");
    const cleared = stripAnsi(chunks.at(-1) ?? "");
    assert.doesNotMatch(cleared, /filter: Second/);
    assert.match(cleared, /1\s+flow-007/);
    assert.match(cleared, /TICKET flow-008/);
  } finally {
    controller.stop();
  }
});

test("dashboard TUI applies status and model filters and reports invalid filter tokens", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 34,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async ({ state }) => {
      const result = navigationData({ ...state, selectedEpicId: state.selectedEpicId ?? "flow", selectedTicketId: state.selectedTicketId ?? "flow-007" });
      result.modelByTicketId = new Map([["flow-008", "sonnet"]]);
      return result;
    },
    createWatcher: () => ({ async start() {}, stop() {} }),
  });

  try {
    await controller.ready;
    input.send("/");
    input.send("\t");
    assert.match(stripAnsi(chunks.at(-1) ?? ""), /status: █/);
    input.send("active");
    input.send("\r");
    assert.match(stripAnsi(chunks.at(-1) ?? ""), /filter: status:ACTIVE/);
    assert.match(stripAnsi(chunks.at(-1) ?? ""), /TICKET flow-007/);

    input.send("x");
    input.send("/");
    input.send("\t");
    input.send("bogus");
    input.send("\r");
    assert.match(stripAnsi(chunks.at(-1) ?? ""), /unknown filter: bogus/);
    assert.doesNotMatch(stripAnsi(chunks.at(-1) ?? ""), /filter: status:bogus/);

    input.send("x");
    input.send("/");
    input.send("\t");
    input.send("\t");
    assert.match(stripAnsi(chunks.at(-1) ?? ""), /model: █/);
    input.send("son");
    input.send("\r");
    const modelFiltered = stripAnsi(chunks.at(-1) ?? "");
    assert.match(modelFiltered, /filter: model:son/);
    assert.match(modelFiltered, /TICKET flow-008/);
    assert.doesNotMatch(modelFiltered, /TICKET flow-007/);
  } finally {
    controller.stop();
  }
});

test("dashboard TUI does not let in-flight refresh revert keyboard navigation", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  let callbacks: DashboardTuiWatcherInput | undefined;
  let loads = 0;
  const inFlight = deferred<DashboardRefreshData>();
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 34,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async ({ state }) => {
      loads += 1;
      const requestedState = { ...state, selectedEpicId: state.selectedEpicId ?? "flow", selectedTicketId: state.selectedTicketId ?? "flow-007" };
      if (loads === 2) return inFlight.promise;
      return navigationData(requestedState);
    },
    createWatcher(input) {
      callbacks = input;
      return { async start() {}, stop() {} };
    },
  });

  try {
    await controller.ready;
    assert.ok(callbacks);
    assert.match(stripAnsi(chunks.at(-1) ?? ""), /TICKET flow-007/);

    const refresh = callbacks.onRefresh();
    await waitUntil(() => loads === 2);
    input.send("j");
    assert.match(stripAnsi(chunks.at(-1) ?? ""), /TICKET flow-008/);

    inFlight.resolve(navigationData({ ...defaultDashboardState, selectedEpicId: "flow", selectedTicketId: "flow-007" }));
    await refresh;
    assert.match(stripAnsi(chunks.at(-1) ?? ""), /TICKET flow-008/);
  } finally {
    controller.stop();
  }
});

test("dashboard TUI completed toggle reloads data so completed-only epics appear", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  let loads = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 34,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async ({ state }) => {
      loads += 1;
      return navigationData({ ...state, selectedEpicId: state.selectedEpicId ?? "flow", selectedTicketId: state.selectedTicketId ?? "flow-007" });
    },
    createWatcher: () => ({ async start() {}, stop() {} }),
  });

  try {
    await controller.ready;
    assert.doesNotMatch(stripAnsi(chunks.at(-1) ?? ""), /completed: shown/);
    assert.doesNotMatch(stripAnsi(chunks.at(-1) ?? ""), /done-001/);

    input.send("c");
    await waitUntil(() => loads >= 2 && /done\s+1v/.test(stripAnsi(chunks.at(-1) ?? "")));
    assert.match(stripAnsi(chunks.at(-1) ?? ""), /completed: shown/);

    input.send("\u001b[C");
    input.send("\u001b[C");
    const rendered = stripAnsi(chunks.at(-1) ?? "");
    assert.match(rendered, /EPIC: done/);
    assert.match(rendered, /TICKET done-001/);
  } finally {
    controller.stop();
  }
});

test("dashboard TUI hides and restores cursor and quits with q in normal mode", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async ({ state }) => navigationData({ ...state, selectedEpicId: state.selectedEpicId ?? "flow", selectedTicketId: state.selectedTicketId ?? "flow-007" }),
    createWatcher: () => ({ async start() {}, stop() {} }),
  });

  await controller.ready;
  assert.match(chunks.join(""), /\x1b\[\?25l/);
  input.send("q");
  await controller.done;
  assert.equal(chunks.at(-1), "\x1b[?25h");
  assert.deepEqual(input.rawModes, [true, false]);

  controller.stop();
  assert.equal(chunks.filter((chunk) => chunk === "\x1b[?25h").length, 1);
});

test("dashboard TUI keeps normal-mode keys scoped out of send and picker modes", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 34,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async ({ state }) =>
      navigationData(
        { ...state, selectedEpicId: state.selectedEpicId ?? "flow", selectedTicketId: state.selectedTicketId ?? "flow-007" },
        new Map([["flow-007", [{ id: "session-1", status: "waiting", tmuxSession: "wf-pi-ticket-session-1" }]]]),
      ),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async openTicketSession() {
      throw new Error("should not open from send or picker modes");
    },
    async restartTicketSession() {
      throw new Error("should not restart from send or picker modes");
    },
    async forgetTicketSession() {
      throw new Error("should not forget from send or picker modes");
    },
    skills: {
      async listSkillPool() {
        return [{ name: "quality", path: "/pool/quality" }];
      },
      async loadProjectSkillsState() {
        return { version: 1, attached: [] };
      },
      async setProjectSkills() {
        throw new Error("should not apply skills");
      },
    },
  });

  await controller.ready;
  input.send("p");
  input.send("qcnrf");
  assert.match(chunks.at(-1) ?? "", /send to flow-007: qcnrf█/);
  input.send("\u001b");

  input.send("s");
  await new Promise((resolve) => setImmediate(resolve));
  input.send("qcnrf");
  assert.match(chunks.at(-1) ?? "", /search: qcnrf█/);
  assert.match(chunks.at(-1) ?? "", /Skills for project/);
  input.send("\u001b");

  input.send("q");
  await controller.done;
});

test("dashboard TUI opens skills picker and applies a bulk selection", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const applied: unknown[] = [];
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => data("Skill target"),
    createWatcher: () => ({ async start() {}, stop() {} }),
    skills: {
      async listSkillPool() {
        return [
          { name: "docs", path: "/pool/docs" },
          { name: "tests", path: "/pool/tests" },
        ];
      },
      async loadProjectSkillsState() {
        return { version: 1, attached: [{ name: "docs", source: "path", sourcePath: "/pool/docs", materializedPath: "/repo/.pi/skills/docs" }] };
      },
      async setProjectSkills(projectRoot, selections) {
        applied.push({ projectRoot, selections });
        return { version: 1, attached: [] };
      },
    },
  });

  await controller.ready;
  input.send("s");
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(chunks.at(-1) ?? "", /Skills for project/);
  assert.match(chunks.at(-1) ?? "", /> ✓ docs/);
  input.send("\u001b[C");
  assert.match(chunks.at(-1) ?? "", />   tests/);
  input.send(" ");
  input.send("\r");
  await waitUntil(() => /skills saved/.test(stripAnsi(chunks.at(-1) ?? "")));

  assert.deepEqual(applied, [
    {
      projectRoot: "/repo",
      selections: [
        { name: "docs", sourcePath: "/pool/docs", enabled: true },
        { name: "tests", sourcePath: "/pool/tests", enabled: true },
      ],
    },
  ]);
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /skills saved/);
  controller.stop();
});

test("dashboard TUI opens MCP picker and applies enabled servers", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const applied: unknown[] = [];
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () =>
      data(
        "MCP target",
        new Map([["flow-007", [{ id: "session-1", status: "waiting", tmuxSession: "wf-pi-ticket-session-1", restartToApplyMcp: true }]]]),
      ),
    createWatcher: () => ({ async start() {}, stop() {} }),
    mcp: {
      async loadMcpCatalog() {
        return { version: 1, servers: { filesystem: { type: "stdio", command: "mcp-filesystem" }, github: { type: "stdio", command: "mcp-github" } } };
      },
      async loadProjectMcpState() {
        return { version: 1, enabledServers: ["filesystem"] };
      },
      async setProjectMcpServers(projectRoot, enabledServers) {
        applied.push({ projectRoot, enabledServers });
        return { version: 1, enabledServers };
      },
    },
  });

  await controller.ready;
  input.send("m");
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(chunks.at(-1) ?? "", /MCP servers for project/);
  assert.match(chunks.at(-1) ?? "", /> ✓ filesystem/);
  input.send("\u001b[C");
  assert.match(chunks.at(-1) ?? "", />   github/);
  input.send(" ");
  input.send("\r");
  await waitUntil(() => /mcp saved/.test(stripAnsi(chunks.at(-1) ?? "")));

  assert.deepEqual(applied, [{ projectRoot: "/repo", enabledServers: ["filesystem", "github"] }]);
  assert.match(stripAnsi(chunks.at(-1) ?? ""), /mcp saved; restart wf-pi ticket session to load changes/);
  controller.stop();
});

test("dashboard TUI MCP picker handles escape and apply errors", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  let writes = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => data("MCP target"),
    createWatcher: () => ({ async start() {}, stop() {} }),
    mcp: {
      async loadMcpCatalog() {
        return { version: 1, servers: { a: { type: "stdio", command: "a" }, b: { type: "stdio", command: "b" } } };
      },
      async loadProjectMcpState() {
        return { version: 1, enabledServers: [] };
      },
      async setProjectMcpServers() {
        writes += 1;
        throw new Error("cannot write mcp");
      },
    },
  });

  await controller.ready;
  input.send("m");
  await new Promise((resolve) => setImmediate(resolve));
  input.send("\u001b[B");
  assert.match(chunks.at(-1) ?? "", />   b/);
  input.send("\u001b");
  assert.doesNotMatch(chunks.at(-1) ?? "", /MCP servers for project/);
  assert.equal(writes, 0);

  input.send("m");
  await new Promise((resolve) => setImmediate(resolve));
  input.send("\r");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(writes, 1);
  assert.match(chunks.at(-1) ?? "", /cannot write mcp/);
  assert.match(chunks.at(-1) ?? "", /MCP servers for project/);
  controller.stop();
});

test("dashboard TUI reports MCP picker unavailable without a selected ticket", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => ({
      ...data("No ticket"),
      snapshot: buildWorkflowSnapshot([], { showCompleted: false }),
      state: { ...defaultDashboardState },
    }),
    createWatcher: () => ({ async start() {}, stop() {} }),
    mcp: {
      async loadMcpCatalog() {
        throw new Error("should not load mcp");
      },
      async loadProjectMcpState() {
        throw new Error("should not load mcp");
      },
      async setProjectMcpServers() {
        throw new Error("should not apply mcp");
      },
    },
  });

  await controller.ready;
  input.send("m");
  assert.match(chunks.at(-1) ?? "", /mcp unavailable: no selected ticket/);
  controller.stop();
});

test("dashboard TUI skills picker handles escape, arrow bytes, and apply errors", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  let writes = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => data("Skill target"),
    createWatcher: () => ({ async start() {}, stop() {} }),
    skills: {
      async listSkillPool() {
        return [
          { name: "a", path: "/pool/a" },
          { name: "b", path: "/pool/b" },
        ];
      },
      async loadProjectSkillsState() {
        return { version: 1, attached: [] };
      },
      async setProjectSkills() {
        writes += 1;
        throw new Error("cannot write skills");
      },
    },
  });

  await controller.ready;
  input.send("s");
  await new Promise((resolve) => setImmediate(resolve));
  input.send("\u001b[B");
  assert.match(chunks.at(-1) ?? "", />   b/);
  input.send("\u001b");
  assert.doesNotMatch(chunks.at(-1) ?? "", /Skills for project/);
  assert.equal(writes, 0);

  input.send("s");
  await new Promise((resolve) => setImmediate(resolve));
  input.send("\r");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(writes, 1);
  assert.match(chunks.at(-1) ?? "", /cannot write skills/);
  assert.match(chunks.at(-1) ?? "", /Skills for project/);
  controller.stop();
});

test("dashboard TUI reports skills picker unavailable without a selected ticket", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => ({
      ...data("No ticket"),
      snapshot: buildWorkflowSnapshot([], { showCompleted: false }),
      state: { ...defaultDashboardState },
    }),
    createWatcher: () => ({ async start() {}, stop() {} }),
    skills: {
      async listSkillPool() {
        throw new Error("should not load skills");
      },
      async loadProjectSkillsState() {
        throw new Error("should not load skills");
      },
      async setProjectSkills() {
        throw new Error("should not apply skills");
      },
    },
  });

  await controller.ready;
  input.send("s");
  assert.match(chunks.at(-1) ?? "", /skills unavailable: no selected ticket/);
  controller.stop();
});

test("dashboard TUI shows send failure and exits on raw ctrl-c", async () => {
  const chunks: string[] = [];
  const input = new FakeInput();
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    input,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () =>
      data(
        "Prompt target",
        new Map([["flow-007", [{ id: "session-1", status: "running", tmuxSession: "wf-pi-ticket-session-1" }]]]),
      ),
    createWatcher: () => ({ async start() {}, stop() {} }),
    async sendPromptToTicketSession() {
      return { sent: false, ticketId: "flow-007", reason: "session-not-running", status: "running" };
    },
  });

  await controller.ready;
  input.send("p");
  input.send("hello");
  input.send("\r");
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(chunks.at(-1) ?? "", /not sent: session-not-running/);

  input.send("\u0003");
  await controller.done;
  assert.deepEqual(input.rawModes, [true, false]);
});

test("dashboard TUI live theme timer rerenders changed project settings without reloading data", async () => {
  const project = await mkdtemp(join(tmpdir(), "wf-pi-dashboard-live-theme-"));
  await mkdir(join(project, ".pi"), { recursive: true });
  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ theme: "dark" }), "utf8");
  const timers = new FakeTimers();
  const chunks: string[] = [];
  let dataLoads = 0;
  let themeReads = 0;
  const controller = startDashboardTui({
    cwd: project,
    columns: 120,
    rows: 30,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => {
      dataLoads += 1;
      return data();
    },
    readActiveTheme: async () => {
      themeReads += 1;
      return undefined;
    },
    createWatcher: () => ({ async start() {}, stop() {} }),
    timers,
  });

  await controller.ready;
  assert.equal(dataLoads, 1);
  assert.match(chunks.at(-1) ?? "", /\u001b\[38;2;122;162;247mACTIVE\u001b\[39m/);

  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ theme: "light" }), "utf8");
  timers.intervals[1]?.();
  await waitUntil(() => /\u001b\[38;2;90;128;128mACTIVE\u001b\[39m/.test(chunks.at(-1) ?? ""));

  assert.equal(themeReads, 1);
  assert.equal(dataLoads, 1);
  assert.match(chunks.at(-1) ?? "", /\u001b\[38;2;90;128;128mACTIVE\u001b\[39m/);
  controller.stop();
});

test("dashboard TUI live theme timer skips unchanged tokens and serializes overlapping loads", async () => {
  const timers = new FakeTimers();
  const activeRead = deferred<undefined>();
  const chunks: string[] = [];
  let themeReads = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => data(),
    readActiveTheme: async () => {
      themeReads += 1;
      return activeRead.promise;
    },
    createWatcher: () => ({ async start() {}, stop() {} }),
    timers,
  });

  await controller.ready;
  const renderCount = chunks.length;
  timers.intervals[1]?.();
  timers.intervals[1]?.();
  assert.equal(themeReads, 1);

  activeRead.resolve(undefined);
  await waitUntil(() => themeReads === 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(chunks.length, renderCount);
  controller.stop();
});

test("dashboard TUI live theme timer ignores in-flight themes after stop", async () => {
  const timers = new FakeTimers();
  const activeRead = deferred<undefined>();
  const chunks: string[] = [];
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => data(),
    readActiveTheme: async () => activeRead.promise,
    createWatcher: () => ({ async start() {}, stop() {} }),
    timers,
  });

  await controller.ready;
  timers.intervals[1]?.();
  controller.stop();
  const chunksAfterStop = chunks.length;
  activeRead.resolve(undefined);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(chunks.length, chunksAfterStop);
});

test("dashboard TUI live theme timer keeps active heartbeat theme above project settings", async () => {
  const project = await mkdtemp(join(tmpdir(), "wf-pi-dashboard-active-theme-"));
  await mkdir(join(project, ".pi"), { recursive: true });
  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ theme: "light" }), "utf8");
  const timers = new FakeTimers();
  const chunks: string[] = [];
  const controller = startDashboardTui({
    cwd: project,
    columns: 120,
    rows: 30,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => data(),
    readActiveTheme: async () => ({ tokens: { accent: "#123456", statusLineBg: "#010203" } }),
    createWatcher: () => ({ async start() {}, stop() {} }),
    timers,
  });

  await controller.ready;
  timers.intervals[1]?.();
  await waitUntil(() => /\u001b\[38;2;18;52;86mACTIVE\u001b\[39m/.test(chunks.at(-1) ?? ""));
  assert.doesNotMatch(chunks.at(-1) ?? "", /\u001b\[38;2;90;128;128mACTIVE\u001b\[39m/);
  controller.stop();
});

test("dashboard TUI syncs tmux chrome on initial and changed effective themes", async () => {
  const project = await mkdtemp(join(tmpdir(), "wf-pi-dashboard-chrome-theme-"));
  await mkdir(join(project, ".pi"), { recursive: true });
  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ theme: "dark" }), "utf8");
  const timers = new FakeTimers();
  const chromeSyncs: Array<{ accent: string | number; ticketId?: string; tmuxSession?: string; title?: string }> = [];
  const controller = startDashboardTui({
    cwd: project,
    columns: 120,
    rows: 30,
    output: { write: () => undefined },
    readData: async () =>
      data(
        "Chrome target",
        new Map([["flow-007", [{ id: "session-1", kind: "main", agentName: "worker", status: "waiting", tmuxSession: "wf-pi-ticket-session-1" }]]]),
      ),
    readActiveTheme: async () => undefined,
    syncThemeChrome: async ({ theme, selectedTicket, selectedSession }) => {
      chromeSyncs.push({ accent: theme.accent, ticketId: selectedTicket?.id, tmuxSession: selectedSession?.tmuxSession, title: selectedTicket?.description });
    },
    createWatcher: () => ({ async start() {}, stop() {} }),
    timers,
  });

  await controller.ready;
  assert.deepEqual(chromeSyncs, [{ accent: "#7aa2f7", ticketId: "flow-007", tmuxSession: "wf-pi-ticket-session-1", title: "Chrome target" }]);

  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ theme: "light" }), "utf8");
  timers.intervals[1]?.();
  await waitUntil(() => chromeSyncs.length === 2);
  assert.deepEqual(chromeSyncs[1], { accent: "#5a8080", ticketId: "flow-007", tmuxSession: "wf-pi-ticket-session-1", title: "Chrome target" });
  controller.stop();
});

test("dashboard TUI chrome sync errors do not block theme rerender", async () => {
  const project = await mkdtemp(join(tmpdir(), "wf-pi-dashboard-chrome-error-"));
  await mkdir(join(project, ".pi"), { recursive: true });
  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ theme: "dark" }), "utf8");
  const timers = new FakeTimers();
  const chunks: string[] = [];
  const controller = startDashboardTui({
    cwd: project,
    columns: 120,
    rows: 30,
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => data(),
    readActiveTheme: async () => undefined,
    syncThemeChrome: () => {
      throw new Error("tmux failed");
    },
    createWatcher: () => ({ async start() {}, stop() {} }),
    timers,
  });

  await controller.ready;
  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ theme: "light" }), "utf8");
  timers.intervals[1]?.();
  await waitUntil(() => /\u001b\[38;2;90;128;128mACTIVE\u001b\[39m/.test(chunks.at(-1) ?? ""));
  controller.stop();
});

test("dashboard TUI keeps last synced render during debounced reload and keeps last data on errors", async () => {
  const chunks: string[] = [];
  let callbacks: DashboardTuiWatcherInput | undefined;
  let loads = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    now: () => (loads < 2 ? 1_000 : 3_000),
    output: { write: (chunk) => chunks.push(chunk) },
    readData: async () => {
      loads += 1;
      if (loads === 2) throw new Error("reload failed");
      return data("Last good dashboard data");
    },
    createWatcher(input) {
      callbacks = input;
      return { async start() {}, stop() {} };
    },
  });

  await controller.ready;
  assert.ok(callbacks);
  const renderedBeforeChange = chunks.at(-1) ?? "";
  callbacks.onChange();
  assert.equal(chunks.at(-1), renderedBeforeChange);
  assert.doesNotMatch(stripAnsi(chunks.at(-1) ?? ""), /sync: stale 0s/);

  await callbacks.onRefresh();
  const rendered = stripAnsi(chunks.at(-1) ?? "");
  assert.match(rendered, /sync: error: reload failed/);
  assert.match(rendered, /Last good dashboard data/);
  controller.stop();
});

test("dashboard TUI periodically refreshes while session rows are present so freshness can change", async () => {
  const intervals: Array<() => void> = [];
  const cleared: unknown[] = [];
  let calls = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    output: { write: () => undefined },
    readData: async () => {
      calls += 1;
      return data(
        "Refresh dashboard files",
        new Map([["flow-007", [{ id: "session-1", status: "running", tmuxSession: "wf-pi-ticket-session-1", freshness: "fresh" }]]]),
      );
    },
    createWatcher: () => ({ async start() {}, stop() {} }),
    timers: {
      setInterval(callback) {
        intervals.push(callback);
        return Symbol("status-interval");
      },
      clearInterval(handle) {
        cleared.push(handle);
      },
    },
    statusRefreshIntervalMs: 50,
  });

  await controller.ready;
  assert.equal(calls, 1);
  intervals[0]?.();
  await waitUntil(() => calls === 2);
  assert.equal(calls, 2);
  controller.stop();
  assert.equal(cleared.length, 2);
});

test("dashboard TUI status refresh interval skips reloads before session rows exist", async () => {
  const intervals: Array<() => void> = [];
  let calls = 0;
  const controller = startDashboardTui({
    cwd: "/repo",
    columns: 120,
    rows: 30,
    output: { write: () => undefined },
    readData: async () => {
      calls += 1;
      return data();
    },
    createWatcher: () => ({ async start() {}, stop() {} }),
    timers: {
      setInterval(callback) {
        intervals.push(callback);
        return Symbol("status-interval");
      },
      clearInterval() {},
    },
  });

  await controller.ready;
  intervals[0]?.();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 1);
  controller.stop();
});
