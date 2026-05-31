import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPiArgs, buildPiCommand } from "../src/core/pi-process.js";

test("buildPiArgs launches Pi with only the workflow extension", () => {
  assert.deepEqual(buildPiArgs({ extensionPath: "/pkg/dist/src/extension/index.js" }), ["--extension", "/pkg/dist/src/extension/index.js"]);
});

test("buildPiCommand wraps minimal extension args", () => {
  assert.deepEqual(buildPiCommand({ extensionPath: "/pkg/dist/src/extension/index.js" }), {
    command: "pi",
    args: ["--extension", "/pkg/dist/src/extension/index.js"],
  });
});
