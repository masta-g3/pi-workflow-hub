import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute } from "node:path";
import { isMap, isSeq, parseDocument, type YAMLMap } from "yaml";
import {
  DEFAULT_FEATURES_PATH,
  FEATURE_STATUSES,
  isFeatureStatus,
  isTerminalStatus,
  parseFeaturesYaml,
  type FeatureStatus,
  type FeatureTicket,
} from "./features.js";

export interface FeatureFileSnapshot {
  path: string;
  sourceHash: string;
  tickets: FeatureTicket[];
}

export interface MutateFeatureFileOptions {
  expectedSourceHash?: string;
  now?: Date;
}

export interface FeatureFileMutation {
  status?: FeatureStatus;
  plan_file?: string | null;
}

export interface FeatureFileMutationResult {
  path: string;
  sourceHash: string;
  changed: boolean;
  updatedFields: Array<"status" | "plan_file" | "completed_at">;
  ticket: FeatureTicket;
}

type MutableFeatureField = FeatureFileMutationResult["updatedFields"][number];

const MUTATION_FIELDS = new Set(["status", "plan_file"]);
const FEATURE_LOCK_TIMEOUT_MS = 5000;
const FEATURE_LOCK_RETRY_MS = 10;

export async function readFeatureFileSnapshot(path: string = DEFAULT_FEATURES_PATH): Promise<FeatureFileSnapshot> {
  const source = await readFile(path, "utf8");
  return {
    path,
    sourceHash: sourceHash(source),
    tickets: parseFeaturesYaml(source, { path }),
  };
}

export async function mutateFeatureFile(
  path: string,
  featureId: string,
  mutation: FeatureFileMutation,
  options: MutateFeatureFileOptions = {},
): Promise<FeatureFileMutationResult> {
  validateMutation(mutation);

  return withFeatureFileLock(path, async () => {
    const source = await readFile(path, "utf8");
    const currentHash = sourceHash(source);

    if (options.expectedSourceHash && options.expectedSourceHash !== currentHash) {
      throw new Error(`${path} has stale features.yaml state; refresh before writing`);
    }

    const tickets = parseFeaturesYaml(source, { path });
    const currentTicket = tickets.find((ticket) => ticket.id === featureId);
    if (!currentTicket) {
      throw new Error(`feature not found in features.yaml: ${featureId}`);
    }

    const doc = parseDocument(source, { keepSourceTokens: true });
    if (doc.errors.length > 0) {
      throw new Error(`${path} contains invalid YAML: ${doc.errors.map((error) => error.message).join("; ")}`);
    }

    const row = findFeatureRow(doc.contents, featureId, path);
    const updatedFields: MutableFeatureField[] = [];

    applyStatusMutation(row, currentTicket, mutation, options.now, updatedFields);
    applyPlanFileMutation(row, currentTicket, mutation, updatedFields);

    if (updatedFields.length === 0) {
      return { path, sourceHash: currentHash, changed: false, updatedFields, ticket: currentTicket };
    }

    const nextSource = normalizeYaml(doc.toString());
    const nextTickets = parseFeaturesYaml(nextSource, { path });
    const nextTicket = nextTickets.find((ticket) => ticket.id === featureId);
    if (!nextTicket) {
      throw new Error(`feature not found after mutation: ${featureId}`);
    }

    await writeTextAtomic(path, nextSource);
    return {
      path,
      sourceHash: sourceHash(nextSource),
      changed: true,
      updatedFields,
      ticket: nextTicket,
    };
  });
}

function validateMutation(mutation: FeatureFileMutation): void {
  const mutationRecord = mutation as Record<string, unknown>;
  const extraFields = Object.keys(mutationRecord).filter((field) => !MUTATION_FIELDS.has(field));
  if (extraFields.length > 0) {
    throw new Error(`unsupported feature mutation field(s): ${extraFields.join(", ")}`);
  }
  if (!Object.keys(mutationRecord).some((field) => mutationRecord[field] !== undefined)) {
    throw new Error("feature mutation must include status or plan_file");
  }

  if ("status" in mutationRecord && mutationRecord.status !== undefined && !isFeatureStatus(mutationRecord.status)) {
    throw new Error(`status must be one of ${FEATURE_STATUSES.join(", ")}`);
  }
  if ("plan_file" in mutationRecord && mutationRecord.plan_file !== undefined) {
    const planFile = mutationRecord.plan_file;
    if (planFile !== null && typeof planFile !== "string") {
      throw new Error("plan_file must be a string or null");
    }
    if (typeof planFile === "string") validatePlanFilePath(planFile);
  }
}

function applyStatusMutation(
  row: YAMLMap<unknown, unknown>,
  ticket: FeatureTicket,
  mutation: FeatureFileMutation,
  now: Date | undefined,
  updatedFields: MutableFeatureField[],
): void {
  if (mutation.status === undefined || mutation.status === ticket.status) return;

  assertAllowedTransition(ticket.status, mutation.status);
  row.set("status", mutation.status);
  updatedFields.push("status");

  if (isTerminalStatus(mutation.status)) {
    const completedAt = isoDate(now ?? new Date());
    if (ticket.completed_at !== completedAt) {
      row.set("completed_at", completedAt);
      updatedFields.push("completed_at");
    }
    return;
  }

  if (mutation.status === "pending" && ticket.completed_at !== undefined && ticket.completed_at !== null) {
    row.set("completed_at", null);
    updatedFields.push("completed_at");
  }
}

function applyPlanFileMutation(
  row: YAMLMap<unknown, unknown>,
  ticket: FeatureTicket,
  mutation: FeatureFileMutation,
  updatedFields: MutableFeatureField[],
): void {
  if (!("plan_file" in mutation) || mutation.plan_file === undefined) return;

  if (mutation.plan_file === null) {
    if (ticket.plan_file !== undefined) {
      row.delete("plan_file");
      updatedFields.push("plan_file");
    }
    return;
  }

  if (ticket.plan_file !== mutation.plan_file) {
    row.set("plan_file", mutation.plan_file);
    updatedFields.push("plan_file");
  }
}

function assertAllowedTransition(current: FeatureStatus, next: FeatureStatus): void {
  if (isTerminalStatus(current)) {
    throw new Error(`cannot transition terminal feature status from ${current} to ${next}`);
  }

  const allowed = current === "pending" ? ["in_progress", "abandoned", "superseded"] : ["pending", "done", "abandoned", "superseded"];
  if (!allowed.includes(next)) {
    throw new Error(`invalid feature status transition from ${current} to ${next}`);
  }
}

function validatePlanFilePath(planFile: string): void {
  if (planFile.trim() === "") {
    throw new Error("plan_file must not be empty");
  }
  if (isAbsolute(planFile) || planFile.startsWith("/")) {
    throw new Error("plan_file must be relative to the project root");
  }

  if (planFile.includes("\\")) {
    throw new Error("plan_file must use forward slashes");
  }

  const parts = planFile.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) {
    throw new Error("plan_file must not contain empty, current-directory, or traversal segments");
  }
  if (parts.length < 3 || parts[0] !== "agent-work" || !["plans", "history"].includes(parts[1] ?? "")) {
    throw new Error("plan_file must be under agent-work/plans or agent-work/history");
  }
}

function findFeatureRow(contents: unknown, featureId: string, path: string): YAMLMap<unknown, unknown> {
  if (!isSeq(contents)) {
    throw new Error(`${path} must be a root-level sequence`);
  }

  for (const item of contents.items) {
    if (isMap(item) && item.get("id") === featureId) {
      return item;
    }
  }

  throw new Error(`feature not found in features.yaml: ${featureId}`);
}

async function withFeatureFileLock<T>(path: string, operation: () => Promise<T>): Promise<T> {
  const lockPath = `${path}.lock`;
  const deadline = Date.now() + FEATURE_LOCK_TIMEOUT_MS;

  while (true) {
    try {
      await mkdir(lockPath);
      break;
    } catch (error) {
      if (!isErrorCode(error, "EEXIST")) throw error;
      if (Date.now() >= deadline) {
        throw new Error(`Timed out waiting for features.yaml lock: ${lockPath}`);
      }
      await sleep(FEATURE_LOCK_RETRY_MS);
    }
  }

  try {
    return await operation();
  } finally {
    await rm(lockPath, { recursive: true, force: true });
  }
}

async function writeTextAtomic(path: string, source: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.${Date.now()}.${randomUUID()}.tmp`;
  await writeFile(tmp, source, "utf8");
  await rename(tmp, path);
}

function normalizeYaml(source: string): string {
  return `${source.replace(/\n*$/, "")}\n`;
}

function sourceHash(source: string): string {
  return createHash("sha256").update(source).digest("hex");
}

function isoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isErrorCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}
