import { spawn } from "node:child_process";
import { DASHBOARD_SESSION_NAME, PROJECT_ROOT_ENV } from "../core/names.js";
import {
  attachSessionArgs,
  configureDashboardStatusBar,
  newSession,
  realTmuxExec,
  sessionExists,
  switchClient,
  type TmuxExec,
} from "../core/tmux.js";
import { loadDashboardTheme } from "../tui/theme.js";

export const DASHBOARD_SESSION = DASHBOARD_SESSION_NAME;

export interface OpenDashboardOptions {
  cwd: string;
  command: string;
  insideTmux: boolean;
  env?: Record<string, string | undefined>;
}

export interface DashboardRunner {
  run(command: string, args: string[]): Promise<void>;
}

export const realDashboardRunner: DashboardRunner = {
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

export async function openDashboard(
  options: OpenDashboardOptions,
  exec: TmuxExec = realTmuxExec,
  runner: DashboardRunner = realDashboardRunner,
): Promise<void> {
  const exists = await sessionExists(DASHBOARD_SESSION, exec);

  if (!exists) {
    await newSession(
      {
        name: DASHBOARD_SESSION,
        cwd: options.cwd,
        command: options.command,
        env: compactEnv(options.env),
      },
      exec,
    );
  }

  const theme = await loadDashboardTheme({ cwd: options.cwd, env: { ...process.env, ...options.env } });
  await configureDashboardStatusBar({ name: DASHBOARD_SESSION, cwd: options.cwd, theme }, exec);

  if (options.insideTmux) {
    await switchClient(DASHBOARD_SESSION, exec);
    return;
  }

  await runner.run("tmux", attachSessionArgs(DASHBOARD_SESSION));
}

export function dashboardEnv(cwd: string, env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  return compactEnv({
    PI_CODING_AGENT_DIR: env.PI_CODING_AGENT_DIR,
    [PROJECT_ROOT_ENV]: cwd,
  });
}

function compactEnv(env: Record<string, string | undefined> | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(env ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}
