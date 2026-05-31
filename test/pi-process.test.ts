import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPiArgs, buildPiCommand } from "../src/core/pi-process.js";

test("buildPiArgs launches Pi with only the workflow extension", () => {
  assert.deepEqual(buildPiArgs({ extensionPath: "/pkg/dist/src/extension/index.js" }), ["--extension", "/pkg/dist/src/extension/index.js"]);
});

test("buildPiArgs resumes a saved Pi conversation when provided", () => {
  assert.deepEqual(buildPiArgs({ extensionPath: "/pkg/dist/src/extension/index.js", sessionFile: "/tmp/pi session.jsonl" }), [
    "--extension",
    "/pkg/dist/src/extension/index.js",
    "--session",
    "/tmp/pi session.jsonl",
  ]);
});

test("buildPiCommand wraps resume args", () => {
  assert.deepEqual(buildPiCommand({ extensionPath: "/pkg/dist/src/extension/index.js", sessionFile: "/tmp/pi session.jsonl" }), {
    command: "pi",
    args: ["--extension", "/pkg/dist/src/extension/index.js", "--session", "/tmp/pi session.jsonl"],
  });
});
