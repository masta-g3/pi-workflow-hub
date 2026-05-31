import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { projectMcpStatePath } from "../src/core/paths.js";
import { registerMcpTools, type PiToolApi } from "../src/mcp/register-tools.js";
import type { DirectMcpClient } from "../src/mcp/direct-client.js";

function fakeClient(options: { close?: () => void | Promise<void>; tools?: Array<{ name: string; description?: string; inputSchema?: unknown }> } = {}): DirectMcpClient {
  return {
    async listTools() {
      return options.tools ?? [{ name: "echo", description: "Echo", inputSchema: { type: "object", properties: {} } }];
    },
    async callTool() {
      return { content: [{ type: "text", text: "ok" }] };
    },
    async close() {
      await options.close?.();
    },
  };
}

async function catalog(path: string, servers: Record<string, unknown>): Promise<void> {
  await writeFile(path, JSON.stringify({ version: 1, servers }), "utf8");
}

test("registerMcpTools registers enabled launch snapshot tools and cleanup closes clients", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-mcp-register-"));
  const project = join(root, "project");
  const catalogPath = join(root, "mcp.json");
  await catalog(catalogPath, { fake: { type: "stdio", command: "fake" }, other: { type: "stdio", command: "other" } });
  await mkdir(dirname(projectMcpStatePath(project)), { recursive: true });
  await writeFile(projectMcpStatePath(project), JSON.stringify({ version: 1, enabledServers: ["other"] }), "utf8");

  const tools: Parameters<PiToolApi["registerTool"]>[0][] = [];
  let closed = false;
  const cleanup = await registerMcpTools({ registerTool: (tool) => tools.push(tool) }, project, {
    catalogPath,
    enabledServerIds: ["fake"],
    createClient: async () => fakeClient({ close: () => { closed = true; } }),
  });

  assert.equal(tools.length, 1);
  assert.equal(tools[0]?.name, "mcp_fake_echo");
  assert.deepEqual(await tools[0]?.execute("id", {}, undefined), {
    content: [{ type: "text", text: "ok" }],
    details: { content: [{ type: "text", text: "ok" }] },
  });
  await cleanup();
  assert.equal(closed, true);
});

test("registerMcpTools errors for missing enabled and pooled servers", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-mcp-register-"));
  const catalogPath = join(root, "mcp.json");
  await catalog(catalogPath, { pooled: { type: "stdio", command: "fake", pool: true } });

  await assert.rejects(
    () => registerMcpTools({ registerTool: () => {} }, root, { catalogPath, enabledServerIds: ["missing"], createClient: async () => fakeClient() }),
    /enabled but missing/,
  );
  await assert.rejects(
    () => registerMcpTools({ registerTool: () => {} }, root, { catalogPath, enabledServerIds: ["pooled"], createClient: async () => fakeClient() }),
    /pooled MCP.*not supported/,
  );
});

test("registerMcpTools closes opened clients on partial failure", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-mcp-register-"));
  const catalogPath = join(root, "mcp.json");
  await catalog(catalogPath, { first: { type: "stdio", command: "first" }, second: { type: "stdio", command: "second" } });
  let closed = false;

  await assert.rejects(
    () => registerMcpTools({ registerTool: () => {} }, root, {
      catalogPath,
      enabledServerIds: ["first", "second"],
      createClient: async (serverId) => {
        if (serverId === "second") throw new Error("second failed");
        return fakeClient({ close: () => { closed = true; } });
      },
    }),
    /second failed/,
  );
  assert.equal(closed, true);
});

test("registerMcpTools returns no-op cleanup when no launch snapshot servers are enabled", async () => {
  const tools: Parameters<PiToolApi["registerTool"]>[0][] = [];
  const cleanup = await registerMcpTools({ registerTool: (tool) => tools.push(tool) }, "/repo", { enabledServerIds: [] });

  await cleanup();
  assert.deepEqual(tools, []);
});

test("registerMcpTools makes colliding tool names unique", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-mcp-register-"));
  const catalogPath = join(root, "mcp.json");
  await catalog(catalogPath, { fs: { type: "stdio", command: "fake" } });
  const tools: Parameters<PiToolApi["registerTool"]>[0][] = [];

  await registerMcpTools({ registerTool: (tool) => tools.push(tool) }, root, {
    catalogPath,
    enabledServerIdsEnv: "fs",
    createClient: async () => fakeClient({ tools: [{ name: "read file" }, { name: "read_file" }] }),
  });

  assert.equal(tools.length, 2);
  assert.equal(tools[0]?.name, "mcp_fs_read_file");
  assert.match(tools[1]?.name ?? "", /^mcp_fs_read_file_[a-z0-9]+$/);
});
