import assert from "node:assert/strict";
import { test } from "node:test";
import {
  attachSessionArgs,
  configureDashboardStatusBar,
  hasTmux,
  newSession,
  sessionExists,
  switchClient,
  type CommandResult,
  type TmuxExec,
} from "../src/core/tmux.js";

interface Call {
  command: string;
  args: string[];
}

function fakeTmux(handler: (call: Call) => CommandResult | Promise<CommandResult>): TmuxExec & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    async exec(command, args) {
      const call = { command, args };
      calls.push(call);
      return handler(call);
    },
  };
}

test("hasTmux probes tmux version and maps failures to false", async () => {
  const available = fakeTmux(() => ({ stdout: "tmux 3.5\n", stderr: "" }));
  assert.equal(await hasTmux(available), true);
  assert.deepEqual(available.calls, [{ command: "tmux", args: ["-V"] }]);

  const missing = fakeTmux(() => {
    throw new Error("missing tmux");
  });
  assert.equal(await hasTmux(missing), false);
});

test("sessionExists checks a target session and maps misses to false", async () => {
  const existing = fakeTmux(() => ({ stdout: "", stderr: "" }));
  assert.equal(await sessionExists("wf-pi", existing), true);
  assert.deepEqual(existing.calls, [{ command: "tmux", args: ["has-session", "-t", "wf-pi"] }]);

  const missing = fakeTmux(() => {
    throw new Error("can't find session");
  });
  assert.equal(await sessionExists("wf-pi", missing), false);
});

test("newSession creates a detached session with quoted env assignments", async () => {
  const exec = fakeTmux(() => ({ stdout: "", stderr: "" }));

  await newSession(
    {
      name: "wf-pi",
      cwd: "/repo/project",
      command: "'/opt/node bin/node' '/repo/wf-pi/dist/cli.js' tui",
      env: {
        PI_CODING_AGENT_DIR: "/tmp/pi agent",
        WF_PI_PROJECT_ROOT: "/repo/owner's/project",
      },
    },
    exec,
  );

  assert.deepEqual(exec.calls, [
    {
      command: "tmux",
      args: [
        "new-session",
        "-d",
        "-s",
        "wf-pi",
        "-c",
        "/repo/project",
        "PI_CODING_AGENT_DIR='/tmp/pi agent' WF_PI_PROJECT_ROOT='/repo/owner'\\''s/project' '/opt/node bin/node' '/repo/wf-pi/dist/cli.js' tui",
      ],
    },
  ]);
});

test("switchClient switches to the target session", async () => {
  const exec = fakeTmux(() => ({ stdout: "", stderr: "" }));

  await switchClient("wf-pi", exec);

  assert.deepEqual(exec.calls, [{ command: "tmux", args: ["switch-client", "-t", "wf-pi"] }]);
});

test("attachSessionArgs centralizes outside-tmux attach arguments", () => {
  assert.deepEqual(attachSessionArgs("wf-pi"), ["attach-session", "-t", "wf-pi"]);
});

test("configureDashboardStatusBar sets dashboard chrome", async () => {
  const exec = fakeTmux(() => ({ stdout: "", stderr: "" }));

  await configureDashboardStatusBar({ name: "wf-pi", cwd: "/repo/example-service" }, exec);

  const statusArgs = exec.calls.map((call) => call.args);
  assert.doesNotMatch(statusArgs.flat().join("\n"), /pi-agent-hub|pi-hub|PI_AGENT_HUB|AGENT_HUB|alt\+r rename/);
  assert.deepEqual(statusArgs, [
    [
      "set-option",
      "-t",
      "wf-pi",
      "status",
      "on",
      ";",
      "set-option",
      "-t",
      "wf-pi",
      "status-style",
      "bg=#1a1b26,fg=#a9b1d6",
      ";",
      "set-option",
      "-t",
      "wf-pi",
      "status-left",
      "",
      ";",
      "set-option",
      "-t",
      "wf-pi",
      "status-right",
      "#[fg=#565f89]dashboard#[default] │ 📁 example-service ",
      ";",
      "set-option",
      "-t",
      "wf-pi",
      "status-right-length",
      "100",
      ";",
      "set-option",
      "-t",
      "wf-pi",
      "window-status-style",
      "fg=#a9b1d6,bg=#1a1b26",
      ";",
      "set-option",
      "-t",
      "wf-pi",
      "window-status-current-style",
      "fg=#a9b1d6,bg=#1a1b26",
      ";",
      "set-option",
      "-t",
      "wf-pi",
      "window-status-format",
      " #I:#W#F ",
      ";",
      "set-option",
      "-t",
      "wf-pi",
      "window-status-current-format",
      " #I:#W#F ",
    ],
  ]);
});

test("configureDashboardStatusBar applies theme colors and escapes tmux format markers", async () => {
  const exec = fakeTmux(() => ({ stdout: "", stderr: "" }));

  await configureDashboardStatusBar(
    { name: "wf-pi", cwd: "/repo/proj#ect", theme: { text: "#111111", border: 240, dim: "445566" } },
    exec,
  );

  const args = exec.calls[0]?.args.join("\n") ?? "";
  assert.match(args, /status-style\nbg=colour240,fg=#111111/);
  assert.match(args, /#\[fg=#445566\]dashboard#\[default\] │ 📁 proj##ect /);
  assert.match(args, /window-status-current-style\nfg=#111111,bg=colour240/);
});
