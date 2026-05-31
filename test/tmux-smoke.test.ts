import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  configureTicketSessionStatusBar,
  hasTmux,
  killSession,
  newSession,
  sendTextToSession,
  sessionExists,
  type CommandResult,
  type TmuxExec,
} from "../src/core/tmux.js";

const enabled = process.env.WF_PI_TMUX_SMOKE === "1";

const timeoutExec: TmuxExec = {
  exec(command, args) {
    return new Promise<CommandResult>((resolve, reject) => {
      execFile(command, args, { encoding: "utf8", timeout: 2_000 }, (error, stdout, stderr) => {
        if (error) {
          reject(new Error(`${command} ${args.join(" ")} failed: ${stderr || error.message}`));
          return;
        }
        resolve({ stdout, stderr });
      });
    });
  },
};

test(
  "tmux smoke: create, configure, send, and kill a managed session",
  { skip: enabled ? false : "set WF_PI_TMUX_SMOKE=1", timeout: 7_500 },
  async () => {
    assert.equal(await hasTmux(timeoutExec), true, "tmux is required for WF_PI_TMUX_SMOKE=1");
    const cwd = await mkdtemp(join(tmpdir(), "wf-pi-tmux-smoke-"));
    const name = `wf-pi-ticket-smoke-${process.pid}-${Date.now()}`;

    try {
      await newSession({ name, cwd, command: "cat" }, timeoutExec);
      assert.equal(await sessionExists(name, timeoutExec), true);
      await configureTicketSessionStatusBar({ name, title: "smoke-000 · tmux smoke", cwd }, timeoutExec);
      await sendTextToSession(name, "wf-pi smoke", timeoutExec);
      assert.equal(await sessionExists(name, timeoutExec), true);
    } finally {
      await killSession(name, timeoutExec).catch(() => undefined);
      await rm(cwd, { recursive: true, force: true });
    }
  },
);
