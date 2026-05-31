import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp } from "node:fs/promises";
import { test } from "node:test";
import { runCli, type CliDeps, type OpenDashboardInput, type OpenTicketSessionInput } from "../src/cli.js";
import { readTicketArtifactInventory } from "../src/core/artifacts.js";
import { readFeaturesFile } from "../src/core/features.js";
import { PROJECT_ROOT_ENV } from "../src/core/names.js";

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

function deps(overrides: Partial<CliDeps> = {}): CliDeps & { dashboards: OpenDashboardInput[]; ticketSessions: OpenTicketSessionInput[]; output: string[] } {
  const dashboards: OpenDashboardInput[] = [];
  const ticketSessions: OpenTicketSessionInput[] = [];
  const output: string[] = [];
  return {
    dashboards,
    ticketSessions,
    output,
    async hasTmux() {
      return true;
    },
    async openDashboard(input) {
      dashboards.push(input);
    },
    async openTicketSession(input) {
      ticketSessions.push(input);
    },
    readFeaturesFile,
    readTicketArtifactInventory,
    print(line) {
      output.push(line);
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

test("tui command runs the direct placeholder against the provided cwd", async () => {
  const project = await tempProject();
  const fake = deps();

  await runCli({ argv: ["tui"], cwd: project, env: {}, nodePath: "/node", cliFile: "/cli.js" }, fake);

  assert.deepEqual(fake.dashboards, []);
  assert.deepEqual(fake.output, [
    `wf-pi-extension: 1 ticket(s) in ${join(project, "agent-work", "features.yaml")}`,
    "Dashboard TUI will be implemented in the first feature epic.",
  ]);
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
  assert.match(fake.output.join("\n"), /wf-pi open-ticket <ticket-id>/);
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
