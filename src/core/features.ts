import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { deriveWorkflowStage, type WorkflowStageArtifactState, type WorkflowStageState } from "./workflow-stage.js";

export const FEATURE_STATUSES = ["pending", "in_progress", "done", "abandoned", "superseded"] as const;
export type FeatureStatus = (typeof FEATURE_STATUSES)[number];

const FEATURE_STATUS_SET = new Set<string>(FEATURE_STATUSES);
export const DEFAULT_FEATURES_PATH = "agent-work/features.yaml";
export const UNGROUPED_EPIC = "Ungrouped";

export interface FeatureTicket {
  id: string;
  status: FeatureStatus;
  description: string;
  priority: number;
  depends_on: string[];
  created_at?: string | null;
  completed_at?: string | null;
  epic?: string;
  plan_file?: string;
  references?: string[];
  steps?: string[];
  it_works_when?: string;
}

export type WorkflowArtifact =
  | { kind: "features"; path: typeof DEFAULT_FEATURES_PATH; missing?: false }
  | { kind: "plan"; path: string; missing?: boolean }
  | { kind: "history"; path: string; missing?: boolean };

export interface WorkflowDependencyBlocker {
  id: string;
  missing: boolean;
  status?: FeatureStatus;
  description?: string;
}

export interface WorkflowNextWorkSummary {
  activeCount: number;
  readyCount: number;
  blockedCount: number;
  recommendedTicketId?: string;
  suggestedPlanFile?: string;
}

export interface WorkflowTicket {
  ticket: FeatureTicket;
  index: number;
  epic: string;
  terminal: boolean;
  successful: boolean;
  blockedBy: string[];
  blockedByMissing: string[];
  blockerReasons: WorkflowDependencyBlocker[];
  blocked: boolean;
  artifact: WorkflowArtifact;
  stage: WorkflowStageState;
}

export interface WorkflowEpic {
  id: string;
  title: string;
  tickets: WorkflowTicket[];
  visibleTickets: WorkflowTicket[];
  totalCount: number;
  visibleCount: number;
  terminalCount: number;
  activeCount: number;
  pendingCount: number;
  readyCount: number;
  blockedCount: number;
}

export interface WorkflowSnapshot {
  tickets: WorkflowTicket[];
  epics: WorkflowEpic[];
  showCompleted: boolean;
  nextWork: WorkflowNextWorkSummary;
}

export interface ParseFeaturesOptions {
  path?: string;
}

export interface BuildWorkflowSnapshotOptions {
  showCompleted?: boolean;
  stageArtifactsByTicketId?: ReadonlyMap<string, WorkflowStageArtifactState> | Record<string, WorkflowStageArtifactState>;
}

export function parseFeaturesYaml(source: string, options: ParseFeaturesOptions = {}): FeatureTicket[] {
  const sourceLabel = options.path ?? DEFAULT_FEATURES_PATH;
  let value: unknown;

  try {
    value = parse(source) ?? [];
  } catch (error) {
    throw new Error(`${sourceLabel} contains invalid YAML: ${errorMessage(error)}`);
  }

  if (!Array.isArray(value)) {
    throw new Error(`${sourceLabel} must be a root-level sequence`);
  }

  const tickets = value.map((row, index) => parseFeatureRow(row, index, sourceLabel));
  validateUniqueIds(tickets, sourceLabel);
  validateDependencies(tickets, sourceLabel);

  return tickets;
}

export async function readFeaturesFile(path: string): Promise<FeatureTicket[]> {
  return parseFeaturesYaml(await readFile(path, "utf8"), { path });
}

export function isFeatureStatus(value: unknown): value is FeatureStatus {
  return typeof value === "string" && FEATURE_STATUS_SET.has(value);
}

export function isTerminalStatus(status: FeatureStatus): boolean {
  return status === "done" || status === "abandoned" || status === "superseded";
}

export function isSuccessfulStatus(status: FeatureStatus): boolean {
  return status === "done";
}

export function selectWorkflowArtifact(ticket: Pick<FeatureTicket, "status"> & Partial<Pick<FeatureTicket, "plan_file">>): WorkflowArtifact {
  if (!ticket.plan_file) return { kind: "features", path: DEFAULT_FEATURES_PATH };
  if (ticket.status === "done" && isHistoryPath(ticket.plan_file)) return { kind: "history", path: ticket.plan_file };
  return { kind: "plan", path: ticket.plan_file };
}

export function buildWorkflowSnapshot(tickets: FeatureTicket[], options: BuildWorkflowSnapshotOptions = {}): WorkflowSnapshot {
  const showCompleted = options.showCompleted ?? false;
  const workflowTickets = deriveWorkflowTickets(tickets, options.stageArtifactsByTicketId);
  const epicMap = new Map<string, WorkflowTicket[]>();

  for (const ticket of workflowTickets) {
    const group = epicMap.get(ticket.epic);
    if (group) {
      group.push(ticket);
    } else {
      epicMap.set(ticket.epic, [ticket]);
    }
  }

  const epics: WorkflowEpic[] = [];
  for (const [id, unsortedEpicTickets] of epicMap) {
    const epicTickets = sortWorkflowTickets(unsortedEpicTickets);
    const visibleTickets = showCompleted ? epicTickets : epicTickets.filter((ticket) => !ticket.terminal);
    if (!showCompleted && visibleTickets.length === 0) continue;

    epics.push({
      id,
      title: id,
      tickets: epicTickets,
      visibleTickets,
      totalCount: epicTickets.length,
      visibleCount: visibleTickets.length,
      terminalCount: epicTickets.filter((ticket) => ticket.terminal).length,
      activeCount: epicTickets.filter((ticket) => ticket.ticket.status === "in_progress").length,
      pendingCount: epicTickets.filter((ticket) => ticket.ticket.status === "pending").length,
      readyCount: epicTickets.filter((ticket) => ticket.ticket.status === "pending" && !ticket.blocked).length,
      blockedCount: epicTickets.filter((ticket) => ticket.ticket.status === "pending" && ticket.blocked).length,
    });
  }

  return { tickets: sortWorkflowTickets(workflowTickets), epics, showCompleted, nextWork: deriveNextWorkSummary(workflowTickets) };
}

export function deriveWorkflowTickets(
  tickets: FeatureTicket[],
  stageArtifactsByTicketId?: ReadonlyMap<string, WorkflowStageArtifactState> | Record<string, WorkflowStageArtifactState>,
): WorkflowTicket[] {
  const ticketById = new Map(tickets.map((ticket) => [ticket.id, ticket]));

  return tickets.map((ticket, index) => {
    const blockerReasons = deriveBlockerReasons(ticket, ticketById);
    const blockedByMissing = blockerReasons.filter((reason) => reason.missing).map((reason) => reason.id);
    const blockedBy = blockerReasons.filter((reason) => !reason.missing).map((reason) => reason.id);

    return {
      ticket,
      index,
      epic: normalizeEpic(ticket.epic),
      terminal: isTerminalStatus(ticket.status),
      successful: isSuccessfulStatus(ticket.status),
      blockedBy,
      blockedByMissing,
      blockerReasons,
      blocked: blockerReasons.length > 0,
      artifact: selectWorkflowArtifact(ticket),
      stage: deriveWorkflowStage({
        ticket,
        blockedBy,
        blockedByMissing,
        artifactState: getStageArtifactState(stageArtifactsByTicketId, ticket.id),
      }),
    };
  });
}

function deriveBlockerReasons(ticket: FeatureTicket, ticketById: ReadonlyMap<string, FeatureTicket>): WorkflowDependencyBlocker[] {
  return ticket.depends_on.flatMap<WorkflowDependencyBlocker>((id) => {
    const dependency = ticketById.get(id);
    if (!dependency) return [{ id, missing: true }];
    if (isSuccessfulStatus(dependency.status)) return [];
    return [{ id, missing: false, status: dependency.status, description: dependency.description }];
  });
}

function deriveNextWorkSummary(tickets: WorkflowTicket[]): WorkflowNextWorkSummary {
  const active = tickets.filter((ticket) => ticket.ticket.status === "in_progress").sort(compareHelperNextCandidates);
  const ready = tickets.filter((ticket) => ticket.ticket.status === "pending" && !ticket.blocked).sort(compareHelperNextCandidates);
  const blocked = tickets.filter((ticket) => ticket.ticket.status === "pending" && ticket.blocked);
  const recommended = active[0] ?? ready[0];

  return {
    activeCount: active.length,
    readyCount: ready.length,
    blockedCount: blocked.length,
    recommendedTicketId: recommended?.ticket.id,
    suggestedPlanFile: recommended ? `agent-work/plans/${recommended.ticket.id}.md` : undefined,
  };
}

function compareHelperNextCandidates(left: WorkflowTicket, right: WorkflowTicket): number {
  return (
    helperPriority(left.ticket.priority) - helperPriority(right.ticket.priority) ||
    compareStrings(left.ticket.created_at ?? "", right.ticket.created_at ?? "") ||
    compareStrings(left.ticket.id, right.ticket.id)
  );
}

function helperPriority(priority: number): number {
  return Number.isInteger(priority) ? priority : 999;
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function parseFeatureRow(row: unknown, index: number, sourceLabel: string): FeatureTicket {
  if (!isPlainRecord(row)) {
    throw new Error(`${sourceLabel}[${index}] must be an object`);
  }

  const id = requiredString(row.id, sourceLabel, index, "id");
  const status = requiredStatus(row.status, sourceLabel, index);
  const description = requiredString(row.description, sourceLabel, index, "description");
  const priority = requiredFiniteNumber(row.priority, sourceLabel, index, "priority");
  const depends_on = requiredStringArray(row.depends_on, sourceLabel, index, "depends_on");

  const ticket: FeatureTicket = { id, status, description, priority, depends_on };
  assignOptionalNullableString(ticket, "created_at", row.created_at, sourceLabel, index);
  assignOptionalNullableString(ticket, "completed_at", row.completed_at, sourceLabel, index);
  assignOptionalString(ticket, "epic", row.epic, sourceLabel, index, { allowBlank: true });
  assignOptionalString(ticket, "plan_file", row.plan_file, sourceLabel, index, { allowNullAsMissing: true });
  assignOptionalString(ticket, "it_works_when", row.it_works_when, sourceLabel, index);
  assignOptionalStringArray(ticket, "references", row.references, sourceLabel, index);
  assignOptionalStringArray(ticket, "steps", row.steps, sourceLabel, index);

  return ticket;
}

function validateUniqueIds(tickets: FeatureTicket[], sourceLabel: string): void {
  const seen = new Set<string>();
  for (const ticket of tickets) {
    if (seen.has(ticket.id)) {
      throw new Error(`${sourceLabel} contains duplicate feature id "${ticket.id}"`);
    }
    seen.add(ticket.id);
  }
}

function validateDependencies(tickets: FeatureTicket[], sourceLabel: string): void {
  const ids = new Set(tickets.map((ticket) => ticket.id));
  tickets.forEach((ticket, ticketIndex) => {
    ticket.depends_on.forEach((dependencyId, dependencyIndex) => {
      if (!ids.has(dependencyId)) {
        throw new Error(`${sourceLabel}[${ticketIndex}].depends_on[${dependencyIndex}] references unknown feature id "${dependencyId}"`);
      }
    });
  });
}

function requiredString(value: unknown, sourceLabel: string, index: number, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw featureError(sourceLabel, index, field, "must be a non-empty string");
  }
  return value;
}

function requiredStatus(value: unknown, sourceLabel: string, index: number): FeatureStatus {
  if (!isFeatureStatus(value)) {
    throw featureError(sourceLabel, index, "status", `must be one of ${FEATURE_STATUSES.join(", ")}`);
  }
  return value;
}

function requiredFiniteNumber(value: unknown, sourceLabel: string, index: number, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw featureError(sourceLabel, index, field, "must be a finite number");
  }
  return value;
}

function requiredStringArray(value: unknown, sourceLabel: string, index: number, field: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw featureError(sourceLabel, index, field, "must be an array of strings");
  }
  return value;
}

function assignOptionalString(
  ticket: FeatureTicket,
  field: "epic" | "plan_file" | "it_works_when",
  value: unknown,
  sourceLabel: string,
  index: number,
  options: { allowBlank?: boolean; allowNullAsMissing?: boolean } = {},
): void {
  if (value === undefined || (options.allowNullAsMissing && value === null)) return;
  if (typeof value !== "string" || (!options.allowBlank && value.trim() === "")) {
    throw featureError(sourceLabel, index, field, options.allowBlank ? "must be a string" : "must be a non-empty string");
  }
  ticket[field] = value;
}

function assignOptionalNullableString(
  ticket: FeatureTicket,
  field: "created_at" | "completed_at",
  value: unknown,
  sourceLabel: string,
  index: number,
): void {
  if (value === undefined) return;
  if (value !== null && typeof value !== "string") {
    throw featureError(sourceLabel, index, field, "must be a string or null");
  }
  ticket[field] = value;
}

function assignOptionalStringArray(
  ticket: FeatureTicket,
  field: "references" | "steps",
  value: unknown,
  sourceLabel: string,
  index: number,
): void {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw featureError(sourceLabel, index, field, "must be an array of strings");
  }
  ticket[field] = value;
}

function featureError(sourceLabel: string, index: number, field: string, message: string): Error {
  return new Error(`${sourceLabel}[${index}].${field} ${message}`);
}

function normalizeEpic(epic: string | undefined): string {
  if (!epic || epic.trim() === "") return UNGROUPED_EPIC;
  return epic;
}

function getStageArtifactState(
  artifacts: ReadonlyMap<string, WorkflowStageArtifactState> | Record<string, WorkflowStageArtifactState> | undefined,
  ticketId: string,
): WorkflowStageArtifactState | undefined {
  if (!artifacts) return undefined;
  if (isArtifactMap(artifacts)) return artifacts.get(ticketId);
  return artifacts[ticketId];
}

function isArtifactMap(
  artifacts: ReadonlyMap<string, WorkflowStageArtifactState> | Record<string, WorkflowStageArtifactState>,
): artifacts is ReadonlyMap<string, WorkflowStageArtifactState> {
  return typeof (artifacts as ReadonlyMap<string, WorkflowStageArtifactState>).get === "function";
}

function sortWorkflowTickets(tickets: WorkflowTicket[]): WorkflowTicket[] {
  return [...tickets].sort(compareWorkflowTickets);
}

function compareWorkflowTickets(left: WorkflowTicket, right: WorkflowTicket): number {
  return (
    Number(left.terminal) - Number(right.terminal) ||
    statusRank(left.ticket.status) - statusRank(right.ticket.status) ||
    Number(left.blocked) - Number(right.blocked) ||
    left.ticket.priority - right.ticket.priority ||
    left.index - right.index
  );
}

function statusRank(status: FeatureStatus): number {
  if (status === "in_progress") return 0;
  if (status === "pending") return 1;
  if (status === "done") return 2;
  if (status === "superseded") return 3;
  return 4;
}

function isHistoryPath(path: string): boolean {
  const normalized = path.replaceAll("\\", "/");
  return !normalized.startsWith("/") && !normalized.startsWith("../") && !normalized.includes("/../") && normalized.startsWith("agent-work/history/");
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
