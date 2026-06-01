import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdtemp } from "node:fs/promises";
import { test } from "node:test";
import { extensionPath } from "../src/core/extension-path.js";

async function tempPackage(): Promise<string> {
  return mkdtemp(join(tmpdir(), "pi-workflow-hub-path-"));
}

test("extensionPath prefers built extension next to dist core modules", async () => {
  const root = await tempPackage();
  const coreFile = join(root, "dist", "src", "core", "extension-path.js");
  const extensionFile = join(root, "dist", "src", "extension", "index.js");
  await mkdir(join(root, "dist", "src", "core"), { recursive: true });
  await mkdir(join(root, "dist", "src", "extension"), { recursive: true });
  await writeFile(coreFile, "", "utf8");
  await writeFile(extensionFile, "", "utf8");

  assert.equal(extensionPath(pathToFileURL(coreFile).href), extensionFile);
});

test("extensionPath falls back to the package dist candidate when no file exists", async () => {
  const root = await tempPackage();
  const coreFile = join(root, "dist", "src", "core", "extension-path.js");
  await mkdir(join(root, "dist", "src", "core"), { recursive: true });
  await writeFile(coreFile, "", "utf8");

  assert.equal(extensionPath(pathToFileURL(coreFile).href), join(root, "dist", "src", "extension", "index.js"));
});
