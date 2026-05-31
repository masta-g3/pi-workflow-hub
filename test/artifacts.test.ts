import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readTicketArtifactInventory, resolveTicketArtifactActions, type TicketArtifactInventory, type TicketArtifactLink } from "../src/core/artifacts.js";

function linkPaths(links: TicketArtifactLink[], kind: TicketArtifactLink["kind"]): string[] {
  return links.filter((link) => link.kind === kind).map((link) => link.path);
}

test("resolves an active plan artifact from plan_file and direct plan convention", async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), "wf-artifacts-active-"));

  try {
    await mkdir(join(projectRoot, "agent-work", "plans"), { recursive: true });
    await mkdir(join(projectRoot, "agent-work", "history"), { recursive: true });
    await writeFile(join(projectRoot, "agent-work", "plans", "flow-002.md"), "# flow-002\n");

    const inventory = await readTicketArtifactInventory(projectRoot, {
      id: "flow-002",
      plan_file: "agent-work/plans/flow-002.md",
    });

    assert.equal(inventory.ticketId, "flow-002");
    assert.deepEqual(inventory.current, {
      kind: "active_plan",
      path: "agent-work/plans/flow-002.md",
      exists: true,
      source: "plan_file",
    });
    assert.deepEqual(inventory.missing, []);
    assert.deepEqual(inventory.unsupported, []);
    assert.deepEqual(linkPaths(inventory.links, "features"), ["agent-work/features.yaml"]);
    assert.deepEqual(linkPaths(inventory.links, "active_plan"), ["agent-work/plans/flow-002.md"]);
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test("resolves archived history artifacts by current plan_file and strict ticket-id tokens", async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), "wf-artifacts-history-"));

  try {
    await mkdir(join(projectRoot, "agent-work", "history"), { recursive: true });
    await writeFile(join(projectRoot, "agent-work", "history", "20260531_flow-001_workflow_stage.md"), "# flow-001\n");
    await writeFile(join(projectRoot, "agent-work", "history", "flow-001.md"), "# flow-001 exact\n");
    await writeFile(join(projectRoot, "agent-work", "history", "flow-0010.md"), "# not flow-001\n");
    await mkdir(join(projectRoot, "agent-work", "history", "flow-001_notes"));

    const inventory = await readTicketArtifactInventory(projectRoot, {
      id: "flow-001",
      plan_file: "agent-work/history/20260531_flow-001_workflow_stage.md",
    });

    assert.deepEqual(inventory.current, {
      kind: "history",
      path: "agent-work/history/20260531_flow-001_workflow_stage.md",
      exists: true,
      source: "plan_file",
    });
    assert.deepEqual(linkPaths(inventory.links, "history"), [
      "agent-work/history/20260531_flow-001_workflow_stage.md",
      "agent-work/history/flow-001.md",
    ]);
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test("reports missing supported plan_file paths without hiding them", async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), "wf-artifacts-missing-"));

  try {
    const inventory = await readTicketArtifactInventory(projectRoot, {
      id: "flow-404",
      plan_file: "agent-work/plans/missing.md",
    });

    assert.deepEqual(inventory.current, {
      kind: "active_plan",
      path: "agent-work/plans/missing.md",
      exists: false,
      source: "plan_file",
    });
    assert.deepEqual(inventory.missing, [
      {
        path: "agent-work/plans/missing.md",
        reason: "missing",
        detail: "expected active_plan artifact is missing",
      },
    ]);
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test("resolves scratch-only ticket artifacts and summary artifacts without operational files", async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), "wf-artifacts-scratch-"));

  try {
    const ticketDir = join(projectRoot, "agent-work", "tickets", "scratch-001");
    await mkdir(join(ticketDir, "logs"), { recursive: true });
    await mkdir(join(ticketDir, "research"));
    await writeFile(join(ticketDir, "notes.md"), "notes\n");
    await writeFile(join(ticketDir, "summary.md"), "summary\n");
    await writeFile(join(ticketDir, "heartbeat.json"), "{}\n");
    await writeFile(join(ticketDir, "session.json"), "{}\n");

    const inventory = await readTicketArtifactInventory(projectRoot, { id: "scratch-001" });

    assert.deepEqual(inventory.current, {
      kind: "features",
      path: "agent-work/features.yaml",
      exists: true,
      source: "features",
    });
    assert.deepEqual(linkPaths(inventory.links, "ticket_scratch"), [
      "agent-work/tickets/scratch-001/notes.md",
      "agent-work/tickets/scratch-001/research",
      "agent-work/tickets/scratch-001/summary.md",
    ]);
    assert.deepEqual(linkPaths(inventory.links, "summary"), ["agent-work/tickets/scratch-001/summary.md"]);
    assert.equal(inventory.links.some((link) => /heartbeat|session|logs/.test(link.path)), false);
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test("resolves open-plan and open-archive action descriptors", () => {
  const inventory: TicketArtifactInventory = {
    ticketId: "flow-006",
    current: { kind: "history", path: "agent-work/history/20260531_flow-006.md", exists: true, source: "plan_file" },
    links: [
      { kind: "active_plan", path: "agent-work/plans/flow-006.md", exists: true, source: "convention" },
      { kind: "active_plan", path: "agent-work/plans/current-flow-006.md", exists: true, source: "plan_file" },
      { kind: "history", path: "agent-work/history/20260530_flow-006.md", exists: true, source: "convention" },
      { kind: "history", path: "agent-work/history/20260531_flow-006.md", exists: true, source: "plan_file" },
    ],
    missing: [],
    unsupported: [],
  };

  assert.deepEqual(resolveTicketArtifactActions(inventory), [
    {
      id: "open-plan",
      label: "open plan",
      enabled: true,
      path: "agent-work/plans/current-flow-006.md",
    },
    {
      id: "open-archive",
      label: "open archive",
      enabled: true,
      path: "agent-work/history/20260531_flow-006.md",
    },
  ]);
});

test("resolves newest archive fallback and disabled artifact action reasons", () => {
  const fallback: TicketArtifactInventory = {
    ticketId: "flow-006",
    current: { kind: "features", path: "agent-work/features.yaml", exists: true, source: "features" },
    links: [
      { kind: "history", path: "agent-work/history/20260530_flow-006.md", exists: true, source: "convention" },
      { kind: "history", path: "agent-work/history/20260531_flow-006.md", exists: true, source: "convention" },
    ],
    missing: [],
    unsupported: [],
  };

  const fallbackActions = resolveTicketArtifactActions(fallback);
  assert.deepEqual(fallbackActions[0], {
    id: "open-plan",
    label: "open plan",
    enabled: false,
    disabledReason: "no active plan linked",
  });
  assert.deepEqual(fallbackActions[1], {
    id: "open-archive",
    label: "open archive",
    enabled: true,
    path: "agent-work/history/20260531_flow-006.md",
  });

  const missing: TicketArtifactInventory = {
    ticketId: "flow-006",
    current: { kind: "active_plan", path: "agent-work/plans/missing.md", exists: false, source: "plan_file" },
    links: [
      { kind: "active_plan", path: "agent-work/plans/missing.md", exists: false, source: "plan_file" },
      { kind: "history", path: "agent-work/history/missing.md", exists: false, source: "plan_file" },
    ],
    missing: [],
    unsupported: [],
  };

  assert.deepEqual(resolveTicketArtifactActions(missing), [
    {
      id: "open-plan",
      label: "open plan",
      enabled: false,
      disabledReason: "active plan file is missing",
    },
    {
      id: "open-archive",
      label: "open archive",
      enabled: false,
      disabledReason: "archive file is missing",
    },
  ]);
});

test("artifact action descriptors reject non-project-relative targets", () => {
  const inventory: TicketArtifactInventory = {
    ticketId: "flow-006",
    current: { kind: "history", path: "/tmp/archive.md", exists: true, source: "plan_file" },
    links: [
      { kind: "active_plan", path: "../plan.md", exists: true, source: "plan_file" },
      { kind: "history", path: "/tmp/archive.md", exists: true, source: "plan_file" },
    ],
    missing: [],
    unsupported: [],
  };

  assert.deepEqual(resolveTicketArtifactActions(inventory), [
    {
      id: "open-plan",
      label: "open plan",
      enabled: false,
      disabledReason: "active plan path is unsupported",
    },
    {
      id: "open-archive",
      label: "open archive",
      enabled: false,
      disabledReason: "archive path is unsupported",
    },
  ]);
});

test("rejects unsafe paths and reports unsupported project-relative plan_file paths", async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), "wf-artifacts-safety-"));

  try {
    await assert.rejects(readTicketArtifactInventory(projectRoot, { id: "../flow-005" }), /safe ticket id/);
    await assert.rejects(
      readTicketArtifactInventory(projectRoot, { id: "flow-005", plan_file: "../outside.md" }),
      /outside the project root/,
    );

    const inventory = await readTicketArtifactInventory(projectRoot, {
      id: "flow-005",
      plan_file: "docs/outside.md",
    });

    assert.deepEqual(inventory.current, {
      kind: "features",
      path: "agent-work/features.yaml",
      exists: true,
      source: "features",
    });
    assert.deepEqual(inventory.unsupported, [
      {
        path: "docs/outside.md",
        reason: "unsupported",
        detail: "plan_file must be under agent-work/plans or agent-work/history",
      },
    ]);
    assert.equal(inventory.links.some((link) => link.path === "docs/outside.md"), false);
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});
