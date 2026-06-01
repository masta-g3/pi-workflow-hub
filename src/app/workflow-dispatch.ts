import { join, resolve } from "node:path";
import { DEFAULT_FEATURES_PATH, readFeaturesFile } from "../core/features.js";
import { buildWorkflowActionPrompt, type WorkflowActionId } from "../core/workflow-actions.js";
import { getWorkflowActionDefinition, isWorkflowActionId, loadWorkflowDefinition } from "../core/workflow-definition.js";
import { loadTicketSessionRegistry, readWorkflowHeartbeat, updateTicketSessionRegistry, type WorkflowHeartbeat, type WorkflowSessionRecord, type WorkflowSessionStatus } from "../core/registry.js";
import { realTmuxExec, sendTextToSession, sessionExists, type TmuxExec } from "../core/tmux.js";
import { isSendableSessionStatus } from "./session-send.js";

export interface DispatchWorkflowActionOptions {
  cwd: string;
  ticketId: string;
  action: WorkflowActionId;
  confirmed?: boolean;
  customMessage?: string;
  now?: () => number;
  env?: Record<string, string | undefined>;
}

export type DispatchWorkflowActionResult =
  | { sent: true; ticketId: string; action: WorkflowActionId; tmuxSession: string; prompt: string }
  | {
      sent: false;
      ticketId: string;
      action: WorkflowActionId;
      reason: "no-session" | "session-not-live" | "session-not-running" | "confirmation-required" | "multiline-custom-message";
      status?: WorkflowSessionStatus;
    };

export async function dispatchWorkflowAction(
  options: DispatchWorkflowActionOptions,
  exec: TmuxExec = realTmuxExec,
): Promise<DispatchWorkflowActionResult> {
  const projectRoot = resolve(options.cwd);
  const customMessage = options.customMessage?.trim();
  if (customMessage && /[\r\n]/.test(customMessage)) {
    return { sent: false, ticketId: options.ticketId, action: options.action, reason: "multiline-custom-message" };
  }

  const definition = await loadWorkflowDefinition(projectRoot, options.env);
  if (!isWorkflowActionId(options.action, definition)) throw new Error(`Unknown workflow action: ${options.action}`);

  const features = await readFeaturesFile(join(projectRoot, DEFAULT_FEATURES_PATH));
  const ticket = features.find((item) => item.id === options.ticketId);
  if (!ticket) throw new Error(`Unknown ticket: ${options.ticketId}`);

  const action = getWorkflowActionDefinition(options.action, definition);
  if (action.requiresConfirmation && options.confirmed !== true) {
    return { sent: false, ticketId: ticket.id, action: options.action, reason: "confirmation-required" };
  }

  const registry = await loadTicketSessionRegistry(projectRoot, ticket.id);
  if (!registry.session) return { sent: false, ticketId: ticket.id, action: options.action, reason: "no-session" };

  const record = registry.session;
  const status = await currentDispatchStatus(projectRoot, ticket.id, record);
  if (!isSendableSessionStatus(status)) {
    return { sent: false, ticketId: ticket.id, action: options.action, reason: "session-not-live", status };
  }

  if (!(await sessionExists(record.tmuxSession, exec))) {
    return { sent: false, ticketId: ticket.id, action: options.action, reason: "session-not-running" };
  }

  const prompt = buildWorkflowActionPrompt({ action: options.action, ticket, projectRoot, customMessage, definition });
  await sendTextToSession(record.tmuxSession, prompt, exec);

  const timestamp = (options.now ?? Date.now)();
  await updateTicketSessionRegistry(projectRoot, ticket.id, (current) => {
    if (!current.session || current.session.id !== record.id) throw new Error(`Unknown session: ${record.id}`);
    return {
      ...current,
      session: {
        ...current.session,
        updatedAt: timestamp,
        lastDispatch: {
          action: options.action,
          status: "pending",
          dispatchedAt: timestamp,
          promptSummary: `sent ${options.action}; awaiting response`,
        },
      },
    };
  });

  return { sent: true, ticketId: ticket.id, action: options.action, tmuxSession: record.tmuxSession, prompt };
}

async function currentDispatchStatus(projectRoot: string, ticketId: string, session: WorkflowSessionRecord): Promise<WorkflowSessionStatus> {
  const heartbeat = await readWorkflowHeartbeat(projectRoot, ticketId);
  if (heartbeat?.workflowSessionId !== session.id) return session.status;
  return heartbeatStatus(heartbeat);
}

function heartbeatStatus(heartbeat: WorkflowHeartbeat): WorkflowSessionStatus {
  if (heartbeat.state === "shutdown") return "stopped";
  return heartbeat.state;
}
