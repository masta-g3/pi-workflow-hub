import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(fileURLToPath(new URL("..", import.meta.url)));
const manifest = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
const packageLock = JSON.parse(readFileSync(join(repoRoot, "package-lock.json"), "utf8"));
const tmp = mkdtempSync(join(tmpdir(), "wf-pi-package-smoke-"));
const keepTemp = process.env.WF_PI_KEEP_PACKAGE_SMOKE_TMP === "1";

try {
  const binDir = join(tmp, "bin");
  mkdirSync(binDir, { recursive: true });
  writeFakeExecutable(binDir, "tmux", fakeTmuxSource());
  writeFakeExecutable(binDir, "pi", fakePiSource());

  const env = { ...process.env, PATH: `${binDir}:${process.env.PATH ?? ""}` };
  const packOutput = execFileSync("npm", ["pack", "--pack-destination", tmp, "--json"], { cwd: repoRoot, env, encoding: "utf8" });
  const pack = JSON.parse(packOutput);
  const tarball = join(tmp, basename(pack[0]?.filename ?? ""));
  assert.match(tarball, /pi-workflow-hub-.*\.tgz$/);

  const projectRoot = join(tmp, "project");
  cpSync(join(repoRoot, "examples", "demo-workflow"), projectRoot, { recursive: true });

  execFileSync("npm", ["install", "--no-audit", "--no-fund", "--ignore-scripts", "--save-exact", "--package-lock=false", tarball, ...directRuntimeDependencySpecs()], {
    cwd: projectRoot,
    env,
    stdio: "pipe",
  });

  const wfPi = join(projectRoot, "node_modules", ".bin", "wf-pi");
  const help = run(wfPi, ["help"], projectRoot, env);
  assert.match(help, /wf-pi open-plan <ticket-id>/);

  const version = run(wfPi, ["--version"], projectRoot, env).trim();
  assert.equal(version, manifest.version);

  const planPath = run(wfPi, ["open-plan", "demo-002"], projectRoot, env).trim();
  assert.equal(planPath, "agent-work/plans/demo-002.md");

  const doctor = run(wfPi, ["doctor"], projectRoot, env);
  assert.match(doctor, /ok\s+features\s+parsed 4 tickets/);
  assert.match(doctor, /ok\s+build\s+/);
  assert.match(doctor, /ok\s+tmux\s+tmux 3\.5a/);
  assert.match(doctor, /ok\s+pi\s+0\.78\.0/);

  console.log(`package smoke passed: ${tarball}`);
} finally {
  if (!keepTemp) rmSync(tmp, { recursive: true, force: true });
  else console.log(`kept package smoke temp dir: ${tmp}`);
}

function directRuntimeDependencySpecs() {
  const names = new Set([...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.peerDependencies ?? {})]);
  return [...names].sort().map((name) => {
    const version = packageLock.packages?.[`node_modules/${name}`]?.version;
    assert.equal(typeof version, "string", `missing locked package version: ${name}`);
    return `${name}@${version}`;
  });
}

function run(command, args, cwd, env) {
  return execFileSync(command, args, { cwd, env, encoding: "utf8" });
}

function writeFakeExecutable(dir, name, source) {
  writeFileSync(join(dir, name), source, { encoding: "utf8", mode: 0o755 });
  chmodSync(join(dir, name), 0o755);
}

function fakeTmuxSource() {
  return `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === "-V") {
  console.log("tmux 3.5a");
  process.exit(0);
}
if (args[0] === "has-session") process.exit(1);
console.error(\`unexpected fake tmux args: \${args.join(" ")}\`);
process.exit(1);
`;
}

function fakePiSource() {
  return `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === "--version") {
  console.log("0.78.0");
  process.exit(0);
}
console.error(\`unexpected fake pi args: \${args.join(" ")}\`);
process.exit(1);
`;
}
