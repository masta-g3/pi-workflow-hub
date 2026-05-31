import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp } from "node:fs/promises";
import { test } from "node:test";
import { DASHBOARD_SESSION, dashboardEnv, openDashboard, type DashboardRunner } from "../src/app/dashboard.js";
import { PROJECT_ROOT_ENV } from "../src/core/names.js";
import type { CommandResult, TmuxExec } from "../src/core/tmux.js";

interface Call {
  command: string;
  args: string[];
}

function fakeTmux(existing = false): TmuxExec & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    async exec(command, args) {
      calls.push({ command, args });
      if (args[0] === "has-session" && !existing) throw new Error("missing");
      return { stdout: "", stderr: "" } satisfies CommandResult;
    },
  };
}

function fakeRunner(): DashboardRunner & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    async run(command, args) {
      calls.push({ command, args });
    },
  };
}

test("dashboardEnv preserves Pi agent dir, records project root, and excludes Agent Hub env", () => {
  assert.deepEqual(
    dashboardEnv("/repo/project", {
      PI_CODING_AGENT_DIR: "/tmp/pi agent",
      PI_AGENT_HUB_DIR: "/tmp/pi-agent-hub",
      PI_AGENT_HUB_SESSION_ID: "hub-session",
    }),
    {
      PI_CODING_AGENT_DIR: "/tmp/pi agent",
      [PROJECT_ROOT_ENV]: "/repo/project",
    },
  );
});

test("openDashboard creates and attaches dashboard outside tmux", async () => {
  const tmux = fakeTmux(false);
  const runner = fakeRunner();

  await openDashboard(
    {
      cwd: "/repo",
      command: "'/node' '/pkg/cli.js' tui",
      insideTmux: false,
      env: { PI_CODING_AGENT_DIR: "/tmp/pi", [PROJECT_ROOT_ENV]: "/repo", EXTRA: undefined },
    },
    tmux,
    runner,
  );

  assert.deepEqual(tmux.calls.map((call) => call.args[0]), ["has-session", "new-session", "set-option"]);
  assert.deepEqual(tmux.calls[1]?.args, [
    "new-session",
    "-d",
    "-s",
    DASHBOARD_SESSION,
    "-c",
    "/repo",
    "PI_CODING_AGENT_DIR='/tmp/pi' WF_PI_PROJECT_ROOT='/repo' '/node' '/pkg/cli.js' tui",
  ]);
  assert.deepEqual(runner.calls, [{ command: "tmux", args: ["attach-session", "-t", DASHBOARD_SESSION] }]);
});

test("openDashboard applies Pi theme tokens to dashboard tmux chrome", async () => {
  const project = await mkdtemp(join(tmpdir(), "wf-pi-dashboard-theme-"));
  await mkdir(join(project, ".pi", "themes"), { recursive: true });
  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ theme: "wf-theme" }), "utf8");
  await writeFile(join(project, ".pi", "themes", "wf-theme.json"), JSON.stringify({ colors: { text: "#111111", statusLineBg: "#eeeeee", muted: "#777777" } }), "utf8");
  const tmux = fakeTmux(true);
  const runner = fakeRunner();

  await openDashboard({ cwd: project, command: "'/node' '/pkg/cli.js' tui", insideTmux: false }, tmux, runner);

  const args = tmux.calls.find((call) => call.args[0] === "set-option")?.args.join("\n") ?? "";
  assert.match(args, /status-style\nbg=#eeeeee,fg=#111111/);
  assert.match(args, /#\[fg=#777777\]dashboard#\[default\]/);
});

test("openDashboard attaches existing dashboard outside tmux", async () => {
  const tmux = fakeTmux(true);
  const runner = fakeRunner();

  await openDashboard({ cwd: "/repo", command: "'/node' '/pkg/cli.js' tui", insideTmux: false }, tmux, runner);

  assert.deepEqual(tmux.calls.map((call) => call.args[0]), ["has-session", "set-option"]);
  assert.deepEqual(runner.calls, [{ command: "tmux", args: ["attach-session", "-t", DASHBOARD_SESSION] }]);
});

test("openDashboard creates detached dashboard then switches inside tmux", async () => {
  const tmux = fakeTmux(false);
  const runner = fakeRunner();

  await openDashboard(
    {
      cwd: "/repo",
      command: "'/node' '/pkg/cli.js' tui",
      insideTmux: true,
      env: { PI_CODING_AGENT_DIR: "/tmp/pi" },
    },
    tmux,
    runner,
  );

  assert.deepEqual(tmux.calls.map((call) => call.args[0]), ["has-session", "new-session", "set-option", "switch-client"]);
  assert.deepEqual(tmux.calls[1]?.args, [
    "new-session",
    "-d",
    "-s",
    DASHBOARD_SESSION,
    "-c",
    "/repo",
    "PI_CODING_AGENT_DIR='/tmp/pi' '/node' '/pkg/cli.js' tui",
  ]);
  assert.deepEqual(tmux.calls[3]?.args, ["switch-client", "-t", DASHBOARD_SESSION]);
  assert.deepEqual(runner.calls, []);
});

test("openDashboard switches to existing dashboard inside tmux", async () => {
  const tmux = fakeTmux(true);
  const runner = fakeRunner();

  await openDashboard({ cwd: "/repo", command: "'/node' '/pkg/cli.js' tui", insideTmux: true }, tmux, runner);

  assert.deepEqual(tmux.calls.map((call) => call.args[0]), ["has-session", "set-option", "switch-client"]);
  assert.deepEqual(runner.calls, []);
});
