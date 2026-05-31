import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readSubagentJobIndex } from "../src/core/subagent-jobs.js";

async function tempDirs(): Promise<{ projectRoot: string; jobsRoot: string }> {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-subagents-"));
  const projectRoot = join(root, "project");
  const jobsRoot = join(root, "jobs");
  await mkdir(projectRoot, { recursive: true });
  await mkdir(jobsRoot, { recursive: true });
  return { projectRoot, jobsRoot };
}

async function writeJob(
  jobsRoot: string,
  id: string,
  metadata: Record<string, unknown>,
  heartbeat?: Record<string, unknown>,
  result?: string,
): Promise<void> {
  const dir = join(jobsRoot, id);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "metadata.json"), JSON.stringify({ job: { id, ...metadata } }), "utf8");
  if (heartbeat) await writeFile(join(dir, "heartbeat.json"), JSON.stringify({ jobId: id, ...heartbeat }), "utf8");
  if (result !== undefined) await writeFile(join(dir, "result.md"), result, "utf8");
}

test("subagent job index returns empty rows when the jobs root is missing", async () => {
  const { projectRoot, jobsRoot } = await tempDirs();
  const index = await readSubagentJobIndex({ projectRoot, jobsRoot: join(jobsRoot, "missing"), now: 1_000 });
  assert.deepEqual(index.rowsForParents(["main-session"]), []);
});

test("subagent job index parses project jobs, heartbeat status, staleness, results, and deterministic nesting", async () => {
  const { projectRoot, jobsRoot } = await tempDirs();
  await writeJob(
    jobsRoot,
    "child-b",
    { parentId: "main-session", cwd: projectRoot, agentName: "critic", taskPreview: "review rows", tmuxSession: "tmux-b", model: "opus", createdAt: 20, updatedAt: 20 },
    { cwd: projectRoot, state: "running", stateSince: 30, updatedAt: 40 },
  );
  await writeJob(
    jobsRoot,
    "child-a",
    { parentId: "main-session", cwd: projectRoot, agentName: "designer", taskPreview: "compact rows", tmuxSession: "tmux-a", model: "sonnet", createdAt: 10, updatedAt: 10 },
    { cwd: projectRoot, state: "waiting", stateSince: 30, updatedAt: 40 },
  );
  await writeJob(
    jobsRoot,
    "grandchild",
    { parentId: "child-a", cwd: projectRoot, agentName: "smoke", tmuxSession: "tmux-c", createdAt: 15, updatedAt: 15 },
    { cwd: projectRoot, state: "error", stateSince: 30, updatedAt: 40 },
  );
  await writeJob(jobsRoot, "stale-done", { parentId: "main-session", cwd: projectRoot, agentName: "done", tmuxSession: "tmux-d", createdAt: 30 }, { cwd: projectRoot, state: "running", stateSince: 1, updatedAt: 1 }, "# done\n");
  await writeJob(jobsRoot, "persistent", { parentId: "main-session", cwd: projectRoot, agentName: "persistent", tmuxSession: "tmux-p", autoStopOnComplete: false, status: "running", createdAt: 40 }, undefined, "# earlier\n");

  const index = await readSubagentJobIndex({ projectRoot, jobsRoot, now: 120_000 });

  assert.deepEqual(index.rowsForParents(["main-session"]).map((row) => [row.id, row.depth, row.status, row.freshness, row.statusNote]), [
    ["child-a", 1, "waiting", "stale", "stale 1m"],
    ["grandchild", 2, "error", "stale", "stale 1m"],
    ["child-b", 1, "running", "stale", "stale 1m"],
    ["stale-done", 1, "stopped", "done", "done"],
    ["persistent", 1, "running", "missing", "unknown heartbeat"],
  ]);
});

test("subagent job index keeps only safe explicitly linked project jobs and skips malformed files", async () => {
  const { projectRoot, jobsRoot } = await tempDirs();
  const otherProject = join(projectRoot, "other");
  await mkdir(otherProject, { recursive: true });
  await writeJob(jobsRoot, "included", { parentId: "main-session", cwd: projectRoot, agentName: "ok", tmuxSession: "tmux-ok" });
  await writeJob(jobsRoot, "other", { parentId: "main-session", cwd: otherProject, agentName: "wrong" });
  await writeJob(jobsRoot, "orphan", { cwd: projectRoot, agentName: "missing parent" });
  await mkdir(join(jobsRoot, "broken"), { recursive: true });
  await writeFile(join(jobsRoot, "broken", "metadata.json"), "not json", "utf8");
  await mkdir(join(jobsRoot, "unsafe"), { recursive: true });
  await writeFile(join(jobsRoot, "unsafe", "metadata.json"), JSON.stringify({ job: { id: "../bad", parentId: "main-session", cwd: projectRoot } }), "utf8");

  const index = await readSubagentJobIndex({ projectRoot, jobsRoot, now: 1_000 });

  assert.deepEqual(index.rowsForParents(["main-session"]).map((row) => row.id), ["included"]);
});

test("subagent job index treats fresh heartbeat rows as live and shutdown rows as done", async () => {
  const { projectRoot, jobsRoot } = await tempDirs();
  await writeJob(jobsRoot, "fresh", { parentId: "main-session", cwd: projectRoot, tmuxSession: "tmux-f" }, { cwd: projectRoot, state: "running", stateSince: 900, updatedAt: 950 });
  await writeJob(jobsRoot, "shutdown", { parentId: "main-session", cwd: projectRoot, tmuxSession: "tmux-s" }, { cwd: projectRoot, state: "shutdown", stateSince: 900, updatedAt: 950 });

  const index = await readSubagentJobIndex({ projectRoot, jobsRoot, now: 1_000 });

  assert.deepEqual(index.rowsForParents(["main-session"]).map((row) => [row.id, row.status, row.freshness]), [
    ["fresh", "running", "fresh"],
    ["shutdown", "stopped", "done"],
  ]);
});
