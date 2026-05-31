import { join } from "node:path";
import {
  readTicketArtifactInventory,
  resolveTicketArtifactActions,
  type TicketArtifactAction,
  type TicketArtifactInventory,
} from "../core/artifacts.js";
import { DEFAULT_FEATURES_PATH, buildWorkflowSnapshot, readFeaturesFile, type FeatureTicket, type WorkflowSnapshot } from "../core/features.js";
import { readTicketOutcomeSummary, type TicketOutcomeSummary } from "../core/outcomes.js";
import { loadTicketSessionRegistry, readWorkflowHeartbeat, type WorkflowHeartbeat, type WorkflowSessionRecord, type WorkflowSessionStatus } from "../core/registry.js";
import { readWorkflowStageArtifactState, type WorkflowStageArtifactState } from "../core/workflow-stage.js";
import {
  resolveDashboardView,
  type DashboardState,
  type DashboardTicketSessionRow,
  type ResolveDashboardViewOptions,
} from "../tui/dashboard-state.js";

export interface DashboardRefreshData {
  snapshot: WorkflowSnapshot;
  state: DashboardState;
  sourcePath: string;
  artifactsByTicketId: Map<string, TicketArtifactInventory>;
  outcomeByTicketId: Map<string, TicketOutcomeSummary>;
  actionsByTicketId: Map<string, readonly TicketArtifactAction[]>;
  sessionsByTicketId: Map<string, DashboardTicketSessionRow[]>;
  modelByTicketId: Map<string, string>;
  liveSessionCount: number;
}

export interface ReadDashboardRefreshDataInput {
  projectRoot: string;
  state: DashboardState;
}

export async function readDashboardRefreshData(input: ReadDashboardRefreshDataInput): Promise<DashboardRefreshData> {
  const sourcePath = DEFAULT_FEATURES_PATH;
  const tickets = await readFeaturesFile(join(input.projectRoot, sourcePath));
  const stageArtifactsByTicketId = await readStageArtifacts(input.projectRoot, tickets);
  const snapshot = buildWorkflowSnapshot(tickets, { showCompleted: input.state.showCompleted, stageArtifactsByTicketId });
  const artifactsByTicketId = new Map<string, TicketArtifactInventory>();
  const outcomeByTicketId = new Map<string, TicketOutcomeSummary>();
  const actionsByTicketId = new Map<string, readonly TicketArtifactAction[]>();
  const sessionsByTicketId = new Map<string, DashboardTicketSessionRow[]>();
  const modelByTicketId = new Map<string, string>();

  await Promise.all(
    tickets.map(async (ticket) => {
      const inventory = await readTicketArtifactInventory(input.projectRoot, ticket);
      artifactsByTicketId.set(ticket.id, inventory);
      outcomeByTicketId.set(ticket.id, await readTicketOutcomeSummary({ projectRoot: input.projectRoot, ticketId: ticket.id, inventory }));
      actionsByTicketId.set(ticket.id, resolveTicketArtifactActions(inventory));

      const sessions = await readSessionRows(input.projectRoot, ticket);
      if (sessions.length > 0) {
        sessionsByTicketId.set(ticket.id, sessions);
        const model = sessions.map((session) => session.modelLabel?.trim()).find(Boolean);
        if (model) modelByTicketId.set(ticket.id, model);
      }
    }),
  );

  const options: ResolveDashboardViewOptions = { artifactsByTicketId, outcomeByTicketId, actionsByTicketId, sessionsByTicketId, modelByTicketId };
  const state = resolveDashboardView(snapshot, input.state, options).state;
  const liveSessionCount = [...sessionsByTicketId.values()].flat().filter((session) => isLiveSessionStatus(session.status)).length;

  return {
    snapshot,
    state,
    sourcePath,
    artifactsByTicketId,
    outcomeByTicketId,
    actionsByTicketId,
    sessionsByTicketId,
    modelByTicketId,
    liveSessionCount,
  };
}

async function readStageArtifacts(projectRoot: string, tickets: FeatureTicket[]): Promise<Map<string, WorkflowStageArtifactState>> {
  const entries = await Promise.all(tickets.map(async (ticket) => [ticket.id, await readWorkflowStageArtifactState(projectRoot, ticket)] as const));
  return new Map(entries);
}

async function readSessionRows(projectRoot: string, ticket: FeatureTicket): Promise<DashboardTicketSessionRow[]> {
  const [registry, heartbeat] = await Promise.all([loadTicketSessionRegistry(projectRoot, ticket.id), readWorkflowHeartbeat(projectRoot, ticket.id)]);
  if (!registry.session) return [];

  return [sessionRow(registry.session, heartbeat?.workflowSessionId === registry.session.id ? heartbeat : undefined)];
}

function sessionRow(session: WorkflowSessionRecord, heartbeat: WorkflowHeartbeat | undefined): DashboardTicketSessionRow {
  const status = heartbeat ? heartbeatStatus(heartbeat.state) : session.status;
  return {
    id: session.id,
    status,
    tmuxSession: session.tmuxSession,
    ...(heartbeat?.model || session.model ? { modelLabel: heartbeat?.model ?? session.model } : {}),
    ...(heartbeat?.piSessionFile || session.piSessionFile ? { piSessionFile: heartbeat?.piSessionFile ?? session.piSessionFile } : {}),
    updatedAt: heartbeat?.updatedAt ?? session.updatedAt,
    ...(heartbeat?.message || session.error ? { message: heartbeat?.message ?? session.error } : {}),
  };
}

function heartbeatStatus(state: WorkflowHeartbeat["state"]): WorkflowSessionStatus {
  if (state === "shutdown") return "stopped";
  return state;
}

function isLiveSessionStatus(status: WorkflowSessionStatus): boolean {
  return status === "starting" || status === "running" || status === "waiting" || status === "idle";
}
