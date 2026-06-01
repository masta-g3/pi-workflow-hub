import assert from "node:assert/strict";
import { test } from "node:test";
import {
  WORKFLOW_ACTIONS,
  buildWorkflowActionPrompt,
  defaultWorkflowActionForStage,
  getWorkflowActionDefinition,
  isWorkflowActionId,
} from "../src/core/workflow-actions.js";

const ticket = {
  id: "flow-003",
  description: "Dispatch workflow skill actions into the selected ticket session.",
  depends_on: ["flow-001", "sess-002"],
  references: ["agent-work/plans/flow-000.md"],
  steps: ["Send the correct workflow prompt."],
  it_works_when: "Dashboard actions send prompts.",
  plan_file: "agent-work/plans/flow-003.md",
};

test("workflow action definitions expose the six user-driven workflow steps", () => {
  assert.deepEqual(WORKFLOW_ACTIONS, ["prime", "plan-md", "execute", "review", "reflect", "commit"]);
  assert.equal(isWorkflowActionId("execute"), true);
  assert.equal(isWorkflowActionId("unknown"), false);

  assert.deepEqual(
    WORKFLOW_ACTIONS.map((action) => getWorkflowActionDefinition(action)),
    [
      { id: "prime", label: "prime", skill: "prime", short: "PR", requiresConfirmation: false, defaultForStages: ["init"] },
      { id: "plan-md", label: "plan", skill: "plan-md", short: "PL", requiresConfirmation: false, defaultForStages: ["prime", "plan"] },
      { id: "execute", label: "execute", skill: "execute", short: "EX", requiresConfirmation: false, defaultForStages: [] },
      { id: "review", label: "review", skill: "review", short: "RV", requiresConfirmation: false, defaultForStages: ["execute"] },
      { id: "reflect", label: "reflect", skill: "reflect", short: "RF", requiresConfirmation: false, defaultForStages: ["review"] },
      {
        id: "commit",
        label: "commit",
        skill: "commit",
        short: "CM",
        requiresConfirmation: true,
        confirmationReason: "commit may archive workflow artifacts and mark the ticket complete",
        defaultForStages: ["reflect", "commit"],
      },
    ],
  );
});

test("workflow action helpers select the default next stage action", () => {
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

test("plan-md prompt constrains planning to the tracked plan path", () => {
  const prompt = buildWorkflowActionPrompt({ action: "plan-md", ticket, projectRoot: "/repo/project" });

  assert.match(prompt, /^Run ONLY the plan-md workflow step for tracked ticket flow-003\./);
  assert.match(prompt, /Ticket: flow-003 — Dispatch workflow skill actions into the selected ticket session\./);
  assert.match(prompt, /Project boundary: work exclusively in \/repo\/project\./);
  assert.match(prompt, /Set SKILLS_ROOT=\$HOME\/\.pi\/agent\/skills\./);
  assert.match(prompt, /Use and follow: \$SKILLS_ROOT\/plan-md\/SKILL\.md\./);
  assert.match(prompt, /Create\/update exactly this tracked plan path: agent-work\/plans\/flow-003\.md/);
  assert.match(prompt, /Do not execute implementation, review, reflect, commit, or mark in_progress\/done\./);
  assert.match(prompt, /Preserve pending status/);
});

test("execute prompt references the tracked plan and limits execution scope", () => {
  const prompt = buildWorkflowActionPrompt({ action: "execute", ticket, projectRoot: "/repo/project" });

  assert.match(prompt, /Run ONLY the execute workflow step/);
  assert.match(prompt, /Use the tracked plan at agent-work\/plans\/flow-003\.md\./);
  assert.match(prompt, /Execute owns any pending → in_progress transition/);
  assert.match(prompt, /Do not review, reflect, commit, archive, or mark done\./);
});

test("review and reflect prompts explicitly prohibit implementation and later phases", () => {
  const review = buildWorkflowActionPrompt({ action: "review", ticket, projectRoot: "/repo/project" });
  const reflect = buildWorkflowActionPrompt({ action: "reflect", ticket, projectRoot: "/repo/project" });

  assert.match(review, /Run only this review phase\. Do not execute implementation, reflect, commit, archive, or mark in_progress\/done\./);
  assert.match(reflect, /Run only this reflect phase\. Do not execute implementation, review, commit, archive, or mark in_progress\/done\./);
});

test("commit prompt is explicitly confirmation-worthy and keeps context", () => {
  const prompt = buildWorkflowActionPrompt({ action: "commit", ticket, projectRoot: "/repo/project" });

  assert.equal(getWorkflowActionDefinition("commit").requiresConfirmation, true);
  assert.match(prompt, /Run ONLY the commit workflow step/);
  assert.match(prompt, /Use the tracked plan or history context at agent-work\/plans\/flow-003\.md\./);
  assert.match(prompt, /Proceed only because the caller explicitly confirmed this action\./);
  assert.match(prompt, /Run only this commit phase\. Do not execute implementation, review, or reflect before committing\./);
});

test("workflow prompts include optional custom caller messages without replacing standard instructions", () => {
  const prompt = buildWorkflowActionPrompt({ action: "review", ticket, projectRoot: "/repo/project", customMessage: "Please focus on footer copy." });

  assert.match(prompt, /^Run ONLY the review workflow step/);
  assert.match(prompt, /Use and follow: \$SKILLS_ROOT\/review\/SKILL\.md\./);
  assert.match(prompt, /Additional caller message:\nPlease focus on footer copy\./);

  const blank = buildWorkflowActionPrompt({ action: "review", ticket, projectRoot: "/repo/project", customMessage: "   " });
  assert.doesNotMatch(blank, /Additional caller message/);
});

test("custom workflow prompts use configured skills and generic phase guards", () => {
  const definition = {
    version: 1 as const,
    actions: [{ id: "ship", label: "ship", skill: "ship-it", short: "SH", requiresConfirmation: true, defaultForStages: ["commit" as const] }],
  };

  const prompt = buildWorkflowActionPrompt({ action: "ship", ticket, projectRoot: "/repo/project", definition, customMessage: "Use release notes." });

  assert.match(prompt, /^Run ONLY the ship-it workflow step for tracked ticket flow-003\./);
  assert.match(prompt, /Use and follow: \$SKILLS_ROOT\/ship-it\/SKILL\.md\./);
  assert.match(prompt, /Use ticket context and, when relevant, the tracked plan\/history path at agent-work\/plans\/flow-003\.md\./);
  assert.match(prompt, /Run only this ship phase\. Do not run unrelated workflow phases/);
  assert.match(prompt, /Additional caller message:\nUse release notes\./);
});

test("workflow prompts fail closed on missing visual QA for UI tickets", () => {
  for (const action of ["execute", "review", "reflect", "commit"] as const) {
    const prompt = buildWorkflowActionPrompt({ action, ticket, projectRoot: "/repo/project" });

    assert.match(prompt, /Visual QA gate: if this is a dashboard\/TUI\/UI workflow ticket/);
    assert.match(prompt, /npm run visual:check -- flow-003/);
    assert.match(prompt, /report BLOCKED instead of approving, reflecting, committing, or marking the ticket done/);
    assert.match(prompt, /ANSI\/text tmux captures are acceptable when PNG capture is impractical/);
  }
});
