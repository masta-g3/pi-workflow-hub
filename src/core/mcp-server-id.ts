const SAFE_MCP_SERVER_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function assertMcpServerId(serverId: string): string {
  if (typeof serverId !== "string" || !SAFE_MCP_SERVER_ID.test(serverId)) {
    throw new Error(`Expected a safe MCP server id: ${JSON.stringify(serverId)}`);
  }
  return serverId;
}

export function sortedMcpServerIds(serverIds: readonly string[]): string[] {
  return [...new Set(serverIds.map((serverId) => assertMcpServerId(serverId)))].sort((left, right) => left.localeCompare(right));
}

export function parseMcpServerIdsEnv(value: string | undefined): string[] {
  if (value === undefined || value === "") return [];
  return sortedMcpServerIds(value.split(",").map((serverId) => assertMcpServerId(serverId)));
}
