import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, type TestContext } from "node:test";

const checkScript = fileURLToPath(new URL("../../scripts/check-visual-qa.mjs", import.meta.url));

async function createProject(t: TestContext, ticketId = "dash-009"): Promise<string> {
  const projectRoot = await mkdtemp(join(tmpdir(), "wf-pi-visual-qa-"));
  t.after(() => rm(projectRoot, { recursive: true, force: true }));
  await mkdir(join(projectRoot, "agent-work"), { recursive: true });
  await writeFile(
    join(projectRoot, "agent-work", "features.yaml"),
    `- id: ${ticketId}
  status: pending
  description: Fixture visual ticket
  priority: 1
  depends_on: []
`,
    "utf8",
  );
  return projectRoot;
}

async function writeEvidence(projectRoot: string, ticketId: string, files: Record<string, string>): Promise<void> {
  const dir = join(projectRoot, "agent-work", "tickets", ticketId);
  await mkdir(dir, { recursive: true });
  await Promise.all(Object.entries(files).map(([name, content]) => writeFile(join(dir, name), content, "utf8")));
}

function validNotes(): string {
  return `# visual QA notes

## Reference inspected

Compared the target reference screenshot against current output.

## Baseline before implementation

Captured the before state from tmux.

## After implementation capture

Captured the after state from tmux.

## Visual comparison result

The result was compared with the reference, with remaining differences recorded.
`;
}

function runCheck(projectRoot: string, ticketId: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [checkScript, ticketId], { cwd: projectRoot }, (error, stdout, stderr) => {
      const code = typeof error?.code === "number" ? error.code : error ? 1 : 0;
      resolve({ code, stdout, stderr });
    });
  });
}

test("visual QA check passes when required artifacts and notes exist", async (t) => {
  const ticketId = "dash-009";
  const projectRoot = await createProject(t, ticketId);
  await writeEvidence(projectRoot, ticketId, {
    "reference-target.png": "fixture reference",
    "before-live.ansi": "fixture before",
    "after-live.ansi": "fixture after",
    "visual-notes.md": validNotes(),
  });

  const result = await runCheck(projectRoot, ticketId);

  assert.equal(result.code, 0);
  assert.match(result.stdout, /visual QA check passed: dash-009/);
});

test("visual QA check fails clearly when after evidence is missing", async (t) => {
  const ticketId = "dash-009";
  const projectRoot = await createProject(t, ticketId);
  await writeEvidence(projectRoot, ticketId, {
    "reference-target.png": "fixture reference",
    "before-live.ansi": "fixture before",
    "visual-notes.md": validNotes(),
  });

  const result = await runCheck(projectRoot, ticketId);

  assert.equal(result.code, 1);
  assert.match(result.stderr, /missing after\/result visual artifact/i);
});

test("visual QA check requires distinct artifact files for reference, before, and after groups", async (t) => {
  const ticketId = "dash-009";
  const projectRoot = await createProject(t, ticketId);
  await writeEvidence(projectRoot, ticketId, {
    "reference-before-after.txt": "one file is not enough",
    "visual-notes.md": validNotes(),
  });

  const result = await runCheck(projectRoot, ticketId);

  assert.equal(result.code, 1);
  assert.match(result.stderr, /missing before\/current visual artifact/i);
  assert.match(result.stderr, /missing after\/result visual artifact/i);
});

test("visual QA check does not recurse into nested evidence directories", async (t) => {
  const ticketId = "dash-009";
  const projectRoot = await createProject(t, ticketId);
  await writeEvidence(projectRoot, ticketId, {
    "reference-target.png": "fixture reference",
    "before-live.ansi": "fixture before",
    "visual-notes.md": validNotes(),
  });
  const nestedDir = join(projectRoot, "agent-work", "tickets", ticketId, "nested");
  await mkdir(nestedDir, { recursive: true });
  await writeFile(join(nestedDir, "after-live.ansi"), "nested after", "utf8");

  const result = await runCheck(projectRoot, ticketId);

  assert.equal(result.code, 1);
  assert.match(result.stderr, /missing after\/result visual artifact/i);
});

test("visual QA check fails clearly when notes do not record a comparison", async (t) => {
  const ticketId = "dash-009";
  const projectRoot = await createProject(t, ticketId);
  await writeEvidence(projectRoot, ticketId, {
    "reference-target.png": "fixture reference",
    "before-live.ansi": "fixture before",
    "after-live.ansi": "fixture after",
    "visual-notes.md": "# Visual notes\n\nLooks good.\n",
  });

  const result = await runCheck(projectRoot, ticketId);

  assert.equal(result.code, 1);
  assert.match(result.stderr, /visual-notes\.md must mention/i);
});

test("visual QA check requires visual notes to use distinct substantive lines", async (t) => {
  const ticketId = "dash-009";
  const projectRoot = await createProject(t, ticketId);
  await writeEvidence(projectRoot, ticketId, {
    "reference-target.png": "fixture reference",
    "before-live.ansi": "fixture before",
    "after-live.ansi": "fixture after",
    "visual-notes.md": "# Visual notes\n\nreference before after comparison\n",
  });

  const result = await runCheck(projectRoot, ticketId);

  assert.equal(result.code, 1);
  assert.match(result.stderr, /visual-notes\.md must mention/i);
});

test("visual QA check does not count heading-only visual notes as substantive", async (t) => {
  const ticketId = "dash-009";
  const projectRoot = await createProject(t, ticketId);
  await writeEvidence(projectRoot, ticketId, {
    "reference-target.png": "fixture reference",
    "before-live.ansi": "fixture before",
    "after-live.ansi": "fixture after",
    "visual-notes.md": `# Visual notes

## Reference target inspected

## Before current baseline

## After result capture

## Visual comparison result
`,
  });

  const result = await runCheck(projectRoot, ticketId);

  assert.equal(result.code, 1);
  assert.match(result.stderr, /visual-notes\.md must mention/i);
});

test("visual QA check rejects unsafe ticket ids before inspection", async (t) => {
  const projectRoot = await createProject(t, "dash-009");

  const result = await runCheck(projectRoot, "../dash-009");

  assert.equal(result.code, 1);
  assert.match(result.stderr, /unsafe ticket id/i);
});
