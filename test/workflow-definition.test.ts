import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp } from "node:fs/promises";
import { test } from "node:test";
import {
  DEFAULT_WORKFLOW_DEFINITION,
  defaultWorkflowActionForStage,
  getWorkflowActionDefinition,
  isWorkflowActionId,
  loadWorkflowDefinition,
  parseWorkflowDefinitionConfig,
  workflowTimelineShorts,
} from "../src/core/workflow-definition.js";

async function tempProject(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "wf-pi-workflow-definition-"));
  await mkdir(join(dir, "agent-work"), { recursive: true });
  return dir;
}

async function envWithUserWorkflow(actions: unknown[]) {
  const dir = await mkdtemp(join(tmpdir(), "wf-pi-workflow-config-"));
  await mkdir(join(dir, "wf-pi"), { recursive: true });
  await writeFile(join(dir, "wf-pi", "config.json"), JSON.stringify({ version: 1, workflow: { actions } }), "utf8");
  return { PI_CODING_AGENT_DIR: dir };
}

const customActions = [
  { id: "discover", skill: "discover", label: "discover", short: "DS", defaultForStages: ["init", "prime"] },
  { id: "spec", skill: "spec-md", label: "spec", short: "SP", defaultForStages: ["plan"] },
  { id: "build", skill: "build", label: "build", short: "BD", defaultForStages: ["execute", "review"] },
  { id: "ship", skill: "ship", label: "ship", short: "SH", requiresConfirmation: true, confirmationReason: "ship finalizes work", defaultForStages: ["reflect", "commit"] },
];

test("default workflow definition preserves action ids and aligns rules rail shorts", () => {
  assert.deepEqual(DEFAULT_WORKFLOW_DEFINITION.actions.map((action) => action.id), ["prime", "plan-md", "execute", "review", "reflect", "commit"]);
  assert.deepEqual(workflowTimelineShorts(DEFAULT_WORKFLOW_DEFINITION), ["PR", "PL", "EX", "RV", "RF", "CM"]);
  assert.equal(isWorkflowActionId("execute"), true);
  assert.equal(isWorkflowActionId("next-feature"), false);
  assert.equal(isWorkflowActionId("unknown"), false);
  assert.equal(getWorkflowActionDefinition("commit").requiresConfirmation, true);
  assert.equal(getWorkflowActionDefinition("commit").confirmationReason, "commit may archive workflow artifacts and mark the ticket complete");
});

test("default workflow next action mapping stays compatible", () => {
  assert.equal(defaultWorkflowActionForStage("init"), "prime");
  assert.equal(defaultWorkflowActionForStage("prime"), "plan-md");
  assert.equal(defaultWorkflowActionForStage("plan"), "plan-md");
  assert.equal(defaultWorkflowActionForStage("execute"), "review");
  assert.equal(defaultWorkflowActionForStage("review"), "reflect");
  assert.equal(defaultWorkflowActionForStage("reflect"), "commit");
  assert.equal(defaultWorkflowActionForStage("commit"), "commit");
  assert.equal(defaultWorkflowActionForStage("blocked"), undefined);
  assert.equal(defaultWorkflowActionForStage("done"), undefined);
});

test("workflow definition parser accepts minimal custom action config", () => {
  const definition = parseWorkflowDefinitionConfig({ actions: customActions }, "workflow");

  assert.deepEqual(definition.actions.map((action) => action.id), ["discover", "spec", "build", "ship"]);
  assert.equal(getWorkflowActionDefinition("spec", definition).skill, "spec-md");
  assert.equal(getWorkflowActionDefinition("ship", definition).requiresConfirmation, true);
  assert.equal(getWorkflowActionDefinition("ship", definition).confirmationReason, "ship finalizes work");
  assert.equal(defaultWorkflowActionForStage("plan", definition), "spec");
  assert.equal(defaultWorkflowActionForStage("review", definition), "build");
  assert.equal(isWorkflowActionId("execute", definition), false);
});

test("workflow definition parser rejects invalid custom action shapes", () => {
  assert.throws(() => parseWorkflowDefinitionConfig({ actions: [] }, "workflow"), /workflow\.actions must contain at least one action/);
  assert.throws(() => parseWorkflowDefinitionConfig({ actions: [{ id: "Bad", short: "BD" }] }, "workflow"), /workflow\.actions\[0\]\.id/);
  assert.throws(() => parseWorkflowDefinitionConfig({ actions: [{ id: "build", short: "BD" }, { id: "build", short: "B2" }] }, "workflow"), /duplicate action id/);
  assert.throws(() => parseWorkflowDefinitionConfig({ actions: [{ id: "build", short: "B D" }] }, "workflow"), /short/);
  assert.throws(() => parseWorkflowDefinitionConfig({ actions: [{ id: "build", short: "BD", defaultForStages: ["deploy"] }] }, "workflow"), /defaultForStages/);
  assert.throws(() => parseWorkflowDefinitionConfig({ actions: [{ id: "build", short: "BD", promptTemplate: "nope" }] }, "workflow"), /promptTemplate.*not supported/);
});

test("workflow definition loader uses default, user config, then project config", async () => {
  const defaultProject = await tempProject();
  assert.deepEqual(await loadWorkflowDefinition(defaultProject, { PI_CODING_AGENT_DIR: join(defaultProject, ".pi-agent") }), DEFAULT_WORKFLOW_DEFINITION);

  const env = await envWithUserWorkflow(customActions.slice(0, 2));
  const userProject = await tempProject();
  assert.deepEqual((await loadWorkflowDefinition(userProject, env)).actions.map((action) => action.id), ["discover", "spec"]);

  const projectOverride = await tempProject();
  await writeFile(join(projectOverride, "agent-work", "workflow.json"), JSON.stringify({ version: 1, actions: customActions.slice(2) }), "utf8");
  assert.deepEqual((await loadWorkflowDefinition(projectOverride, env)).actions.map((action) => action.id), ["build", "ship"]);
});

test("workflow definition loader reports invalid project config with path context", async () => {
  const projectRoot = await tempProject();
  await writeFile(join(projectRoot, "agent-work", "workflow.json"), JSON.stringify({ version: 1, actions: [{ id: "bad/action", short: "BD" }] }), "utf8");

  await assert.rejects(() => loadWorkflowDefinition(projectRoot, {}), /agent-work\/workflow\.json.*actions\[0\]\.id/);
});
