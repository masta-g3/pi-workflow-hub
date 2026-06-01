import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { dashboardEnv, openDashboard, type OpenDashboardOptions } from "../app/dashboard.js";
import { extensionDashboardCommand } from "../core/cli-command.js";
import {
  PROJECT_ROOT_ENV,
  WORKFLOW_MCP_ENV,
  WORKFLOW_SESSION_ID_ENV,
  WORKFLOW_TICKET_ID_ENV,
} from "../core/names.js";
import {
  loadTicketSessionRegistry,
  saveTicketSessionRegistry,
  withTicketSessionLock,
  writeWorkflowHeartbeat,
  type WorkflowActiveThemeSnapshot,
  type WorkflowHeartbeat,
  type WorkflowHeartbeatState,
  type WorkflowSessionStatus,
} from "../core/registry.js";
import { registerMcpTools } from "../mcp/register-tools.js";

export const WORKFLOW_HEARTBEAT_INTERVAL_MS = 15_000;
export const STARTUP_HEARTBEAT_DELAYS_MS = [250, 1_000, 3_000] as const;

type TimerHandle = unknown;

export interface WorkflowDashboardExtensionDeps {
  env?: Record<string, string | undefined>;
  nodePath?: string;
  extensionUrl?: string;
  now?: () => number;
  timers?: {
    setInterval(fn: () => void, delay: number): TimerHandle;
    clearInterval(timer: TimerHandle): void;
    setTimeout(fn: () => void, delay: number): TimerHandle;
    clearTimeout(timer: TimerHandle): void;
  };
  openDashboard?(options: OpenDashboardOptions): Promise<void>;
  registerMcpTools?: typeof registerMcpTools;
}

type PiTheme = {
  name?: string;
  sourcePath?: string;
  getFgAnsi?: (token: string) => string;
};

type PiContext = {
  cwd: string;
  hasUI?: boolean;
  model?: unknown;
  ui?: {
    theme?: PiTheme;
  };
  sessionManager?: {
    getSessionFile?: () => string | undefined;
    getSessionId?: () => string | undefined;
  };
};

const EXTENSION_KEY = Symbol.for("pi-workflow-hub.loaded");
type WorkflowExtensionGlobal = typeof globalThis & { [EXTENSION_KEY]?: true };

const THEME_TOKENS = ["accent", "success", "warning", "error", "muted", "dim", "text", "border"] as const;

type ThemeToken = (typeof THEME_TOKENS)[number];

const realTimers = {
  setInterval(fn: () => void, delay: number): TimerHandle {
    return setInterval(fn, delay);
  },
  clearInterval(timer: TimerHandle): void {
    clearInterval(timer as ReturnType<typeof setInterval>);
  },
  setTimeout(fn: () => void, delay: number): TimerHandle {
    return setTimeout(fn, delay);
  },
  clearTimeout(timer: TimerHandle): void {
    clearTimeout(timer as ReturnType<typeof setTimeout>);
  },
};

export function createWorkflowDashboardExtension(deps: WorkflowDashboardExtensionDeps = {}) {
  const env = deps.env ?? process.env;
  const now = deps.now ?? Date.now;
  const timers = deps.timers ?? realTimers;
  const launchDashboard = deps.openDashboard ?? openDashboard;
  const loadMcpTools = deps.registerMcpTools ?? registerMcpTools;
  const dashboardCommand = () =>
    extensionDashboardCommand({ nodePath: deps.nodePath ?? process.execPath, extensionUrl: deps.extensionUrl ?? import.meta.url });

  return function workflowDashboardExtension(pi: ExtensionAPI): void {
    const globalState = globalThis as WorkflowExtensionGlobal;
    if (globalState[EXTENSION_KEY]) return;
    globalState[EXTENSION_KEY] = true;

    let currentState: WorkflowHeartbeatState = "starting";
    let stateSince = now();
    let heartbeatTimer: TimerHandle | undefined;
    let startupHeartbeatTimers: TimerHandle[] = [];
    let mcpCleanup: (() => Promise<void>) | undefined;

    function heartbeatTarget() {
      const ticketId = nonEmptyEnv(env[WORKFLOW_TICKET_ID_ENV]);
      const workflowSessionId = nonEmptyEnv(env[WORKFLOW_SESSION_ID_ENV]);
      if (!ticketId || !workflowSessionId) return undefined;
      return { ticketId, workflowSessionId };
    }

    async function heartbeat(state: WorkflowHeartbeatState, ctx: PiContext, message?: string): Promise<void> {
      const target = heartbeatTarget();
      if (!target) return;
      const timestamp = now();
      if (state !== currentState) {
        currentState = state;
        stateSince = timestamp;
      }

      const projectRoot = projectRootFrom(ctx.cwd, env);
      const beat: WorkflowHeartbeat = {
        version: 1,
        workflowSessionId: target.workflowSessionId,
        ticketId: target.ticketId,
        projectCwd: projectRoot,
        piSessionFile: optionalNonEmpty(ctx.sessionManager?.getSessionFile?.()),
        piSessionId: optionalNonEmpty(ctx.sessionManager?.getSessionId?.()),
        state,
        stateSince,
        updatedAt: timestamp,
        message: optionalNonEmpty(message),
        model: modelName(ctx.model),
        provider: providerName(ctx.model),
        sessionName: optionalNonEmpty(pi.getSessionName?.()),
        activeTheme: activeTheme(ctx),
      };

      await writeWorkflowHeartbeat(projectRoot, target.ticketId, beat);
      await syncExistingSession(projectRoot, target.ticketId, beat);
    }

    function clearHeartbeatTimers(): void {
      if (heartbeatTimer) timers.clearInterval(heartbeatTimer);
      heartbeatTimer = undefined;
      for (const timer of startupHeartbeatTimers) timers.clearTimeout(timer);
      startupHeartbeatTimers = [];
    }

    pi.registerCommand("wf", {
      description: "Open or refresh the wf-pi workflow dashboard",
      handler: async (_args, ctx) => {
        const cwd = projectRootFrom(ctx.cwd, env);
        await launchDashboard({
          cwd,
          command: dashboardCommand(),
          insideTmux: typeof env.TMUX === "string" && env.TMUX.length > 0,
          env: dashboardEnv(cwd, env),
        });
      },
    });

    pi.on("session_start", async (_event, ctx) => {
      if (!heartbeatTarget()) return;
      const projectRoot = projectRootFrom((ctx as PiContext).cwd, env);
      await heartbeat("waiting", ctx as PiContext);
      mcpCleanup = await loadMcpTools(pi, projectRoot, { enabledServerIdsEnv: env[WORKFLOW_MCP_ENV] });
      clearHeartbeatTimers();
      heartbeatTimer = timers.setInterval(() => void heartbeat(currentState, ctx as PiContext), WORKFLOW_HEARTBEAT_INTERVAL_MS);
      startupHeartbeatTimers = STARTUP_HEARTBEAT_DELAYS_MS.map((delay) =>
        timers.setTimeout(() => void heartbeat(currentState, ctx as PiContext), delay),
      );
    });

    pi.on("agent_start", async (_event, ctx) => heartbeat("running", ctx as PiContext));
    pi.on("agent_end", async (_event, ctx) => heartbeat("waiting", ctx as PiContext));
    pi.on("session_shutdown", async (_event, ctx) => {
      let cleanupError: unknown;
      try {
        clearHeartbeatTimers();
        try {
          await mcpCleanup?.();
        } catch (error) {
          cleanupError = error;
        }
        mcpCleanup = undefined;
        await heartbeat("shutdown", ctx as PiContext);
        if (cleanupError) throw cleanupError;
      } finally {
        delete globalState[EXTENSION_KEY];
      }
    });
  };
}

async function syncExistingSession(projectRoot: string, ticketId: string, heartbeat: WorkflowHeartbeat): Promise<void> {
  await withTicketSessionLock(projectRoot, ticketId, async () => {
    const registry = await loadTicketSessionRegistry(projectRoot, ticketId);
    if (!registry.session || registry.session.id !== heartbeat.workflowSessionId) return;

    await saveTicketSessionRegistry(projectRoot, ticketId, {
      ...registry,
      session: {
        ...registry.session,
        status: sessionStatusFromHeartbeat(heartbeat.state),
        piSessionFile: heartbeat.piSessionFile ?? registry.session.piSessionFile,
        piSessionId: heartbeat.piSessionId ?? registry.session.piSessionId,
        model: heartbeat.model ?? registry.session.model,
        provider: heartbeat.provider ?? registry.session.provider,
        updatedAt: heartbeat.updatedAt,
      },
    });
  });
}

function sessionStatusFromHeartbeat(state: WorkflowHeartbeatState): WorkflowSessionStatus {
  switch (state) {
    case "shutdown":
      return "stopped";
    case "running":
      return "running";
    case "waiting":
      return "waiting";
    case "error":
      return "error";
    case "starting":
      return "starting";
  }
}

function projectRootFrom(cwd: string, env: Record<string, string | undefined>): string {
  return nonEmptyEnv(env[PROJECT_ROOT_ENV]) ?? cwd;
}

function nonEmptyEnv(value: string | undefined): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function optionalNonEmpty(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function modelName(model: unknown): string | undefined {
  if (!isRecord(model)) return undefined;
  return optionalNonEmpty(model.id) ?? optionalNonEmpty(model.name);
}

function providerName(model: unknown): string | undefined {
  if (!isRecord(model)) return undefined;
  const provider = model.provider;
  if (typeof provider === "string" && provider.trim() !== "") return provider;
  if (isRecord(provider)) return optionalNonEmpty(provider.id) ?? optionalNonEmpty(provider.name);
  return optionalNonEmpty(model.providerId) ?? optionalNonEmpty(model.providerName);
}

function activeTheme(ctx: PiContext): WorkflowActiveThemeSnapshot | undefined {
  if (ctx.hasUI === false) return undefined;
  let theme: PiTheme | undefined;
  try {
    theme = ctx.ui?.theme;
  } catch {
    return undefined;
  }
  if (!theme) return undefined;
  const tokens = activeThemeTokens(theme);
  const snapshot: WorkflowActiveThemeSnapshot = {
    name: optionalNonEmpty(theme.name),
    sourcePath: optionalNonEmpty(theme.sourcePath),
    tokens: Object.keys(tokens).length ? tokens : undefined,
  };
  return snapshot.name || snapshot.sourcePath || snapshot.tokens ? snapshot : undefined;
}

function activeThemeTokens(theme: PiTheme): Partial<Record<ThemeToken, string | number>> {
  const tokens: Partial<Record<ThemeToken, string | number>> = {};
  for (const token of THEME_TOKENS) {
    const value = themeToken(theme, token);
    if (value !== undefined) tokens[token] = value;
  }
  return tokens;
}

function themeToken(theme: PiTheme, token: ThemeToken): string | number | undefined {
  try {
    const ansi = theme.getFgAnsi?.(token);
    return ansi ? colorFromAnsi(ansi) : undefined;
  } catch {
    return undefined;
  }
}

function colorFromAnsi(ansi: string): string | number | undefined {
  if (/\u001b\[39m/.test(ansi)) return "";
  const truecolor = /\u001b\[38;2;(\d+);(\d+);(\d+)m/.exec(ansi);
  if (truecolor) {
    const rgb = truecolor.slice(1, 4).map((part) => Number(part));
    if (rgb.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)) {
      return `#${rgb.map((part) => part.toString(16).padStart(2, "0")).join("")}`;
    }
  }
  const indexed = /\u001b\[38;5;(\d+)m/.exec(ansi);
  if (indexed) {
    const value = Number(indexed[1]);
    if (Number.isInteger(value) && value >= 0 && value <= 255) return value;
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export default createWorkflowDashboardExtension();
