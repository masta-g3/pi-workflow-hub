import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { DEFAULT_FEATURES_PATH, type WorkflowEpic, type WorkflowSnapshot, type WorkflowTicket } from "../core/features.js";
import { blank, fit, solveDashboardLayout, type ThreePaneLayout } from "./layout.js";
import { plainStyles, type DashboardStyles } from "./theme.js";

export interface DashboardRenderInput {
  snapshot: WorkflowSnapshot;
  columns: number;
  rows: number;
  sourcePath?: string;
  syncLabel?: string;
  liveSessionCount?: number;
  selectedEpicId?: string;
  selectedTicketId?: string;
  styles?: DashboardStyles;
}

interface Selection {
  epic: WorkflowEpic | undefined;
  ticket: WorkflowTicket | undefined;
}

export function renderWorkflowDashboard(input: DashboardRenderInput): string {
  return renderWorkflowDashboardLines(input).join("\n");
}

export function renderWorkflowDashboardLines(input: DashboardRenderInput): string[] {
  const styles = input.styles ?? plainStyles();
  const layout = solveDashboardLayout({ columns: input.columns, rows: input.rows });
  const top = renderTopStrip({ ...input, columns: layout.columns }, styles);
  const footer = renderFooter(layout.columns, styles);
  const lines = "epicWidth" in layout ? [top, ...renderThreePaneBody(input, layout), footer] : [top, ...renderResizeBody(layout.columns, layout.rows - 2, layout.reason), footer];

  return normalizeLines(lines, layout.columns, layout.rows);
}

function renderTopStrip(input: DashboardRenderInput, styles: DashboardStyles): string {
  const sourcePath = input.sourcePath ?? DEFAULT_FEATURES_PATH;
  const syncLabel = input.syncLabel ?? "—";
  const liveSessionCount = input.liveSessionCount ?? 0;
  const line = ` wf dashboard  source: ${sourcePath}  sync: ${syncLabel}  live: ${liveSessionCount}`;
  return styles.statusLineBg(fit(line, input.columns));
}

function renderFooter(columns: number, styles: DashboardStyles): string {
  const hints = columns >= 96 ? ["enter open", "a spawn agent", "/ filter", "r refresh", "q quit", "? help"] : ["enter open", "q quit", "? help"];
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

function renderThreePaneBody(input: DashboardRenderInput, layout: ThreePaneLayout): string[] {
  const selection = selectVisible(input.snapshot, input.selectedEpicId, input.selectedTicketId);
  const epicLines = padPane(renderEpicPane(input.snapshot, selection), layout.epicWidth, layout.bodyRows);
  const ticketLines = padPane(renderTicketPane(selection), layout.ticketWidth, layout.bodyRows);
  const detailLines = padPane(renderDetailPane(selection), layout.detailWidth, layout.bodyRows);

  return Array.from({ length: layout.bodyRows }, (_, index) => `${epicLines[index] ?? blank(layout.epicWidth)}│${ticketLines[index] ?? blank(layout.ticketWidth)}│${detailLines[index] ?? blank(layout.detailWidth)}`);
}

function selectVisible(snapshot: WorkflowSnapshot, selectedEpicId: string | undefined, selectedTicketId: string | undefined): Selection {
  const epic = snapshot.epics.find((item) => item.id === selectedEpicId) ?? snapshot.epics[0];
  const ticket = epic?.visibleTickets.find((item) => item.ticket.id === selectedTicketId) ?? epic?.visibleTickets[0];
  return { epic, ticket };
}

function renderEpicPane(snapshot: WorkflowSnapshot, selection: Selection): string[] {
  const lines = ["", " EPICS", ""];

  if (snapshot.epics.length === 0) {
    lines.push(" No visible epics");
    return lines;
  }

  for (const epic of snapshot.epics) {
    const marker = epic.id === selection.epic?.id ? "▶" : " ";
    const active = epic.activeCount > 0 ? ` active ${epic.activeCount}` : "";
    lines.push(` ${marker} ${epic.title}  ${epic.visibleCount}${active}`);
  }

  return lines;
}

function renderTicketPane(selection: Selection): string[] {
  if (!selection.epic) {
    return ["", " EPIC: —", " 0 tickets • 0 blocked • 0 committed", "", " TICKETS (0)", " No visible tickets"];
  }

  const blockedCount = selection.epic.visibleTickets.filter((ticket) => ticket.blocked).length;
  const committedCount = selection.epic.tickets.filter((ticket) => ticket.successful).length;
  const lines = [
    "",
    ` EPIC: ${selection.epic.title}`,
    ` ${selection.epic.visibleCount} tickets • ${blockedCount} blocked • ${committedCount} committed`,
    "",
    ` TICKETS (${selection.epic.visibleCount})`,
    " ──────────────────────────────────────────────────────────────────────────────",
  ];

  if (selection.epic.visibleTickets.length === 0) {
    lines.push(" No visible tickets");
    return lines;
  }

  selection.epic.visibleTickets.forEach((ticket, index) => {
    const marker = ticket.ticket.id === selection.ticket?.ticket.id ? ">" : " ";
    lines.push(` ${marker} ${index + 1} ${ticket.ticket.id} P${ticket.ticket.priority} ${ticket.stage.stage} ${ticket.ticket.description}`);
  });

  return lines;
}

function renderDetailPane(selection: Selection): string[] {
  if (!selection.ticket) {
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

  const ticket = selection.ticket;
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
