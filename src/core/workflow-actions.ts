import type { FeatureTicket } from "./features.js";
import {
  DEFAULT_WORKFLOW_ACTIONS,
  DEFAULT_WORKFLOW_ACTION_SET,
  DEFAULT_WORKFLOW_DEFINITION,
  defaultWorkflowActionForStage,
  getWorkflowActionDefinition,
  isWorkflowActionId,
  loadWorkflowDefinition,
  type WorkflowActionDefinition,
  type WorkflowActionId,
  type WorkflowDefinition,
} from "./workflow-definition.js";

export {
  DEFAULT_WORKFLOW_DEFINITION,
  defaultWorkflowActionForStage,
  getWorkflowActionDefinition,
  isWorkflowActionId,
  loadWorkflowDefinition,
  type WorkflowActionDefinition,
  type WorkflowActionId,
  type WorkflowDefinition,
};

export const WORKFLOW_ACTIONS = DEFAULT_WORKFLOW_ACTIONS;
export const WORKFLOW_ACTION_SET = DEFAULT_WORKFLOW_ACTION_SET;

export interface BuildWorkflowActionPromptInput {
  action: WorkflowActionId;
  ticket: Pick<FeatureTicket, "id" | "description" | "plan_file" | "depends_on" | "references" | "steps" | "it_works_when">;
  projectRoot: string;
  planPath?: string;
  customMessage?: string;
  definition?: WorkflowDefinition;
}

export function buildWorkflowActionPrompt(input: BuildWorkflowActionPromptInput): string {
  const definition = getWorkflowActionDefinition(input.action, input.definition);
  const ticket = input.ticket;
  const planPath = input.planPath ?? (input.action === "plan-md" ? `agent-work/plans/${ticket.id}.md` : ticket.plan_file ?? `agent-work/plans/${ticket.id}.md`);
  const lines = [
    `Run ONLY the ${definition.skill} workflow step for tracked ticket ${ticket.id}.`,
    "",
    `Ticket: ${ticket.id} — ${ticket.description}`,
    `Project boundary: work exclusively in ${input.projectRoot}.`,
    "Set SKILLS_ROOT=$HOME/.pi/agent/skills.",
    `Use and follow: $SKILLS_ROOT/${definition.skill}/SKILL.md.`,
    ...contextLines(ticket),
    "",
    visualQaGateLine(ticket.id),
    ...actionLines(definition, planPath),
    ...customMessageLines(input.customMessage),
  ];

  return lines.join("\n");
}

function visualQaGateLine(ticketId: string): string {
  return `Visual QA gate: if this is a dashboard/TUI/UI workflow ticket, preserve visual evidence under agent-work/tickets/${ticketId}/ and run npm run visual:check -- ${ticketId} before review/commit handoff. If the command is missing, was not run, or exits non-zero, report BLOCKED instead of approving, reflecting, committing, or marking the ticket done. ANSI/text tmux captures are acceptable when PNG capture is impractical.`;
}

function contextLines(ticket: BuildWorkflowActionPromptInput["ticket"]): string[] {
  const lines: string[] = [];
  if (ticket.depends_on.length > 0) lines.push(`Dependencies: ${ticket.depends_on.join(", ")}.`);
  if (ticket.references && ticket.references.length > 0) lines.push(`References: ${ticket.references.join(", ")}.`);
  if (ticket.steps && ticket.steps.length > 0) lines.push("Acceptance hints:", ...ticket.steps.map((step) => `- ${step}`));
  if (ticket.it_works_when) lines.push(`It works when: ${ticket.it_works_when}`);
  return lines.length ? ["", ...lines] : [];
}

function customMessageLines(message: string | undefined): string[] {
  const trimmed = message?.trim();
  return trimmed ? ["", "Additional caller message:", trimmed] : [];
}

function actionLines(action: WorkflowActionDefinition, planPath: string): string[] {
  switch (action.id) {
    case "prime":
      return ["", phaseGuard(action.id)];
    case "plan-md":
      return ["", `Create/update exactly this tracked plan path: ${planPath}, and set ticket plan_file if needed.`, `Preserve pending status. ${phaseGuard(action.id)}`];
    case "execute":
      return ["", `Use the tracked plan at ${planPath}.`, `Execute owns any pending → in_progress transition. ${phaseGuard(action.id)}`];
    case "review":
    case "reflect":
      return ["", `Use the tracked plan or history context at ${planPath}.`, phaseGuard(action.id)];
    case "commit":
      return ["", `Use the tracked plan or history context at ${planPath}.`, "Proceed only because the caller explicitly confirmed this action.", phaseGuard(action.id)];
    default:
      return genericActionLines(action, planPath);
  }
}

function genericActionLines(action: WorkflowActionDefinition, planPath: string): string[] {
  return [
    "",
    `Use ticket context and, when relevant, the tracked plan/history path at ${planPath}.`,
    `Run only this ${action.id} phase. Do not run unrelated workflow phases or mark the ticket done unless the ${action.skill} skill explicitly instructs you to do so.`,
  ];
}

function phaseGuard(action: WorkflowActionId): string {
  switch (action) {
    case "prime":
      return "Run only this prime phase. Do not plan, execute implementation, review, reflect, commit, archive, or mark in_progress/done.";
    case "plan-md":
      return "Run only this plan-md phase. Do not execute implementation, review, reflect, commit, or mark in_progress/done.";
    case "execute":
      return "Run only this execute phase. Do not review, reflect, commit, archive, or mark done.";
    case "review":
      return "Run only this review phase. Do not execute implementation, reflect, commit, archive, or mark in_progress/done.";
    case "reflect":
      return "Run only this reflect phase. Do not execute implementation, review, commit, archive, or mark in_progress/done.";
    case "commit":
      return "Run only this commit phase. Do not execute implementation, review, or reflect before committing.";
    default:
      return `Run only this ${action} phase. Do not run unrelated workflow phases.`;
  }
}
