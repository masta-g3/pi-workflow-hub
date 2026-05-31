import { readJson, writeJsonAtomic } from "../core/atomic-json.js";
import { effectiveMcpCatalogPath } from "../core/config.js";
import { assertMcpServerId, parseMcpServerIdsEnv, sortedMcpServerIds } from "../core/mcp-server-id.js";
import { projectMcpStatePath } from "../core/paths.js";

const CATALOG_KEYS = new Set(["version", "servers"]);
const PROJECT_STATE_KEYS = new Set(["version", "enabledServers"]);
const STDIO_SERVER_KEYS = new Set(["type", "command", "args", "env", "pool"]);
const HTTP_SERVER_KEYS = new Set(["type", "url", "headers", "pool"]);

export interface McpCatalog {
  version: 1;
  servers: Record<string, McpServerConfig>;
}

export type McpServerConfig =
  | { type: "stdio"; command: string; args?: string[]; env?: Record<string, string>; pool?: boolean }
  | { type: "http"; url: string; headers?: Record<string, string>; pool?: false };

export interface ProjectMcpState {
  version: 1;
  enabledServers: string[];
}

export interface ProjectMcpSummary {
  statePath: string;
  names: string[];
  count: number;
  loaded: boolean;
}

export interface ProjectMcpSelection {
  name: string;
  enabled: boolean;
}

export async function loadMcpCatalog(path?: string, env: Record<string, string | undefined> = process.env): Promise<McpCatalog> {
  const catalogPath = path ?? await effectiveMcpCatalogPath(env);
  try {
    return parseMcpCatalog(await readJson<unknown>(catalogPath), catalogPath);
  } catch (error) {
    if (isErrno(error, "ENOENT")) return { version: 1, servers: {} };
    if (error instanceof SyntaxError) throw new Error(`${catalogPath} contains invalid JSON: ${error.message}`);
    throw error;
  }
}

export async function loadProjectMcpState(projectRoot: string): Promise<ProjectMcpState> {
  const path = projectMcpStatePath(projectRoot);
  try {
    return parseProjectMcpState(await readJson<unknown>(path), path);
  } catch (error) {
    if (isErrno(error, "ENOENT")) return { version: 1, enabledServers: [] };
    if (error instanceof SyntaxError) throw new Error(`${path} contains invalid JSON: ${error.message}`);
    throw error;
  }
}

export async function setProjectMcpServers(projectRoot: string, enabledServers: string[]): Promise<ProjectMcpState> {
  const names = sortedMcpNames(enabledServers.map((serverId) => assertMcpServerId(serverId)));
  const next = { version: 1, enabledServers: names } satisfies ProjectMcpState;
  await writeJsonAtomic(projectMcpStatePath(projectRoot), next);
  return next;
}

export async function readProjectMcpSummary(projectRoot: string): Promise<ProjectMcpSummary> {
  return mcpSummary(projectRoot, await loadProjectMcpState(projectRoot));
}

export function mcpSummary(projectRoot: string, state: ProjectMcpState): ProjectMcpSummary {
  const names = sortedMcpNames(state.enabledServers);
  return { statePath: projectMcpStatePath(projectRoot), names, count: names.length, loaded: true };
}

export function emptyProjectMcpSummary(projectRoot: string): ProjectMcpSummary {
  return { statePath: projectMcpStatePath(projectRoot), names: [], count: 0, loaded: true };
}

export function sortedMcpNames(names: readonly string[]): string[] {
  return sortedMcpServerIds(names);
}

export { assertMcpServerId, parseMcpServerIdsEnv };

function parseMcpCatalog(value: unknown, path: string): McpCatalog {
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  assertKnownKeys(value, CATALOG_KEYS, path);
  if (value.version !== 1) throw new Error(`${path}.version must be 1`);
  if (!isRecord(value.servers)) throw new Error(`${path}.servers must be an object`);

  for (const [serverId, server] of Object.entries(value.servers)) {
    assertMcpServerId(serverId);
    validateServer(server, `${path}.servers.${serverId}`);
  }

  return value as unknown as McpCatalog;
}

function parseProjectMcpState(value: unknown, path: string): ProjectMcpState {
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  assertKnownKeys(value, PROJECT_STATE_KEYS, path);
  if (value.version !== 1) throw new Error(`${path}.version must be 1`);
  if (!Array.isArray(value.enabledServers)) throw new Error(`${path}.enabledServers must be an array`);
  const seen = new Set<string>();
  for (const serverId of value.enabledServers) {
    const safeId = assertMcpServerId(serverId);
    if (seen.has(safeId)) throw new Error(`${path}.enabledServers duplicates ${safeId}`);
    seen.add(safeId);
  }
  return { version: 1, enabledServers: [...seen].sort((left, right) => left.localeCompare(right)) };
}

function validateServer(value: unknown, path: string): void {
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  if (value.type === "stdio") {
    assertKnownKeys(value, STDIO_SERVER_KEYS, path);
    requiredString(value.command, path, "command");
    optionalStringArray(value.args, path, "args");
    optionalStringRecord(value.env, path, "env");
    if (value.pool !== undefined && typeof value.pool !== "boolean") throw new Error(`${path}.pool must be a boolean`);
    return;
  }
  if (value.type === "http") {
    assertKnownKeys(value, HTTP_SERVER_KEYS, path);
    requiredString(value.url, path, "url");
    optionalStringRecord(value.headers, path, "headers");
    if (value.pool === true) throw new Error(`${path}.pool cannot be true for HTTP MCP servers`);
    if (value.pool !== undefined && value.pool !== false) throw new Error(`${path}.pool must be false`);
    return;
  }
  throw new Error(`${path}.type must be stdio or http`);
}

function requiredString(value: unknown, path: string, field: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${path}.${field} must be a non-empty string`);
  return value;
}

function optionalStringArray(value: unknown, path: string, field: string): void {
  if (value !== undefined && (!Array.isArray(value) || value.some((item) => typeof item !== "string"))) {
    throw new Error(`${path}.${field} must be an array of strings`);
  }
}

function optionalStringRecord(value: unknown, path: string, field: string): void {
  if (value === undefined) return;
  if (!isRecord(value)) throw new Error(`${path}.${field} must be an object`);
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== "string") throw new Error(`${path}.${field}.${key} must be a string`);
  }
}

function assertKnownKeys(value: Record<string, unknown>, allowed: ReadonlySet<string>, path: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new Error(`${path}.${key} is not supported`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isErrno(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}
