import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { mkdtemp } from "node:fs/promises";
import { readJson, readJsonOr, writeJsonAtomic } from "../src/core/atomic-json.js";

async function tempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "wf-pi-atomic-json-"));
}

test("readJson rejects missing files with ENOENT", async () => {
  const path = join(await tempDir(), "missing.json");
  await assert.rejects(() => readJson(path), /ENOENT/);
});

test("readJsonOr returns fallback only for missing files", async () => {
  const dir = await tempDir();
  const missing = join(dir, "missing.json");
  const corrupt = join(dir, "corrupt.json");

  assert.deepEqual(await readJsonOr(missing, { ok: false }), { ok: false });

  await writeFile(corrupt, "{", "utf8");
  await assert.rejects(() => readJsonOr(corrupt, { ok: false }), /JSON/);
});

test("writeJsonAtomic creates parents and writes pretty JSON with trailing newline", async () => {
  const path = join(await tempDir(), "nested", "state.json");
  await writeJsonAtomic(path, { ok: true, count: 2 });

  assert.equal(await readFile(path, "utf8"), '{\n  "ok": true,\n  "count": 2\n}\n');
  assert.deepEqual(await readJson(path), { ok: true, count: 2 });
});

test("concurrent-like atomic writes leave a valid JSON document", async () => {
  const path = join(await tempDir(), "state.json");

  await Promise.all(Array.from({ length: 20 }, (_, value) => writeJsonAtomic(path, { value })));

  const state = JSON.parse(await readFile(path, "utf8")) as { value: unknown };
  assert.equal(typeof state.value, "number");
});
