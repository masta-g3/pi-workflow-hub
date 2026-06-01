export const APP_NAME = "pi-workflow-hub";
export const CLI_COMMAND = "wf-pi";
export const PROJECT_ROOT_ENV = "WF_PI_PROJECT_ROOT";
export const DASHBOARD_SESSION_NAME = "wf-pi";
export const TICKET_SESSION_PREFIX = "wf-pi-ticket-";
export const WORKFLOW_TICKET_ID_ENV = "WF_PI_TICKET_ID";
export const WORKFLOW_SESSION_ID_ENV = "WF_PI_SESSION_ID";
export const WORKFLOW_SKILLS_STATE_PATH_ENV = "WF_PI_SKILLS_STATE_PATH";
export const WORKFLOW_SKILLS_COUNT_ENV = "WF_PI_SKILLS_COUNT";
export const WORKFLOW_SKILLS_ENV = "WF_PI_SKILLS";
export const WORKFLOW_MCP_STATE_PATH_ENV = "WF_PI_MCP_STATE_PATH";
export const WORKFLOW_MCP_COUNT_ENV = "WF_PI_MCP_COUNT";
export const WORKFLOW_MCP_ENV = "WF_PI_MCP";

const SAFE_WORKFLOW_SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const CONTROL_CHARS = /[\u0000-\u001F\u007F]+/g;
const WHITESPACE = /\s+/g;

export interface TicketSessionDisplayTitleInput {
  ticketId: string;
  agent?: string;
  description?: string;
}

export function ticketTmuxSessionName(sessionId: string): string {
  if (!SAFE_WORKFLOW_SESSION_ID.test(sessionId)) {
    throw new Error(`Expected a safe workflow session id for tmux session name: ${JSON.stringify(sessionId)}`);
  }
  return `${TICKET_SESSION_PREFIX}${sessionId}`;
}

export function ticketSessionDisplayTitle(input: TicketSessionDisplayTitleInput): string {
  const parts = [input.ticketId, input.agent, input.description].map(cleanTitlePart).filter((part) => part !== "");
  return parts.join(" · ");
}

function cleanTitlePart(value: string | undefined): string {
  return value?.replace(CONTROL_CHARS, " ").replace(WHITESPACE, " ").trim() ?? "";
}
