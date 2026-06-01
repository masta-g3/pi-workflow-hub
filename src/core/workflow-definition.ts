import { readJson } from "./atomic-json.js";
import { loadWorkflowConfig } from "./config.js";
import { projectWorkflowConfigPath } from "./paths.js";
import type { WorkflowStage } from "./workflow-stage.js";

const SAFE_WORKFLOW_ACTION_ID = /^[a-z0-9][a-z0-9-]*$/;
const TERMINAL_STAGES = new Set<WorkflowStage>(["blocked", "done"]);
const DEFAULT_STAGE_INDEX: Partial<Record<WorkflowStage, number>> = {
  init: 0,
  prime: 0,
  plan: 1,
  execute: 2,
  review: 3,
  reflect: 4,
  commit: 5,
};
const WORKFLOW_DEFINITION_KEYS = new Set(["version", "actions"]);
const WORKFLOW_ACTION_KEYS = new Set(["id", "skill", "label", "short", "requiresConfirmation", "confirmationReason", "defaultForStages"]);
const WORKFLOW_STAGES = new Set<WorkflowStage>(["init", "prime", "plan", "execute", "review", "reflect", "commit", "done", "blocked"]);

export type WorkflowActionId = string;

export interface WorkflowActionDefinition {
  id: WorkflowActionId;
  label: string;
  skill: string;
  short: string;
  requiresConfirmation: boolean;
  confirmationReason?: string;
  defaultForStages: WorkflowStage[];
}

export interface WorkflowDefinition {
  version: 1;
  actions: WorkflowActionDefinition[];
}

export interface ConfiguredWorkflowAction {
  id: string;
  skill?: string;
  label?: string;
  short: string;
  requiresConfirmation?: boolean;
  confirmationReason?: string;
  defaultForStages?: string[];
}

export interface ConfiguredWorkflowDefinition {
  version?: 1;
  actions: ConfiguredWorkflowAction[];
}

export const DEFAULT_WORKFLOW_DEFINITION: WorkflowDefinition = {
  version: 1,
  actions: [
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
};

export const DEFAULT_WORKFLOW_ACTIONS = DEFAULT_WORKFLOW_DEFINITION.actions.map((action) => action.id);
export const DEFAULT_WORKFLOW_ACTION_SET = new Set<string>(DEFAULT_WORKFLOW_ACTIONS);

export async function loadWorkflowDefinition(
  projectRoot: string,
  env: Record<string, string | undefined> = process.env,
): Promise<WorkflowDefinition> {
  const userConfig = await loadWorkflowConfig(env);
  let definition = userConfig.workflow?.actions ? parseWorkflowDefinitionConfig(userConfig.workflow, "workflow") : DEFAULT_WORKFLOW_DEFINITION;
  const projectPath = projectWorkflowConfigPath(projectRoot);

  try {
    const projectConfig = await readJson<unknown>(projectPath);
    definition = parseWorkflowDefinitionConfig(projectConfig, projectPath);
  } catch (error) {
    if (isErrno(error, "ENOENT")) return definition;
    if (error instanceof SyntaxError) throw new Error(`${projectPath} contains invalid JSON: ${error.message}`);
    throw error;
  }

  return definition;
}

export function parseWorkflowDefinitionConfig(value: unknown, path: string): WorkflowDefinition {
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  assertKnownKeys(value, WORKFLOW_DEFINITION_KEYS, path);
  if (value.version !== undefined && value.version !== 1) throw new Error(`${path}.version must be 1`);
  if (!Array.isArray(value.actions)) throw new Error(`${path}.actions must be an array`);
  if (value.actions.length === 0) throw new Error(`${path}.actions must contain at least one action`);

  const seen = new Set<string>();
  const claimedStages = new Set<WorkflowStage>();
  const actions = value.actions.map((action, index) => normalizeAction(action, `${path}.actions[${index}]`, seen, claimedStages));
  return { version: 1, actions };
}

export function isWorkflowActionId(value: string, definition: WorkflowDefinition = DEFAULT_WORKFLOW_DEFINITION): value is WorkflowActionId {
  return definition.actions.some((action) => action.id === value);
}

export function getWorkflowActionDefinition(action: WorkflowActionId, definition: WorkflowDefinition = DEFAULT_WORKFLOW_DEFINITION): WorkflowActionDefinition {
  const match = definition.actions.find((definitionAction) => definitionAction.id === action);
  if (!match) throw new Error(`Unknown workflow action: ${action}`);
  return match;
}

export function defaultWorkflowActionForStage(stage: WorkflowStage, definition: WorkflowDefinition = DEFAULT_WORKFLOW_DEFINITION): WorkflowActionId | undefined {
  if (TERMINAL_STAGES.has(stage)) return undefined;
  return definition.actions.find((action) => action.defaultForStages.includes(stage))?.id;
}

export function workflowTimelineShorts(definition: WorkflowDefinition = DEFAULT_WORKFLOW_DEFINITION): string[] {
  return definition.actions.map((action) => action.short);
}

export function workflowTimelineIndex(stage: WorkflowStage, definition: WorkflowDefinition = DEFAULT_WORKFLOW_DEFINITION): number {
  const direct = definition.actions.findIndex((action) => action.id === stage || action.label === stage);
  if (direct >= 0) return direct;
  const claimed = definition.actions.findIndex((action) => action.defaultForStages.includes(stage));
  if (claimed >= 0) return claimed;
  return Math.min(definition.actions.length - 1, DEFAULT_STAGE_INDEX[stage] ?? 0);
}

export function assertSafeWorkflowActionId(value: string, path = "workflow action"): string {
  if (!SAFE_WORKFLOW_ACTION_ID.test(value)) throw new Error(`${path} must be a safe workflow action id`);
  return value;
}

function normalizeAction(value: unknown, path: string, seen: Set<string>, claimedStages: Set<WorkflowStage>): WorkflowActionDefinition {
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  assertKnownKeys(value, WORKFLOW_ACTION_KEYS, path);

  const id = requiredActionId(value.id, `${path}.id`);
  if (seen.has(id)) throw new Error(`${path}.id duplicate action id ${id}`);
  seen.add(id);

  const skill = optionalActionId(value.skill, `${path}.skill`) ?? id;
  const label = optionalNonEmptyString(value.label, `${path}.label`) ?? id;
  const short = requiredShort(value.short, `${path}.short`);
  const requiresConfirmation = value.requiresConfirmation === undefined ? false : requiredBoolean(value.requiresConfirmation, `${path}.requiresConfirmation`);
  const confirmationReason = optionalNonEmptyString(value.confirmationReason, `${path}.confirmationReason`);
  const defaultForStages = optionalStages(value.defaultForStages, `${path}.defaultForStages`, claimedStages);

  return {
    id,
    label,
    skill,
    short,
    requiresConfirmation,
    ...(confirmationReason !== undefined ? { confirmationReason } : {}),
    defaultForStages,
  };
}

function optionalStages(value: unknown, path: string, claimedStages: Set<WorkflowStage>): WorkflowStage[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((stage) => typeof stage !== "string")) throw new Error(`${path} must be an array of workflow stages`);
  const stages: WorkflowStage[] = [];
  for (const stage of value) {
    if (!WORKFLOW_STAGES.has(stage as WorkflowStage) || TERMINAL_STAGES.has(stage as WorkflowStage)) throw new Error(`${path} contains unsupported stage ${JSON.stringify(stage)}`);
    const workflowStage = stage as WorkflowStage;
    if (claimedStages.has(workflowStage)) continue;
    claimedStages.add(workflowStage);
    stages.push(workflowStage);
  }
  return stages;
}

function requiredActionId(value: unknown, path: string): string {
  if (typeof value !== "string" || !SAFE_WORKFLOW_ACTION_ID.test(value)) throw new Error(`${path} must match ${SAFE_WORKFLOW_ACTION_ID.source}`);
  return value;
}

function optionalActionId(value: unknown, path: string): string | undefined {
  if (value === undefined) return undefined;
  return requiredActionId(value, path);
}

function optionalNonEmptyString(value: unknown, path: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${path} must be a non-empty string`);
  return value;
}

function requiredShort(value: unknown, path: string): string {
  if (typeof value !== "string" || value.length < 1 || value.length > 4 || /\s/.test(value)) throw new Error(`${path} must be 1-4 non-whitespace characters`);
  return value;
}

function requiredBoolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean`);
  return value;
}

function assertKnownKeys(value: Record<string, unknown>, allowed: ReadonlySet<string>, path: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new Error(`${path}.${key} is not supported`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isErrno(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}
