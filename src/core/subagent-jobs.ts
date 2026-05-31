import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { WorkflowSessionStatus } from "./registry.js";

export const WORKFLOW_HEARTBEAT_STALE_MS = 60_000;

export type DashboardSessionFreshness = "fresh" | "stale" | "missing" | "done";

export interface SubagentSessionRow {
  id: string;
  kind: "subagent";
  parentId: string;
  depth: number;
  agentName?: string;
  taskPreview?: string;
  status: WorkflowSessionStatus;
  tmuxSession: string;
  modelLabel?: string;
  updatedAt?: number;
  freshness: DashboardSessionFreshness;
  statusNote: string;
}

export interface ReadSubagentJobIndexOptions {
  projectRoot: string;
  jobsRoot?: string;
  now?: number;
  env?: Record<string, string | undefined>;
}

export interface SubagentJobFingerprintOptions {
  jobsRoot?: string;
  env?: Record<string, string | undefined>;
}

export interface SubagentJobFingerprintEntry {
  path: string;
  directory: boolean;
  missing?: boolean;
  size?: number;
  mtimeMs?: number;
}

interface JobMetadata {
  id: string;
  parentId: string;
  cwd: string;
  agentName?: string;
  taskPreview?: string;
  tmuxSession?: string;
  status?: string;
  model?: string;
  autoStopOnComplete?: boolean;
  createdAt?: number;
  updatedAt?: number;
}

interface JobHeartbeat {
  jobId: string;
  cwd: string;
  state: "starting" | "running" | "waiting" | "error" | "shutdown";
  stateSince: number;
  updatedAt: number;
  message?: string;
}

interface IndexedJob {
  metadata: JobMetadata;
  heartbeat?: JobHeartbeat;
  resultExists: boolean;
}

export interface SubagentJobIndex {
  rowsForParents(parentIds: Iterable<string>, options?: { depth?: number }): SubagentSessionRow[];
}

const SAFE_FLAT_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const WORKFLOW_STATUSES = new Set<WorkflowSessionStatus>(["starting", "running", "waiting", "idle", "error", "stopped"]);
const HEARTBEAT_STATES = new Set(["starting", "running", "waiting", "error", "shutdown"]);

export function defaultSubagentJobsRoot(env: Record<string, string | undefined> = process.env): string {
  if (env.PI_TMUX_SUBAGENTS_DIR) return join(resolve(env.PI_TMUX_SUBAGENTS_DIR), "jobs");
  const base = env.PI_CODING_AGENT_DIR ? resolve(env.PI_CODING_AGENT_DIR) : join(homedir(), ".pi", "agent");
  return join(base, "pi-tmux-subagents", "jobs");
}

export async function readSubagentJobIndex(options: ReadSubagentJobIndexOptions): Promise<SubagentJobIndex> {
  const projectRoot = resolve(options.projectRoot);
  const jobsRoot = options.jobsRoot ? resolve(options.jobsRoot) : defaultSubagentJobsRoot(options.env);
  const now = options.now ?? Date.now();
  const jobs = await readProjectJobs(jobsRoot, projectRoot);
  return buildIndex(jobs, now);
}

export async function readSubagentJobsFingerprint(projectRoot: string, options: SubagentJobFingerprintOptions = {}): Promise<SubagentJobFingerprintEntry[]> {
  const resolvedProjectRoot = resolve(projectRoot);
  const jobsRoot = options.jobsRoot ? resolve(options.jobsRoot) : defaultSubagentJobsRoot(options.env);
  let entries;
  try {
    entries = await readdir(jobsRoot, { withFileTypes: true });
  } catch {
    return [];
  }

  const fingerprintEntries: SubagentJobFingerprintEntry[] = [];
  for (const entry of entries.filter((item) => item.isDirectory())) {
    const jobDir = join(jobsRoot, entry.name);
    const metadata = await readMetadata(jobDir, resolvedProjectRoot);
    if (!metadata) continue;
    for (const fileName of ["metadata.json", "heartbeat.json", "result.md"]) {
      const path = join(jobDir, fileName);
      const item = await statAbsolute(path, fileName !== "metadata.json");
      if (item) fingerprintEntries.push(item);
    }
  }
  return fingerprintEntries;
}

async function readProjectJobs(jobsRoot: string, projectRoot: string): Promise<IndexedJob[]> {
  let entries;
  try {
    entries = await readdir(jobsRoot, { withFileTypes: true });
  } catch {
    return [];
  }

  const jobs: IndexedJob[] = [];
  for (const entry of entries.filter((item) => item.isDirectory())) {
    const jobDir = join(jobsRoot, entry.name);
    const metadata = await readMetadata(jobDir, projectRoot);
    if (!metadata || metadata.id !== entry.name) continue;
    const [heartbeat, resultExists] = await Promise.all([readHeartbeat(jobDir, metadata.id, projectRoot), fileExists(join(jobDir, "result.md"))]);
    jobs.push({ metadata, ...(heartbeat ? { heartbeat } : {}), resultExists });
  }
  return jobs;
}

function buildIndex(jobs: IndexedJob[], now: number): SubagentJobIndex {
  const byParent = new Map<string, IndexedJob[]>();
  for (const job of jobs) {
    const siblings = byParent.get(job.metadata.parentId) ?? [];
    siblings.push(job);
    byParent.set(job.metadata.parentId, siblings);
  }
  for (const siblings of byParent.values()) siblings.sort(compareJobs);

  return {
    rowsForParents(parentIds, options = {}) {
      const rows: SubagentSessionRow[] = [];
      const visited = new Set<string>();
      const walk = (parentId: string, depth: number) => {
        for (const job of byParent.get(parentId) ?? []) {
          const id = job.metadata.id;
          if (visited.has(id)) continue;
          visited.add(id);
          rows.push(toRow(job, depth, now));
          walk(id, depth + 1);
        }
      };
      for (const parentId of parentIds) walk(parentId, options.depth ?? 1);
      return rows;
    },
  };
}

function compareJobs(left: IndexedJob, right: IndexedJob): number {
  return compareNumber(left.metadata.createdAt, right.metadata.createdAt) ||
    compareNumber(left.metadata.updatedAt, right.metadata.updatedAt) ||
    (left.metadata.agentName ?? "").localeCompare(right.metadata.agentName ?? "") ||
    left.metadata.id.localeCompare(right.metadata.id);
}

function compareNumber(left: number | undefined, right: number | undefined): number {
  return (left ?? Number.POSITIVE_INFINITY) - (right ?? Number.POSITIVE_INFINITY);
}

function toRow(job: IndexedJob, depth: number, now: number): SubagentSessionRow {
  const derived = deriveStatus(job, now);
  return {
    id: job.metadata.id,
    kind: "subagent",
    parentId: job.metadata.parentId,
    depth,
    ...(job.metadata.agentName ? { agentName: job.metadata.agentName } : {}),
    ...(job.metadata.taskPreview ? { taskPreview: job.metadata.taskPreview } : {}),
    status: derived.status,
    tmuxSession: job.metadata.tmuxSession?.trim() || "—",
    ...(job.metadata.model ? { modelLabel: job.metadata.model } : {}),
    updatedAt: job.heartbeat?.updatedAt ?? job.metadata.updatedAt,
    freshness: derived.freshness,
    statusNote: derived.statusNote,
  };
}

function deriveStatus(job: IndexedJob, now: number): { status: WorkflowSessionStatus; freshness: DashboardSessionFreshness; statusNote: string } {
  const heartbeat = job.heartbeat;
  const persistent = job.metadata.autoStopOnComplete === false;
  if (heartbeat?.state === "shutdown") return { status: "stopped", freshness: "done", statusNote: "done" };

  const heartbeatStale = heartbeat ? now - heartbeat.updatedAt > WORKFLOW_HEARTBEAT_STALE_MS : false;
  if ((!heartbeat || heartbeatStale) && job.resultExists && !persistent) return { status: "stopped", freshness: "done", statusNote: "done" };

  if (heartbeat) {
    const status = heartbeatStatus(heartbeat.state);
    if (heartbeatStale) return { status, freshness: "stale", statusNote: `stale ${formatAge(now - heartbeat.updatedAt)}` };
    return { status, freshness: "fresh", statusNote: "fresh" };
  }

  return { status: metadataStatus(job.metadata.status), freshness: "missing", statusNote: "unknown heartbeat" };
}

function heartbeatStatus(state: JobHeartbeat["state"]): WorkflowSessionStatus {
  if (state === "shutdown") return "stopped";
  return state;
}

function metadataStatus(status: string | undefined): WorkflowSessionStatus {
  return status && WORKFLOW_STATUSES.has(status as WorkflowSessionStatus) ? status as WorkflowSessionStatus : "stopped";
}

function formatAge(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1_000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h`;
}

async function readMetadata(jobDir: string, projectRoot: string): Promise<JobMetadata | undefined> {
  const value = await readJson(join(jobDir, "metadata.json"));
  if (!isRecord(value) || !isRecord(value.job)) return undefined;
  const job = value.job;
  if (!safeId(job.id) || !safeId(job.parentId) || typeof job.cwd !== "string") return undefined;
  if (resolve(job.cwd) !== projectRoot) return undefined;
  return {
    id: job.id,
    parentId: job.parentId,
    cwd: resolve(job.cwd),
    ...(optionalString(job.agentName) ? { agentName: job.agentName } : {}),
    ...(optionalString(job.taskPreview) ? { taskPreview: job.taskPreview } : {}),
    ...(optionalString(job.tmuxSession) ? { tmuxSession: job.tmuxSession } : {}),
    ...(optionalString(job.status) ? { status: job.status } : {}),
    ...(optionalString(job.model) ? { model: job.model } : {}),
    ...(typeof job.autoStopOnComplete === "boolean" ? { autoStopOnComplete: job.autoStopOnComplete } : {}),
    ...(typeof job.createdAt === "number" ? { createdAt: job.createdAt } : {}),
    ...(typeof job.updatedAt === "number" ? { updatedAt: job.updatedAt } : {}),
  };
}

async function readHeartbeat(jobDir: string, jobId: string, projectRoot: string): Promise<JobHeartbeat | undefined> {
  const value = await readJson(join(jobDir, "heartbeat.json"));
  if (!isRecord(value)) return undefined;
  if (value.jobId !== jobId || typeof value.cwd !== "string" || resolve(value.cwd) !== projectRoot) return undefined;
  if (typeof value.state !== "string" || !HEARTBEAT_STATES.has(value.state)) return undefined;
  if (typeof value.stateSince !== "number" || typeof value.updatedAt !== "number") return undefined;
  return {
    jobId,
    cwd: resolve(value.cwd),
    state: value.state as JobHeartbeat["state"],
    stateSince: value.stateSince,
    updatedAt: value.updatedAt,
    ...(optionalString(value.message) ? { message: value.message } : {}),
  };
}

async function readJson(path: string): Promise<unknown | undefined> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (isNotFoundError(error) || error instanceof SyntaxError) return undefined;
    return undefined;
  }
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isNotFoundError(error)) return false;
    return false;
  }
}

async function statAbsolute(path: string, missingAllowed: boolean): Promise<SubagentJobFingerprintEntry | undefined> {
  try {
    const stats = await stat(path);
    return { path, directory: stats.isDirectory(), size: stats.size, mtimeMs: stats.mtimeMs };
  } catch (error) {
    if (missingAllowed && isNotFoundError(error)) return { path, directory: false, missing: true };
    if (isNotFoundError(error)) return undefined;
    return undefined;
  }
}

function safeId(value: unknown): value is string {
  return typeof value === "string" && SAFE_FLAT_ID.test(value);
}

function optionalString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

