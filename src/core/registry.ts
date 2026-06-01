import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { readJson, writeJsonAtomic } from "./atomic-json.js";
import { assertMcpServerId } from "./mcp-server-id.js";
import { ticketTmuxSessionName } from "./names.js";
import { assertSafeTicketId, ticketHeartbeatPath, ticketSessionLockPath, ticketSessionPath } from "./paths.js";
import { assertSafeWorkflowActionId, type WorkflowActionId } from "./workflow-definition.js";

export const WORKFLOW_SESSION_STATUSES = ["starting", "running", "waiting", "idle", "error", "stopped"] as const;
export type WorkflowSessionStatus = (typeof WORKFLOW_SESSION_STATUSES)[number];

export const WORKFLOW_HEARTBEAT_STATES = ["starting", "running", "waiting", "error", "shutdown"] as const;
export type WorkflowHeartbeatState = (typeof WORKFLOW_HEARTBEAT_STATES)[number];

const SESSION_STATUS_SET = new Set<string>(WORKFLOW_SESSION_STATUSES);
const HEARTBEAT_STATE_SET = new Set<string>(WORKFLOW_HEARTBEAT_STATES);
const REGISTRY_KEYS = new Set(["version", "session"]);
const SESSION_KEYS = new Set([
  "id",
  "ticketId",
  "agent",
  "projectCwd",
  "tmuxSession",
  "status",
  "planFile",
  "piSessionFile",
  "piSessionId",
  "acknowledgedAt",
  "model",
  "provider",
  "createdAt",
  "updatedAt",
  "error",
  "lastDispatch",
  "skills",
  "mcp",
]);
const HEARTBEAT_KEYS = new Set([
  "version",
  "workflowSessionId",
  "ticketId",
  "projectCwd",
  "piSessionFile",
  "piSessionId",
  "state",
  "stateSince",
  "updatedAt",
  "message",
  "model",
  "provider",
  "sessionName",
  "activeTheme",
]);
const ACTIVE_THEME_KEYS = new Set(["name", "sourcePath", "tokens"]);
const ACTIVE_THEME_TOKEN_KEYS = new Set(["accent", "success", "warning", "error", "muted", "dim", "text", "border", "statusLineBg"]);
const DISPATCH_KEYS = new Set(["action", "status", "dispatchedAt", "promptSummary"]);
const SESSION_SKILLS_KEYS = new Set(["statePath", "names", "updatedAt"]);
const SESSION_MCP_KEYS = new Set(["statePath", "names", "updatedAt"]);

export interface WorkflowDispatchStatus {
  action: WorkflowActionId;
  status: "pending";
  dispatchedAt: number;
  promptSummary: string;
}

export interface WorkflowSessionSkillsSnapshot {
  statePath: string;
  names: string[];
  updatedAt?: number;
}

export interface WorkflowSessionMcpSnapshot {
  statePath: string;
  names: string[];
  updatedAt?: number;
}

export interface WorkflowSessionRecord {
  id: string;
  ticketId: string;
  agent?: string;
  projectCwd: string;
  tmuxSession: string;
  status: WorkflowSessionStatus;
  planFile?: string;
  piSessionFile?: string;
  piSessionId?: string;
  acknowledgedAt?: number;
  model?: string;
  provider?: string;
  createdAt: number;
  updatedAt: number;
  error?: string;
  lastDispatch?: WorkflowDispatchStatus;
  skills?: WorkflowSessionSkillsSnapshot;
  mcp?: WorkflowSessionMcpSnapshot;
}

export interface WorkflowTicketSessionRegistry {
  version: 1;
  session: WorkflowSessionRecord | null;
}

export interface CreateWorkflowSessionRecordInput {
  ticketId: string;
  agent?: string;
  projectCwd: string;
  planFile?: string;
  piSessionFile?: string;
  piSessionId?: string;
  sessionId?: string;
  now?: number;
  skills?: WorkflowSessionSkillsSnapshot;
  mcp?: WorkflowSessionMcpSnapshot;
}

export interface WorkflowActiveThemeSnapshot {
  name?: string;
  sourcePath?: string;
  tokens?: Record<string, string | number>;
}

export interface WorkflowHeartbeat {
  version: 1;
  workflowSessionId: string;
  ticketId: string;
  projectCwd: string;
  piSessionFile?: string;
  piSessionId?: string;
  state: WorkflowHeartbeatState;
  stateSince: number;
  updatedAt: number;
  message?: string;
  model?: string;
  provider?: string;
  sessionName?: string;
  activeTheme?: WorkflowActiveThemeSnapshot;
}

export function emptyTicketSessionRegistry(): WorkflowTicketSessionRegistry {
  return { version: 1, session: null };
}

export function createWorkflowSessionRecord(input: CreateWorkflowSessionRecordInput): WorkflowSessionRecord {
  const ticketId = assertSafeTicketId(input.ticketId);
  const id = input.sessionId ?? randomUUID();
  const now = input.now ?? Date.now();
  const record: WorkflowSessionRecord = {
    id,
    ticketId,
    ...(input.agent !== undefined ? { agent: input.agent.trim() } : {}),
    projectCwd: resolve(input.projectCwd),
    tmuxSession: ticketTmuxSessionName(id),
    status: "starting",
    ...(input.planFile !== undefined ? { planFile: input.planFile } : {}),
    ...(input.piSessionFile !== undefined ? { piSessionFile: input.piSessionFile } : {}),
    ...(input.piSessionId !== undefined ? { piSessionId: input.piSessionId } : {}),
    ...(input.skills !== undefined ? { skills: input.skills } : {}),
    ...(input.mcp !== undefined ? { mcp: input.mcp } : {}),
    createdAt: now,
    updatedAt: now,
  };
  validateWorkflowSessionRecord(record, "session", ticketId);
  return record;
}

export async function loadTicketSessionRegistry(projectRoot: string, ticketId: string): Promise<WorkflowTicketSessionRegistry> {
  const path = ticketSessionPath(projectRoot, ticketId);
  const registry = await readStateFile<unknown>(path, emptyTicketSessionRegistry());
  return parseTicketSessionRegistry(registry, path, ticketId);
}

export async function saveTicketSessionRegistry(
  projectRoot: string,
  ticketId: string,
  registry: WorkflowTicketSessionRegistry,
): Promise<void> {
  const path = ticketSessionPath(projectRoot, ticketId);
  parseTicketSessionRegistry(registry, path, ticketId);
  await writeJsonAtomic(path, registry);
}

export async function withTicketSessionLock<T>(
  projectRoot: string,
  ticketId: string,
  fn: () => Promise<T>,
  options: { timeoutMs?: number } = {},
): Promise<T> {
  const lockPath = ticketSessionLockPath(projectRoot, ticketId);
  await mkdir(dirname(lockPath), { recursive: true });
  const timeoutMs = options.timeoutMs ?? 5_000;
  const started = Date.now();
  let locked = false;

  while (!locked) {
    try {
      await mkdir(lockPath);
      locked = true;
    } catch (error) {
      if (!isErrno(error, "EEXIST")) throw error;
      if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ticket session lock: ${lockPath}`);
      await sleep(25);
    }
  }

  try {
    return await fn();
  } finally {
    await rm(lockPath, { recursive: true, force: true });
  }
}

export async function updateTicketSessionRegistry(
  projectRoot: string,
  ticketId: string,
  mutate: (
    registry: WorkflowTicketSessionRegistry,
  ) => WorkflowTicketSessionRegistry | void | Promise<WorkflowTicketSessionRegistry | void>,
): Promise<WorkflowTicketSessionRegistry> {
  return withTicketSessionLock(projectRoot, ticketId, async () => {
    const registry = await loadTicketSessionRegistry(projectRoot, ticketId);
    const next = (await mutate(registry)) ?? registry;
    await saveTicketSessionRegistry(projectRoot, ticketId, next);
    return next;
  });
}

export function upsertWorkflowSession(
  registry: WorkflowTicketSessionRegistry,
  ticketId: string,
  session: WorkflowSessionRecord,
): WorkflowTicketSessionRegistry {
  validateWorkflowSessionRecord(session, "session", ticketId);
  if (registry.session && registry.session.id !== session.id) {
    throw new Error(`Cannot upsert ${session.id}; v1 registry supports one active session for ticket ${ticketId}`);
  }
  return { ...registry, session };
}

export function removeWorkflowSession(
  registry: WorkflowTicketSessionRegistry,
  sessionId: string,
): { registry: WorkflowTicketSessionRegistry; removed: WorkflowSessionRecord } {
  if (!registry.session || registry.session.id !== sessionId) throw new Error(`Unknown session: ${sessionId}`);
  return { registry: { ...registry, session: null }, removed: registry.session };
}

export async function readWorkflowHeartbeat(projectRoot: string, ticketId: string): Promise<WorkflowHeartbeat | undefined> {
  const path = ticketHeartbeatPath(projectRoot, ticketId);
  const heartbeat = await readStateFile<unknown | undefined>(path, undefined);
  if (heartbeat === undefined) return undefined;
  return parseWorkflowHeartbeat(heartbeat, path, ticketId);
}

export async function writeWorkflowHeartbeat(projectRoot: string, ticketId: string, heartbeat: WorkflowHeartbeat): Promise<void> {
  const path = ticketHeartbeatPath(projectRoot, ticketId);
  parseWorkflowHeartbeat(heartbeat, path, ticketId);
  await writeJsonAtomic(path, heartbeat);
}

async function readStateFile<T>(path: string, missing: T): Promise<T> {
  try {
    return await readJson<T>(path);
  } catch (error) {
    if (isErrno(error, "ENOENT")) return missing;
    if (error instanceof SyntaxError) throw new Error(`${path} contains invalid JSON: ${error.message}`);
    throw error;
  }
}

function parseTicketSessionRegistry(value: unknown, path: string, ticketId: string): WorkflowTicketSessionRegistry {
  if (!isRecord(value)) throw new Error(`${path} has unsupported registry format`);
  assertKnownKeys(value, REGISTRY_KEYS, path);
  if (value.version !== 1) throw new Error(`${path} has unsupported registry format`);
  if (!("session" in value)) throw new Error(`${path} registry.session is required`);
  if (value.session !== null) validateWorkflowSessionRecord(value.session, `${path}.session`, ticketId);
  return value as unknown as WorkflowTicketSessionRegistry;
}

function parseWorkflowHeartbeat(value: unknown, path: string, ticketId: string): WorkflowHeartbeat {
  if (!isRecord(value) || value.version !== 1) throw new Error(`${path} has unsupported heartbeat format`);
  assertKnownKeys(value, HEARTBEAT_KEYS, path);
  requiredString(value.workflowSessionId, path, "workflowSessionId");
  const actualTicketId = requiredString(value.ticketId, path, "ticketId");
  if (actualTicketId !== ticketId) throw new Error(`${path}.ticketId must match ${ticketId}`);
  requiredString(value.projectCwd, path, "projectCwd");
  requiredEnum(value.state, HEARTBEAT_STATE_SET, path, "state");
  requiredNumber(value.stateSince, path, "stateSince");
  requiredNumber(value.updatedAt, path, "updatedAt");
  optionalString(value.piSessionFile, path, "piSessionFile");
  optionalString(value.piSessionId, path, "piSessionId");
  optionalString(value.message, path, "message");
  optionalString(value.model, path, "model");
  optionalString(value.provider, path, "provider");
  optionalString(value.sessionName, path, "sessionName");
  optionalActiveTheme(value.activeTheme, path);
  return value as unknown as WorkflowHeartbeat;
}

function validateWorkflowSessionRecord(value: unknown, path: string, ticketId: string): void {
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  assertKnownKeys(value, SESSION_KEYS, path);
  const id = requiredString(value.id, path, "id");
  const actualTicketId = requiredString(value.ticketId, path, "ticketId");
  if (actualTicketId !== ticketId) throw new Error(`${path}.ticketId must match ${ticketId}`);
  optionalNonEmptyString(value.agent, path, "agent");
  requiredString(value.projectCwd, path, "projectCwd");
  const tmuxSession = requiredString(value.tmuxSession, path, "tmuxSession");
  const expectedTmuxSession = ticketTmuxSessionName(id);
  if (tmuxSession !== expectedTmuxSession) throw new Error(`${path}.tmuxSession must be ${expectedTmuxSession}`);
  requiredEnum(value.status, SESSION_STATUS_SET, path, "status");
  requiredNumber(value.createdAt, path, "createdAt");
  requiredNumber(value.updatedAt, path, "updatedAt");
  optionalString(value.planFile, path, "planFile");
  optionalString(value.piSessionFile, path, "piSessionFile");
  optionalString(value.piSessionId, path, "piSessionId");
  optionalNumber(value.acknowledgedAt, path, "acknowledgedAt");
  optionalString(value.model, path, "model");
  optionalString(value.provider, path, "provider");
  optionalString(value.error, path, "error");
  optionalWorkflowDispatchStatus(value.lastDispatch, `${path}.lastDispatch`);
  optionalSessionSkills(value.skills, `${path}.skills`);
  optionalSessionMcp(value.mcp, `${path}.mcp`);
}

function assertKnownKeys(value: Record<string, unknown>, allowed: ReadonlySet<string>, path: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new Error(`${path}.${key} is not supported`);
  }
}

function requiredString(value: unknown, path: string, field: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${path}.${field} must be a non-empty string`);
  return value;
}

function optionalString(value: unknown, path: string, field: string): void {
  if (value !== undefined && typeof value !== "string") throw new Error(`${path}.${field} must be a string`);
}

function optionalNonEmptyString(value: unknown, path: string, field: string): void {
  if (value !== undefined && (typeof value !== "string" || value.trim() === "")) {
    throw new Error(`${path}.${field} must be a non-empty string`);
  }
}

function optionalActiveTheme(value: unknown, path: string): void {
  if (value === undefined) return;
  const themePath = `${path}.activeTheme`;
  if (!isRecord(value)) throw new Error(`${themePath} must be an object`);
  assertKnownKeys(value, ACTIVE_THEME_KEYS, themePath);
  optionalString(value.name, themePath, "name");
  optionalString(value.sourcePath, themePath, "sourcePath");
  if (value.tokens === undefined) return;
  const tokensPath = `${themePath}.tokens`;
  if (!isRecord(value.tokens)) throw new Error(`${tokensPath} must be an object`);
  assertKnownKeys(value.tokens, ACTIVE_THEME_TOKEN_KEYS, tokensPath);
  for (const [token, tokenValue] of Object.entries(value.tokens)) {
    if (typeof tokenValue === "string") continue;
    if (typeof tokenValue === "number" && Number.isInteger(tokenValue) && tokenValue >= 0 && tokenValue <= 255) continue;
    throw new Error(`${tokensPath}.${token} must be a string or 0-255 integer`);
  }
}

function optionalWorkflowDispatchStatus(value: unknown, path: string): void {
  if (value === undefined) return;
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  assertKnownKeys(value, DISPATCH_KEYS, path);
  if (typeof value.action !== "string") throw new Error(`${path}.action must be a workflow action`);
  assertSafeWorkflowActionId(value.action, `${path}.action`);
  if (value.status !== "pending") throw new Error(`${path}.status must be pending`);
  requiredNumber(value.dispatchedAt, path, "dispatchedAt");
  requiredString(value.promptSummary, path, "promptSummary");
}

function optionalSessionSkills(value: unknown, path: string): void {
  optionalSessionNameSnapshot(value, path, SESSION_SKILLS_KEYS, undefined);
}

function optionalSessionMcp(value: unknown, path: string): void {
  optionalSessionNameSnapshot(value, path, SESSION_MCP_KEYS, assertMcpServerId);
}

function optionalSessionNameSnapshot(
  value: unknown,
  path: string,
  allowed: ReadonlySet<string>,
  validateName: ((name: string) => string) | undefined,
): void {
  if (value === undefined) return;
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  assertKnownKeys(value, allowed, path);
  requiredString(value.statePath, path, "statePath");
  if (!Array.isArray(value.names) || value.names.some((name) => typeof name !== "string" || name.trim() === "")) {
    throw new Error(`${path}.names must be an array of non-empty strings`);
  }
  for (const name of value.names) validateName?.(name);
  optionalNumber(value.updatedAt, path, "updatedAt");
}

function requiredNumber(value: unknown, path: string, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${path}.${field} must be a finite number`);
  return value;
}

function optionalNumber(value: unknown, path: string, field: string): void {
  if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value))) {
    throw new Error(`${path}.${field} must be a finite number`);
  }
}

function requiredEnum(value: unknown, values: ReadonlySet<string>, path: string, field: string): void {
  if (typeof value !== "string" || !values.has(value)) throw new Error(`${path}.${field} has unsupported value ${JSON.stringify(value)}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isErrno(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

