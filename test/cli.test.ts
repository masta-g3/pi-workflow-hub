import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp } from "node:fs/promises";
import { test } from "node:test";
import {
  reportCliError,
  runCli,
  type CliDeps,
  type DoctorInput,
  type DispatchWorkflowActionInput,
  type SendPromptToTicketSessionInput,
  type OpenDashboardInput,
  type OpenTicketSessionInput,
  type RestartTicketSessionInput,
  type RunDashboardTuiInput,
} from "../src/cli.js";
import type { DoctorReport } from "../src/core/doctor.js";
import { readTicketArtifactInventory } from "../src/core/artifacts.js";
import { readFeaturesFile } from "../src/core/features.js";
import { PROJECT_ROOT_ENV } from "../src/core/names.js";
import { createWorkflowProjectFixture, writeHistory, writePlan } from "./fixtures/project.js";

const packageVersion = JSON.parse(readFileSync("package.json", "utf8")).version as string;

async function tempProject(features = `- id: infra-004
  status: in_progress
  description: Build launcher
  priority: 1
  depends_on: []
`): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "wf-pi-cli-"));
  await mkdir(join(dir, "agent-work"), { recursive: true });
  await writeFile(join(dir, "agent-work", "features.yaml"), features, "utf8");
  return dir;
}

function deps(overrides: Partial<CliDeps> = {}): CliDeps & { dashboards: OpenDashboardInput[]; tuiRuns: RunDashboardTuiInput[]; ticketSessions: OpenTicketSessionInput[]; restarts: RestartTicketSessionInput[]; dispatches: DispatchWorkflowActionInput[]; sends: SendPromptToTicketSessionInput[]; doctors: DoctorInput[]; output: string[]; exitCodes: number[] } {
  const dashboards: OpenDashboardInput[] = [];
  const tuiRuns: RunDashboardTuiInput[] = [];
  const ticketSessions: OpenTicketSessionInput[] = [];
  const restarts: RestartTicketSessionInput[] = [];
  const dispatches: DispatchWorkflowActionInput[] = [];
  const sends: SendPromptToTicketSessionInput[] = [];
  const doctors: DoctorInput[] = [];
  const output: string[] = [];
  const exitCodes: number[] = [];
  return {
    dashboards,
    tuiRuns,
    ticketSessions,
    restarts,
    dispatches,
    sends,
    doctors,
    output,
    exitCodes,
    async hasTmux() {
      return true;
    },
    async openDashboard(input) {
      dashboards.push(input);
    },
    async runDashboardTui(input) {
      tuiRuns.push(input);
    },
    async openTicketSession(input) {
      ticketSessions.push(input);
    },
    async restartTicketSession(input) {
      restarts.push(input);
    },
    async dispatchWorkflowAction(input) {
      dispatches.push(input);
      return { sent: true, ticketId: input.ticketId, action: input.action, tmuxSession: "wf-pi-ticket-session-1", prompt: "prompt" };
    },
    async sendPromptToTicketSession(input) {
      sends.push(input);
      return { sent: true, ticketId: input.ticketId, tmuxSession: "wf-pi-ticket-session-1", prompt: input.prompt.trim() };
    },
    readFeaturesFile,
    readTicketArtifactInventory,
    async runDoctor(input) {
      doctors.push(input);
      return { checks: [{ status: "ok", area: "features", message: "fixture doctor ok" }] } satisfies DoctorReport;
    },
    async readPackageVersion() {
      return packageVersion;
    },
    print(line) {
      output.push(line);
    },
    setExitCode(code) {
      exitCodes.push(code);
    },
    ...overrides,
  };
}

test("default command opens the dashboard", async () => {
  const project = await tempProject();
  const fake = deps();

  await runCli(
    { argv: [], cwd: project, env: { PI_CODING_AGENT_DIR: "/tmp/pi" }, nodePath: "/opt/node bin/node", cliFile: "/pkg/wf-pi/dist/cli's.js" },
    fake,
  );

  assert.equal(fake.dashboards.length, 1);
  assert.deepEqual(fake.dashboards[0], {
    cwd: project,
    command: "'/opt/node bin/node' '/pkg/wf-pi/dist/cli'\"'\"'s.js' tui",
    insideTmux: false,
    env: { PI_CODING_AGENT_DIR: "/tmp/pi", [PROJECT_ROOT_ENV]: project },
  });
});

test("dashboard command detects inside tmux", async () => {
  const project = await tempProject();
  const fake = deps();

  await runCli({ argv: ["dashboard"], cwd: project, env: { TMUX: "/tmp/tmux" }, nodePath: "/node", cliFile: "/cli.js" }, fake);

  assert.equal(fake.dashboards[0]?.insideTmux, true);
});

test("tui command runs the direct dashboard TUI against the provided cwd", async () => {
  const project = await tempProject();
  const fake = deps();

  await runCli({ argv: ["tui"], cwd: project, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake);

  assert.deepEqual(fake.dashboards, []);
  assert.deepEqual(fake.tuiRuns, [{ cwd: project, dashboardCommand: "'/node' '/cli.js' tui" }]);
  assert.deepEqual(fake.output, []);
});

test("version aliases print package version without tmux", async () => {
  const fake = deps({
    async hasTmux() {
      throw new Error("should not check tmux");
    },
  });

  await runCli({ argv: ["--version"], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake);
  await runCli({ argv: ["-v"], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake);

  assert.deepEqual(fake.output, [packageVersion, packageVersion]);
});

test("help prints usage without tmux", async () => {
  const fake = deps({
    async hasTmux() {
      throw new Error("should not check tmux");
    },
  });

  await runCli({ argv: ["help"], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake);

  assert.match(fake.output.join("\n"), /wf-pi/);
  assert.match(fake.output.join("\n"), /wf-pi tui/);
  assert.match(fake.output.join("\n"), /wf-pi open-plan <ticket-id>/);
  assert.match(fake.output.join("\n"), /wf-pi open-archive <ticket-id>/);
  assert.match(fake.output.join("\n"), /wf-pi --version/);
  assert.match(fake.output.join("\n"), /wf-pi open-ticket <ticket-id>/);
  assert.match(fake.output.join("\n"), /wf-pi restart-ticket <ticket-id> <resume\|new>/);
  assert.match(fake.output.join("\n"), /wf-pi dispatch <ticket-id> <action> \[--yes\]/);
  assert.match(fake.output.join("\n"), /wf-pi send <ticket-id> <prompt\.\.\.>/);
  assert.match(fake.output.join("\n"), /wf-pi doctor/);
});

test("doctor command prints report without tmux preflight", async () => {
  const fake = deps({
    async hasTmux() {
      throw new Error("should not check tmux before doctor");
    },
  });

  await runCli({ argv: ["doctor"], cwd: "/repo/project", env: {}, nodePath: "/node", cliFile: "/pkg/dist/src/cli.js" }, fake);

  assert.deepEqual(fake.doctors, [{ cwd: "/repo/project", cliFile: "/pkg/dist/src/cli.js" }]);
  assert.deepEqual(fake.output, ["wf-pi doctor", "ok   features fixture doctor ok"]);
  assert.deepEqual(fake.exitCodes, []);
});

test("doctor command sets exit code on diagnostic failures", async () => {
  const fake = deps({
    async runDoctor(input) {
      fake.doctors.push(input);
      return { checks: [{ status: "fail", area: "tmux", message: "tmux is missing" }] };
    },
  });

  await runCli({ argv: ["doctor"], cwd: "/repo/project", env: {}, nodePath: "/node", cliFile: "/pkg/dist/src/cli.js" }, fake);

  assert.deepEqual(fake.output, ["wf-pi doctor", "fail tmux     tmux is missing"]);
  assert.deepEqual(fake.exitCodes, [1]);
});

test("open-plan and open-archive print resolved artifact paths without opening anything", async () => {
  const project = await tempProject(`- id: flow-006
  status: done
  description: Archive outcome work
  priority: 1
  depends_on: []
  plan_file: agent-work/history/20260531_flow-006.md
`);
  await mkdir(join(project, "agent-work", "plans"), { recursive: true });
  await mkdir(join(project, "agent-work", "history"), { recursive: true });
  await writeFile(join(project, "agent-work", "plans", "flow-006.md"), "# plan\n");
  await writeFile(join(project, "agent-work", "history", "20260531_flow-006.md"), "# archive\n");
  const fake = deps({
    async hasTmux() {
      throw new Error("should not check tmux");
    },
  });

  await runCli({ argv: ["open-plan", "flow-006"], cwd: project, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake);
  await runCli({ argv: ["open-archive", "flow-006"], cwd: project, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake);

  assert.deepEqual(fake.dashboards, []);
  assert.deepEqual(fake.output, ["agent-work/plans/flow-006.md", "agent-work/history/20260531_flow-006.md"]);
});

test("open artifact commands report a clear missing project diagnostic", async () => {
  const project = await mkdtemp(join(tmpdir(), "wf-pi-cli-empty-"));
  const fake = deps();

  await assert.rejects(
    () => runCli({ argv: ["open-plan", "flow-006"], cwd: project, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /No agent-work\/features\.yaml found.*run wf-pi from a project checkout/s,
  );
  await assert.rejects(
    () => runCli({ argv: ["open-archive", "flow-006"], cwd: project, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /No agent-work\/features\.yaml found.*run wf-pi from a project checkout/s,
  );
});

test("CLI entrypoint error reporting is concise", () => {
  const errors: string[] = [];
  let exitCode = 0;

  reportCliError(new Error("Unknown command: nope"), {
    writeError(line) {
      errors.push(line);
    },
    setExitCode(code) {
      exitCode = code;
    },
  });

  assert.equal(exitCode, 1);
  assert.deepEqual(errors, ["wf-pi: Unknown command: nope\n"]);
});

test("open artifact commands report unknown tickets and disabled actions", async () => {
  const project = await tempProject(`- id: flow-006
  status: pending
  description: No artifacts yet
  priority: 1
  depends_on: []
`);
  const fake = deps();

  await assert.rejects(
    () => runCli({ argv: ["open-plan", "missing-001"], cwd: project, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /Unknown ticket: missing-001/,
  );
  await assert.rejects(
    () => runCli({ argv: ["open-archive", "flow-006"], cwd: project, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /open-archive flow-006: no archive linked/,
  );
  await assert.rejects(
    () => runCli({ argv: ["open-plan"], cwd: project, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /open-plan requires a ticket id/,
  );
});

test("dashboard command reports missing tmux with tui guidance", async () => {
  const fake = deps({
    async hasTmux() {
      return false;
    },
  });

  await assert.rejects(
    () => runCli({ argv: ["dashboard"], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /tmux is required.*wf-pi tui/,
  );
  assert.deepEqual(fake.dashboards, []);
});

test("open-ticket command opens ticket session outside tmux", async () => {
  const project = await tempProject();
  const fake = deps();

  await runCli(
    { argv: ["open-ticket", "infra-004"], cwd: project, env: { PI_CODING_AGENT_DIR: "/tmp/pi" }, nodePath: "/node", cliFile: "/cli.js" },
    fake,
  );

  assert.deepEqual(fake.ticketSessions, [
    {
      cwd: project,
      ticketId: "infra-004",
      insideTmux: false,
      dashboardCommand: "'/node' '/cli.js' tui",
      env: { PI_CODING_AGENT_DIR: "/tmp/pi" },
    },
  ]);
});

test("open-ticket command detects inside tmux", async () => {
  const project = await tempProject();
  const fake = deps();

  await runCli({ argv: ["open-ticket", "infra-004"], cwd: project, env: { TMUX: "/tmp/tmux" }, nodePath: "/node", cliFile: "/cli.js" }, fake);

  assert.equal(fake.ticketSessions[0]?.insideTmux, true);
});

test("open-ticket command validates args and tmux availability", async () => {
  const fake = deps({
    async hasTmux() {
      return false;
    },
  });

  await assert.rejects(
    () => runCli({ argv: ["open-ticket"], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /open-ticket requires a ticket id/,
  );
  await assert.rejects(
    () => runCli({ argv: ["open-ticket", "sess-002"], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /tmux is required.*wf-pi tui/,
  );
  assert.deepEqual(fake.ticketSessions, []);
});

test("restart-ticket command restarts a ticket session with an explicit mode", async () => {
  const project = await tempProject();
  const fake = deps();

  await runCli(
    { argv: ["restart-ticket", "infra-004", "resume"], cwd: project, env: { PI_CODING_AGENT_DIR: "/tmp/pi" }, nodePath: "/node", cliFile: "/cli.js" },
    fake,
  );
  await runCli({ argv: ["restart-ticket", "infra-004", "new"], cwd: project, env: { TMUX: "/tmp/tmux" }, nodePath: "/node", cliFile: "/cli.js" }, fake);
  await runCli({ argv: ["restart-ticket", "infra-004", "new-conversation"], cwd: project, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake);

  assert.deepEqual(fake.restarts, [
    {
      cwd: project,
      ticketId: "infra-004",
      mode: "resume",
      insideTmux: false,
      dashboardCommand: "'/node' '/cli.js' tui",
      env: { PI_CODING_AGENT_DIR: "/tmp/pi" },
    },
    {
      cwd: project,
      ticketId: "infra-004",
      mode: "new-conversation",
      insideTmux: true,
      dashboardCommand: "'/node' '/cli.js' tui",
      env: { TMUX: "/tmp/tmux" },
    },
    {
      cwd: project,
      ticketId: "infra-004",
      mode: "new-conversation",
      insideTmux: false,
      dashboardCommand: "'/node' '/cli.js' tui",
      env: {},
    },
  ]);
});

test("restart-ticket command validates args, mode, and tmux availability", async () => {
  const fake = deps({
    async hasTmux() {
      return false;
    },
  });

  await assert.rejects(
    () => runCli({ argv: ["restart-ticket"], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /restart-ticket requires a ticket id and mode/,
  );
  await assert.rejects(
    () => runCli({ argv: ["restart-ticket", "sess-003", "unknown"], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /Unknown restart-ticket mode: unknown/,
  );
  await assert.rejects(
    () => runCli({ argv: ["restart-ticket", "sess-003", "resume"], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /tmux is required.*wf-pi tui/,
  );
  assert.deepEqual(fake.restarts, []);
});


test("fixture CLI flows dispatch actions and resolve workflow artifacts", async (t) => {
  const { projectRoot, tickets, cleanup } = await createWorkflowProjectFixture();
  t.after(cleanup);
  await writePlan(projectRoot, tickets.readyAction, "# planner plan\n");
  await writeHistory(projectRoot, "agent-work/history/20260531_tui-001.md", "# tui history\n");
  const fake = deps();

  await runCli({ argv: ["dispatch", tickets.readyAction, "plan-md"], cwd: projectRoot, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake);
  await runCli({ argv: ["send", tickets.activeSession, "please", "sync"], cwd: projectRoot, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake);
  await runCli({ argv: ["open-plan", tickets.readyAction], cwd: projectRoot, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake);
  await runCli({ argv: ["open-archive", tickets.completedTui], cwd: projectRoot, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake);

  assert.deepEqual(fake.dispatches, [{ cwd: projectRoot, ticketId: tickets.readyAction, action: "plan-md", confirmed: false, env: {} }]);
  assert.deepEqual(fake.sends, [{ cwd: projectRoot, ticketId: tickets.activeSession, prompt: "please sync" }]);
  assert.deepEqual(fake.output, [
    "sent plan-md to wf-pi-ticket-session-1",
    "sent prompt to wf-pi-ticket-session-1",
    "agent-work/plans/planner-001.md",
    "agent-work/history/20260531_tui-001.md",
  ]);
});

test("dispatch command sends a workflow action to the selected ticket session", async () => {
  const project = await tempProject();
  const fake = deps();

  await runCli({ argv: ["dispatch", "infra-004", "execute"], cwd: project, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake);

  assert.deepEqual(fake.dispatches, [{ cwd: project, ticketId: "infra-004", action: "execute", confirmed: false, env: {} }]);
  assert.deepEqual(fake.output, ["sent execute to wf-pi-ticket-session-1"]);
});

test("dispatch command accepts configured custom workflow actions", async () => {
  const project = await tempProject();
  await writeFile(join(project, "agent-work", "workflow.json"), JSON.stringify({ version: 1, actions: [{ id: "ship", skill: "ship-it", label: "ship", short: "SH" }] }), "utf8");
  const fake = deps();

  await runCli({ argv: ["dispatch", "infra-004", "ship"], cwd: project, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake);

  assert.deepEqual(fake.dispatches, [{ cwd: project, ticketId: "infra-004", action: "ship", confirmed: false, env: {} }]);
  assert.deepEqual(fake.output, ["sent ship to wf-pi-ticket-session-1"]);
});

test("dispatch command forwards explicit confirmation", async () => {
  const project = await tempProject();
  const fake = deps();

  await runCli({ argv: ["dispatch", "infra-004", "commit", "--yes"], cwd: project, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake);

  assert.deepEqual(fake.dispatches, [{ cwd: project, ticketId: "infra-004", action: "commit", confirmed: true, env: {} }]);
});

test("dispatch command reports not-sent reasons and validates args", async () => {
  const fake = deps({
    async dispatchWorkflowAction(input) {
      return { sent: false, ticketId: input.ticketId, action: input.action, reason: "confirmation-required" };
    },
  });

  await runCli({ argv: ["dispatch", "infra-004", "commit"], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake);
  assert.deepEqual(fake.output, ["not sent: confirmation-required"]);

  await assert.rejects(
    () => runCli({ argv: ["dispatch"], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /dispatch requires a ticket id and action/,
  );
  await assert.rejects(
    () => runCli({ argv: ["dispatch", "infra-004", "unknown"], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /Unknown workflow action: unknown/,
  );
});

test("dispatch command requires tmux", async () => {
  const fake = deps({
    async hasTmux() {
      return false;
    },
  });

  await assert.rejects(
    () => runCli({ argv: ["dispatch", "infra-004", "execute"], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /tmux is required.*wf-pi tui/,
  );
  assert.deepEqual(fake.dispatches, []);
});

test("send command sends a direct prompt to a ticket session", async () => {
  const project = await tempProject();
  const fake = deps();

  await runCli({ argv: ["send", "infra-004", "fix", "the", "bug"], cwd: project, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake);

  assert.deepEqual(fake.sends, [{ cwd: project, ticketId: "infra-004", prompt: "fix the bug" }]);
  assert.deepEqual(fake.output, ["sent prompt to wf-pi-ticket-session-1"]);
});

test("send command reports not-sent reasons and validates args before tmux checks", async () => {
  const fake = deps({
    async hasTmux() {
      throw new Error("should not check tmux for invalid args");
    },
    async sendPromptToTicketSession(input) {
      return { sent: false, ticketId: input.ticketId, reason: "session-not-live", status: "stopped" };
    },
  });

  await assert.rejects(
    () => runCli({ argv: ["send"], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /send requires a ticket id and prompt/,
  );
  await assert.rejects(
    () => runCli({ argv: ["send", "infra-004", "  "], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /send requires a non-empty prompt/,
  );
  await assert.rejects(
    () => runCli({ argv: ["send", "infra-004", "hello\nthere"], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /send requires a one-line prompt/,
  );
  assert.deepEqual(fake.sends, []);

  const sendableFake = deps({
    async sendPromptToTicketSession(input) {
      return { sent: false, ticketId: input.ticketId, reason: "session-not-live", status: "stopped" };
    },
  });
  await runCli({ argv: ["send", "infra-004", "hello"], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, sendableFake);
  assert.deepEqual(sendableFake.output, ["not sent: session-not-live (stopped)"]);
});

test("send command requires tmux", async () => {
  const fake = deps({
    async hasTmux() {
      return false;
    },
  });

  await assert.rejects(
    () => runCli({ argv: ["send", "infra-004", "hello"], cwd: "/repo", env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake),
    /tmux is required.*wf-pi tui/,
  );
  assert.deepEqual(fake.sends, []);
});
