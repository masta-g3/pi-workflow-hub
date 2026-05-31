import assert from "node:assert/strict";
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
