import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp } from "node:fs/promises";
import { test } from "node:test";
import { runCli, type CliDeps, type OpenDashboardInput } from "../src/cli.js";
import { readFeaturesFile } from "../src/core/features.js";
import { PROJECT_ROOT_ENV } from "../src/core/names.js";

async function tempProject(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "wf-pi-cli-"));
  await mkdir(join(dir, "agent-work"), { recursive: true });
  await writeFile(
    join(dir, "agent-work", "features.yaml"),
    `- id: infra-004
  status: in_progress
  description: Build launcher
  priority: 1
  depends_on: []
`,
    "utf8",
  );
  return dir;
}

function deps(overrides: Partial<CliDeps> = {}): CliDeps & { dashboards: OpenDashboardInput[]; output: string[] } {
  const dashboards: OpenDashboardInput[] = [];
  const output: string[] = [];
  return {
    dashboards,
    output,
    async hasTmux() {
      return true;
    },
    async openDashboard(input) {
      dashboards.push(input);
    },
    readFeaturesFile,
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
