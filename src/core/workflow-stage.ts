import { readdir, stat } from "node:fs/promises";
import { basename, extname, isAbsolute, relative, resolve } from "node:path";
import type { FeatureTicket } from "./features.js";

export const WORKFLOW_STAGES = ["init", "prime", "plan", "execute", "review", "reflect", "commit", "done", "blocked"] as const;
export type WorkflowStage = (typeof WORKFLOW_STAGES)[number];
export type WorkflowStageHintStage = Exclude<WorkflowStage, "blocked" | "done">;

export interface WorkflowStageEvidence {
  source: "feature" | "dependency" | "plan_file" | "history" | "ticket_artifact";
  path?: string;
  detail: string;
}

export interface WorkflowStageArtifactState {
  planFile?: {
    path: string;
    exists: boolean;
    kind: "plan" | "history";
  };
  ticketHints?: WorkflowStageHint[];
}

export interface WorkflowStageHint {
  stage: WorkflowStageHintStage;
  path: string;
}

export interface WorkflowStageState {
  stage: WorkflowStage;
  evidence: WorkflowStageEvidence[];
  blockedBy: string[];
  blockedByMissing: string[];
}

export interface DeriveWorkflowStageInput {
  ticket: Pick<FeatureTicket, "id" | "status" | "completed_at" | "plan_file">;
  blockedBy: string[];
  blockedByMissing: string[];
  artifactState?: WorkflowStageArtifactState;
}

const HINT_STAGE_RANK: Record<WorkflowStageHintStage, number> = {
  init: 0,
  prime: 1,
  plan: 2,
  execute: 3,
  review: 4,
  reflect: 5,
  commit: 6,
};

const HINT_NAME_TO_STAGE: Readonly<Record<string, WorkflowStageHintStage>> = {
  init: "init",
  prime: "prime",
  plan: "plan",
  "plan-md": "plan",
  execute: "execute",
  review: "review",
  reflect: "reflect",
  commit: "commit",
};

const HINT_FILE_EXTENSIONS = new Set([".md", ".json", ".log"]);

export function deriveWorkflowStage(input: DeriveWorkflowStageInput): WorkflowStageState {
  const evidence = collectNonBlockingEvidence(input.ticket, input.artifactState);

  if (isTerminalStatus(input.ticket.status)) {
    return {
      stage: "done",
      evidence: [{ source: "feature", detail: `status is ${input.ticket.status}` }, ...evidence],
      blockedBy: input.blockedBy,
      blockedByMissing: input.blockedByMissing,
    };
  }

  if (input.blockedBy.length > 0 || input.blockedByMissing.length > 0) {
    return {
      stage: "blocked",
      evidence: [blockedEvidence(input.blockedBy, input.blockedByMissing), ...evidence],
      blockedBy: input.blockedBy,
      blockedByMissing: input.blockedByMissing,
    };
  }

  const hint = highestHint(input.artifactState?.ticketHints ?? []);
  if (hint) {
    return {
      stage: hint.stage,
      evidence: [{ source: "ticket_artifact", path: hint.path, detail: `ticket artifact indicates ${hint.stage}` }, ...evidence],
      blockedBy: input.blockedBy,
      blockedByMissing: input.blockedByMissing,
    };
  }

  const planFile = input.artifactState?.planFile;
  if (planFile?.kind === "history" || (input.ticket.plan_file && isHistoryPath(input.ticket.plan_file))) {
    return {
      stage: "commit",
      evidence: [{ source: "history", path: planFile?.path ?? input.ticket.plan_file, detail: "plan_file points to archived history" }, ...evidence],
      blockedBy: input.blockedBy,
      blockedByMissing: input.blockedByMissing,
    };
  }

  if (planFile?.exists) {
    return {
      stage: "execute",
      evidence: [{ source: "plan_file", path: planFile.path, detail: "active plan file exists" }, ...evidence],
      blockedBy: input.blockedBy,
      blockedByMissing: input.blockedByMissing,
    };
  }

  if (input.ticket.plan_file) {
    return {
      stage: "plan",
      evidence: [
        {
          source: "plan_file",
          path: planFile?.path ?? input.ticket.plan_file,
          detail: planFile?.exists === false ? "plan_file is set but the file is missing" : "plan_file is set but file existence is unknown",
        },
        ...evidence.filter((item) => item.source !== "plan_file" || item.path !== planFile?.path),
      ],
      blockedBy: input.blockedBy,
      blockedByMissing: input.blockedByMissing,
    };
  }

  return {
    stage: "init",
    evidence: [{ source: "feature", detail: "no durable workflow artifacts found" }, ...evidence],
    blockedBy: input.blockedBy,
    blockedByMissing: input.blockedByMissing,
  };
}

export async function readWorkflowStageArtifactState(
  projectRoot: string,
  ticket: Pick<FeatureTicket, "id" | "plan_file">,
): Promise<WorkflowStageArtifactState> {
  const state: WorkflowStageArtifactState = { ticketHints: await readTicketHints(projectRoot, ticket.id) };

  if (ticket.plan_file) {
    state.planFile = {
      path: ticket.plan_file,
      exists: await pathExists(projectRoot, ticket.plan_file),
      kind: isHistoryPath(ticket.plan_file) ? "history" : "plan",
    };
  }

  return state;
}

function collectNonBlockingEvidence(
  ticket: Pick<FeatureTicket, "status" | "completed_at">,
  artifactState: WorkflowStageArtifactState | undefined,
): WorkflowStageEvidence[] {
  const evidence: WorkflowStageEvidence[] = [];

  if (ticket.completed_at && !isTerminalStatus(ticket.status)) {
    evidence.push({ source: "feature", detail: "completed_at is set on a non-terminal ticket" });
  }

  if (artifactState?.planFile?.exists === false) {
    evidence.push({ source: "plan_file", path: artifactState.planFile.path, detail: "plan_file is set but the file is missing" });
  }

  return evidence;
}

function blockedEvidence(blockedBy: string[], blockedByMissing: string[]): WorkflowStageEvidence {
  const details = [];
  if (blockedBy.length > 0) details.push(`incomplete dependencies: ${blockedBy.join(", ")}`);
  if (blockedByMissing.length > 0) details.push(`missing dependencies: ${blockedByMissing.join(", ")}`);
  return { source: "dependency", detail: `blocked by ${details.join("; ")}` };
}

function highestHint(hints: WorkflowStageHint[]): WorkflowStageHint | undefined {
  return [...hints].sort((left, right) => HINT_STAGE_RANK[right.stage] - HINT_STAGE_RANK[left.stage] || left.path.localeCompare(right.path))[0];
}

async function readTicketHints(projectRoot: string, ticketId: string): Promise<WorkflowStageHint[]> {
  const ticketDir = ticketArtifactDir(ticketId);
  let entries;

  try {
    entries = await readdir(resolveProjectPath(projectRoot, ticketDir), { withFileTypes: true });
  } catch (error) {
    if (isNotFoundError(error)) return [];
    throw new Error(`Unable to inspect ${ticketDir}: ${errorMessage(error)}`);
  }

  return entries
    .flatMap((entry) => {
      const stage = stageFromHintName(entry.name, entry.isDirectory());
      return stage ? [{ stage, path: `${ticketDir}/${entry.name}` }] : [];
    })
    .sort((left, right) => HINT_STAGE_RANK[left.stage] - HINT_STAGE_RANK[right.stage] || left.path.localeCompare(right.path));
}

async function pathExists(projectRoot: string, path: string): Promise<boolean> {
  try {
    await stat(resolveProjectPath(projectRoot, path));
    return true;
  } catch (error) {
    if (isNotFoundError(error)) return false;
    throw new Error(`Unable to inspect ${path}: ${errorMessage(error)}`);
  }
}

function stageFromHintName(name: string, directory: boolean): WorkflowStageHintStage | undefined {
  if (directory) return HINT_NAME_TO_STAGE[name];

  const extension = extname(name);
  if (!HINT_FILE_EXTENSIONS.has(extension)) return undefined;

  return HINT_NAME_TO_STAGE[basename(name, extension)];
}

function isTerminalStatus(status: FeatureTicket["status"]): boolean {
  return status === "done" || status === "abandoned" || status === "superseded";
}

function ticketArtifactDir(ticketId: string): string {
  if (ticketId === "." || ticketId === ".." || ticketId.includes("/") || ticketId.includes("\\")) {
    throw new Error(`Ticket id "${ticketId}" cannot be used as an agent-work/tickets path segment`);
  }
  return `agent-work/tickets/${ticketId}`;
}

function resolveProjectPath(projectRoot: string, path: string): string {
  if (isAbsolute(path)) {
    throw new Error(`${path} must be relative to the project root`);
  }

  const root = resolve(projectRoot);
  const target = resolve(root, path);
  const projectRelative = relative(root, target);

  if (projectRelative.startsWith("..") || isAbsolute(projectRelative)) {
    throw new Error(`${path} resolves outside the project root`);
  }

  return target;
}

function isHistoryPath(path: string): boolean {
  const normalized = path.replaceAll("\\", "/");
  return !isAbsolute(normalized) && !normalized.startsWith("../") && !normalized.includes("/../") && normalized.startsWith("agent-work/history/");
}

function isNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
