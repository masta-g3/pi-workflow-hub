#!/usr/bin/env node
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openDashboard, dashboardEnv, type OpenDashboardOptions } from "./app/dashboard.js";
import { runDashboardTui, type RunDashboardTuiInput as DashboardTuiInput } from "./app/dashboard-tui.js";
import { openTicketSession, restartTicketSession, type OpenTicketSessionOptions, type RestartTicketSessionOptions } from "./app/ticket-session.js";
import {
  dispatchWorkflowAction,
  type DispatchWorkflowActionOptions,
  type DispatchWorkflowActionResult,
} from "./app/workflow-dispatch.js";
import {
  sendPromptToTicketSession,
  type SendPromptToTicketSessionOptions,
  type SendPromptToTicketSessionResult,
} from "./app/session-send.js";
import { cliTuiCommand } from "./core/cli-command.js";
import { readTicketArtifactInventory, resolveTicketArtifactActions, type TicketArtifactInventory } from "./core/artifacts.js";
import { DEFAULT_FEATURES_PATH, readFeaturesFile, type FeatureTicket } from "./core/features.js";
import { CLI_COMMAND } from "./core/names.js";
import { hasTmux } from "./core/tmux.js";
import { isWorkflowActionId } from "./core/workflow-actions.js";

export type OpenDashboardInput = OpenDashboardOptions;
export type RunDashboardTuiInput = DashboardTuiInput;
export type OpenTicketSessionInput = OpenTicketSessionOptions;
export type RestartTicketSessionInput = RestartTicketSessionOptions;
export type DispatchWorkflowActionInput = DispatchWorkflowActionOptions;
export type SendPromptToTicketSessionInput = SendPromptToTicketSessionOptions;

export interface CliInput {
  argv: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  nodePath: string;
  cliFile: string;
}

export interface CliDeps {
  hasTmux(): Promise<boolean>;
  openDashboard(input: OpenDashboardInput): Promise<void>;
  runDashboardTui(input: RunDashboardTuiInput): Promise<void>;
  openTicketSession(input: OpenTicketSessionInput): Promise<unknown>;
  restartTicketSession(input: RestartTicketSessionInput): Promise<unknown>;
  dispatchWorkflowAction(input: DispatchWorkflowActionInput): Promise<DispatchWorkflowActionResult>;
  sendPromptToTicketSession(input: SendPromptToTicketSessionInput): Promise<SendPromptToTicketSessionResult>;
  readFeaturesFile(path: string): Promise<FeatureTicket[]>;
  readTicketArtifactInventory(cwd: string, ticket: Pick<FeatureTicket, "id" | "plan_file">): Promise<TicketArtifactInventory>;
  print(line: string): void;
}

const realCliDeps: CliDeps = {
  hasTmux,
  openDashboard,
  runDashboardTui,
  openTicketSession,
  restartTicketSession,
  dispatchWorkflowAction,
  sendPromptToTicketSession,
  readFeaturesFile,
  readTicketArtifactInventory,
  print(line) {
    console.log(line);
  },
};

export async function runCli(input: CliInput, deps: CliDeps = realCliDeps): Promise<void> {
  const command = input.argv[0] ?? "dashboard";

  switch (command) {
    case "dashboard":
      await runDashboard(input, deps);
      return;
    case "tui":
      await deps.runDashboardTui({ cwd: input.cwd });
      return;
    case "open-plan":
      await runOpenArtifactPath(input.cwd, input.argv[1], "open-plan", deps);
      return;
    case "open-archive":
      await runOpenArtifactPath(input.cwd, input.argv[1], "open-archive", deps);
      return;
    case "open-ticket":
      await runOpenTicket(input, deps);
      return;
    case "restart-ticket":
      await runRestartTicket(input, deps);
      return;
    case "dispatch":
      await runDispatch(input, deps);
      return;
    case "send":
      await runSend(input, deps);
      return;
    case "help":
    case "--help":
    case "-h":
      printHelp(deps);
      return;
    default:
      throw new Error(`Unknown command: ${command}`);
  }
}

export async function main(): Promise<void> {
  await runCli({
    argv: process.argv.slice(2),
    cwd: process.cwd(),
    env: process.env,
    nodePath: process.execPath,
    cliFile: currentCliFile(),
  });
}

async function runDashboard(input: CliInput, deps: CliDeps): Promise<void> {
  if (!(await deps.hasTmux())) throw new Error(`tmux is required for the dashboard session; use \`${CLI_COMMAND} tui\` to run directly`);

  await deps.openDashboard({
    cwd: input.cwd,
    command: cliTuiCommand({ nodePath: input.nodePath, cliPath: input.cliFile }),
    insideTmux: Boolean(input.env.TMUX),
    env: dashboardEnv(input.cwd, input.env),
  });
}

async function runOpenTicket(input: CliInput, deps: CliDeps): Promise<void> {
  const ticketId = input.argv[1];
  if (!ticketId) throw new Error("open-ticket requires a ticket id");
  if (!(await deps.hasTmux())) throw new Error(`tmux is required for ticket sessions; use \`${CLI_COMMAND} tui\` to run the dashboard directly`);

  await deps.openTicketSession({
    cwd: input.cwd,
    ticketId,
    insideTmux: Boolean(input.env.TMUX),
    dashboardCommand: cliTuiCommand({ nodePath: input.nodePath, cliPath: input.cliFile }),
    env: input.env,
  });
}

async function runRestartTicket(input: CliInput, deps: CliDeps): Promise<void> {
  const ticketId = input.argv[1];
  const mode = restartTicketMode(input.argv[2]);
  if (!ticketId || !mode) throw new Error("restart-ticket requires a ticket id and mode: resume or new");
  if (!(await deps.hasTmux())) throw new Error(`tmux is required for ticket sessions; use \`${CLI_COMMAND} tui\` to run the dashboard directly`);

  await deps.restartTicketSession({
    cwd: input.cwd,
    ticketId,
    mode,
    insideTmux: Boolean(input.env.TMUX),
    dashboardCommand: cliTuiCommand({ nodePath: input.nodePath, cliPath: input.cliFile }),
    env: input.env,
  });
}

async function runSend(input: CliInput, deps: CliDeps): Promise<void> {
  const ticketId = input.argv[1];
  const prompt = input.argv.slice(2).join(" ").trim();
  if (!ticketId || input.argv.length < 3) throw new Error("send requires a ticket id and prompt");
  if (!prompt) throw new Error("send requires a non-empty prompt");
  if (/[\r\n]/.test(prompt)) throw new Error("send requires a one-line prompt");
  if (!(await deps.hasTmux())) throw new Error(`tmux is required for ticket sessions; use \`${CLI_COMMAND} tui\` to run the dashboard directly`);

  const result = await deps.sendPromptToTicketSession({ cwd: input.cwd, ticketId, prompt });
  deps.print(result.sent ? `sent prompt to ${result.tmuxSession}` : `not sent: ${result.reason}${result.status ? ` (${result.status})` : ""}`);
}

async function runDispatch(input: CliInput, deps: CliDeps): Promise<void> {
  const ticketId = input.argv[1];
  const action = input.argv[2];
  if (!ticketId || !action) throw new Error("dispatch requires a ticket id and action");
  if (!isWorkflowActionId(action)) throw new Error(`Unknown workflow action: ${action}`);
  if (!(await deps.hasTmux())) throw new Error(`tmux is required for ticket sessions; use \`${CLI_COMMAND} tui\` to run the dashboard directly`);

  const result = await deps.dispatchWorkflowAction({
    cwd: input.cwd,
    ticketId,
    action,
    confirmed: input.argv.includes("--yes"),
  });
  deps.print(result.sent ? `sent ${result.action} to ${result.tmuxSession}` : `not sent: ${result.reason}`);
}

async function runOpenArtifactPath(
  cwd: string,
  ticketId: string | undefined,
  actionId: "open-plan" | "open-archive",
  deps: CliDeps,
): Promise<void> {
  if (!ticketId) throw new Error(`${actionId} requires a ticket id`);

  const features = await deps.readFeaturesFile(join(cwd, DEFAULT_FEATURES_PATH));
  const ticket = features.find((item) => item.id === ticketId);
  if (!ticket) throw new Error(`Unknown ticket: ${ticketId}`);

  const inventory = await deps.readTicketArtifactInventory(cwd, ticket);
  const action = resolveTicketArtifactActions(inventory).find((item) => item.id === actionId);
  if (!action?.enabled || !action.path) throw new Error(`${actionId} ${ticketId}: ${action?.disabledReason ?? "no artifact target"}`);

  deps.print(action.path);
}

function restartTicketMode(value: string | undefined): RestartTicketSessionOptions["mode"] | undefined {
  if (value === "resume") return "resume";
  if (value === "new" || value === "new-conversation") return "new-conversation";
  if (value === undefined) return undefined;
  throw new Error(`Unknown restart-ticket mode: ${value}`);
}

function printHelp(deps: CliDeps): void {
  deps.print(`${CLI_COMMAND}

Usage:
  ${CLI_COMMAND}              open dashboard tmux session
  ${CLI_COMMAND} dashboard    open dashboard tmux session
  ${CLI_COMMAND} tui          run dashboard directly in this terminal
  ${CLI_COMMAND} open-ticket <ticket-id>    open or attach the ticket Pi tmux session
  ${CLI_COMMAND} restart-ticket <ticket-id> <resume|new>  restart a ticket session, resuming or starting a new conversation
  ${CLI_COMMAND} dispatch <ticket-id> <action> [--yes]  send workflow action to a live ticket session
  ${CLI_COMMAND} send <ticket-id> <prompt...>  send a one-line prompt to a live ticket session
  ${CLI_COMMAND} open-plan <ticket-id>      print resolved active plan path
  ${CLI_COMMAND} open-archive <ticket-id>   print resolved archive path
  ${CLI_COMMAND} help         show this help
`);
}

function currentCliFile(): string {
  return fileURLToPath(import.meta.url);
}

function isCliEntrypoint(metaUrl: string, argvFile: string | undefined): boolean {
  return argvFile !== undefined && resolve(argvFile) === fileURLToPath(metaUrl);
}

if (isCliEntrypoint(import.meta.url, process.argv[1])) {
  await main();
}
