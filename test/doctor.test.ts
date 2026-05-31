import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { doctorHasFailures, formatDoctorReport, runDoctor } from "../src/core/doctor.js";
import { ticketHeartbeatPath, ticketSessionPath } from "../src/core/paths.js";
import { WORKFLOW_HEARTBEAT_STALE_MS } from "../src/core/subagent-jobs.js";
import type { CommandResult, TmuxExec } from "../src/core/tmux.js";
import { createWorkflowProjectFixture, writeHeartbeat, writeSession } from "./fixtures/project.js";

interface Call {
  command: string;
  args: string[];
}

function fakeExec(handler: (call: Call) => CommandResult | Promise<CommandResult>): TmuxExec & { calls: Call[] } {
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

async function packageFixture(options: { missingExtension?: boolean; badManifest?: boolean } = {}): Promise<{ root: string; cliFile: string }> {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-package-"));
  const manifest = {
    name: "wf-pi-extension",
    bin: { "wf-pi": options.badManifest ? "bin/wf-pi.js" : "dist/cli.js" },
    main: "dist/src/index.js",
    types: "dist/src/index.d.ts",
    pi: { extensions: ["dist/src/extension/index.js"] },
  };
  await writeFile(join(root, "package.json"), `${JSON.stringify(manifest)}\n`, "utf8");
  await writePackageFile(root, "dist/cli.js");
  await writePackageFile(root, "dist/src/cli.js");
  await writePackageFile(root, "dist/src/index.js");
  await writePackageFile(root, "dist/src/index.d.ts");
  if (!options.missingExtension) await writePackageFile(root, "dist/src/extension/index.js");
  return { root, cliFile: join(root, "dist", "src", "cli.js") };
}

async function writePackageFile(root: string, relativePath: string): Promise<void> {
  const path = join(root, relativePath);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, "// fixture\n", "utf8");
}

function standardExec(existingSessions = new Set<string>()): TmuxExec & { calls: Call[] } {
  return fakeExec((call) => {
    if (call.command === "tmux" && call.args[0] === "-V") return { stdout: "tmux 3.5a\n", stderr: "" };
    if (call.command === "pi" && call.args[0] === "--version") return { stdout: "0.78.0\n", stderr: "" };
    if (call.command === "tmux" && call.args[0] === "has-session") {
      if (existingSessions.has(call.args[2] ?? "")) return { stdout: "", stderr: "" };
      throw new Error("can't find session");
    }
    throw new Error(`unexpected command: ${call.command} ${call.args.join(" ")}`);
  });
}

test("runDoctor reports healthy project, package, commands, and no registered sessions", async () => {
  const fixture = await createWorkflowProjectFixture();
  const pkg = await packageFixture();
  const exec = standardExec();

  const report = await runDoctor({ cwd: fixture.projectRoot, cliFile: pkg.cliFile, exec, now: 2_000 });

  assert.equal(doctorHasFailures(report), false);
  assert.deepEqual(report.checks.map((check) => [check.status, check.area]), [
    ["ok", "features"],
    ["ok", "build"],
    ["ok", "tmux"],
    ["ok", "pi"],
    ["ok", "session"],
  ]);
  assert.match(formatDoctorReport(report).join("\n"), /wf-pi doctor\nok\s+features\s+parsed/);
  assert.deepEqual(exec.calls.map((call) => `${call.command} ${call.args.join(" ")}`), ["tmux -V", "pi --version"]);
  await fixture.cleanup();
});

test("runDoctor converts invalid features and missing package files into failures", async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), "wf-pi-doctor-bad-"));
  await mkdir(join(projectRoot, "agent-work"), { recursive: true });
  await writeFile(join(projectRoot, "agent-work", "features.yaml"), "not: a sequence\n", "utf8");
  const pkg = await packageFixture({ missingExtension: true });

  const report = await runDoctor({ cwd: projectRoot, cliFile: pkg.cliFile, exec: standardExec() });

  assert.equal(doctorHasFailures(report), true);
  assert.match(report.checks.find((check) => check.area === "features")?.message ?? "", /must be a root-level sequence.*fix agent-work\/features.yaml/s);
  assert.match(report.checks.find((check) => check.area === "build")?.message ?? "", /missing dist\/src\/extension\/index\.js.*npm run build/s);
});

test("runDoctor checks build files relative to cliFile package root, not project cwd", async () => {
  const fixture = await createWorkflowProjectFixture();
  const pkg = await packageFixture();

  const report = await runDoctor({ cwd: fixture.projectRoot, cliFile: pkg.cliFile, exec: standardExec() });

  assert.match(report.checks.find((check) => check.area === "build")?.message ?? "", new RegExp(pkg.root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  await fixture.cleanup();
});

test("runDoctor reports missing tmux and Pi without throwing", async () => {
  const fixture = await createWorkflowProjectFixture();
  const pkg = await packageFixture();
  const exec = fakeExec((call) => {
    if (call.command === "tmux" && call.args[0] === "-V") throw new Error("missing tmux");
    if (call.command === "pi" && call.args[0] === "--version") throw new Error("missing pi");
    throw new Error("unexpected");
  });

  const report = await runDoctor({ cwd: fixture.projectRoot, cliFile: pkg.cliFile, exec });

  assert.equal(doctorHasFailures(report), true);
  assert.match(report.checks.find((check) => check.area === "tmux")?.message ?? "", /install tmux|wf-pi tui/);
  assert.match(report.checks.find((check) => check.area === "pi")?.message ?? "", /install Pi/);
  await fixture.cleanup();
});

test("runDoctor warns when live registry points at a missing tmux session", async () => {
  const fixture = await createWorkflowProjectFixture();
  const pkg = await packageFixture();
  const session = await writeSession(fixture.projectRoot, fixture.tickets.activeSession, { sessionId: "doctor-missing", status: "running", now: 10_000 });
  await writeHeartbeat(fixture.projectRoot, fixture.tickets.activeSession, session, { updatedAt: 10_000 });

  const report = await runDoctor({ cwd: fixture.projectRoot, cliFile: pkg.cliFile, exec: standardExec(), now: 10_000 });

  assert.match(report.checks.find((check) => check.area === "session" && check.status === "warn")?.message ?? "", /missing tmux session.*restart-ticket/s);
  await fixture.cleanup();
});

test("runDoctor accepts existing live session with matching fresh heartbeat", async () => {
  const fixture = await createWorkflowProjectFixture();
  const pkg = await packageFixture();
  const session = await writeSession(fixture.projectRoot, fixture.tickets.activeSession, { sessionId: "doctor-existing", status: "waiting", now: 10_000 });
  await writeHeartbeat(fixture.projectRoot, fixture.tickets.activeSession, session, { updatedAt: 10_000 });

  const report = await runDoctor({ cwd: fixture.projectRoot, cliFile: pkg.cliFile, exec: standardExec(new Set([session.tmuxSession])), now: 10_000 });

  assert.equal(report.checks.some((check) => check.area === "session" && check.status === "warn"), false);
  assert.match(report.checks.find((check) => check.area === "session" && check.status === "ok")?.message ?? "", /checked 1 ticket session/);
  await fixture.cleanup();
});

test("runDoctor treats mismatched or stale heartbeat as a session warning", async () => {
  const fixture = await createWorkflowProjectFixture();
  const pkg = await packageFixture();
  const session = await writeSession(fixture.projectRoot, fixture.tickets.activeSession, { sessionId: "doctor-stale", status: "running", now: 10_000 });
  await writeHeartbeat(fixture.projectRoot, fixture.tickets.activeSession, { id: "other-session" }, { updatedAt: 10_000 });

  const mismatched = await runDoctor({ cwd: fixture.projectRoot, cliFile: pkg.cliFile, exec: standardExec(new Set([session.tmuxSession])), now: 10_000 });
  assert.match(mismatched.checks.find((check) => check.area === "session" && check.status === "warn")?.message ?? "", /no matching heartbeat/);

  await writeHeartbeat(fixture.projectRoot, fixture.tickets.activeSession, session, { updatedAt: 10_000 - WORKFLOW_HEARTBEAT_STALE_MS - 1 });
  const stale = await runDoctor({ cwd: fixture.projectRoot, cliFile: pkg.cliFile, exec: standardExec(new Set([session.tmuxSession])), now: 10_000 });
  assert.match(stale.checks.find((check) => check.area === "session" && check.status === "warn")?.message ?? "", /heartbeat is stale/);
  await fixture.cleanup();
});

test("runDoctor skips session liveness once when tmux is unavailable", async () => {
  const fixture = await createWorkflowProjectFixture();
  const pkg = await packageFixture();
  const first = await writeSession(fixture.projectRoot, fixture.tickets.activeSession, { sessionId: "doctor-skip-1", status: "running", now: 10_000 });
  const second = await writeSession(fixture.projectRoot, fixture.tickets.readyAction, { sessionId: "doctor-skip-2", status: "waiting", now: 10_000 });
  await writeHeartbeat(fixture.projectRoot, fixture.tickets.activeSession, first, { updatedAt: 10_000 });
  await writeHeartbeat(fixture.projectRoot, fixture.tickets.readyAction, second, { updatedAt: 10_000 });
  const exec = fakeExec((call) => {
    if (call.command === "tmux" && call.args[0] === "-V") throw new Error("missing tmux");
    if (call.command === "pi" && call.args[0] === "--version") return { stdout: "0.78.0\n", stderr: "" };
    throw new Error("should not call has-session when tmux is missing");
  });

  const report = await runDoctor({ cwd: fixture.projectRoot, cliFile: pkg.cliFile, exec, now: 10_000 });

  assert.equal(report.checks.filter((check) => check.area === "session" && check.status === "skip").length, 1);
  assert.equal(exec.calls.some((call) => call.args[0] === "has-session"), false);
  await fixture.cleanup();
});

test("runDoctor reports corrupt registry or heartbeat files as session failures", async () => {
  const fixture = await createWorkflowProjectFixture();
  const pkg = await packageFixture();
  await mkdir(dirname(ticketSessionPath(fixture.projectRoot, fixture.tickets.activeSession)), { recursive: true });
  await writeFile(ticketSessionPath(fixture.projectRoot, fixture.tickets.activeSession), "{broken", "utf8");
  await mkdir(dirname(ticketHeartbeatPath(fixture.projectRoot, fixture.tickets.activeSession)), { recursive: true });
  await writeFile(ticketHeartbeatPath(fixture.projectRoot, fixture.tickets.activeSession), "{broken", "utf8");

  const registryFailure = await runDoctor({ cwd: fixture.projectRoot, cliFile: pkg.cliFile, exec: standardExec(), now: 10_000 });
  assert.match(registryFailure.checks.find((check) => check.area === "session" && check.status === "fail" && /registry unreadable/.test(check.message))?.message ?? "", /registry unreadable/);
  assert.match(registryFailure.checks.find((check) => check.area === "session" && check.status === "fail" && /heartbeat unreadable/.test(check.message))?.message ?? "", /heartbeat unreadable/);

  const session = await writeSession(fixture.projectRoot, fixture.tickets.activeSession, { sessionId: "doctor-corrupt-heartbeat", status: "running", now: 10_000 });
  await writeFile(ticketHeartbeatPath(fixture.projectRoot, fixture.tickets.activeSession), "{broken", "utf8");

  const heartbeatFailure = await runDoctor({ cwd: fixture.projectRoot, cliFile: pkg.cliFile, exec: standardExec(new Set([session.tmuxSession])), now: 10_000 });
  assert.match(heartbeatFailure.checks.find((check) => check.area === "session" && check.status === "fail")?.message ?? "", /heartbeat unreadable/);
  await fixture.cleanup();
});

test("runDoctor reports corrupt heartbeat files even without a live session", async () => {
  const fixture = await createWorkflowProjectFixture();
  const pkg = await packageFixture();
  await mkdir(dirname(ticketHeartbeatPath(fixture.projectRoot, fixture.tickets.readyAction)), { recursive: true });
  await writeFile(ticketHeartbeatPath(fixture.projectRoot, fixture.tickets.readyAction), "{broken", "utf8");

  const report = await runDoctor({ cwd: fixture.projectRoot, cliFile: pkg.cliFile, exec: standardExec(), now: 10_000 });

  assert.match(report.checks.find((check) => check.area === "session" && check.status === "fail")?.message ?? "", /heartbeat unreadable/);
  assert.equal(report.checks.some((check) => check.area === "session" && check.status === "ok"), false);
  await fixture.cleanup();
});
