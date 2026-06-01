import type { FeatureTicket } from "./features.js";
import type { WorkflowStage } from "./workflow-stage.js";

export const WORKFLOW_ACTIONS = ["prime", "plan-md", "execute", "review", "reflect", "commit"] as const;
export type WorkflowActionId = (typeof WORKFLOW_ACTIONS)[number];

export const WORKFLOW_ACTION_SET = new Set<string>(WORKFLOW_ACTIONS);

export interface WorkflowActionDefinition {
  id: WorkflowActionId;
  label: string;
  skill: WorkflowActionId;
  requiresConfirmation: boolean;
  confirmationReason?: string;
}

export interface BuildWorkflowActionPromptInput {
  action: WorkflowActionId;
  ticket: Pick<FeatureTicket, "id" | "description" | "plan_file" | "depends_on" | "references" | "steps" | "it_works_when">;
  projectRoot: string;
  planPath?: string;
  customMessage?: string;
}

const DEFINITIONS: Record<WorkflowActionId, WorkflowActionDefinition> = {
  prime: { id: "prime", label: "prime", skill: "prime", requiresConfirmation: false },
  "plan-md": { id: "plan-md", label: "plan", skill: "plan-md", requiresConfirmation: false },
  execute: { id: "execute", label: "execute", skill: "execute", requiresConfirmation: false },
  review: { id: "review", label: "review", skill: "review", requiresConfirmation: false },
  reflect: { id: "reflect", label: "reflect", skill: "reflect", requiresConfirmation: false },
  commit: {
    id: "commit",
    label: "commit",
    skill: "commit",
    requiresConfirmation: true,
    confirmationReason: "commit may archive workflow artifacts and mark the ticket complete",
  },
};

export function isWorkflowActionId(value: string): value is WorkflowActionId {
  return WORKFLOW_ACTION_SET.has(value);
}

export function getWorkflowActionDefinition(action: WorkflowActionId): WorkflowActionDefinition {
  return DEFINITIONS[action];
}

export function defaultWorkflowActionForStage(stage: WorkflowStage): WorkflowActionId | undefined {
  switch (stage) {
    case "init":
      return "prime";
    case "prime":
    case "plan":
      return "plan-md";
    case "execute":
      return "review";
    case "review":
      return "reflect";
    case "reflect":
    case "commit":
      return "commit";
    case "blocked":
    case "done":
      return undefined;
  }
}

export function buildWorkflowActionPrompt(input: BuildWorkflowActionPromptInput): string {
  const definition = getWorkflowActionDefinition(input.action);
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
    ...actionLines(input.action, planPath),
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

function actionLines(action: WorkflowActionId, planPath: string): string[] {
  switch (action) {
    case "prime":
      return ["", phaseGuard(action)];
    case "plan-md":
      return ["", `Create/update exactly this tracked plan path: ${planPath}, and set ticket plan_file if needed.`, `Preserve pending status. ${phaseGuard(action)}`];
    case "execute":
      return ["", `Use the tracked plan at ${planPath}.`, `Execute owns any pending → in_progress transition. ${phaseGuard(action)}`];
    case "review":
    case "reflect":
      return ["", `Use the tracked plan or history context at ${planPath}.`, phaseGuard(action)];
    case "commit":
      return ["", `Use the tracked plan or history context at ${planPath}.`, "Proceed only because the caller explicitly confirmed this action.", phaseGuard(action)];
  }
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
  }
}
