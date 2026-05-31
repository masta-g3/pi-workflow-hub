import { execFile } from "node:child_process";
import { basename } from "node:path";
import { promisify } from "node:util";
import { tmuxChromeFromTheme, type ChromeThemeTokens } from "./chrome.js";

const execFileAsync = promisify(execFile);

export interface CommandResult {
  stdout: string;
  stderr: string;
}

export interface TmuxExec {
  exec(command: string, args: string[]): Promise<CommandResult>;
}

export const realTmuxExec: TmuxExec = {
  async exec(command, args) {
    try {
      const result = await execFileAsync(command, args, { encoding: "utf8" });
      return { stdout: result.stdout, stderr: result.stderr };
    } catch (error) {
      if (typeof error === "object" && error !== null && "stdout" in error && "stderr" in error) {
        const failed = error as { stdout: string; stderr: string; message: string };
        throw new Error(`${command} ${args.join(" ")} failed: ${failed.stderr || failed.message}`);
      }
      throw error;
    }
  },
};

export async function hasTmux(exec: TmuxExec = realTmuxExec): Promise<boolean> {
  try {
    await exec.exec("tmux", ["-V"]);
    return true;
  } catch {
    return false;
  }
}

export async function sessionExists(name: string, exec: TmuxExec = realTmuxExec): Promise<boolean> {
  try {
    await exec.exec("tmux", ["has-session", "-t", name]);
    return true;
  } catch {
    return false;
  }
}

export async function newSession(
  options: {
    name: string;
    cwd: string;
    command: string;
    env?: Record<string, string>;
  },
  exec: TmuxExec = realTmuxExec,
): Promise<void> {
  const assignments = Object.entries(options.env ?? {}).map(([key, value]) => `${key}=${shellQuote(value)}`);
  const command = [...assignments, options.command].join(" ");
  await exec.exec("tmux", ["new-session", "-d", "-s", options.name, "-c", options.cwd, command]);
}

export async function switchClient(name: string, exec: TmuxExec = realTmuxExec): Promise<void> {
  await exec.exec("tmux", ["switch-client", "-t", name]);
}

export function attachSessionArgs(name: string): string[] {
  return ["attach-session", "-t", name];
}

export async function configureDashboardStatusBar(
  options: {
    name: string;
    cwd: string;
    theme?: ChromeThemeTokens;
  },
  exec: TmuxExec = realTmuxExec,
): Promise<void> {
  const chrome = tmuxChromeFromTheme(options.theme);
  const statusRight = `#[fg=${chrome.hintColor}]dashboard#[default] │ 📁 ${tmuxFormatText(projectDisplayName(options.cwd))} `;
  await exec.exec("tmux", [
    "set-option",
    "-t",
    options.name,
    "status",
    "on",
    ";",
    "set-option",
    "-t",
    options.name,
    "status-style",
    chrome.statusStyle,
    ";",
    "set-option",
    "-t",
    options.name,
    "status-left",
    "",
    ";",
    "set-option",
    "-t",
    options.name,
    "status-right",
    statusRight,
    ";",
    "set-option",
    "-t",
    options.name,
    "status-right-length",
    "100",
    ";",
    "set-option",
    "-t",
    options.name,
    "window-status-style",
    chrome.windowStatusStyle,
    ";",
    "set-option",
    "-t",
    options.name,
    "window-status-current-style",
    chrome.windowStatusCurrentStyle,
    ";",
    "set-option",
    "-t",
    options.name,
    "window-status-format",
    " #I:#W#F ",
    ";",
    "set-option",
    "-t",
    options.name,
    "window-status-current-format",
    " #I:#W#F ",
  ]);
}

function projectDisplayName(cwd: string): string {
  return basename(cwd) || "~";
}

function tmuxFormatText(value: string): string {
  return value.replaceAll("#", "##");
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}
