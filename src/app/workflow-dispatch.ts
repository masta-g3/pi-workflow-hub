import { join, resolve } from "node:path";
import { DEFAULT_FEATURES_PATH, readFeaturesFile } from "../core/features.js";
import { buildWorkflowActionPrompt, getWorkflowActionDefinition, type WorkflowActionId } from "../core/workflow-actions.js";
import { loadTicketSessionRegistry, updateTicketSessionRegistry } from "../core/registry.js";
import { realTmuxExec, sendTextToSession, sessionExists, type TmuxExec } from "../core/tmux.js";

export interface DispatchWorkflowActionOptions {
  cwd: string;
  ticketId: string;
  action: WorkflowActionId;
  confirmed?: boolean;
  now?: () => number;
}

export type DispatchWorkflowActionResult =
  | { sent: true; ticketId: string; action: WorkflowActionId; tmuxSession: string; prompt: string }
  | { sent: false; ticketId: string; action: WorkflowActionId; reason: "no-session" | "session-not-running" | "confirmation-required" };

export async function dispatchWorkflowAction(
  options: DispatchWorkflowActionOptions,
  exec: TmuxExec = realTmuxExec,
): Promise<DispatchWorkflowActionResult> {
  const projectRoot = resolve(options.cwd);
  const features = await readFeaturesFile(join(projectRoot, DEFAULT_FEATURES_PATH));
  const ticket = features.find((item) => item.id === options.ticketId);
  if (!ticket) throw new Error(`Unknown ticket: ${options.ticketId}`);

  const action = getWorkflowActionDefinition(options.action);
  if (action.requiresConfirmation && options.confirmed !== true) {
    return { sent: false, ticketId: ticket.id, action: options.action, reason: "confirmation-required" };
  }

  const registry = await loadTicketSessionRegistry(projectRoot, ticket.id);
  if (!registry.session) return { sent: false, ticketId: ticket.id, action: options.action, reason: "no-session" };

  const record = registry.session;
  if (!(await sessionExists(record.tmuxSession, exec))) {
    return { sent: false, ticketId: ticket.id, action: options.action, reason: "session-not-running" };
  }

  const prompt = buildWorkflowActionPrompt({ action: options.action, ticket, projectRoot });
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
