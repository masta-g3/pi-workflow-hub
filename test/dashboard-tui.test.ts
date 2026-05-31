import assert from "node:assert/strict";
import { test } from "node:test";
import type { DashboardRefreshData } from "../src/app/dashboard-refresh.js";
import { startDashboardTui, type DashboardTuiWatcherInput } from "../src/app/dashboard-tui.js";
import { buildWorkflowSnapshot, parseFeaturesYaml } from "../src/core/features.js";
import { defaultDashboardState } from "../src/tui/dashboard-state.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

function data(description = "Refresh dashboard files"): DashboardRefreshData {
  return {
    snapshot: buildWorkflowSnapshot(
      parseFeaturesYaml(`- id: flow-007
  status: in_progress
  description: ${description}
  priority: 3
  depends_on: []
  epic: flow
`),
      { showCompleted: false },
    ),
    state: { ...defaultDashboardState, selectedEpicId: "flow", selectedTicketId: "flow-007" },
    sourcePath: "agent-work/features.yaml",
    artifactsByTicketId: new Map(),
    outcomeByTicketId: new Map(),
    actionsByTicketId: new Map(),
    sessionsByTicketId: new Map(),
    modelByTicketId: new Map(),
    liveSessionCount: 0,
  };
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
  assert.match(chunks.at(-1) ?? "", /sync: synced now/);
  assert.match(chunks.at(-1) ?? "", /flow-007/);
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
  assert.match(chunks.at(-1) ?? "", /sync: error: features\.yaml contains invalid YAML/);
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
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(calls, 2);
  second.resolve(data("Second refresh"));
  await controller.ready;
  assert.equal(calls, 2);
  controller.stop();
});

test("dashboard TUI renders stale before reload and keeps last data on errors", async () => {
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
  callbacks.onChange();
  assert.match(chunks.at(-1) ?? "", /sync: stale 0s/);

  await callbacks.onRefresh();
  const rendered = chunks.at(-1) ?? "";
  assert.match(rendered, /sync: error: reload failed/);
  assert.match(rendered, /Last good dashboard data/);
  controller.stop();
});
