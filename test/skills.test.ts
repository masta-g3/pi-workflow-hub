import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { projectSkillsStatePath } from "../src/core/paths.js";
import { attachSkill, detachSkill, loadProjectSkillsState, setProjectSkills, skillsSummary } from "../src/skills/attach.js";
import { listSkillPool } from "../src/skills/catalog.js";

async function makeSkill(root: string, name: string) {
  const path = join(root, name);
  await mkdir(path, { recursive: true });
  await writeFile(join(path, "SKILL.md"), `---\nname: ${name}\n---\n`, "utf8");
  return path;
}

test("missing project skills state loads as empty v1", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-skills-"));
  const project = join(root, "project");

  assert.deepEqual(await loadProjectSkillsState(project), { version: 1, attached: [] });
  assert.deepEqual(skillsSummary(project, await loadProjectSkillsState(project)), {
    statePath: projectSkillsStatePath(project),
    names: [],
    count: 0,
    loaded: true,
  });
});

test("attach records managed skill and materializes it", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-skills-"));
  const project = join(root, "project");
  const source = await makeSkill(root, "repo-rules");

  const attachment = await attachSkill({ projectRoot: project, sourcePath: source, preferSymlink: false });

  assert.equal(attachment.name, "repo-rules");
  assert.match(await readFile(join(project, ".pi", "skills", "repo-rules", "SKILL.md"), "utf8"), /repo-rules/);
  assert.deepEqual((await loadProjectSkillsState(project)).attached.map((skill) => skill.name), ["repo-rules"]);
});

test("bulk skill selection writes final state and preserves unrelated attachments", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-skills-"));
  const project = join(root, "project");
  const keep = await makeSkill(root, "keep");
  const add = await makeSkill(root, "add");
  const drop = await makeSkill(root, "drop");
  await attachSkill({ projectRoot: project, sourcePath: keep, preferSymlink: false });
  await attachSkill({ projectRoot: project, sourcePath: drop, preferSymlink: false });

  const state = await setProjectSkills(project, [
    { name: "add", sourcePath: add, enabled: true },
    { name: "drop", sourcePath: drop, enabled: false },
  ]);

  assert.deepEqual(state.attached.map((skill) => skill.name), ["add", "keep"]);
  assert.match(await readFile(join(project, ".pi", "skills", "add", "SKILL.md"), "utf8"), /add/);
  await assert.rejects(readFile(join(project, ".pi", "skills", "drop", "SKILL.md"), "utf8"), /ENOENT/);
});

test("bulk skill selection replaces same-name attachments from a new source", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-skills-"));
  const project = join(root, "project");
  const poolA = await makeSkill(join(root, "pool-a"), "docs");
  const poolB = await makeSkill(join(root, "pool-b"), "docs");
  await writeFile(join(poolA, "SKILL.md"), "pool a", "utf8");
  await writeFile(join(poolB, "SKILL.md"), "pool b", "utf8");

  await setProjectSkills(project, [{ name: "docs", sourcePath: poolA, enabled: true }]);
  const state = await setProjectSkills(project, [{ name: "docs", sourcePath: poolB, enabled: true }]);

  assert.deepEqual(state.attached.map((skill) => skill.sourcePath), [poolB]);
  assert.match(await readFile(join(project, ".pi", "skills", "docs", "SKILL.md"), "utf8"), /pool b/);
});

test("bulk skill selection refuses to overwrite unmanaged existing skill paths", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-skills-"));
  const project = join(root, "project");
  const docs = await makeSkill(root, "docs");
  await mkdir(join(project, ".pi", "skills", "docs"), { recursive: true });
  await writeFile(join(project, ".pi", "skills", "docs", "SKILL.md"), "manual", "utf8");

  await assert.rejects(() => setProjectSkills(project, [{ name: "docs", sourcePath: docs, enabled: true }]), /EEXIST/);
  assert.match(await readFile(join(project, ".pi", "skills", "docs", "SKILL.md"), "utf8"), /manual/);
});

test("disable refuses materialized paths outside managed project skills dir", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-skills-"));
  const project = join(root, "project");
  const victim = join(root, "victim");
  const source = await makeSkill(root, "docs");
  await mkdir(victim, { recursive: true });
  await writeFile(join(victim, "SKILL.md"), "do not delete", "utf8");
  await mkdir(join(project, ".pi", "sessions"), { recursive: true });
  await writeFile(
    projectSkillsStatePath(project),
    JSON.stringify({ version: 1, attached: [{ name: "docs", source: "path", sourcePath: source, materializedPath: victim }] }),
    "utf8",
  );

  await assert.rejects(() => setProjectSkills(project, [{ name: "docs", sourcePath: source, enabled: false }]), /Refusing to detach unmanaged skill path/);
  assert.match(await readFile(join(victim, "SKILL.md"), "utf8"), /do not delete/);
});

test("detach removes only managed attachments", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-skills-"));
  const project = join(root, "project");
  const source = await makeSkill(root, "repo-rules");
  await attachSkill({ projectRoot: project, sourcePath: source, preferSymlink: false });

  assert.equal(await detachSkill(project, "repo-rules"), true);
  assert.equal((await loadProjectSkillsState(project)).attached.length, 0);
  assert.equal(await detachSkill(project, "missing"), false);
});

test("listSkillPool discovers configured pool skills and ignores non-skills", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-skill-pool-"));
  const pool = join(root, "pool");
  const stateDir = join(root, "state");
  await makeSkill(pool, "b");
  await makeSkill(pool, "a");
  await mkdir(join(pool, "not-a-skill"), { recursive: true });
  await mkdir(join(stateDir, "wf-pi"), { recursive: true });
  await writeFile(join(stateDir, "wf-pi", "config.json"), JSON.stringify({ version: 1, skills: { poolDirs: [pool, join(root, "missing")] } }), "utf8");

  assert.deepEqual((await listSkillPool({ PI_CODING_AGENT_DIR: stateDir })).map((skill) => skill.name), ["a", "b"]);
});

test("project skills state rejects malformed records", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-skills-"));
  const project = join(root, "project");
  await mkdir(join(project, ".pi", "sessions"), { recursive: true });
  await writeFile(projectSkillsStatePath(project), JSON.stringify({ version: 1, attached: [{ name: "../bad" }] }), "utf8");

  await assert.rejects(() => loadProjectSkillsState(project), /safe skill name/);
});
