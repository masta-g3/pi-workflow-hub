import { resolveTicketArtifactActions, type TicketArtifactAction, type TicketArtifactInventory } from "../core/artifacts.js";
import type { TicketOutcomeSummary } from "../core/outcomes.js";
import type {
  FeatureStatus,
  WorkflowDependencyBlocker,
  WorkflowEpic,
  WorkflowNextWorkSummary,
  WorkflowSnapshot,
  WorkflowTicket,
} from "../core/features.js";
import type { WorkflowSessionMcpSnapshot, WorkflowSessionSkillsSnapshot, WorkflowSessionStatus } from "../core/registry.js";
import type { ProjectSkillsSummary } from "../skills/attach.js";
import type { ProjectMcpSummary } from "../mcp/config.js";
import type { WorkflowStage } from "../core/workflow-stage.js";
import type { DashboardSessionFreshness } from "../core/subagent-jobs.js";

export type DashboardStatusFilter = FeatureStatus | WorkflowStage;

export interface DashboardFilterState {
  text: string;
  statuses: DashboardStatusFilter[];
  model: string;
}

export interface DashboardState {
  showCompleted: boolean;
  selectedEpicId?: string;
  selectedTicketId?: string;
  filter: DashboardFilterState;
}

export type DashboardAction =
  | { type: "toggleCompleted" }
  | { type: "setFilterText"; text: string }
  | { type: "setStatusFilters"; statuses: DashboardStatusFilter[] }
  | { type: "setModelFilter"; model: string }
  | { type: "clearFilters" }
  | { type: "selectEpic"; epicId: string }
  | { type: "selectTicket"; ticketId: string }
  | { type: "moveEpic"; delta: -1 | 1 }
  | { type: "moveTicket"; delta: -1 | 1 };

export type DashboardSessionKind = "main" | "subagent";

export interface DashboardTicketSessionRow {
  id: string;
  kind?: DashboardSessionKind;
  parentId?: string;
  depth?: number;
  agentName?: string;
  taskPreview?: string;
  status: WorkflowSessionStatus;
  tmuxSession: string;
  modelLabel?: string;
  piSessionFile?: string;
  updatedAt?: number;
  freshness?: DashboardSessionFreshness;
  statusNote?: string;
  message?: string;
  skills?: WorkflowSessionSkillsSnapshot;
  restartToApplySkills?: boolean;
  mcp?: WorkflowSessionMcpSnapshot;
  restartToApplyMcp?: boolean;
  restartToApplyTheme?: boolean;
}

export interface ResolveDashboardViewOptions {
  modelByTicketId?: ReadonlyMap<string, string> | Record<string, string>;
  artifactsByTicketId?: ReadonlyMap<string, TicketArtifactInventory> | Record<string, TicketArtifactInventory>;
  previewLinesByTicketId?: ReadonlyMap<string, readonly string[]> | Record<string, readonly string[]>;
  outcomeByTicketId?: ReadonlyMap<string, TicketOutcomeSummary> | Record<string, TicketOutcomeSummary>;
  actionsByTicketId?: ReadonlyMap<string, readonly TicketArtifactAction[]> | Record<string, readonly TicketArtifactAction[]>;
  sessionsByTicketId?: ReadonlyMap<string, readonly DashboardTicketSessionRow[]> | Record<string, readonly DashboardTicketSessionRow[]>;
  skillsByTicketId?: ReadonlyMap<string, ProjectSkillsSummary> | Record<string, ProjectSkillsSummary>;
  mcpByTicketId?: ReadonlyMap<string, ProjectMcpSummary> | Record<string, ProjectMcpSummary>;
}

export interface DashboardView {
  state: DashboardState;
  epics: DashboardEpicRow[];
  selectedEpic?: DashboardEpicRow;
  selectedTicket?: DashboardTicketCard;
  selectedTicketMoved: boolean;
  emptyReason?: "no-epics" | "completed-hidden" | "filter-no-epics" | "filter-no-tickets";
  totals: {
    totalTickets: number;
    visibleTickets: number;
    hiddenCompletedTickets: number;
    filteredOutTickets: number;
    activeTickets: number;
    readyTickets: number;
    blockedTickets: number;
  };
  nextWork: WorkflowNextWorkSummary;
}

export interface DashboardEpicRow {
  id: string;
  title: string;
  selected: boolean;
  totalCount: number;
  visibleCount: number;
  hiddenCompletedCount: number;
  filteredOutCount: number;
  activeCount: number;
  pendingCount: number;
  readyCount: number;
  blockedCount: number;
  doneCount: number;
  tickets: DashboardTicketCard[];
}

export interface DashboardTicketCard {
  id: string;
  selected: boolean;
  index: number;
  status: FeatureStatus;
  statusLabel: string;
  stage: WorkflowStage;
  priority: number;
  epic: string;
  description: string;
  blocked: boolean;
  blockedBy: string[];
  blockerReasons: WorkflowDependencyBlocker[];
  terminal: boolean;
  artifactLabel: string;
  artifacts?: TicketArtifactInventory;
  previewLines: string[];
  outcome?: TicketOutcomeSummary;
  actions: TicketArtifactAction[];
  sessions: DashboardTicketSessionRow[];
  skills?: ProjectSkillsSummary;
  mcp?: ProjectMcpSummary;
  modelLabel: string;
  ticket: WorkflowTicket;
}

export const defaultDashboardState: DashboardState = {
  showCompleted: false,
  filter: { text: "", statuses: [], model: "" },
};

interface CandidateEpic {
  source: WorkflowEpic;
  completeCutTickets: WorkflowTicket[];
  filteredTickets: WorkflowTicket[];
  hiddenCompletedCount: number;
  filteredOutCount: number;
}

export function resolveDashboardView(
  snapshot: WorkflowSnapshot,
  state: DashboardState = defaultDashboardState,
  options: ResolveDashboardViewOptions = {},
): DashboardView {
  const cleanState = normalizeState(state);
  const filtersActive = hasActiveFilters(cleanState.filter);
  const candidates = snapshot.epics.map((epic) => buildCandidate(epic, cleanState, options));
  const visibleCandidates = candidates.filter((candidate) => candidate.filteredTickets.length > 0);
  const totalTickets = snapshot.tickets.length;
  const hiddenCompletedTickets = candidates.reduce((total, candidate) => total + candidate.hiddenCompletedCount, 0);
  const filteredOutTickets = candidates.reduce((total, candidate) => total + candidate.filteredOutCount, 0);
  const visibleTickets = visibleCandidates.reduce((total, candidate) => total + candidate.filteredTickets.length, 0);
  const emptyReason = resolveEmptyReason(totalTickets, visibleTickets, hiddenCompletedTickets, filtersActive);

  const selected = selectVisibleCandidate(snapshot, visibleCandidates, cleanState);
  const selectedEpicId = selected.epic?.source.id;
  const selectedTicketId = selected.ticket?.ticket.id;
  const selectedTicketMoved = Boolean(
    (cleanState.selectedEpicId && cleanState.selectedEpicId !== selectedEpicId) ||
      (cleanState.selectedTicketId && cleanState.selectedTicketId !== selectedTicketId),
  );

  const resolvedState: DashboardState = {
    ...cleanState,
    selectedEpicId,
    selectedTicketId,
  };
  const epics = visibleCandidates.map((candidate) => toEpicRow(candidate, selectedEpicId, selectedTicketId, options));
  const selectedEpic = epics.find((epic) => epic.id === selectedEpicId);
  const selectedTicket = selectedEpic?.tickets.find((ticket) => ticket.id === selectedTicketId);

  return {
    state: resolvedState,
    epics,
    selectedEpic,
    selectedTicket,
    selectedTicketMoved,
    emptyReason,
    totals: {
      totalTickets,
      visibleTickets,
      hiddenCompletedTickets,
      filteredOutTickets,
      activeTickets: snapshot.nextWork.activeCount,
      readyTickets: snapshot.nextWork.readyCount,
      blockedTickets: snapshot.nextWork.blockedCount,
    },
    nextWork: snapshot.nextWork,
  };
}

export function reduceDashboardState(
  snapshot: WorkflowSnapshot,
  state: DashboardState,
  action: DashboardAction,
  options: ResolveDashboardViewOptions = {},
): DashboardState {
  const current = resolveDashboardView(snapshot, state, options);
  let next = normalizeState(state);

  switch (action.type) {
    case "toggleCompleted":
      next = { ...next, showCompleted: !next.showCompleted };
      break;
    case "setFilterText":
      next = { ...next, filter: { ...next.filter, text: action.text } };
      break;
    case "setStatusFilters":
      next = { ...next, filter: { ...next.filter, statuses: [...action.statuses] } };
      break;
    case "setModelFilter":
      next = { ...next, filter: { ...next.filter, model: action.model } };
      break;
    case "clearFilters":
      next = { ...next, filter: { ...defaultDashboardState.filter } };
      break;
    case "selectEpic": {
      const epic = current.epics.find((item) => item.id === action.epicId);
      if (epic) next = { ...next, selectedEpicId: epic.id };
      break;
    }
    case "selectTicket": {
      const ticket = current.epics.flatMap((epic) => epic.tickets).find((item) => item.id === action.ticketId);
      if (ticket) next = { ...next, selectedEpicId: ticket.epic, selectedTicketId: ticket.id };
      break;
    }
    case "moveEpic":
      next = moveEpic(current, action.delta);
      break;
    case "moveTicket":
      next = moveTicket(current, action.delta);
      break;
  }

  return resolveDashboardView(snapshot, next, options).state;
}

function buildCandidate(epic: WorkflowEpic, state: DashboardState, options: ResolveDashboardViewOptions): CandidateEpic {
  const completeCutTickets = state.showCompleted ? epic.tickets : epic.tickets.filter((ticket) => !ticket.terminal);
  const filteredTickets = completeCutTickets.filter((ticket) => matchesFilters(epic, ticket, state.filter, options));

  return {
    source: epic,
    completeCutTickets,
    filteredTickets,
    hiddenCompletedCount: state.showCompleted ? 0 : epic.tickets.filter((ticket) => ticket.terminal).length,
    filteredOutCount: completeCutTickets.length - filteredTickets.length,
  };
}

function toEpicRow(
  candidate: CandidateEpic,
  selectedEpicId: string | undefined,
  selectedTicketId: string | undefined,
  options: ResolveDashboardViewOptions,
): DashboardEpicRow {
  const tickets = candidate.filteredTickets.map((ticket, index) => toTicketCard(ticket, index, ticket.ticket.id === selectedTicketId, options));

  return {
    id: candidate.source.id,
    title: candidate.source.title,
    selected: candidate.source.id === selectedEpicId,
    totalCount: candidate.source.totalCount,
    visibleCount: tickets.length,
    hiddenCompletedCount: candidate.hiddenCompletedCount,
    filteredOutCount: candidate.filteredOutCount,
    activeCount: tickets.filter((ticket) => ticket.status === "in_progress").length,
    pendingCount: tickets.filter((ticket) => ticket.status === "pending").length,
    readyCount: candidate.source.readyCount,
    blockedCount: candidate.source.blockedCount,
    doneCount: candidate.source.tickets.filter((ticket) => ticket.successful).length,
    tickets,
  };
}

function toTicketCard(ticket: WorkflowTicket, index: number, selected: boolean, options: ResolveDashboardViewOptions): DashboardTicketCard {
  return {
    id: ticket.ticket.id,
    selected,
    index,
    status: ticket.ticket.status,
    statusLabel: dashboardStatusLabel(ticket),
    stage: ticket.stage.stage,
    priority: ticket.ticket.priority,
    epic: ticket.epic,
    description: ticket.ticket.description,
    blocked: ticket.blocked,
    blockedBy: [...ticket.blockedBy, ...ticket.blockedByMissing],
    blockerReasons: [...ticket.blockerReasons],
    terminal: ticket.terminal,
    artifactLabel: ticket.artifact.kind,
    artifacts: ticketArtifacts(options, ticket.ticket.id),
    previewLines: injectedArray(options.previewLinesByTicketId, ticket.ticket.id),
    outcome: ticketOutcome(options, ticket.ticket.id),
    actions: ticketActions(options, ticket.ticket.id),
    sessions: injectedArray(options.sessionsByTicketId, ticket.ticket.id),
    skills: ticketSkills(options, ticket.ticket.id),
    mcp: ticketMcp(options, ticket.ticket.id),
    modelLabel: modelLabel(options, ticket.ticket.id),
    ticket,
  };
}

function dashboardStatusLabel(ticket: WorkflowTicket): string {
  if (ticket.ticket.status === "done") return "COMMITTED";
  if (ticket.ticket.status === "abandoned") return "ABANDONED";
  if (ticket.ticket.status === "superseded") return "SUPERSEDED";
  if (ticket.blocked) return "BLOCKED";
  if (ticket.ticket.status === "in_progress") return "ACTIVE";
  return "PENDING";
}

function selectVisibleCandidate(
  snapshot: WorkflowSnapshot,
  candidates: CandidateEpic[],
  state: DashboardState,
): { epic?: CandidateEpic; ticket?: WorkflowTicket } {
  if (candidates.length === 0) return {};

  if (!state.selectedEpicId && state.selectedTicketId) {
    const byTicket = findCandidateTicket(candidates, state.selectedTicketId);
    if (byTicket) return byTicket;
  }

  let epic = state.selectedEpicId ? candidates.find((candidate) => candidate.source.id === state.selectedEpicId) : undefined;
  if (!epic && state.selectedTicketId) {
    const byTicket = findCandidateTicket(candidates, state.selectedTicketId);
    if (byTicket) return byTicket;
  }

  epic ??= nearestCandidateEpic(snapshot, candidates, state.selectedEpicId) ?? candidates[0];
  const ticket = selectTicketInEpic(epic, state.selectedTicketId);
  return { epic, ticket };
}

function findCandidateTicket(candidates: CandidateEpic[], ticketId: string): { epic: CandidateEpic; ticket: WorkflowTicket } | undefined {
  for (const epic of candidates) {
    const ticket = epic.filteredTickets.find((item) => item.ticket.id === ticketId);
    if (ticket) return { epic, ticket };
  }
  return undefined;
}

function nearestCandidateEpic(snapshot: WorkflowSnapshot, candidates: CandidateEpic[], selectedEpicId: string | undefined): CandidateEpic | undefined {
  if (!selectedEpicId) return candidates[0];
  const targetIndex = snapshot.epics.findIndex((epic) => epic.id === selectedEpicId);
  if (targetIndex < 0) return candidates[0];

  return (
    candidates.find((candidate) => snapshot.epics.findIndex((epic) => epic.id === candidate.source.id) >= targetIndex) ??
    [...candidates].reverse().find((candidate) => snapshot.epics.findIndex((epic) => epic.id === candidate.source.id) < targetIndex)
  );
}

function selectTicketInEpic(epic: CandidateEpic, selectedTicketId: string | undefined): WorkflowTicket | undefined {
  if (epic.filteredTickets.length === 0) return undefined;
  if (!selectedTicketId) return epic.filteredTickets[0];

  const exact = epic.filteredTickets.find((ticket) => ticket.ticket.id === selectedTicketId);
  if (exact) return exact;

  const selectedSortedIndex = epic.source.tickets.findIndex((ticket) => ticket.ticket.id === selectedTicketId);
  if (selectedSortedIndex < 0) return epic.filteredTickets[0];

  return (
    epic.filteredTickets.find((ticket) => epic.source.tickets.findIndex((item) => item.ticket.id === ticket.ticket.id) >= selectedSortedIndex) ??
    [...epic.filteredTickets].reverse().find((ticket) => epic.source.tickets.findIndex((item) => item.ticket.id === ticket.ticket.id) < selectedSortedIndex) ??
    epic.filteredTickets[0]
  );
}

function moveEpic(view: DashboardView, delta: -1 | 1): DashboardState {
  if (!view.selectedEpic || view.epics.length === 0) return view.state;
  const currentIndex = view.epics.findIndex((epic) => epic.id === view.selectedEpic?.id);
  const nextIndex = clamp(currentIndex + delta, 0, view.epics.length - 1);
  const nextEpic = view.epics[nextIndex];
  const ticketIndex = view.selectedEpic.tickets.findIndex((ticket) => ticket.id === view.selectedTicket?.id);
  const nextTicket = nextEpic?.tickets[clamp(ticketIndex < 0 ? 0 : ticketIndex, 0, Math.max(0, (nextEpic?.tickets.length ?? 1) - 1))];
  return { ...view.state, selectedEpicId: nextEpic?.id, selectedTicketId: nextTicket?.id };
}

function moveTicket(view: DashboardView, delta: -1 | 1): DashboardState {
  if (!view.selectedEpic || view.selectedEpic.tickets.length === 0) return view.state;
  const currentIndex = view.selectedEpic.tickets.findIndex((ticket) => ticket.id === view.selectedTicket?.id);
  const nextIndex = clamp((currentIndex < 0 ? 0 : currentIndex) + delta, 0, view.selectedEpic.tickets.length - 1);
  const nextTicket = view.selectedEpic.tickets[nextIndex];
  return { ...view.state, selectedTicketId: nextTicket?.id };
}

function matchesFilters(epic: WorkflowEpic, ticket: WorkflowTicket, filter: DashboardFilterState, options: ResolveDashboardViewOptions): boolean {
  const text = normalize(filter.text);
  const model = normalize(filter.model);
  const labels = ticketLabels(epic, ticket, options);

  const injectedModel = injectedModelLabel(options, ticket.ticket.id);

  if (text && !labels.some((label) => normalize(label).includes(text))) return false;
  if (model && !injectedModel?.toLowerCase().includes(model)) return false;
  if (filter.statuses.length > 0 && !filter.statuses.some((status) => labels.some((label) => normalize(label) === normalize(status)))) return false;

  return true;
}

function ticketLabels(epic: WorkflowEpic, ticket: WorkflowTicket, options: ResolveDashboardViewOptions): string[] {
  const labels = [
    ticket.ticket.id,
    ticket.ticket.description,
    epic.id,
    epic.title,
    ticket.ticket.status,
    ticket.stage.stage,
    ticket.artifact.kind,
    ticket.artifact.path,
  ];
  const model = injectedModelLabel(options, ticket.ticket.id);
  if (model) labels.push(model);
  if (ticket.blocked) labels.push("blocked");
  return labels;
}

function modelLabel(options: ResolveDashboardViewOptions, ticketId: string): string {
  return injectedModelLabel(options, ticketId) ?? "—";
}

function ticketArtifacts(options: ResolveDashboardViewOptions, ticketId: string): TicketArtifactInventory | undefined {
  const artifacts = options.artifactsByTicketId;
  if (!artifacts) return undefined;
  return isMap(artifacts) ? artifacts.get(ticketId) : artifacts[ticketId];
}

function ticketSkills(options: ResolveDashboardViewOptions, ticketId: string): ProjectSkillsSummary | undefined {
  const skills = options.skillsByTicketId;
  if (!skills) return undefined;
  return isMap(skills) ? skills.get(ticketId) : skills[ticketId];
}

function ticketMcp(options: ResolveDashboardViewOptions, ticketId: string): ProjectMcpSummary | undefined {
  const mcp = options.mcpByTicketId;
  if (!mcp) return undefined;
  return isMap(mcp) ? mcp.get(ticketId) : mcp[ticketId];
}

function ticketOutcome(options: ResolveDashboardViewOptions, ticketId: string): TicketOutcomeSummary | undefined {
  const outcomes = options.outcomeByTicketId;
  if (!outcomes) return undefined;
  return isMap(outcomes) ? outcomes.get(ticketId) : outcomes[ticketId];
}

function ticketActions(options: ResolveDashboardViewOptions, ticketId: string): TicketArtifactAction[] {
  const actions = options.actionsByTicketId;
  if (actions) return injectedArray(actions, ticketId);
  const artifacts = ticketArtifacts(options, ticketId);
  return artifacts ? resolveTicketArtifactActions(artifacts) : [];
}

function injectedArray<T>(values: ReadonlyMap<string, readonly T[]> | Record<string, readonly T[]> | undefined, ticketId: string): T[] {
  if (!values) return [];
  const raw = isMap(values) ? values.get(ticketId) : values[ticketId];
  return raw ? [...raw] : [];
}

function injectedModelLabel(options: ResolveDashboardViewOptions, ticketId: string): string | undefined {
  const labels = options.modelByTicketId;
  if (!labels) return undefined;
  const value = isMap(labels) ? labels.get(ticketId) : labels[ticketId];
  return value?.trim() || undefined;
}

function hasActiveFilters(filter: DashboardFilterState): boolean {
  return Boolean(filter.text.trim() || filter.model.trim() || filter.statuses.length > 0);
}

function resolveEmptyReason(
  totalTickets: number,
  visibleTickets: number,
  hiddenCompletedTickets: number,
  filtersActive: boolean,
): DashboardView["emptyReason"] {
  if (totalTickets === 0) return "no-epics";
  if (visibleTickets > 0) return undefined;
  if (filtersActive) return "filter-no-epics";
  if (hiddenCompletedTickets > 0) return "completed-hidden";
  return "no-epics";
}

function normalizeState(state: DashboardState): DashboardState {
  return {
    showCompleted: state.showCompleted,
    selectedEpicId: state.selectedEpicId,
    selectedTicketId: state.selectedTicketId,
    filter: {
      text: state.filter.text,
      statuses: [...state.filter.statuses],
      model: state.filter.model,
    },
  };
}

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function isMap<T>(values: ReadonlyMap<string, T> | Record<string, T>): values is ReadonlyMap<string, T> {
  return typeof (values as ReadonlyMap<string, T>).get === "function";
}
