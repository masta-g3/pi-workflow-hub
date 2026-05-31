import { join, resolve } from "node:path";
import { DEFAULT_FEATURES_PATH, readFeaturesFile } from "../core/features.js";
import {
  loadTicketSessionRegistry,
  readWorkflowHeartbeat,
  type WorkflowHeartbeat,
  type WorkflowSessionRecord,
  type WorkflowSessionStatus,
} from "../core/registry.js";
import { realTmuxExec, sendTextToSession, sessionExists, type TmuxExec } from "../core/tmux.js";

export interface SendPromptToTicketSessionOptions {
  cwd: string;
  ticketId: string;
  prompt: string;
}

export type SendPromptToTicketSessionResult =
  | { sent: true; ticketId: string; tmuxSession: string; prompt: string }
  | {
      sent: false;
      ticketId: string;
      reason: "blank-prompt" | "multiline-prompt" | "no-session" | "session-not-live" | "session-not-running";
      status?: WorkflowSessionStatus;
    };

export async function sendPromptToTicketSession(
  options: SendPromptToTicketSessionOptions,
  exec: TmuxExec = realTmuxExec,
): Promise<SendPromptToTicketSessionResult> {
  const projectRoot = resolve(options.cwd);
  const prompt = options.prompt.trim();
  if (!prompt) return { sent: false, ticketId: options.ticketId, reason: "blank-prompt" };
  if (/[\r\n]/.test(prompt)) return { sent: false, ticketId: options.ticketId, reason: "multiline-prompt" };

  const features = await readFeaturesFile(join(projectRoot, DEFAULT_FEATURES_PATH));
  const ticket = features.find((item) => item.id === options.ticketId);
  if (!ticket) throw new Error(`Unknown ticket: ${options.ticketId}`);

  const registry = await loadTicketSessionRegistry(projectRoot, ticket.id);
  if (!registry.session) return { sent: false, ticketId: ticket.id, reason: "no-session" };

  const record = registry.session;
  const status = await currentSendStatus(projectRoot, ticket.id, record);
  if (!isSendableSessionStatus(status)) return { sent: false, ticketId: ticket.id, reason: "session-not-live", status };

  if (!(await sessionExists(record.tmuxSession, exec))) {
    return { sent: false, ticketId: ticket.id, reason: "session-not-running", status };
  }

  await sendTextToSession(record.tmuxSession, prompt, exec);
  return { sent: true, ticketId: ticket.id, tmuxSession: record.tmuxSession, prompt };
}

async function currentSendStatus(projectRoot: string, ticketId: string, session: WorkflowSessionRecord): Promise<WorkflowSessionStatus> {
  const heartbeat = await readWorkflowHeartbeat(projectRoot, ticketId);
  if (heartbeat?.workflowSessionId !== session.id) return session.status;
  return heartbeatStatus(heartbeat);
}

function heartbeatStatus(heartbeat: WorkflowHeartbeat): WorkflowSessionStatus {
  if (heartbeat.state === "shutdown") return "stopped";
  return heartbeat.state;
}

export function isSendableSessionStatus(status: WorkflowSessionStatus): boolean {
  return status === "running" || status === "waiting" || status === "idle";
}
