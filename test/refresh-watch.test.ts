import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp } from "node:fs/promises";
import { test } from "node:test";
import { createDebouncedCallback, createDashboardRefreshWatcher, readDashboardSourceFingerprint } from "../src/app/refresh-watch.js";

async function tempProject(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "wf-pi-watch-"));
  await mkdir(join(dir, "agent-work"), { recursive: true });
  await writeFile(join(dir, "agent-work", "features.yaml"), "[]\n", "utf8");
  return dir;
}

test("dashboard source fingerprint changes for features, workflow config, plans, history, and ticket artifacts", async () => {
  const projectRoot = await tempProject();
  const initial = await readDashboardSourceFingerprint(projectRoot);

  await writeFile(join(projectRoot, "agent-work", "features.yaml"), "- id: flow-007\n", "utf8");
  const featuresChanged = await readDashboardSourceFingerprint(projectRoot);
  assert.notEqual(featuresChanged, initial);

  await writeFile(join(projectRoot, "agent-work", "workflow.json"), JSON.stringify({ version: 1, actions: [{ id: "ship", short: "SH" }] }), "utf8");
  const workflowConfigChanged = await readDashboardSourceFingerprint(projectRoot);
  assert.notEqual(workflowConfigChanged, featuresChanged);

  await mkdir(join(projectRoot, "agent-work", "plans"), { recursive: true });
  await writeFile(join(projectRoot, "agent-work", "plans", "flow-007.md"), "# plan\n", "utf8");
  const planChanged = await readDashboardSourceFingerprint(projectRoot);
  assert.notEqual(planChanged, workflowConfigChanged);

  await mkdir(join(projectRoot, "agent-work", "history"), { recursive: true });
  await writeFile(join(projectRoot, "agent-work", "history", "20260531_flow-007.md"), "# history\n", "utf8");
  const historyChanged = await readDashboardSourceFingerprint(projectRoot);
  assert.notEqual(historyChanged, planChanged);

  await mkdir(join(projectRoot, "agent-work", "tickets", "flow-007"), { recursive: true });
  await writeFile(join(projectRoot, "agent-work", "tickets", "flow-007", "heartbeat.json"), "{}\n", "utf8");
  const ticketChanged = await readDashboardSourceFingerprint(projectRoot);
  assert.notEqual(ticketChanged, historyChanged);

  await mkdir(join(projectRoot, ".pi", "sessions"), { recursive: true });
  await writeFile(join(projectRoot, ".pi", "sessions", "skills.json"), JSON.stringify({ version: 1, attached: [] }), "utf8");
  const skillsChanged = await readDashboardSourceFingerprint(projectRoot);
  assert.notEqual(skillsChanged, ticketChanged);

  await writeFile(join(projectRoot, ".pi", "sessions", "mcp.json"), JSON.stringify({ version: 1, enabledServers: ["filesystem"] }), "utf8");
  const mcpChanged = await readDashboardSourceFingerprint(projectRoot);
  assert.notEqual(mcpChanged, skillsChanged);
});

test("dashboard source fingerprint tolerates missing optional artifact directories", async () => {
  const projectRoot = await tempProject();
  await assert.doesNotReject(() => readDashboardSourceFingerprint(projectRoot));
});

test("debounced callback coalesces multiple changes into one callback", () => {
  let timeout: (() => void) | undefined;
  let cleared = 0;
  let calls = 0;
  const debounced = createDebouncedCallback(
    () => {
      calls += 1;
    },
    250,
    {
      setTimeout(callback) {
        timeout = callback;
        return Symbol("timeout");
      },
      clearTimeout() {
        cleared += 1;
      },
    },
  );

  debounced.schedule();
  debounced.schedule();
  assert.equal(cleared, 1);
  timeout?.();
  assert.equal(calls, 1);
});

test("dashboard refresh watcher reports scanner errors", async () => {
  const errors: string[] = [];
  const watcher = createDashboardRefreshWatcher({
    projectRoot: "/repo",
    pollIntervalMs: 100,
    debounceMs: 10,
    readFingerprint: async () => {
      throw new Error("scan failed");
    },
    onChange() {},
    onRefresh() {},
    onError(error) {
      errors.push(error instanceof Error ? error.message : String(error));
    },
    timers: {
      setInterval() {
        return Symbol("interval");
      },
      clearInterval() {},
      setTimeout() {
        return Symbol("timeout");
      },
      clearTimeout() {},
    },
  });

  await watcher.start();
  assert.deepEqual(errors, ["scan failed"]);
  watcher.stop();
});

test("dashboard source fingerprint changes for project subagent metadata heartbeat and result stats", async () => {
  const projectRoot = await tempProject();
  const jobsRoot = join(projectRoot, "subagent-jobs");
  await mkdir(join(jobsRoot, "child"), { recursive: true });
  await writeFile(join(jobsRoot, "child", "metadata.json"), JSON.stringify({ job: { id: "child", parentId: "main-session", cwd: projectRoot, tmuxSession: "tmux-child" } }), "utf8");
  const metadataChanged = await readDashboardSourceFingerprint(projectRoot, { subagentJobsRoot: jobsRoot });

  await writeFile(join(jobsRoot, "child", "heartbeat.json"), JSON.stringify({ jobId: "child", cwd: projectRoot, state: "running", stateSince: 1, updatedAt: 2 }), "utf8");
  const heartbeatChanged = await readDashboardSourceFingerprint(projectRoot, { subagentJobsRoot: jobsRoot });
  assert.notEqual(heartbeatChanged, metadataChanged);

  await writeFile(join(jobsRoot, "child", "result.md"), "# done\n", "utf8");
  const resultChanged = await readDashboardSourceFingerprint(projectRoot, { subagentJobsRoot: jobsRoot });
  assert.notEqual(resultChanged, heartbeatChanged);

  await mkdir(join(jobsRoot, "other"), { recursive: true });
  await writeFile(join(jobsRoot, "other", "metadata.json"), JSON.stringify({ job: { id: "other", parentId: "main-session", cwd: join(projectRoot, "other"), tmuxSession: "tmux-other" } }), "utf8");
  await writeFile(join(jobsRoot, "other", "heartbeat.json"), JSON.stringify({ jobId: "other", cwd: join(projectRoot, "other"), state: "running", stateSince: 1, updatedAt: 2 }), "utf8");
  const unrelatedIgnored = await readDashboardSourceFingerprint(projectRoot, { subagentJobsRoot: jobsRoot });
  assert.equal(unrelatedIgnored, resultChanged);
});
