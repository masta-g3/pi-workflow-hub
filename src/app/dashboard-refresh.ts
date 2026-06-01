import { join } from "node:path";
import {
  readTicketArtifactInventory,
  resolveTicketArtifactActions,
  type TicketArtifactAction,
  type TicketArtifactInventory,
} from "../core/artifacts.js";
import { DEFAULT_FEATURES_PATH, buildWorkflowSnapshot, readFeaturesFile, type FeatureTicket, type WorkflowSnapshot } from "../core/features.js";
import { readTicketOutcomeSummary, type TicketOutcomeSummary } from "../core/outcomes.js";
import {
  loadTicketSessionRegistry,
  readWorkflowHeartbeat,
  type WorkflowActiveThemeSnapshot,
  type WorkflowHeartbeat,
  type WorkflowSessionRecord,
  type WorkflowSessionStatus,
} from "../core/registry.js";
import { readProjectSkillsSummary, type ProjectSkillsSummary } from "../skills/attach.js";
import { readProjectMcpSummary, type ProjectMcpSummary } from "../mcp/config.js";
import { readWorkflowStageArtifactState, type WorkflowStageArtifactState } from "../core/workflow-stage.js";
import { loadWorkflowDefinition, type WorkflowDefinition } from "../core/workflow-definition.js";
import { WORKFLOW_HEARTBEAT_STALE_MS, readSubagentJobIndex, type DashboardSessionFreshness, type SubagentJobIndex } from "../core/subagent-jobs.js";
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
  skillsByTicketId: Map<string, ProjectSkillsSummary>;
  mcpByTicketId: Map<string, ProjectMcpSummary>;
  modelByTicketId: Map<string, string>;
  liveSessionCount: number;
  activeTheme?: WorkflowActiveThemeSnapshot;
  workflowDefinition?: WorkflowDefinition;
}

export interface ReadDashboardRefreshDataInput {
  projectRoot: string;
  state: DashboardState;
  now?: number;
  subagentJobsRoot?: string;
  env?: Record<string, string | undefined>;
}

export async function readDashboardRefreshData(input: ReadDashboardRefreshDataInput): Promise<DashboardRefreshData> {
  const sourcePath = DEFAULT_FEATURES_PATH;
  const [tickets, workflowDefinition] = await Promise.all([
    readFeaturesFile(join(input.projectRoot, sourcePath)),
    loadWorkflowDefinition(input.projectRoot, input.env),
  ]);
  const stageArtifactsByTicketId = await readStageArtifacts(input.projectRoot, tickets);
  const snapshot = buildWorkflowSnapshot(tickets, { showCompleted: input.state.showCompleted, stageArtifactsByTicketId });
  const artifactsByTicketId = new Map<string, TicketArtifactInventory>();
  const outcomeByTicketId = new Map<string, TicketOutcomeSummary>();
  const actionsByTicketId = new Map<string, readonly TicketArtifactAction[]>();
  const sessionsByTicketId = new Map<string, DashboardTicketSessionRow[]>();
  const skillsByTicketId = new Map<string, ProjectSkillsSummary>();
  const mcpByTicketId = new Map<string, ProjectMcpSummary>();
  const modelByTicketId = new Map<string, string>();
  const now = input.now ?? Date.now();
  const [skillsSummary, mcpSummary, subagentJobs] = await Promise.all([
    readProjectSkillsSummary(input.projectRoot),
    readProjectMcpSummary(input.projectRoot),
    readSubagentJobIndex({ projectRoot: input.projectRoot, jobsRoot: input.subagentJobsRoot, now }),
  ]);

  await Promise.all(
    tickets.map(async (ticket) => {
      const inventory = await readTicketArtifactInventory(input.projectRoot, ticket);
      artifactsByTicketId.set(ticket.id, inventory);
      outcomeByTicketId.set(ticket.id, await readTicketOutcomeSummary({ projectRoot: input.projectRoot, ticketId: ticket.id, inventory }));
      actionsByTicketId.set(ticket.id, resolveTicketArtifactActions(inventory));

      skillsByTicketId.set(ticket.id, skillsSummary);
      mcpByTicketId.set(ticket.id, mcpSummary);
      const sessions = await readSessionRows(input.projectRoot, ticket, skillsSummary, mcpSummary, subagentJobs, now);
      if (sessions.length > 0) {
        sessionsByTicketId.set(ticket.id, sessions);
        const model = sessions.map((session) => session.modelLabel?.trim()).find(Boolean);
        if (model) modelByTicketId.set(ticket.id, model);
      }
    }),
  );

  const options: ResolveDashboardViewOptions = { artifactsByTicketId, outcomeByTicketId, actionsByTicketId, sessionsByTicketId, skillsByTicketId, mcpByTicketId, modelByTicketId };
  const state = resolveDashboardView(snapshot, input.state, options).state;
  const liveSessionCount = [...sessionsByTicketId.values()].flat().filter((session) => isLiveSessionStatus(session.status) && session.freshness === "fresh").length;
  const activeTheme = await readSelectedDashboardActiveTheme(input.projectRoot, state.selectedTicketId);

  return {
    snapshot,
    state,
    sourcePath,
    artifactsByTicketId,
    outcomeByTicketId,
    actionsByTicketId,
    sessionsByTicketId,
    skillsByTicketId,
    mcpByTicketId,
    modelByTicketId,
    liveSessionCount,
    workflowDefinition,
    ...(activeTheme ? { activeTheme } : {}),
  };
}

async function readStageArtifacts(projectRoot: string, tickets: FeatureTicket[]): Promise<Map<string, WorkflowStageArtifactState>> {
  const entries = await Promise.all(tickets.map(async (ticket) => [ticket.id, await readWorkflowStageArtifactState(projectRoot, ticket)] as const));
  return new Map(entries);
}

export async function readSelectedDashboardActiveTheme(projectRoot: string, selectedTicketId: string | undefined): Promise<WorkflowActiveThemeSnapshot | undefined> {
  if (!selectedTicketId) return undefined;
  const [registry, heartbeat] = await Promise.all([loadTicketSessionRegistry(projectRoot, selectedTicketId), readWorkflowHeartbeat(projectRoot, selectedTicketId)]);
  if (!registry.session || !heartbeat || heartbeat.workflowSessionId !== registry.session.id || heartbeat.state === "shutdown") return undefined;
  return heartbeat.activeTheme;
}

async function readSessionRows(
  projectRoot: string,
  ticket: FeatureTicket,
  skills: ProjectSkillsSummary,
  mcp: ProjectMcpSummary,
  subagentJobs: SubagentJobIndex,
  now: number,
): Promise<DashboardTicketSessionRow[]> {
  const [registry, heartbeat] = await Promise.all([loadTicketSessionRegistry(projectRoot, ticket.id), readWorkflowHeartbeat(projectRoot, ticket.id)]);
  if (!registry.session) return [];

  const matchingHeartbeat = heartbeat?.workflowSessionId === registry.session.id ? heartbeat : undefined;
  const main = sessionRow(registry.session, matchingHeartbeat, skills, mcp, now);
  const parentIds = [registry.session.id, registry.session.piSessionId].filter((value): value is string => Boolean(value));
  const children = subagentJobs.rowsForParents(parentIds);
  return [main, ...children];
}

function sessionRow(session: WorkflowSessionRecord, heartbeat: WorkflowHeartbeat | undefined, skills: ProjectSkillsSummary, mcp: ProjectMcpSummary, now: number): DashboardTicketSessionRow {
  const freshness = heartbeatFreshness(heartbeat, now);
  const status = heartbeat ? heartbeatStatus(heartbeat.state) : session.status;
  return {
    id: session.id,
    kind: "main",
    depth: 0,
    ...(session.agent ? { agentName: session.agent } : {}),
    status,
    tmuxSession: session.tmuxSession,
    ...(heartbeat?.model || session.model ? { modelLabel: heartbeat?.model ?? session.model } : {}),
    ...(heartbeat?.piSessionFile || session.piSessionFile ? { piSessionFile: heartbeat?.piSessionFile ?? session.piSessionFile } : {}),
    updatedAt: heartbeat?.updatedAt ?? session.updatedAt,
    freshness: freshness.freshness,
    statusNote: freshness.statusNote,
    ...(heartbeat?.message || session.error ? { message: heartbeat?.message ?? session.error } : {}),
    ...(session.skills ? { skills: session.skills } : {}),
    ...(session.skills && isLiveSessionStatus(status) && !sameNames(session.skills.names, skills.names) ? { restartToApplySkills: true } : {}),
    ...(session.mcp ? { mcp: session.mcp } : {}),
    ...(isLiveSessionStatus(status) && sessionMcpIsStale(session.mcp?.names, mcp.names) ? { restartToApplyMcp: true } : {}),
  };
}

function sessionMcpIsStale(snapshotNames: readonly string[] | undefined, currentNames: readonly string[]): boolean {
  if (snapshotNames === undefined) return currentNames.length > 0;
  return !sameNames(snapshotNames, currentNames);
}

function sameNames(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((name, index) => name === right[index]);
}

function heartbeatFreshness(heartbeat: WorkflowHeartbeat | undefined, now: number): { freshness: DashboardSessionFreshness; statusNote: string } {
  if (!heartbeat) return { freshness: "missing", statusNote: "unknown heartbeat" };
  if (heartbeat.state === "shutdown") return { freshness: "done", statusNote: "done" };
  const ageMs = now - heartbeat.updatedAt;
  if (ageMs > WORKFLOW_HEARTBEAT_STALE_MS) return { freshness: "stale", statusNote: `stale ${formatAge(ageMs)}` };
  return { freshness: "fresh", statusNote: "fresh" };
}

function heartbeatStatus(state: WorkflowHeartbeat["state"]): WorkflowSessionStatus {
  if (state === "shutdown") return "stopped";
  return state;
}

function formatAge(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1_000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h`;
}

function isLiveSessionStatus(status: WorkflowSessionStatus): boolean {
  return status === "starting" || status === "running" || status === "waiting" || status === "idle";
}
