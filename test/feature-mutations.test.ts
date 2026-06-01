import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { parseFeaturesYaml } from "../src/core/features.js";
import { createFeatureTicket, mutateFeatureFile, readFeatureFileSnapshot, type FeatureFileMutation } from "../src/core/feature-mutations.js";

async function tempFeaturesFile(source: string): Promise<string> {
  const projectRoot = await mkdtemp(join(tmpdir(), "wf-feature-mutations-"));
  const path = join(projectRoot, "agent-work", "features.yaml");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, source.trimStart(), "utf8");
  return path;
}

const BASIC_FEATURES = `
- id: flow-004
  status: pending
  description: Mutate features
  priority: 1
  depends_on: []
  completed_at: null
- id: flow-005
  status: pending
  description: Next ticket
  priority: 2
  depends_on:
  - flow-004
  owner: dashboard
`;

test("createFeatureTicket appends a pending ticket while preserving existing YAML", async () => {
  const path = await tempFeaturesFile(`
# feature backlog
- id: dash-011
  status: pending
  description: Existing dashboard work
  priority: 2
  depends_on: []
  owner: dashboard
# sibling comment
- id: flow-004
  status: done
  description: Mutate features
  priority: 1
  depends_on: []
  completed_at: '2026-05-31'
`);

  try {
    const result = await createFeatureTicket(path, { epic: "dash", description: "Create tickets from dashboard" }, { now: new Date(2026, 4, 31) });
    const source = await readFile(path, "utf8");
    const tickets = parseFeaturesYaml(source, { path });

    assert.equal(result.path, path);
    assert.match(result.sourceHash, /^[a-f0-9]{64}$/);
    assert.deepEqual(result.ticket, {
      id: "dash-012",
      status: "pending",
      description: "Create tickets from dashboard",
      priority: 3,
      depends_on: [],
      created_at: "2026-05-31",
      epic: "dash",
    });
    assert.equal(tickets.at(-1)?.id, "dash-012");
    assert.match(source, /^# feature backlog/m);
    assert.match(source, /# sibling comment\n- id: flow-004/);
    assert.match(source, /owner: dashboard/);
    assert.match(source, /- id: dash-012\n  status: pending\n  description: Create tickets from dashboard\n  priority: 3\n  depends_on: \[\]\n  created_at: '?2026-05-31'?\n  epic: dash/);
  } finally {
    await rm(join(path, "..", ".."), { recursive: true, force: true });
  }
});

test("createFeatureTicket allocates ids by parsed epic and honors explicit priority", async () => {
  const path = await tempFeaturesFile(`
- id: ui.v2-001
  status: pending
  description: First UI v2 item
  priority: 5
  depends_on: []
- id: uiXv2-009
  status: pending
  description: Regex-like unrelated item
  priority: 1
  depends_on: []
- id: ui.v2-003
  status: pending
  description: Third UI v2 item
  priority: 6
  depends_on: []
`);

  try {
    const result = await createFeatureTicket(path, { epic: "ui.v2", description: "Next UI v2 item", priority: 2 }, { now: new Date(2026, 4, 31) });
    const tickets = parseFeaturesYaml(await readFile(path, "utf8"), { path });

    assert.equal(result.ticket.id, "ui.v2-004");
    assert.equal(result.ticket.priority, 2);
    assert.equal(tickets.at(-1)?.id, "ui.v2-004");
  } finally {
    await rm(join(path, "..", ".."), { recursive: true, force: true });
  }
});

test("createFeatureTicket creates the first backlog file when agent-work is missing", async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), "wf-feature-create-missing-"));
  const path = join(projectRoot, "agent-work", "features.yaml");

  try {
    const result = await createFeatureTicket(path, { epic: "dash", description: "First ticket" }, { now: new Date(2026, 4, 31) });
    const source = await readFile(path, "utf8");
    const tickets = parseFeaturesYaml(source, { path });

    assert.equal(result.ticket.id, "dash-001");
    assert.equal(result.ticket.priority, 1);
    assert.equal(tickets.length, 1);
    assert.equal(tickets[0]?.created_at, "2026-05-31");
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test("createFeatureTicket rejects invalid input and stale source hashes", async () => {
  const path = await tempFeaturesFile(BASIC_FEATURES);

  try {
    for (const epic of ["", "dash work", "dash#work", ".dash"] as const) {
      await assert.rejects(() => createFeatureTicket(path, { epic, description: "Bad epic" }), /epic must be a safe label/, epic);
    }
    await assert.rejects(() => createFeatureTicket(path, { epic: "dash", description: "   " }), /description must not be empty/);
    await assert.rejects(() => createFeatureTicket(path, { epic: "dash", description: "Bad priority", priority: -1 }), /priority must be a non-negative integer/);
    await assert.rejects(() => createFeatureTicket(path, { epic: "dash", description: "Bad priority", priority: 1.5 }), /priority must be a non-negative integer/);
    await assert.rejects(() => createFeatureTicket(path, { epic: "dash", description: "Stale" }, { expectedSourceHash: "0".repeat(64) }), /stale features\.yaml state/);
    await stat(`${path}.lock`).then(
      () => assert.fail("expected lock cleanup"),
      (error: NodeJS.ErrnoException) => assert.equal(error.code, "ENOENT"),
    );
  } finally {
    await rm(join(path, "..", ".."), { recursive: true, force: true });
  }
});

test("readFeatureFileSnapshot returns tickets and a stable source hash", async () => {
  const path = await tempFeaturesFile(BASIC_FEATURES);

  try {
    const first = await readFeatureFileSnapshot(path);
    const second = await readFeatureFileSnapshot(path);

    assert.equal(first.path, path);
    assert.match(first.sourceHash, /^[a-f0-9]{64}$/);
    assert.equal(first.sourceHash, second.sourceHash);
    assert.equal(first.tickets[0]?.id, "flow-004");
    assert.equal(first.tickets[1]?.id, "flow-005");
  } finally {
    await rm(join(path, "..", ".."), { recursive: true, force: true });
  }
});

test("readFeatureFileSnapshot reuses parser errors with path context", async () => {
  const path = await tempFeaturesFile("- id: flow-004\n  status: [pending\n");

  try {
    await assert.rejects(() => readFeatureFileSnapshot(path), new RegExp(`${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*YAML`));
  } finally {
    await rm(join(path, "..", ".."), { recursive: true, force: true });
  }
});

test("mutateFeatureFile adds plan_file to the target ticket only", async () => {
  const path = await tempFeaturesFile(BASIC_FEATURES);

  try {
    const result = await mutateFeatureFile(path, "flow-004", { plan_file: "agent-work/plans/flow-004.md" });
    const source = await readFile(path, "utf8");
    const tickets = parseFeaturesYaml(source, { path });

    assert.equal(result.changed, true);
    assert.deepEqual(result.updatedFields, ["plan_file"]);
    assert.equal(result.ticket.plan_file, "agent-work/plans/flow-004.md");
    assert.equal(tickets[0]?.plan_file, "agent-work/plans/flow-004.md");
    assert.equal(tickets[1]?.plan_file, undefined);
    assert.match(source, /- id: flow-004[\s\S]*plan_file: agent-work\/plans\/flow-004\.md[\s\S]*- id: flow-005/);
  } finally {
    await rm(join(path, "..", ".."), { recursive: true, force: true });
  }
});

test("mutateFeatureFile updates plan_file while preserving sibling fields, order, and comments", async () => {
  const path = await tempFeaturesFile(`
# feature backlog
- id: flow-004
  status: pending
  description: Mutate features
  priority: 1
  depends_on: []
  plan_file: agent-work/plans/old.md
  extra_field: keep me
# sibling comment
- id: flow-005
  status: pending
  description: Next ticket
  priority: 2
  depends_on: []
  owner: dashboard
`);

  try {
    await mutateFeatureFile(path, "flow-004", { plan_file: "agent-work/history/20260531_flow-004.md" });
    const source = await readFile(path, "utf8");

    assert.match(source, /^# feature backlog/m);
    assert.match(source, /# sibling comment\n- id: flow-005/);
    assert.match(source, /plan_file: agent-work\/history\/20260531_flow-004\.md\n  extra_field: keep me/);
    assert.match(source, /owner: dashboard/);
  } finally {
    await rm(join(path, "..", ".."), { recursive: true, force: true });
  }
});

test("mutateFeatureFile rejects unsafe and unsupported plan_file paths", async () => {
  const path = await tempFeaturesFile(BASIC_FEATURES);

  try {
    for (const plan_file of [
      "/tmp/flow-004.md",
      "../flow-004.md",
      "agent-work/../plans/flow-004.md",
      "agent-work/plans/./flow-004.md",
      "agent-work/plans//flow-004.md",
      "agent-work/plans/flow-004.md/",
      "agent-work\\plans\\flow-004.md",
      "docs/flow-004.md",
      "",
    ]) {
      await assert.rejects(
        () => mutateFeatureFile(path, "flow-004", { plan_file }),
        /plan_file|workflow|relative|empty|traversal/,
        plan_file,
      );
    }
  } finally {
    await rm(join(path, "..", ".."), { recursive: true, force: true });
  }
});

test("mutateFeatureFile removes plan_file for null and keeps parser validation valid", async () => {
  const path = await tempFeaturesFile(`
- id: flow-004
  status: pending
  description: Mutate features
  priority: 1
  depends_on: []
  plan_file: agent-work/plans/flow-004.md
`);

  try {
    const result = await mutateFeatureFile(path, "flow-004", { plan_file: null });
    const source = await readFile(path, "utf8");
    const tickets = parseFeaturesYaml(source, { path });

    assert.deepEqual(result.updatedFields, ["plan_file"]);
    assert.equal(source.includes("plan_file"), false);
    assert.equal(tickets[0]?.plan_file, undefined);
  } finally {
    await rm(join(path, "..", ".."), { recursive: true, force: true });
  }
});

test("mutateFeatureFile skips writing for no-op mutations", async () => {
  const path = await tempFeaturesFile(BASIC_FEATURES);

  try {
    const before = await readFile(path, "utf8");
    const beforeStat = await stat(path);
    const result = await mutateFeatureFile(path, "flow-004", { status: "pending" });
    const after = await readFile(path, "utf8");
    const afterStat = await stat(path);

    assert.equal(result.changed, false);
    assert.deepEqual(result.updatedFields, []);
    assert.equal(after, before);
    assert.equal(afterStat.mtimeMs, beforeStat.mtimeMs);
  } finally {
    await rm(join(path, "..", ".."), { recursive: true, force: true });
  }
});

test("mutateFeatureFile transitions pending to in_progress", async () => {
  const path = await tempFeaturesFile(BASIC_FEATURES);

  try {
    const result = await mutateFeatureFile(path, "flow-004", { status: "in_progress" });
    const source = await readFile(path, "utf8");

    assert.deepEqual(result.updatedFields, ["status"]);
    assert.equal(result.ticket.status, "in_progress");
    assert.match(source, /status: in_progress/);
    assert.match(source, /completed_at: null/);
  } finally {
    await rm(join(path, "..", ".."), { recursive: true, force: true });
  }
});

test("mutateFeatureFile stamps completed_at for in_progress to done", async () => {
  const path = await tempFeaturesFile(`
- id: flow-004
  status: in_progress
  description: Mutate features
  priority: 1
  depends_on: []
  completed_at: null
`);

  try {
    const now = new Date(2026, 4, 31, 12, 0, 0);
    const result = await mutateFeatureFile(path, "flow-004", { status: "done" }, { now });
    const tickets = parseFeaturesYaml(await readFile(path, "utf8"), { path });

    assert.deepEqual(result.updatedFields, ["status", "completed_at"]);
    assert.equal(result.ticket.status, "done");
    assert.equal(result.ticket.completed_at, "2026-05-31");
    assert.equal(tickets[0]?.completed_at, "2026-05-31");
  } finally {
    await rm(join(path, "..", ".."), { recursive: true, force: true });
  }
});

test("mutateFeatureFile clears stale completed_at for in_progress to pending", async () => {
  const path = await tempFeaturesFile(`
- id: flow-004
  status: in_progress
  description: Mutate features
  priority: 1
  depends_on: []
  completed_at: '2026-05-30'
`);

  try {
    const result = await mutateFeatureFile(path, "flow-004", { status: "pending" });
    const tickets = parseFeaturesYaml(await readFile(path, "utf8"), { path });

    assert.deepEqual(result.updatedFields, ["status", "completed_at"]);
    assert.equal(result.ticket.completed_at, null);
    assert.equal(tickets[0]?.completed_at, null);
  } finally {
    await rm(join(path, "..", ".."), { recursive: true, force: true });
  }
});

test("mutateFeatureFile rejects terminal and invalid status transitions", async () => {
  const path = await tempFeaturesFile(`
- id: flow-004
  status: done
  description: Mutate features
  priority: 1
  depends_on: []
  completed_at: '2026-05-31'
- id: flow-005
  status: pending
  description: Next ticket
  priority: 2
  depends_on: []
`);

  try {
    await assert.rejects(() => mutateFeatureFile(path, "flow-004", { status: "pending" }), /terminal|transition/);
    await assert.rejects(() => mutateFeatureFile(path, "flow-005", { status: "done" }), /transition/);
    await assert.rejects(
      () => mutateFeatureFile(path, "flow-005", { status: "blocked" } as unknown as FeatureFileMutation),
      /status.*pending, in_progress, done, abandoned, superseded/,
    );
  } finally {
    await rm(join(path, "..", ".."), { recursive: true, force: true });
  }
});

test("mutateFeatureFile detects stale writes and leaves newer content unchanged", async () => {
  const path = await tempFeaturesFile(BASIC_FEATURES);

  try {
    const snapshot = await readFeatureFileSnapshot(path);
    await mutateFeatureFile(path, "flow-004", { plan_file: "agent-work/plans/first.md" }, { expectedSourceHash: snapshot.sourceHash });

    await assert.rejects(
      () => mutateFeatureFile(path, "flow-005", { plan_file: "agent-work/plans/second.md" }, { expectedSourceHash: snapshot.sourceHash }),
      /stale.*features\.yaml/i,
    );

    const source = await readFile(path, "utf8");
    assert.match(source, /agent-work\/plans\/first\.md/);
    assert.doesNotMatch(source, /agent-work\/plans\/second\.md/);
  } finally {
    await rm(join(path, "..", ".."), { recursive: true, force: true });
  }
});

test("mutateFeatureFile serializes same-hash concurrent writes so one rejects as stale", async () => {
  const path = await tempFeaturesFile(BASIC_FEATURES);

  try {
    const snapshot = await readFeatureFileSnapshot(path);
    const results = await Promise.allSettled([
      mutateFeatureFile(path, "flow-004", { plan_file: "agent-work/plans/first.md" }, { expectedSourceHash: snapshot.sourceHash }),
      mutateFeatureFile(path, "flow-005", { plan_file: "agent-work/plans/second.md" }, { expectedSourceHash: snapshot.sourceHash }),
    ]);

    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    const rejection = results.find((result) => result.status === "rejected");
    assert.match(String(rejection?.reason), /stale.*features\.yaml/i);

    const source = await readFile(path, "utf8");
    const writeCount = Number(source.includes("agent-work/plans/first.md")) + Number(source.includes("agent-work/plans/second.md"));
    assert.equal(writeCount, 1);
  } finally {
    await rm(join(path, "..", ".."), { recursive: true, force: true });
  }
});

test("mutateFeatureFile permits matching expected hash and cleans locks after failures", async () => {
  const path = await tempFeaturesFile(BASIC_FEATURES);

  try {
    const snapshot = await readFeatureFileSnapshot(path);
    await mutateFeatureFile(path, "flow-004", { plan_file: "agent-work/plans/flow-004.md" }, { expectedSourceHash: snapshot.sourceHash });
    await assert.rejects(() => mutateFeatureFile(path, "missing-001", { status: "pending" }), /feature not found/);

    await assert.rejects(stat(`${path}.lock`), /ENOENT/);
  } finally {
    await rm(join(path, "..", ".."), { recursive: true, force: true });
  }
});
