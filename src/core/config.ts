import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { readJson } from "./atomic-json.js";
import { defaultMcpCatalogPath, defaultSkillPoolDir, workflowConfigPath } from "./paths.js";

export interface WorkflowConfig {
  version: 1;
  skills?: {
    poolDirs?: string[];
  };
  mcp?: {
    catalogPath?: string;
  };
  workflow?: {
    actions?: ConfiguredWorkflowConfigAction[];
  };
}

export interface ConfiguredWorkflowConfigAction {
  id: string;
  skill?: string;
  label?: string;
  short: string;
  requiresConfirmation?: boolean;
  confirmationReason?: string;
  defaultForStages?: string[];
}

export async function loadWorkflowConfig(env: Record<string, string | undefined> = process.env): Promise<WorkflowConfig> {
  const path = workflowConfigPath(env);
  try {
    const config = await readJson<unknown>(path);
    return parseWorkflowConfig(config, path);
  } catch (error) {
    if (isErrno(error, "ENOENT")) return { version: 1 };
    if (error instanceof SyntaxError) throw new Error(`${path} contains invalid JSON: ${error.message}`);
    throw error;
  }
}

export async function effectiveSkillPoolDirs(env: Record<string, string | undefined> = process.env): Promise<string[]> {
  const config = await loadWorkflowConfig(env);
  const configured = config.skills?.poolDirs?.map((dir) => dir.trim()).filter(Boolean) ?? [];
  const dirs = configured.length > 0 ? configured : [defaultSkillPoolDir(env)];
  return dirs.map(expandPath);
}

export async function effectiveMcpCatalogPath(env: Record<string, string | undefined> = process.env): Promise<string> {
  const config = await loadWorkflowConfig(env);
  return expandPath(config.mcp?.catalogPath?.trim() || defaultMcpCatalogPath(env));
}

function parseWorkflowConfig(value: unknown, path: string): WorkflowConfig {
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  assertKnownKeys(value, new Set(["version", "skills", "mcp", "workflow"]), path);
  if (value.version !== 1) throw new Error(`${path}.version must be 1`);
  if (value.skills !== undefined) {
    if (!isRecord(value.skills)) throw new Error(`${path}.skills must be an object`);
    assertKnownKeys(value.skills, new Set(["poolDirs"]), `${path}.skills`);
    if (value.skills.poolDirs !== undefined) {
      if (!Array.isArray(value.skills.poolDirs) || value.skills.poolDirs.some((dir) => typeof dir !== "string")) {
        throw new Error(`${path}.skills.poolDirs must be an array of strings`);
      }
    }
  }
  if (value.mcp !== undefined) {
    if (!isRecord(value.mcp)) throw new Error(`${path}.mcp must be an object`);
    assertKnownKeys(value.mcp, new Set(["catalogPath"]), `${path}.mcp`);
    if (value.mcp.catalogPath !== undefined && typeof value.mcp.catalogPath !== "string") {
      throw new Error(`${path}.mcp.catalogPath must be a string`);
    }
  }
  if (value.workflow !== undefined) {
    if (!isRecord(value.workflow)) throw new Error(`${path}.workflow must be an object`);
    assertKnownKeys(value.workflow, new Set(["actions"]), `${path}.workflow`);
    if (value.workflow.actions !== undefined && !Array.isArray(value.workflow.actions)) {
      throw new Error(`${path}.workflow.actions must be an array`);
    }
  }
  return value as unknown as WorkflowConfig;
}

function expandPath(path: string): string {
  const expanded = path === "~" ? homedir() : path.startsWith("~/") ? join(homedir(), path.slice(2)) : path;
  return isAbsolute(expanded) ? expanded : resolve(expanded);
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
