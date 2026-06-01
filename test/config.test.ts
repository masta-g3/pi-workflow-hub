import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { mkdtemp } from "node:fs/promises";
import { test } from "node:test";
import { effectiveMcpCatalogPath, effectiveSkillPoolDirs, loadWorkflowConfig } from "../src/core/config.js";
import { workflowConfigPath } from "../src/core/paths.js";

async function envWithConfig(config: string) {
  const dir = await mkdtemp(join(tmpdir(), "wf-pi-config-"));
  await mkdir(join(dir, "wf-pi"), { recursive: true });
  await writeFile(join(dir, "wf-pi", "config.json"), config, "utf8");
  return { PI_CODING_AGENT_DIR: dir };
}

test("missing workflow config uses empty v1 defaults", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wf-pi-config-"));
  const env = { PI_CODING_AGENT_DIR: dir };

  assert.deepEqual(await loadWorkflowConfig(env), { version: 1 });
  assert.deepEqual(await effectiveSkillPoolDirs(env), [join(dir, "wf-pi", "skills", "pool")]);
  assert.equal(await effectiveMcpCatalogPath(env), join(dir, "wf-pi", "mcp.json"));
});

test("workflow config resolves configured skill pool dirs, MCP catalog path, and workflow actions", async () => {
  const env = await envWithConfig(JSON.stringify({
    version: 1,
    skills: { poolDirs: ["./relative-skills", "~/wf-skills", "  "] },
    mcp: { catalogPath: "~/wf-mcp.json" },
    workflow: { actions: [{ id: "discover", skill: "discover", label: "discover", short: "DS", defaultForStages: ["init"] }] },
  }));

  assert.deepEqual(await effectiveSkillPoolDirs(env), [resolve("relative-skills"), join(homedir(), "wf-skills")]);
  assert.equal(await effectiveMcpCatalogPath(env), join(homedir(), "wf-mcp.json"));
  assert.deepEqual((await loadWorkflowConfig(env)).workflow?.actions, [{ id: "discover", skill: "discover", label: "discover", short: "DS", defaultForStages: ["init"] }]);
});

test("workflow config rejects invalid shapes with path context", async () => {
  const env = await envWithConfig(JSON.stringify({ version: 2 }));
  await assert.rejects(() => loadWorkflowConfig(env), new RegExp(`${workflowConfigPath(env).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*version`));

  const invalid = await envWithConfig(JSON.stringify({ version: 1, skills: { poolDirs: [5] } }));
  await assert.rejects(() => loadWorkflowConfig(invalid), /skills\.poolDirs.*array of strings/);

  const invalidMcp = await envWithConfig(JSON.stringify({ version: 1, mcp: { catalogPath: 5 } }));
  await assert.rejects(() => loadWorkflowConfig(invalidMcp), /mcp\.catalogPath.*string/);

  const unknownMcp = await envWithConfig(JSON.stringify({ version: 1, mcp: { pool: true } }));
  await assert.rejects(() => loadWorkflowConfig(unknownMcp), /mcp\.pool.*not supported/);

  const invalidWorkflow = await envWithConfig(JSON.stringify({ version: 1, workflow: { actions: "build" } }));
  await assert.rejects(() => loadWorkflowConfig(invalidWorkflow), /workflow\.actions.*array/);

  const unknownWorkflow = await envWithConfig(JSON.stringify({ version: 1, workflow: { promptTemplates: true } }));
  await assert.rejects(() => loadWorkflowConfig(unknownWorkflow), /workflow\.promptTemplates.*not supported/);
});
