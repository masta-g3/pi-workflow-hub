import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { DEFAULT_FEATURES_PATH, type WorkflowTicket } from "../core/features.js";
import {
  defaultDashboardState,
  resolveDashboardView,
  type DashboardFilterState,
  type DashboardState,
  type DashboardTicketCard,
  type DashboardView,
  type ResolveDashboardViewOptions,
} from "./dashboard-state.js";
import { blank, fit, solveDashboardLayout, type ThreePaneLayout } from "./layout.js";
import { plainStyles, type DashboardStyles } from "./theme.js";

export interface DashboardRenderInput {
  snapshot: Parameters<typeof resolveDashboardView>[0];
  columns: number;
  rows: number;
  sourcePath?: string;
  syncLabel?: string;
  liveSessionCount?: number;
  selectedEpicId?: string;
  selectedTicketId?: string;
  state?: DashboardState;
  modelByTicketId?: ResolveDashboardViewOptions["modelByTicketId"];
  styles?: DashboardStyles;
}

export function renderWorkflowDashboard(input: DashboardRenderInput): string {
  return renderWorkflowDashboardLines(input).join("\n");
}

export function renderWorkflowDashboardLines(input: DashboardRenderInput): string[] {
  const styles = input.styles ?? plainStyles();
  const layout = solveDashboardLayout({ columns: input.columns, rows: input.rows });
  const view = resolveDashboardView(input.snapshot, renderState(input), { modelByTicketId: input.modelByTicketId });
  const top = renderTopStrip({ ...input, columns: layout.columns }, view, styles);
  const footer = renderFooter(layout.columns, styles);
  const lines = "epicWidth" in layout ? [top, ...renderThreePaneBody(view, layout), footer] : [top, ...renderResizeBody(layout.columns, layout.rows - 2, layout.reason), footer];

  return normalizeLines(lines, layout.columns, layout.rows);
}

function renderState(input: DashboardRenderInput): DashboardState {
  return {
    showCompleted: input.state?.showCompleted ?? defaultDashboardState.showCompleted,
    selectedEpicId: input.state?.selectedEpicId ?? input.selectedEpicId,
    selectedTicketId: input.state?.selectedTicketId ?? input.selectedTicketId,
    filter: {
      text: input.state?.filter.text ?? defaultDashboardState.filter.text,
      statuses: input.state?.filter.statuses ?? defaultDashboardState.filter.statuses,
      model: input.state?.filter.model ?? defaultDashboardState.filter.model,
    },
  };
}

function renderTopStrip(input: DashboardRenderInput, view: DashboardView, styles: DashboardStyles): string {
  const sourcePath = input.sourcePath ?? DEFAULT_FEATURES_PATH;
  const syncLabel = input.syncLabel ?? "—";
  const liveSessionCount = input.liveSessionCount ?? 0;
  const completed = view.state.showCompleted ? "shown" : "hidden";
  const filter = filterSummary(view.state.filter);
  const filterPart = filter ? `  filter: ${filter}` : "";
  const line = ` wf dashboard  source: ${sourcePath}  sync: ${syncLabel}  live: ${liveSessionCount}  completed: ${completed}${filterPart}`;
  return styles.statusLineBg(fit(line, input.columns));
}

function renderFooter(columns: number, styles: DashboardStyles): string {
  const hints = columns >= 96 ? ["↑/↓ move", "c completed", "/ filter"] : ["↑/↓", "c", "/"];
  return styles.statusLineBg(fit(` ${hints.join("      ")}`, columns));
}

function renderResizeBody(columns: number, rows: number, reason: "too-narrow" | "too-short"): string[] {
  const message = reason === "too-narrow" ? "Resize wider for wf dashboard" : "Resize taller for wf dashboard";
  const safeRows = Math.max(0, rows);
  const middle = Math.floor(safeRows / 2);

  return Array.from({ length: safeRows }, (_, index) => {
    if (index !== middle) return blank(columns);
    const leftPad = Math.max(0, Math.floor((columns - message.length) / 2));
    return fit(`${" ".repeat(leftPad)}${message}`, columns);
  });
}

function renderThreePaneBody(view: DashboardView, layout: ThreePaneLayout): string[] {
  const epicLines = padPane(renderEpicPane(view), layout.epicWidth, layout.bodyRows);
  const ticketLines = padPane(renderTicketPane(view, layout), layout.ticketWidth, layout.bodyRows);
  const detailLines = padPane(renderDetailPane(view), layout.detailWidth, layout.bodyRows);

  return Array.from({ length: layout.bodyRows }, (_, index) => `${epicLines[index] ?? blank(layout.epicWidth)}│${ticketLines[index] ?? blank(layout.ticketWidth)}│${detailLines[index] ?? blank(layout.detailWidth)}`);
}

function renderEpicPane(view: DashboardView): string[] {
  const lines = ["", " EPICS", ""];

  if (view.epics.length === 0) {
    lines.push(` ${emptyMessage(view)}`);
    return lines;
  }

  for (const epic of view.epics) {
    const marker = epic.selected ? "▶" : " ";
    const active = epic.activeCount > 0 ? `  ${epic.activeCount}a` : "";
    const completed = view.state.showCompleted ? `  ${epic.doneCount}/${epic.totalCount}d` : epic.hiddenCompletedCount > 0 ? `  ${epic.hiddenCompletedCount}h` : "";
    lines.push(` ${marker} ${epic.title}  ${epic.visibleCount}v${active}${completed}`);
  }

  return lines;
}

function renderTicketPane(view: DashboardView, layout: ThreePaneLayout): string[] {
  if (!view.selectedEpic) {
    const lines = ["", " EPIC: —", ` ${view.totals.visibleTickets} tickets`, ""];
    const filter = filterSummary(view.state.filter);
    if (filter) lines.push(` FILTER / ${filter}   ${view.totals.visibleTickets} matches`, "");
    lines.push(` ${emptyMessage(view)}`, " No visible tickets");
    return lines;
  }

  const blockedCount = view.selectedEpic.tickets.filter((ticket) => ticket.blocked).length;
  const hidden = view.selectedEpic.hiddenCompletedCount > 0 ? ` • ${view.selectedEpic.hiddenCompletedCount} hidden` : "";
  const lines = [
    "",
    ` EPIC: ${view.selectedEpic.title}`,
    ` ${view.selectedEpic.visibleCount} tickets • ${blockedCount} blocked${hidden}`,
    "",
  ];

  const filter = filterSummary(view.state.filter);
  if (filter) lines.push(` FILTER / ${filter}   ${view.totals.visibleTickets} matches`, "");

  lines.push(` TICKETS (${view.selectedEpic.visibleCount})`, " ──────────────────────────────────────────────────────────────────────────────");

  if (view.selectedEpic.tickets.length === 0) {
    lines.push(" No visible tickets");
    return lines;
  }

  for (const ticket of view.selectedEpic.tickets) {
    lines.push(...renderTicketCard(ticket, layout.tier));
  }

  return lines;
}

function renderTicketCard(ticket: DashboardTicketCard, tier: ThreePaneLayout["tier"]): string[] {
  const marker = ticket.selected ? ">" : " ";
  const stage = ticket.stage.toUpperCase();
  const status = ticket.statusLabel.toUpperCase() === stage ? "" : ` ${ticket.statusLabel}`;
  const model = `model: ${ticket.modelLabel}`;

  if (tier === "lg") {
    const blockers = ticket.blockedBy.length > 0 ? ` blocked:${ticket.blockedBy.join(",")}` : "";
    return [` ${marker} ${ticket.id} P${ticket.priority} ${stage}${status} ${model}${blockers} ${ticket.description}`];
  }

  const blockers = ticket.blockedBy.length > 0 ? `blocked: ${ticket.blockedBy.join(", ")}` : "ready";
  return [` ${marker} ${ticket.id}  P${ticket.priority}  ${stage}${status}   ${model}`, `   ${blockers}  ${ticket.artifactLabel}  ${ticket.description}`];
}

function renderDetailPane(view: DashboardView): string[] {
  const ticket = view.selectedTicket?.ticket;
  if (!ticket) {
    return [
      "",
      " TICKET —",
      " No visible tickets",
      "",
      " SUMMARY",
      " No artifact selected",
      "",
      " AGENT SESSIONS (tmux)",
      " No live session data in render model",
      "",
      " METADATA",
      " —",
    ];
  }

  const lines = ["", ` TICKET ${ticket.ticket.id} ${statusLabel(ticket)}`];
  lines.push(...wrapTextWithAnsi(` ${ticket.ticket.description}`, 80).slice(0, 2));
  lines.push("", " SUMMARY", ` ${ticket.artifact.kind}: ${ticket.artifact.path}`, ` stage: ${ticket.stage.stage}`);
  lines.push("", " AGENT SESSIONS (tmux)", " No live session data in render model");
  lines.push("", " METADATA", ` Priority P${ticket.ticket.priority}  Created ${ticket.ticket.created_at ?? "—"}  Completed ${ticket.ticket.completed_at ?? "—"}`);
  lines.push(` Dependencies ${ticket.ticket.depends_on.length > 0 ? ticket.ticket.depends_on.join(", ") : "—"}`);
  lines.push(` References ${ticket.ticket.references?.length ?? 0}`);
  if (ticket.ticket.plan_file) lines.push(` Plan file ${ticket.ticket.plan_file}`);
  return lines;
}

function emptyMessage(view: DashboardView): string {
  if (view.emptyReason === "completed-hidden") return "All work is completed — press c to show";
  if (view.emptyReason === "filter-no-epics" || view.emptyReason === "filter-no-tickets") return "No epics match filter";
  return "No epics in features.yaml";
}

function filterSummary(filter: DashboardFilterState): string {
  const parts = [];
  if (filter.text.trim()) parts.push(filter.text.trim());
  if (filter.statuses.length > 0) parts.push(`status:${filter.statuses.join(",")}`);
  if (filter.model.trim()) parts.push(`model:${filter.model.trim()}`);
  return parts.join(" ");
}

function statusLabel(ticket: WorkflowTicket): string {
  if (ticket.blocked) return "BLOCKED";
  if (ticket.ticket.status === "in_progress") return "ACTIVE";
  if (ticket.ticket.status === "done") return "COMMITTED";
  return ticket.ticket.status.toUpperCase();
}

function padPane(lines: string[], width: number, rows: number): string[] {
  const fitted = lines.map((line) => fit(line, width));
  while (fitted.length < rows) fitted.push(blank(width));
  return fitted.slice(0, rows);
}

function normalizeLines(lines: string[], columns: number, rows: number): string[] {
  const fitted = lines.map((line) => fit(line, columns));
  while (fitted.length < rows) fitted.push(blank(columns));
  return fitted.slice(0, rows);
}
