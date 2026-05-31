import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { dashboardEnv } from "./dashboard.js";
import { extensionPath } from "../core/extension-path.js";
import { DEFAULT_FEATURES_PATH, readFeaturesFile } from "../core/features.js";
import {
  DASHBOARD_SESSION_NAME,
  PROJECT_ROOT_ENV,
  TICKET_SESSION_PREFIX,
  WORKFLOW_SESSION_ID_ENV,
  WORKFLOW_TICKET_ID_ENV,
  ticketSessionDisplayTitle,
} from "../core/names.js";
import { workflowReturnKeyStateDir } from "../core/paths.js";
import { buildPiArgs } from "../core/pi-process.js";
import { createWorkflowSessionRecord, updateTicketSessionRegistry, type WorkflowSessionRecord } from "../core/registry.js";
import {
  attachSessionArgs,
  configureTicketSessionStatusBar,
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
  const features = await readFeaturesFile(join(projectRoot, DEFAULT_FEATURES_PATH));
  const ticket = features.find((item) => item.id === options.ticketId);
  if (!ticket) throw new Error(`Unknown ticket: ${options.ticketId}`);

  let record = await ensureRegistryRecord(projectRoot, ticket.id, ticket.plan_file, now);
  const exists = await sessionExists(record.tmuxSession, exec);

  if (!exists) {
    record = await updateSessionStatus(projectRoot, ticket.id, record.id, { status: "starting", error: undefined, updatedAt: now() });
    try {
      await newSession(
        {
          name: record.tmuxSession,
          cwd: projectRoot,
          command: piShellCommand(buildPiArgs({ extensionPath: extensionPath() })),
          env: ticketSessionEnv(projectRoot, record, options.env),
        },
        exec,
      );
    } catch (error) {
      record = await updateSessionStatus(projectRoot, ticket.id, record.id, {
        status: "error",
        error: errorMessage(error),
        updatedAt: now(),
      });
      throw error;
    }
  }

  await configureTicketSessionStatusBar(
    {
      name: record.tmuxSession,
      title: ticketSessionDisplayTitle({ ticketId: ticket.id, agent: record.agent, description: ticket.description }),
      cwd: projectRoot,
    },
    exec,
  );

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

  return record;
}

async function ensureRegistryRecord(
  projectRoot: string,
  ticketId: string,
  planFile: string | undefined,
  now: () => number,
): Promise<WorkflowSessionRecord> {
  const next = await updateTicketSessionRegistry(projectRoot, ticketId, (registry) => {
    if (!registry.session) {
      return { version: 1, session: createWorkflowSessionRecord({ ticketId, projectCwd: projectRoot, planFile, now: now() }) };
    }
    const session = {
      ...registry.session,
      ...(planFile !== registry.session.planFile ? { planFile } : {}),
    };
    return { ...registry, session };
  });
  if (!next.session) throw new Error(`Failed to create session for ticket ${ticketId}`);
  return next.session;
}

async function updateSessionStatus(
  projectRoot: string,
  ticketId: string,
  sessionId: string,
  patch: Pick<WorkflowSessionRecord, "status" | "updatedAt"> & { error?: string },
): Promise<WorkflowSessionRecord> {
  const next = await updateTicketSessionRegistry(projectRoot, ticketId, (registry) => {
    if (!registry.session || registry.session.id !== sessionId) throw new Error(`Unknown session: ${sessionId}`);
    const session: WorkflowSessionRecord = { ...registry.session, status: patch.status, updatedAt: patch.updatedAt };
    if ("error" in patch) {
      if (patch.error === undefined) delete session.error;
      else session.error = patch.error;
    }
    return { ...registry, session };
  });
  if (!next.session) throw new Error(`Unknown session: ${sessionId}`);
  return next.session;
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
