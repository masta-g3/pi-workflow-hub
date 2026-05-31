import assert from "node:assert/strict";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp } from "node:fs/promises";
import { test } from "node:test";
import {
  attachSessionArgs,
  configureDashboardStatusBar,
  configureTicketSessionStatusBar,
  currentTmuxClient,
  currentTmuxSession,
  hasTmux,
  inspectSwitchReturnBinding,
  killSession,
  newSession,
  restoreSwitchReturnBinding,
  sessionExists,
  sendTextToSession,
  switchClient,
  switchClientWithReturn,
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

test("killSession stops the target tmux session", async () => {
  const exec = fakeTmux(() => ({ stdout: "", stderr: "" }));

  await killSession("wf-pi-ticket-session-1", exec);

  assert.deepEqual(exec.calls, [{ command: "tmux", args: ["kill-session", "-t", "wf-pi-ticket-session-1"] }]);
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

test("configureTicketSessionStatusBar sets ticket chrome without Agent Hub actions", async () => {
  const exec = fakeTmux(() => ({ stdout: "", stderr: "" }));

  await configureTicketSessionStatusBar({ name: "wf-pi-ticket-session-1", title: "sess-002 · worker · fix #session", cwd: "/repo/example-service" }, exec);

  const args = exec.calls[0]?.args ?? [];
  const flat = args.join("\n");
  assert.doesNotMatch(flat, /pi-agent-hub|pi-hub|PI_AGENT_HUB|AGENT_HUB|alt\+r rename/);
  assert.match(flat, /ctrl\+q return/);
  assert.match(flat, /sess-002 · worker · fix ##session/);
  assert.match(flat, /example-service/);
});

test("current tmux session and client read tmux display values", async () => {
  const exec = fakeTmux((call) => {
    if (call.args.at(-1) === "#{session_name}") return { stdout: "control\n", stderr: "" };
    if (call.args.at(-1) === "#{client_name}") return { stdout: "client-1\n", stderr: "" };
    throw new Error("unexpected call");
  });

  assert.equal(await currentTmuxSession(exec), "control");
  assert.equal(await currentTmuxClient(exec), "client-1");
});

test("switchClientWithReturn binds guarded return to the explicit dashboard session", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "wf-pi-return-"));
  const exec = fakeTmux((call) => {
    if (call.args[0] === "display-message" && call.args.at(-1) === "#{session_name}") return { stdout: "other-control\n", stderr: "" };
    if (call.args[0] === "display-message" && call.args.at(-1) === "#{client_name}") return { stdout: "client-1\n", stderr: "" };
    if (call.args[0] === "list-keys") return { stdout: "bind-key -T root C-q send-prefix\n", stderr: "" };
    return { stdout: "", stderr: "" };
  });

  await switchClientWithReturn(
    {
      targetSession: "wf-pi-ticket-session-1",
      managedPrefix: "wf-pi-ticket-",
      stateDir,
      returnSession: {
        name: "wf-pi",
        cwd: "/repo/project",
        command: "'/node' '/pkg/cli.js' tui",
        env: { WF_PI_PROJECT_ROOT: "/repo/project", PI_CODING_AGENT_DIR: "/tmp/pi" },
      },
    },
    exec,
  );

  const bind = exec.calls.find((call) => call.args[0] === "bind-key");
  assert.ok(bind);
  assert.deepEqual(bind.args.slice(0, 4), ["bind-key", "-n", "C-q", "run-shell"]);
  const script = bind.args[4] ?? "";
  assert.match(script, /wf-pi-ticket-\*/);
  assert.match(script, /tmux has-session -t 'wf-pi'/);
  assert.match(script, /tmux new-session -d -s 'wf-pi' -c '\/repo\/project'/);
  assert.match(script, /WF_PI_PROJECT_ROOT/);
  assert.match(script, /\/repo\/project/);
  assert.match(script, /tmux switch-client -t 'wf-pi'/);
  assert.doesNotMatch(script, /other-control/);
  assert.deepEqual(exec.calls.at(-1), { command: "tmux", args: ["switch-client", "-c", "client-1", "-t", "wf-pi-ticket-session-1"] });

  const active = await inspectSwitchReturnBinding({ stateDir });
  assert.equal(active.active, true);
  if (active.active) {
    assert.equal(active.controlSession, "other-control");
    assert.equal(active.returnSession, "wf-pi");
    assert.equal(active.targetSession, "wf-pi-ticket-session-1");
    assert.equal(active.stale, false);
  }
});

test("restoreSwitchReturnBinding refuses a live foreign owner", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "wf-pi-return-"));
  const restorePath = join(stateDir, "previous.tmux");
  await mkdir(stateDir, { recursive: true });
  await writeFile(restorePath, "", "utf8");
  await writeFile(
    join(stateDir, "active.json"),
    `${JSON.stringify({ ownerPid: process.ppid, controlSession: "foreign", returnSession: "wf-pi", targetSession: "wf-pi-ticket-x", returnKey: "C-q", restorePath })}\n`,
    "utf8",
  );

  await assert.rejects(() => restoreSwitchReturnBinding({ stateDir, refuseLiveForeignOwner: true }, fakeTmux(() => ({ stdout: "", stderr: "" }))), /return binding is already active/);
});

test("restoreSwitchReturnBinding restores owned bindings and removes state", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "wf-pi-return-"));
  const restorePath = join(stateDir, "previous.tmux");
  await mkdir(stateDir, { recursive: true });
  await writeFile(restorePath, "bind-key -T root C-q send-prefix\n", "utf8");
  await writeFile(
    join(stateDir, "active.json"),
    `${JSON.stringify({ ownerPid: process.pid, controlSession: "control", returnSession: "wf-pi", targetSession: "wf-pi-ticket-x", returnKey: "C-q", restorePath, keyBindings: [{ key: "C-q", restorePath }] })}\n`,
    "utf8",
  );
  const exec = fakeTmux(() => ({ stdout: "", stderr: "" }));

  await restoreSwitchReturnBinding({ stateDir, onlyOwnerPid: process.pid }, exec);

  assert.deepEqual(exec.calls.map((call) => call.args[0]), ["unbind-key", "source-file"]);
  await assert.rejects(() => stat(join(stateDir, "active.json")), /ENOENT/);
  await assert.rejects(() => readFile(restorePath, "utf8"), /ENOENT/);
});

test("sendTextToSession pastes multiline text through a tmux buffer and presses enter", async () => {
  const exec = fakeTmux(() => ({ stdout: "", stderr: "" }));
  const text = "Run ONLY plan-md\nquotes 'and' unicode ✓";

  await sendTextToSession("wf-pi-ticket-session-1", text, exec);

  const buffer = `wf-pi-send-${process.pid}`;
  assert.deepEqual(exec.calls.slice(-3), [
    { command: "tmux", args: ["set-buffer", "-b", buffer, "--", text] },
    { command: "tmux", args: ["paste-buffer", "-d", "-b", buffer, "-t", "wf-pi-ticket-session-1"] },
    { command: "tmux", args: ["send-keys", "-t", "wf-pi-ticket-session-1", "Enter"] },
  ]);
});

test("sendTextToSession rejects paste failures before pressing enter", async () => {
  const exec = fakeTmux((call) => {
    if (call.args[0] === "paste-buffer") throw new Error("paste failed");
    return { stdout: "", stderr: "" };
  });

  await assert.rejects(() => sendTextToSession("wf-pi-ticket-session-1", "hello", exec), /paste failed/);
  assert.equal(exec.calls.some((call) => call.args[0] === "send-keys"), false);
});
