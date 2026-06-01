import { constants } from "node:fs";
import { access, rm, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { dashboardEnv } from "./dashboard.js";
import { extensionPath } from "../core/extension-path.js";
import { DEFAULT_FEATURES_PATH, readFeaturesFile, type FeatureTicket } from "../core/features.js";
import {
  DASHBOARD_SESSION_NAME,
  PROJECT_ROOT_ENV,
  TICKET_SESSION_PREFIX,
  WORKFLOW_SESSION_ID_ENV,
  WORKFLOW_MCP_COUNT_ENV,
  WORKFLOW_MCP_ENV,
  WORKFLOW_MCP_STATE_PATH_ENV,
  WORKFLOW_SKILLS_COUNT_ENV,
  WORKFLOW_SKILLS_ENV,
  WORKFLOW_SKILLS_STATE_PATH_ENV,
  WORKFLOW_TICKET_ID_ENV,
  ticketSessionDisplayTitle,
} from "../core/names.js";
import { ticketHeartbeatPath, workflowReturnKeyStateDir } from "../core/paths.js";
import { buildPiArgs } from "../core/pi-process.js";
import {
  createWorkflowSessionRecord,
  emptyTicketSessionRegistry,
  loadTicketSessionRegistry,
  readWorkflowHeartbeat,
  saveTicketSessionRegistry,
  updateTicketSessionRegistry,
  withTicketSessionLock,
  type WorkflowSessionMcpSnapshot,
  type WorkflowSessionRecord,
  type WorkflowSessionSkillsSnapshot,
} from "../core/registry.js";
import { loadProjectSkillsState, skillsSummary } from "../skills/attach.js";
import { loadProjectMcpState, mcpSummary } from "../mcp/config.js";
import { loadEffectiveDashboardTheme, type DashboardTheme } from "../tui/theme.js";
import {
  attachSessionArgs,
  configureTicketSessionStatusBar,
  hasTmux,
  killSession,
  newSession,
  realTmuxExec,
  sessionExists,
  switchClientWithReturn,
  type TmuxExec,
} from "../core/tmux.js";

export interface OpenTicketSessionOptions {
  cwd: string;
  ticketId: string;
  insideTmux: boolean;
  dashboardCommand: string;
  env?: Record<string, string | undefined>;
  now?: () => number;
}

export type RestartTicketSessionMode = "resume" | "new-conversation";

export interface RestartTicketSessionOptions extends OpenTicketSessionOptions {
  mode: RestartTicketSessionMode;
  activate?: boolean;
}

export interface ForgetTicketSessionOptions {
  cwd: string;
  ticketId: string;
}

export interface ForgetTicketSessionResult {
  ticketId: string;
  hadRegistrySession: boolean;
  tmuxAvailable: boolean;
  stoppedTmuxSession: boolean;
  tmuxSession?: string;
  removedHeartbeat: boolean;
}

export interface TicketSessionRunner {
  run(command: string, args: string[]): Promise<void>;
}

export const realTicketSessionRunner: TicketSessionRunner = {
  run(command, args) {
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, { stdio: "inherit" });
      child.on("error", reject);
      child.on("exit", (code, signal) => {
        if (code === 0) resolve();
        else reject(new Error(`${command} ${args.join(" ")} exited with ${signal ?? code}`));
      });
    });
  },
};

export async function openTicketSession(
  options: OpenTicketSessionOptions,
  exec: TmuxExec = realTmuxExec,
  runner: TicketSessionRunner = realTicketSessionRunner,
): Promise<WorkflowSessionRecord> {
  const projectRoot = resolve(options.cwd);
  const now = options.now ?? Date.now;
  const ticket = await findTicket(projectRoot, options.ticketId);

  const ensured = await ensureRegistryRecord(projectRoot, ticket.id, ticket.plan_file, now);
  let record = ensured.record;
  const exists = await sessionExists(record.tmuxSession, exec);

  if (!exists) {
    if (!ensured.created) throw new Error(sessionNotRunningMessage(ticket.id));
    record = await markSessionStarting(projectRoot, ticket.id, record.id, { now });
    try {
      await launchTicketSession(projectRoot, record, undefined, options.env, exec);
    } catch (error) {
      record = await markSessionError(projectRoot, ticket.id, record.id, error, now);
      throw error;
    }
  }

  await configureAndOpenTicketSession(projectRoot, ticket, record, options, exec, runner);
  return record;
}

export async function restartTicketSession(
  options: RestartTicketSessionOptions,
  exec: TmuxExec = realTmuxExec,
  runner: TicketSessionRunner = realTicketSessionRunner,
): Promise<WorkflowSessionRecord> {
  const projectRoot = resolve(options.cwd);
  const now = options.now ?? Date.now;
  const ticket = await findTicket(projectRoot, options.ticketId);
  const current = await requireExistingRegistryRecord(projectRoot, ticket.id);
  const sessionFile = options.mode === "resume" ? await savedPiSessionFile(current) : undefined;
  const skills = await currentSkillsSnapshot(projectRoot);
  const mcp = await currentMcpSnapshot(projectRoot);

  if (await sessionExists(current.tmuxSession, exec)) await killSession(current.tmuxSession, exec);
  await rm(ticketHeartbeatPath(projectRoot, ticket.id), { force: true });

  let record = await markSessionStarting(projectRoot, ticket.id, current.id, {
    now,
    clearPiMetadata: options.mode === "new-conversation",
    skills,
    mcp,
  });

  try {
    await launchTicketSession(projectRoot, record, sessionFile, options.env, exec);
  } catch (error) {
    record = await markSessionError(projectRoot, ticket.id, record.id, error, now);
    throw error;
  }

  await configureAndOpenTicketSession(projectRoot, ticket, record, options, exec, runner);
  return record;
}

export async function forgetTicketSession(
  options: ForgetTicketSessionOptions,
  exec: TmuxExec = realTmuxExec,
): Promise<ForgetTicketSessionResult> {
  const projectRoot = resolve(options.cwd);
  const ticket = await findTicket(projectRoot, options.ticketId);

  return withTicketSessionLock(projectRoot, ticket.id, async () => {
    const registry = await loadTicketSessionRegistry(projectRoot, ticket.id);
    const record = registry.session;
    const tmuxAvailable = await hasTmux(exec);
    let stoppedTmuxSession = false;

    if (record && tmuxAvailable && await sessionExists(record.tmuxSession, exec)) {
      await killSession(record.tmuxSession, exec);
      stoppedTmuxSession = true;
    }

    await saveTicketSessionRegistry(projectRoot, ticket.id, emptyTicketSessionRegistry());
    const removedHeartbeat = await removeHeartbeatIfPresent(projectRoot, ticket.id);

    return {
      ticketId: ticket.id,
      hadRegistrySession: Boolean(record),
      tmuxAvailable,
      stoppedTmuxSession,
      ...(record ? { tmuxSession: record.tmuxSession } : {}),
      removedHeartbeat,
    };
  });
}

async function findTicket(projectRoot: string, ticketId: string): Promise<FeatureTicket> {
  const features = await readFeaturesFile(join(projectRoot, DEFAULT_FEATURES_PATH));
  const ticket = features.find((item) => item.id === ticketId);
  if (!ticket) throw new Error(`Unknown ticket: ${ticketId}`);
  return ticket;
}

async function ensureRegistryRecord(
  projectRoot: string,
  ticketId: string,
  planFile: string | undefined,
  now: () => number,
): Promise<{ record: WorkflowSessionRecord; created: boolean }> {
  let created = false;
  const next = await updateTicketSessionRegistry(projectRoot, ticketId, async (registry) => {
    if (!registry.session) {
      created = true;
      return { version: 1, session: createWorkflowSessionRecord({ ticketId, projectCwd: projectRoot, planFile, now: now(), skills: await currentSkillsSnapshot(projectRoot), mcp: await currentMcpSnapshot(projectRoot) }) };
    }
    const session = {
      ...registry.session,
      ...(planFile !== registry.session.planFile ? { planFile } : {}),
    };
    return { ...registry, session };
  });
  if (!next.session) throw new Error(`Failed to create session for ticket ${ticketId}`);
  return { record: next.session, created };
}

async function requireExistingRegistryRecord(projectRoot: string, ticketId: string): Promise<WorkflowSessionRecord> {
  const registry = await loadTicketSessionRegistry(projectRoot, ticketId);
  if (!registry.session) throw new Error(`no existing session; use open-ticket first`);
  return registry.session;
}

async function markSessionStarting(
  projectRoot: string,
  ticketId: string,
  sessionId: string,
  options: { now: () => number; clearPiMetadata?: boolean; skills?: WorkflowSessionSkillsSnapshot; mcp?: WorkflowSessionMcpSnapshot },
): Promise<WorkflowSessionRecord> {
  const next = await updateTicketSessionRegistry(projectRoot, ticketId, (registry) => {
    if (!registry.session || registry.session.id !== sessionId) throw new Error(`Unknown session: ${sessionId}`);
    const session: WorkflowSessionRecord = {
      ...registry.session,
      status: "starting",
      updatedAt: options.now(),
      ...(options.skills !== undefined ? { skills: options.skills } : {}),
      ...(options.mcp !== undefined ? { mcp: options.mcp } : {}),
    };
    delete session.error;
    if (options.clearPiMetadata) {
      delete session.piSessionFile;
      delete session.piSessionId;
      delete session.acknowledgedAt;
      delete session.model;
      delete session.provider;
      delete session.lastDispatch;
    }
    return { ...registry, session };
  });
  if (!next.session) throw new Error(`Unknown session: ${sessionId}`);
  return next.session;
}

async function markSessionError(
  projectRoot: string,
  ticketId: string,
  sessionId: string,
  error: unknown,
  now: () => number,
): Promise<WorkflowSessionRecord> {
  const next = await updateTicketSessionRegistry(projectRoot, ticketId, (registry) => {
    if (!registry.session || registry.session.id !== sessionId) throw new Error(`Unknown session: ${sessionId}`);
    return {
      ...registry,
      session: {
        ...registry.session,
        status: "error",
        error: errorMessage(error),
        updatedAt: now(),
      },
    };
  });
  if (!next.session) throw new Error(`Unknown session: ${sessionId}`);
  return next.session;
}

async function launchTicketSession(
  projectRoot: string,
  record: WorkflowSessionRecord,
  sessionFile: string | undefined,
  env: Record<string, string | undefined> | undefined,
  exec: TmuxExec,
): Promise<void> {
  await newSession(
    {
      name: record.tmuxSession,
      cwd: projectRoot,
      command: piShellCommand(buildPiArgs({ extensionPath: extensionPath(), sessionFile })),
      env: ticketSessionEnv(projectRoot, record, env),
    },
    exec,
  );
}

async function configureAndOpenTicketSession(
  projectRoot: string,
  ticket: FeatureTicket,
  record: WorkflowSessionRecord,
  options: OpenTicketSessionOptions & { activate?: boolean },
  exec: TmuxExec,
  runner: TicketSessionRunner,
): Promise<void> {
  const theme = await ticketSessionTheme(projectRoot, ticket.id, record, options.env);
  await configureTicketSessionStatusBar(
    {
      name: record.tmuxSession,
      title: ticketSessionDisplayTitle({ ticketId: ticket.id, agent: record.agent, description: ticket.description }),
      cwd: projectRoot,
      theme,
    },
    exec,
  );

  if (options.activate === false) return;

  if (options.insideTmux) {
    await switchClientWithReturn(
      {
        targetSession: record.tmuxSession,
        managedPrefix: TICKET_SESSION_PREFIX,
        stateDir: workflowReturnKeyStateDir(options.env),
        returnSession: {
          name: DASHBOARD_SESSION_NAME,
          cwd: projectRoot,
          command: options.dashboardCommand,
          env: dashboardEnv(projectRoot, options.env),
        },
      },
      exec,
    );
  } else {
    await runner.run("tmux", attachSessionArgs(record.tmuxSession));
  }
}

async function removeHeartbeatIfPresent(projectRoot: string, ticketId: string): Promise<boolean> {
  const path = ticketHeartbeatPath(projectRoot, ticketId);
  try {
    await stat(path);
  } catch (error) {
    if (isErrno(error, "ENOENT")) return false;
    throw error;
  }
  await rm(path, { force: true });
  return true;
}

async function savedPiSessionFile(record: WorkflowSessionRecord): Promise<string> {
  if (!record.piSessionFile) throw new Error(`Pi session history is not saved yet`);
  try {
    await access(record.piSessionFile, constants.R_OK);
    if ((await stat(record.piSessionFile)).size <= 0) throw new Error("empty");
    return record.piSessionFile;
  } catch {
    throw new Error(`Pi session history is not saved yet`);
  }
}

function sessionNotRunningMessage(ticketId: string): string {
  return `ticket session is not running; choose \`wf-pi restart-ticket ${ticketId} resume\` or \`wf-pi restart-ticket ${ticketId} new\``;
}

async function currentSkillsSnapshot(projectRoot: string): Promise<WorkflowSessionSkillsSnapshot> {
  const summary = skillsSummary(projectRoot, await loadProjectSkillsState(projectRoot));
  return { statePath: summary.statePath, names: summary.names };
}

async function ticketSessionTheme(
  projectRoot: string,
  ticketId: string,
  record: WorkflowSessionRecord,
  env: Record<string, string | undefined> | undefined,
): Promise<DashboardTheme> {
  const heartbeat = await readWorkflowHeartbeat(projectRoot, ticketId);
  const activeTheme = heartbeat?.workflowSessionId === record.id && heartbeat.state !== "shutdown" ? heartbeat.activeTheme : undefined;
  return loadEffectiveDashboardTheme(activeTheme, { cwd: projectRoot, env: { ...process.env, ...env } });
}

async function currentMcpSnapshot(projectRoot: string): Promise<WorkflowSessionMcpSnapshot> {
  const summary = mcpSummary(projectRoot, await loadProjectMcpState(projectRoot));
  return { statePath: summary.statePath, names: summary.names };
}

function ticketSessionEnv(
  projectRoot: string,
  record: WorkflowSessionRecord,
  env: Record<string, string | undefined> | undefined,
): Record<string, string> {
  return compactEnv({
    PI_CODING_AGENT_DIR: env?.PI_CODING_AGENT_DIR,
    [PROJECT_ROOT_ENV]: projectRoot,
    [WORKFLOW_TICKET_ID_ENV]: record.ticketId,
    [WORKFLOW_SESSION_ID_ENV]: record.id,
    [WORKFLOW_SKILLS_STATE_PATH_ENV]: record.skills?.statePath,
    [WORKFLOW_SKILLS_COUNT_ENV]: record.skills ? String(record.skills.names.length) : undefined,
    [WORKFLOW_SKILLS_ENV]: record.skills && record.skills.names.length > 0 ? record.skills.names.join(",") : undefined,
    [WORKFLOW_MCP_STATE_PATH_ENV]: record.mcp?.statePath,
    [WORKFLOW_MCP_COUNT_ENV]: record.mcp ? String(record.mcp.names.length) : undefined,
    [WORKFLOW_MCP_ENV]: record.mcp && record.mcp.names.length > 0 ? record.mcp.names.join(",") : undefined,
  });
}

function compactEnv(env: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

function piShellCommand(args: string[]): string {
  return ["pi", ...args.map(shellQuote)].join(" ");
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isErrno(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}
