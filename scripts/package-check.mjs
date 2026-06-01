import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const requiredFiles = [
  "package.json",
  "README.md",
  "dist/cli.js",
  "dist/src/cli.js",
  "dist/src/index.js",
  "dist/src/extension/index.js",
  "dist/src/index.d.ts",
  "scripts/check-visual-qa.mjs",
  "docs/STRUCTURE.md",
  "docs/DASHBOARD_REFERENCE.md",
  "docs/AGENT_HUB_FEATURES_TO_BORROW.md",
  "examples/demo-workflow/README.md",
  "examples/demo-workflow/agent-work/features.yaml",
  "examples/demo-workflow/agent-work/plans/demo-002.md",
  "examples/demo-workflow/agent-work/history/20260531_demo-001.md",
  "agent-work/wf-pi-extension.png",
];

const excludedPatterns = [
  /^src\//,
  /^test\//,
  /(^|\/)node_modules\//,
  /^agent-work\/plans\//,
  /^agent-work\/history\//,
  /^agent-work\/tickets\//,
  /\.tgz$/,
];

const manifest = JSON.parse(readFileSync("package.json", "utf8"));
const pack = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json"], { encoding: "utf8" }));
const files = pack[0]?.files;
assert(Array.isArray(files), "npm pack --dry-run --json did not return a file list");

const packed = new Map(files.map((file) => [file.path, file]));
const paths = new Set(packed.keys());

assert.equal(manifest.bin?.["wf-pi"], "dist/cli.js");
assert.equal(manifest.main, "dist/src/index.js");
assert.equal(manifest.types, "dist/src/index.d.ts");
assert(manifest.pi?.extensions?.includes("dist/src/extension/index.js"));
assert.equal(manifest.pi?.image, "agent-work/wf-pi-extension.png");

for (const path of requiredFiles) assert(paths.has(path), `missing package file: ${path}`);
for (const path of paths) {
  assert(!excludedPatterns.some((pattern) => pattern.test(path)), `unexpected package file: ${path}`);
}

assert.equal(packed.get("dist/cli.js")?.mode, 0o755, "dist/cli.js must be executable");
console.log(`package check passed: ${paths.size} files`);
