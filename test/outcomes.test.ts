import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseTicketOutcomeMarkdown, readTicketOutcomeSummary } from "../src/core/outcomes.js";
import type { TicketArtifactInventory } from "../src/core/artifacts.js";

function inventory(overrides: Partial<TicketArtifactInventory> = {}): TicketArtifactInventory {
  return {
    ticketId: "flow-006",
    current: { kind: "history", path: "agent-work/history/20260531_flow-006.md", exists: true, source: "plan_file" },
    links: [
      { kind: "features", path: "agent-work/features.yaml", exists: true, source: "features" },
      { kind: "history", path: "agent-work/history/20260531_flow-006.md", exists: true, source: "plan_file" },
    ],
    missing: [],
    unsupported: [],
    ...overrides,
  };
}

test("parses outcome, completed, and deferred sections from markdown", () => {
  const summary = parseTicketOutcomeMarkdown({
    ticketId: "flow-006",
    artifactPath: "agent-work/history/flow-006.md",
    artifactKind: "history",
    source: `# flow-006

## Outcome
Implemented archive rendering.
- Parsed outcomes.

## Completed
- Added tests
1. Added renderer

## Deferred
- Full keyboard loop
`,
  });

  assert.equal(summary.parsed, true);
  assert.deepEqual(summary.sections.outcome, ["Implemented archive rendering.", "Parsed outcomes."]);
  assert.deepEqual(summary.sections.completed, ["Added tests", "Added renderer"]);
  assert.deepEqual(summary.sections.deferred, ["Full keyboard loop"]);
});

test("parses existing archive heading aliases conservatively", () => {
  const summary = parseTicketOutcomeMarkdown({
    ticketId: "dash-004",
    artifactPath: "agent-work/history/dash-004.md",
    artifactKind: "history",
    source: `## Summary
Implemented selected-ticket details.

## Implemented scope
- Detail pane sections

## Implemented files
- src/tui/workflow-view.ts

## Testing
- Render tests

## Validation
- npm test

## Follow-up candidates
- Keyboard loop

## Scope intentionally deferred
- Live actions
`,
  });

  assert.equal(summary.parsed, true);
  assert.deepEqual(summary.sections.outcome, ["Implemented selected-ticket details."]);
  assert.deepEqual(summary.sections.completed, ["Detail pane sections", "src/tui/workflow-view.ts", "Render tests", "npm test"]);
  assert.deepEqual(summary.sections.deferred, ["Keyboard loop", "Live actions"]);
});

test("ignores unrecognized headings and fenced code blocks", () => {
  const summary = parseTicketOutcomeMarkdown({
    ticketId: "flow-006",
    artifactPath: "agent-work/history/flow-006.md",
    artifactKind: "history",
    source: `## Notes
- Do not capture this.

## Outcome
- Capture this.

\`\`\`
## Completed
- Do not capture fenced text.
\`\`\`

## Random
- Stop capture.
`,
  });

  assert.equal(summary.parsed, true);
  assert.deepEqual(summary.sections.outcome, ["Capture this."]);
  assert.deepEqual(summary.sections.completed, []);
  assert.deepEqual(summary.sections.deferred, []);
});

test("falls back to newest existing history when current history is missing", async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), "wf-outcomes-missing-current-"));

  try {
    await mkdir(join(projectRoot, "agent-work", "history"), { recursive: true });
    await writeFile(join(projectRoot, "agent-work", "history", "20260531_flow-006_existing.md"), "## Outcome\nExisting archive\n");

    const summary = await readTicketOutcomeSummary({
      projectRoot,
      ticketId: "flow-006",
      inventory: inventory({
        current: { kind: "history", path: "agent-work/history/20260601_flow-006_missing.md", exists: false, source: "plan_file" },
        links: [
          { kind: "history", path: "agent-work/history/20260601_flow-006_missing.md", exists: false, source: "plan_file" },
          { kind: "history", path: "agent-work/history/20260531_flow-006_existing.md", exists: true, source: "convention" },
        ],
      }),
    });

    assert.equal(summary.artifactPath, "agent-work/history/20260531_flow-006_existing.md");
    assert.deepEqual(summary.sections.outcome, ["Existing archive"]);
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test("reads the newest history outcome when current artifact is not history", async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), "wf-outcomes-newest-"));

  try {
    await mkdir(join(projectRoot, "agent-work", "history"), { recursive: true });
    await writeFile(join(projectRoot, "agent-work", "history", "20260530_flow-006_old.md"), "## Outcome\nOld archive\n");
    await writeFile(join(projectRoot, "agent-work", "history", "20260531_flow-006_new.md"), "## Outcome\nNew archive\n");

    const summary = await readTicketOutcomeSummary({
      projectRoot,
      ticketId: "flow-006",
      inventory: inventory({
        current: { kind: "features", path: "agent-work/features.yaml", exists: true, source: "features" },
        links: [
          { kind: "history", path: "agent-work/history/20260530_flow-006_old.md", exists: true, source: "convention" },
          { kind: "history", path: "agent-work/history/20260531_flow-006_new.md", exists: true, source: "convention" },
        ],
      }),
    });

    assert.equal(summary.artifactPath, "agent-work/history/20260531_flow-006_new.md");
    assert.deepEqual(summary.sections.outcome, ["New archive"]);
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test("reports missing files, unsafe paths, and missing headings clearly", async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), "wf-outcomes-errors-"));

  try {
    const missing = await readTicketOutcomeSummary({ projectRoot, ticketId: "flow-006", inventory: inventory() });
    assert.equal(missing.parsed, false);
    assert.match(missing.message, /missing/);

    await assert.rejects(
      readTicketOutcomeSummary({
        projectRoot,
        ticketId: "flow-006",
        inventory: inventory({ current: { kind: "history", path: "../outside.md", exists: true, source: "plan_file" }, links: [] }),
      }),
      /outside the project root/,
    );

    await assert.rejects(
      readTicketOutcomeSummary({
        projectRoot,
        ticketId: "flow-006",
        inventory: inventory({ current: { kind: "history", path: join(projectRoot, "absolute.md"), exists: true, source: "plan_file" }, links: [] }),
      }),
      /must be relative/,
    );

    await mkdir(join(projectRoot, "agent-work", "history"), { recursive: true });
    await writeFile(join(projectRoot, "agent-work", "history", "20260531_flow-006.md"), "## Notes\nNothing recognized\n");
    const noHeadings = await readTicketOutcomeSummary({ projectRoot, ticketId: "flow-006", inventory: inventory() });
    assert.equal(noHeadings.parsed, false);
    assert.match(noHeadings.message, /No outcome headings/);
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});
