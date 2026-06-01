#!/usr/bin/env node
import { access, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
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
import { doctorHasFailures, formatDoctorReport, runDoctor, type DoctorReport, type RunDoctorInput } from "./core/doctor.js";
import { DEFAULT_FEATURES_PATH, readFeaturesFile, type FeatureTicket } from "./core/features.js";
import { CLI_COMMAND } from "./core/names.js";
import { hasTmux } from "./core/tmux.js";
import { isWorkflowActionId, loadWorkflowDefinition } from "./core/workflow-actions.js";

export type OpenDashboardInput = OpenDashboardOptions;
export type RunDashboardTuiInput = DashboardTuiInput;
export type OpenTicketSessionInput = OpenTicketSessionOptions;
export type RestartTicketSessionInput = RestartTicketSessionOptions;
export type DispatchWorkflowActionInput = DispatchWorkflowActionOptions;
export type SendPromptToTicketSessionInput = SendPromptToTicketSessionOptions;
export type DoctorInput = RunDoctorInput;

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
  runDoctor(input: DoctorInput): Promise<DoctorReport>;
  readPackageVersion(cliFile: string): Promise<string>;
  print(line: string): void;
  setExitCode(code: number): void;
}

export interface CliErrorReporter {
  writeError(line: string): void;
  setExitCode(code: number): void;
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
  runDoctor,
  readPackageVersion: readPackageVersionFromCliFile,
  print(line) {
    console.log(line);
  },
  setExitCode(code) {
    process.exitCode = code;
  },
};

export async function runCli(input: CliInput, deps: CliDeps = realCliDeps): Promise<void> {
  const command = input.argv[0] ?? "dashboard";

  switch (command) {
    case "dashboard":
      await runDashboard(input, deps);
      return;
    case "tui":
      await deps.runDashboardTui({ cwd: input.cwd, dashboardCommand: cliTuiCommand({ nodePath: input.nodePath, cliPath: input.cliFile }) });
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
    case "doctor":
      await runDoctorCommand(input, deps);
      return;
    case "help":
    case "--help":
    case "-h":
      printHelp(deps);
      return;
    case "--version":
    case "-v":
      deps.print(await deps.readPackageVersion(input.cliFile));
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

export function reportCliError(error: unknown, reporter: CliErrorReporter = realCliErrorReporter): void {
  reporter.writeError(`${CLI_COMMAND}: ${errorMessage(error)}\n`);
  reporter.setExitCode(1);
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
  const definition = await loadWorkflowDefinition(input.cwd, input.env);
  if (!isWorkflowActionId(action, definition)) throw new Error(`Unknown workflow action: ${action}`);
  if (!(await deps.hasTmux())) throw new Error(`tmux is required for ticket sessions; use \`${CLI_COMMAND} tui\` to run the dashboard directly`);

  const result = await deps.dispatchWorkflowAction({
    cwd: input.cwd,
    ticketId,
    action,
    confirmed: input.argv.includes("--yes"),
    env: input.env,
  });
  deps.print(result.sent ? `sent ${result.action} to ${result.tmuxSession}` : `not sent: ${result.reason}`);
}

async function runDoctorCommand(input: CliInput, deps: CliDeps): Promise<void> {
  const report = await deps.runDoctor({ cwd: input.cwd, cliFile: input.cliFile });
  for (const line of formatDoctorReport(report)) deps.print(line);
  if (doctorHasFailures(report)) deps.setExitCode(1);
}

async function runOpenArtifactPath(
  cwd: string,
  ticketId: string | undefined,
  actionId: "open-plan" | "open-archive",
  deps: CliDeps,
): Promise<void> {
  if (!ticketId) throw new Error(`${actionId} requires a ticket id`);

  const featuresPath = join(cwd, DEFAULT_FEATURES_PATH);
  const features = await readFeaturesWithProjectDiagnostic(featuresPath, deps);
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
  ${CLI_COMMAND} doctor       diagnose project, package, tmux, Pi, and ticket-session prerequisites
  ${CLI_COMMAND} --version    print version
  ${CLI_COMMAND} help         show this help
`);
}

async function readFeaturesWithProjectDiagnostic(path: string, deps: CliDeps): Promise<FeatureTicket[]> {
  try {
    return await deps.readFeaturesFile(path);
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      throw new Error(`No ${DEFAULT_FEATURES_PATH} found; run ${CLI_COMMAND} from a project checkout with ${DEFAULT_FEATURES_PATH}`);
    }
    throw error;
  }
}

async function readPackageVersionFromCliFile(cliFile: string): Promise<string> {
  const packageJsonPath = await findPackageJson(dirname(resolve(cliFile)));
  const json = JSON.parse(await readFile(packageJsonPath, "utf8")) as { version?: unknown };
  if (typeof json.version !== "string" || json.version.trim() === "") throw new Error(`Invalid package version in ${packageJsonPath}`);
  return json.version;
}

async function findPackageJson(startDir: string): Promise<string> {
  let current = startDir;
  while (true) {
    const candidate = join(current, "package.json");
    try {
      await access(candidate);
      return candidate;
    } catch (error) {
      if (!isNodeError(error) || error.code !== "ENOENT") throw error;
    }
    const parent = dirname(current);
    if (parent === current) throw new Error(`Unable to find package.json from ${startDir}`);
    current = parent;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

const realCliErrorReporter: CliErrorReporter = {
  writeError(line) {
    process.stderr.write(line);
  },
  setExitCode(code) {
    process.exitCode = code;
  },
};

function currentCliFile(): string {
  return fileURLToPath(import.meta.url);
}

function isCliEntrypoint(metaUrl: string, argvFile: string | undefined): boolean {
  return argvFile !== undefined && resolve(argvFile) === fileURLToPath(metaUrl);
}

if (isCliEntrypoint(import.meta.url, process.argv[1])) {
  await main().catch(reportCliError);
}
