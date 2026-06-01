import { homedir } from "node:os";
import { join, resolve } from "node:path";

const SAFE_TICKET_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export interface TicketSessionPaths {
  stateDir: string;
  sessionPath: string;
  heartbeatPath: string;
  lockPath: string;
  logsDir: string;
}

export function agentWorkDir(projectRoot: string): string {
  return join(resolve(projectRoot), "agent-work");
}

export function ticketsStateDir(projectRoot: string): string {
  return join(agentWorkDir(projectRoot), "tickets");
}

export function ticketStateDir(projectRoot: string, ticketId: string): string {
  return join(ticketsStateDir(projectRoot), assertSafeTicketId(ticketId));
}

export function ticketSessionPath(projectRoot: string, ticketId: string): string {
  return join(ticketStateDir(projectRoot, ticketId), "session.json");
}

export function ticketHeartbeatPath(projectRoot: string, ticketId: string): string {
  return join(ticketStateDir(projectRoot, ticketId), "heartbeat.json");
}

export function ticketSessionLockPath(projectRoot: string, ticketId: string): string {
  return join(ticketStateDir(projectRoot, ticketId), "session.lock");
}

export function ticketLogsDir(projectRoot: string, ticketId: string): string {
  return join(ticketStateDir(projectRoot, ticketId), "logs");
}

export function ticketSessionPaths(projectRoot: string, ticketId: string): TicketSessionPaths {
  return {
    stateDir: ticketStateDir(projectRoot, ticketId),
    sessionPath: ticketSessionPath(projectRoot, ticketId),
    heartbeatPath: ticketHeartbeatPath(projectRoot, ticketId),
    lockPath: ticketSessionLockPath(projectRoot, ticketId),
    logsDir: ticketLogsDir(projectRoot, ticketId),
  };
}

export function workflowStateDir(env: Record<string, string | undefined> = process.env): string {
  const base = env.PI_CODING_AGENT_DIR ? resolve(env.PI_CODING_AGENT_DIR) : join(homedir(), ".pi", "agent");
  return join(base, "wf-pi");
}

export function workflowConfigPath(env: Record<string, string | undefined> = process.env): string {
  return join(workflowStateDir(env), "config.json");
}

export function defaultSkillPoolDir(env: Record<string, string | undefined> = process.env): string {
  return join(workflowStateDir(env), "skills", "pool");
}

export function defaultMcpCatalogPath(env: Record<string, string | undefined> = process.env): string {
  return join(workflowStateDir(env), "mcp.json");
}

export function projectSessionsDir(projectRoot: string): string {
  return join(resolve(projectRoot), ".pi", "sessions");
}

export function projectSkillsStatePath(projectRoot: string): string {
  return join(projectSessionsDir(projectRoot), "skills.json");
}

export function projectMcpStatePath(projectRoot: string): string {
  return join(projectSessionsDir(projectRoot), "mcp.json");
}

export function projectWorkflowConfigPath(projectRoot: string): string {
  return join(agentWorkDir(projectRoot), "workflow.json");
}

export function projectSkillsDir(projectRoot: string): string {
  return join(resolve(projectRoot), ".pi", "skills");
}

export function workflowReturnKeyStateDir(env: Record<string, string | undefined> = process.env): string {
  return join(workflowStateDir(env), "return-key");
}

export function assertSafeTicketId(ticketId: string): string {
  if (!SAFE_TICKET_ID.test(ticketId)) {
    throw new Error(`Expected a safe ticket id for agent-work/tickets path: ${JSON.stringify(ticketId)}`);
  }
  return ticketId;
}
