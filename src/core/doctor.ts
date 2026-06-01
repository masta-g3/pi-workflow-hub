import { execFile } from "node:child_process";
import { access, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { DEFAULT_FEATURES_PATH, readFeaturesFile, type FeatureTicket } from "./features.js";
import { loadTicketSessionRegistry, readWorkflowHeartbeat, type WorkflowHeartbeat, type WorkflowSessionRecord, type WorkflowSessionStatus } from "./registry.js";
import { WORKFLOW_HEARTBEAT_STALE_MS } from "./subagent-jobs.js";
import { sessionExists, type TmuxExec } from "./tmux.js";

export type DoctorStatus = "ok" | "warn" | "fail" | "skip";
export type DoctorArea = "features" | "build" | "tmux" | "pi" | "session";

export interface DoctorCheck {
  status: DoctorStatus;
  area: DoctorArea;
  message: string;
}

export interface DoctorReport {
  checks: DoctorCheck[];
}

export interface RunDoctorInput {
  cwd: string;
  cliFile: string;
  now?: number;
  exec?: TmuxExec;
}

interface FeatureCheckResult {
  tickets: FeatureTicket[];
  checks: DoctorCheck[];
}

interface CommandCheckResult {
  available: boolean;
  check: DoctorCheck;
}

const execFileAsync = promisify(execFile);
const REQUIRED_PACKAGE_FILES = ["dist/cli.js", "dist/src/index.js", "dist/src/index.d.ts", "dist/src/extension/index.js"];
const LIVE_SESSION_STATUSES = new Set<WorkflowSessionStatus>(["starting", "running", "waiting", "idle"]);
const DOCTOR_COMMAND_TIMEOUT_MS = 2_000;

const doctorExec: TmuxExec = {
  async exec(command, args) {
    try {
      const result = await execFileAsync(command, args, { encoding: "utf8", timeout: DOCTOR_COMMAND_TIMEOUT_MS });
      return { stdout: result.stdout, stderr: result.stderr };
    } catch (error) {
      if (typeof error === "object" && error !== null && "stdout" in error && "stderr" in error) {
        const failed = error as { stdout: string; stderr: string; message: string; killed?: boolean };
        const reason = failed.killed ? `timed out after ${DOCTOR_COMMAND_TIMEOUT_MS}ms` : failed.stderr || failed.message;
        throw new Error(`${command} ${args.join(" ")} failed: ${reason}`);
      }
      throw error;
    }
  },
};

export async function runDoctor(input: RunDoctorInput): Promise<DoctorReport> {
  const cwd = resolve(input.cwd);
  const exec = input.exec ?? doctorExec;
  const now = input.now ?? Date.now();
  const checks: DoctorCheck[] = [];

  const featureResult = await checkFeatures(cwd);
  checks.push(...featureResult.checks);
  checks.push(await checkBuild(input.cliFile));

  const tmux = await checkCommand(exec, "tmux", ["-V"], "tmux", "tmux is not available on PATH", "install tmux or use wf-pi tui for the direct dashboard");
  checks.push(tmux.check);

  const pi = await checkCommand(exec, "pi", ["--version"], "pi", "pi is not available on PATH", "install Pi and ensure `pi` is available before opening ticket sessions");
  checks.push(pi.check);

  if (featureResult.tickets.length > 0) {
    checks.push(...(await checkSessions(cwd, featureResult.tickets, tmux.available, exec, now)));
  }

  return { checks };
}

export function doctorHasFailures(report: DoctorReport): boolean {
  return report.checks.some((check) => check.status === "fail");
}

export function formatDoctorReport(report: DoctorReport): string[] {
  return ["wf-pi doctor", ...report.checks.map((check) => `${check.status.padEnd(4)} ${check.area.padEnd(8)} ${check.message}`)];
}

async function checkFeatures(cwd: string): Promise<FeatureCheckResult> {
  const path = join(cwd, DEFAULT_FEATURES_PATH);
  try {
    const tickets = await readFeaturesFile(path);
    return {
      tickets,
      checks: [{ status: "ok", area: "features", message: `parsed ${tickets.length} ticket${tickets.length === 1 ? "" : "s"} from ${DEFAULT_FEATURES_PATH}` }],
    };
  } catch (error) {
    return {
      tickets: [],
      checks: [{ status: "fail", area: "features", message: `${errorMessage(error)}; fix ${DEFAULT_FEATURES_PATH} before using wf-pi dashboard/session commands` }],
    };
  }
}

async function checkBuild(cliFile: string): Promise<DoctorCheck> {
  let packageRoot: string;
  let manifest: { name?: unknown; bin?: Record<string, unknown>; main?: unknown; types?: unknown; pi?: { extensions?: unknown } };

  try {
    packageRoot = await findPackageRoot(dirname(resolve(cliFile)));
    manifest = JSON.parse(await readFile(join(packageRoot, "package.json"), "utf8")) as typeof manifest;
  } catch (error) {
    return { status: "fail", area: "build", message: `unable to inspect wf-pi package from ${cliFile}: ${errorMessage(error)}; rebuild or reinstall pi-workflow-hub` };
  }

  const manifestProblems = packageManifestProblems(manifest);
  if (manifestProblems.length > 0) {
    return { status: "fail", area: "build", message: `invalid package manifest in ${packageRoot}: ${manifestProblems.join(", ")}; restore package.json and run npm run build` };
  }

  const missing: string[] = [];
  for (const path of REQUIRED_PACKAGE_FILES) {
    if (!(await fileExists(join(packageRoot, path)))) missing.push(path);
  }

  if (missing.length > 0) {
    return { status: "fail", area: "build", message: `missing ${missing.join(", ")} under ${packageRoot}; run npm run build in a source checkout or reinstall pi-workflow-hub` };
  }

  return { status: "ok", area: "build", message: `found wf-pi package files under ${packageRoot}` };
}

function packageManifestProblems(manifest: { bin?: Record<string, unknown>; main?: unknown; types?: unknown; pi?: { extensions?: unknown } }): string[] {
  const problems: string[] = [];
  if (manifest.bin?.["wf-pi"] !== "dist/cli.js") problems.push('bin["wf-pi"] must be dist/cli.js');
  if (manifest.main !== "dist/src/index.js") problems.push("main must be dist/src/index.js");
  if (manifest.types !== "dist/src/index.d.ts") problems.push("types must be dist/src/index.d.ts");
  if (!Array.isArray(manifest.pi?.extensions) || !manifest.pi.extensions.includes("dist/src/extension/index.js")) problems.push("pi.extensions must include dist/src/extension/index.js");
  return problems;
}

async function checkCommand(
  exec: TmuxExec,
  command: string,
  args: string[],
  area: "tmux" | "pi",
  unavailable: string,
  remediation: string,
): Promise<CommandCheckResult> {
  try {
    const result = await exec.exec(command, args);
    const version = firstLine(result.stdout) || firstLine(result.stderr) || `${command} responded`;
    return { available: true, check: { status: "ok", area, message: version } };
  } catch (error) {
    return { available: false, check: { status: "fail", area, message: `${unavailable}: ${errorMessage(error)}; ${remediation}` } };
  }
}

async function checkSessions(cwd: string, tickets: FeatureTicket[], tmuxAvailable: boolean, exec: TmuxExec, now: number): Promise<DoctorCheck[]> {
  const checks: DoctorCheck[] = [];
  let registered = 0;
  let skippedTmux = false;

  for (const ticket of tickets) {
    const heartbeat = await readTicketHeartbeat(cwd, ticket.id, checks);
    let session: WorkflowSessionRecord | null;
    try {
      session = (await loadTicketSessionRegistry(cwd, ticket.id)).session;
    } catch (error) {
      checks.push({ status: "fail", area: "session", message: `${ticket.id} registry unreadable: ${errorMessage(error)}; fix or remove the ticket session registry` });
      continue;
    }

    if (heartbeat === false) continue;
    if (!session) continue;
    registered += 1;

    if (!LIVE_SESSION_STATUSES.has(session.status)) continue;

    if (!tmuxAvailable) {
      if (!skippedTmux) {
        checks.push({ status: "skip", area: "session", message: "tmux unavailable; session liveness not checked" });
        skippedTmux = true;
      }
    } else if (!(await sessionExists(session.tmuxSession, exec))) {
      checks.push({ status: "warn", area: "session", message: `${ticket.id} registry points at missing tmux session ${session.tmuxSession}; run wf-pi restart-ticket ${ticket.id} resume or wf-pi restart-ticket ${ticket.id} new` });
    }

    const matchingHeartbeat = heartbeat?.workflowSessionId === session.id ? heartbeat : undefined;
    if (!matchingHeartbeat) {
      checks.push({ status: "warn", area: "session", message: `${ticket.id} has no matching heartbeat for ${session.id}; run wf-pi restart-ticket ${ticket.id} resume or wf-pi restart-ticket ${ticket.id} new` });
    } else if (matchingHeartbeat.state !== "shutdown" && now - matchingHeartbeat.updatedAt > WORKFLOW_HEARTBEAT_STALE_MS) {
      checks.push({ status: "warn", area: "session", message: `${ticket.id} heartbeat is stale (${formatAge(now - matchingHeartbeat.updatedAt)}); run wf-pi restart-ticket ${ticket.id} resume or wf-pi restart-ticket ${ticket.id} new` });
    }
  }

  const hasSessionIssue = checks.some((check) => check.area === "session" && check.status !== "ok");
  if (registered === 0) {
    if (!hasSessionIssue) checks.push({ status: "ok", area: "session", message: "no ticket sessions registered" });
  } else if (!hasSessionIssue) {
    checks.push({ status: "ok", area: "session", message: `checked ${registered} ticket session${registered === 1 ? "" : "s"}` });
  }

  return checks;
}

async function readTicketHeartbeat(cwd: string, ticketId: string, checks: DoctorCheck[]): Promise<WorkflowHeartbeat | undefined | false> {
  try {
    return await readWorkflowHeartbeat(cwd, ticketId);
  } catch (error) {
    checks.push({ status: "fail", area: "session", message: `${ticketId} heartbeat unreadable: ${errorMessage(error)}; fix or remove the ticket heartbeat` });
    return false;
  }
}

async function findPackageRoot(startDir: string): Promise<string> {
  let current = startDir;
  while (true) {
    const candidate = join(current, "package.json");
    if (await fileExists(candidate)) return current;
    const parent = dirname(current);
    if (parent === current) throw new Error(`Unable to find package.json from ${startDir}`);
    current = parent;
  }
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function firstLine(value: string): string {
  return value.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? "";
}

function formatAge(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1_000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
