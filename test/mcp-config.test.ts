import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { defaultMcpCatalogPath, projectMcpStatePath } from "../src/core/paths.js";
import { mcpResultToText, normalizeMcpInputSchema } from "../src/mcp/adapter.js";
import { assertMcpServerId } from "../src/mcp/config.js";
import { loadMcpCatalog, loadProjectMcpState, setProjectMcpServers } from "../src/mcp/config.js";
import { toPiToolName } from "../src/mcp/tool-names.js";

async function tempRoot(): Promise<string> {
  return mkdtemp(join(tmpdir(), "wf-pi-mcp-"));
}

test("MCP path helpers derive default catalog and project state paths", async () => {
  const root = await tempRoot();
  assert.equal(defaultMcpCatalogPath({ PI_CODING_AGENT_DIR: root }), join(root, "wf-pi", "mcp.json"));
  assert.equal(projectMcpStatePath(join(root, "project")), join(root, "project", ".pi", "sessions", "mcp.json"));
});

test("missing MCP catalog and project state load as empty v1", async () => {
  const root = await tempRoot();
  assert.deepEqual(await loadMcpCatalog(undefined, { PI_CODING_AGENT_DIR: root }), { version: 1, servers: {} });
  assert.deepEqual(await loadProjectMcpState(join(root, "project")), { version: 1, enabledServers: [] });
});

test("MCP catalog validates stdio, HTTP, and rejected shapes with path context", async () => {
  const root = await tempRoot();
  const catalogPath = join(root, "mcp.json");
  await writeFile(
    catalogPath,
    JSON.stringify({
      version: 1,
      servers: {
        fs: { type: "stdio", command: "mcp-filesystem", args: ["."], env: { TOKEN: "x" }, pool: true },
        docs: { type: "http", url: "https://example.test/mcp", headers: { Authorization: "Bearer x" } },
      },
    }),
    "utf8",
  );

  assert.deepEqual(Object.keys((await loadMcpCatalog(catalogPath)).servers), ["fs", "docs"]);

  await writeFile(catalogPath, JSON.stringify({ version: 1, servers: { bad: { type: "http", url: "https://example.test", pool: true } } }), "utf8");
  await assert.rejects(() => loadMcpCatalog(catalogPath), /mcp\.json\.servers\.bad\.pool cannot be true/);

  await writeFile(catalogPath, "{", "utf8");
  await assert.rejects(() => loadMcpCatalog(catalogPath), /mcp\.json contains invalid JSON/);
});

test("project MCP state persists sorted unique safe server ids", async () => {
  const project = join(await tempRoot(), "project");

  const state = await setProjectMcpServers(project, ["z", "a", "a"]);

  assert.deepEqual(state, { version: 1, enabledServers: ["a", "z"] });
  assert.deepEqual(JSON.parse(await readFile(projectMcpStatePath(project), "utf8")), state);
  assert.deepEqual(await loadProjectMcpState(project), state);
});

test("project MCP state rejects malformed, duplicate, and unsafe server ids", async () => {
  const project = join(await tempRoot(), "project");
  await mkdir(join(project, ".pi", "sessions"), { recursive: true });
  await writeFile(projectMcpStatePath(project), JSON.stringify({ version: 1, enabledServers: ["bad,id"] }), "utf8");

  await assert.rejects(() => loadProjectMcpState(project), /safe MCP server id/);
  await assert.rejects(() => setProjectMcpServers(project, [" bad"]), /safe MCP server id/);
  for (const serverId of ["bad\n", "../server", "a/b", "bad id"]) {
    assert.throws(() => assertMcpServerId(serverId), /safe MCP server id/);
  }

  await writeFile(projectMcpStatePath(project), JSON.stringify({ version: 1, enabledServers: ["dup", "dup"] }), "utf8");
  await assert.rejects(() => loadProjectMcpState(project), /enabledServers duplicates dup/);
});

test("MCP tool helpers sanitize names, schemas, and results", () => {
  const used = new Set(["mcp_fs_read_file"]);
  assert.equal(toPiToolName("fs", "read file"), "mcp_fs_read_file");
  assert.match(toPiToolName("fs", "read file", used), /^mcp_fs_read_file_[a-z0-9]+$/);

  const objectSchema = { type: "object", properties: { path: { type: "string" } } };
  assert.equal(normalizeMcpInputSchema(objectSchema), objectSchema);
  assert.deepEqual(normalizeMcpInputSchema({ type: "string" }), { type: "object", properties: {} });
  assert.equal(mcpResultToText({ content: [{ type: "text", text: "ok" }] }), "ok");
  assert.throws(() => mcpResultToText({ isError: true, content: [{ type: "text", text: "bad" }] }), /bad/);
});
