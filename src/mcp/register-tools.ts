import { mcpResultToText, normalizeMcpInputSchema } from "./adapter.js";
import { assertMcpServerId, loadMcpCatalog, parseMcpServerIdsEnv, type McpServerConfig } from "./config.js";
import { createDirectMcpClient, type DirectMcpClient } from "./direct-client.js";
import { toPiToolName } from "./tool-names.js";

export interface PiToolApi {
  registerTool(tool: {
    name: string;
    label: string;
    description: string;
    parameters: Record<string, unknown>;
    execute(_toolCallId: string, params: unknown, signal?: AbortSignal): Promise<{ content: Array<{ type: "text"; text: string }>; details: unknown }>;
  }): void;
}

export interface RegisterMcpToolsOptions {
  catalogPath?: string;
  enabledServerIds?: string[];
  enabledServerIdsEnv?: string;
  createClient?: typeof createDirectMcpClient;
}

export async function registerMcpTools(pi: PiToolApi, _projectRoot: string, options: RegisterMcpToolsOptions = {}): Promise<() => Promise<void>> {
  const enabledServerIds = options.enabledServerIds ?? parseMcpServerIdsEnv(options.enabledServerIdsEnv);
  const serverIds = [...new Set(enabledServerIds.map((serverId) => assertMcpServerId(serverId)))].sort((left, right) => left.localeCompare(right));
  if (serverIds.length === 0) return async () => {};

  const catalog = await loadMcpCatalog(options.catalogPath);
  const createClient = options.createClient ?? createDirectMcpClient;
  const clients: DirectMcpClient[] = [];
  const usedNames = new Set<string>();

  try {
    for (const serverId of serverIds) {
      const server = catalog.servers[serverId];
      if (!server) throw new Error(`MCP server ${serverId} is enabled but missing from catalog`);
      if (server.type === "stdio" && server.pool === true) throw new Error(`MCP server ${serverId} uses pooled MCP, which is not supported by wf-pi yet`);
      const client = await createClient(serverId, server as McpServerConfig);
      clients.push(client);
      const tools = await client.listTools();
      for (const tool of tools) {
        const name = toPiToolName(serverId, tool.name, usedNames);
        usedNames.add(name);
        pi.registerTool({
          name,
          label: `${serverId}:${tool.name}`,
          description: tool.description ?? `Call MCP tool ${tool.name} on ${serverId}`,
          parameters: normalizeMcpInputSchema(tool.inputSchema),
          async execute(_toolCallId, params) {
            const result = await client.callTool(tool.name, params);
            return { content: [{ type: "text", text: mcpResultToText(result as Parameters<typeof mcpResultToText>[0]) }], details: result };
          },
        });
      }
    }
  } catch (error) {
    await Promise.allSettled(clients.map((client) => client.close()));
    throw error;
  }

  return async () => {
    await Promise.all(clients.map((client) => client.close()));
  };
}
