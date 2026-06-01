import { visibleWidth } from "@earendil-works/pi-tui";
import { DEFAULT_FEATURES_PATH, type WorkflowTicket } from "../core/features.js";
import {
  defaultDashboardState,
  resolveDashboardView,
  type DashboardFilterState,
  type DashboardState,
  type DashboardStatusFilter,
  type DashboardTicketCard,
  type DashboardTicketSessionRow,
  type DashboardView,
  type ResolveDashboardViewOptions,
} from "./dashboard-state.js";
import { blank, fit, solveDashboardLayout, type ThreePaneLayout } from "./layout.js";
import { box, bullets, checklist, keyValue, padInner, PaneBuilder, rule, sessionTableWidths, splitRow, table, timelineBadge, timelineLabels, timelineNodes, wrapInner, type TimelineSpec } from "./compose.js";
import { plainStyles, SPACING, stripAnsi, type DashboardStyles } from "./theme.js";
import { renderTwoColumnPicker, type PickerState } from "./two-column-picker.js";
import type { WorkflowActionId } from "../core/workflow-actions.js";
import { DEFAULT_WORKFLOW_DEFINITION, type WorkflowDefinition } from "../core/workflow-definition.js";
import type { BulkRestartPlan } from "./bulk-restart.js";

export interface DashboardRenderInput {
  snapshot: Parameters<typeof resolveDashboardView>[0];
  columns: number;
  rows: number;
  sourcePath?: string;
  projectName?: string;
  syncLabel?: string;
  liveSessionCount?: number;
  selectedEpicId?: string;
  selectedTicketId?: string;
  state?: DashboardState;
  modelByTicketId?: ResolveDashboardViewOptions["modelByTicketId"];
  artifactsByTicketId?: ResolveDashboardViewOptions["artifactsByTicketId"];
  previewLinesByTicketId?: ResolveDashboardViewOptions["previewLinesByTicketId"];
  outcomeByTicketId?: ResolveDashboardViewOptions["outcomeByTicketId"];
  actionsByTicketId?: ResolveDashboardViewOptions["actionsByTicketId"];
  sessionsByTicketId?: ResolveDashboardViewOptions["sessionsByTicketId"];
  skillsByTicketId?: ResolveDashboardViewOptions["skillsByTicketId"];
  mcpByTicketId?: ResolveDashboardViewOptions["mcpByTicketId"];
  footer?: DashboardFooterMode;
  picker?: DashboardPickerMode;
  help?: boolean;
  styles?: DashboardStyles;
  workflowDefinition?: WorkflowDefinition;
}

export interface DashboardPickerMode {
  state: PickerState;
  message?: string;
}

export type DashboardFilterField = "text" | "statuses" | "model";

export type DashboardFooterMode =
  | { type: "normal" }
  | { type: "message"; message: string }
  | { type: "send"; target: string; value: string; error?: string }
  | { type: "workflow"; target: string; action: WorkflowActionId; value: string; requiresConfirmation: boolean; error?: string }
  | { type: "restart"; target: string; error?: string }
  | { type: "bulk-restart"; plan: BulkRestartPlan; error?: string }
  | { type: "forget"; target: string; error?: string }
  | { type: "filter"; text: string; statuses: string; model: string; field: DashboardFilterField; error?: string }
  | { type: "create"; epic: string; description: string; priority: string; field: "epic" | "description" | "priority"; error?: string };

export function renderWorkflowDashboard(input: DashboardRenderInput): string {
  return renderWorkflowDashboardLines(input).join("\n");
}

export function renderWorkflowDashboardLines(input: DashboardRenderInput): string[] {
  const styles = input.styles ?? plainStyles();
  const layout = solveDashboardLayout({ columns: input.columns, rows: input.rows });
  const view = resolveDashboardView(input.snapshot, renderState(input), {
    modelByTicketId: input.modelByTicketId,
    artifactsByTicketId: input.artifactsByTicketId,
    previewLinesByTicketId: input.previewLinesByTicketId,
    outcomeByTicketId: input.outcomeByTicketId,
    actionsByTicketId: input.actionsByTicketId,
    sessionsByTicketId: input.sessionsByTicketId,
    skillsByTicketId: input.skillsByTicketId,
    mcpByTicketId: input.mcpByTicketId,
  });
  const contentColumns = Math.max(0, layout.columns - 2);
  const contentLayout = framedLayout(layout, contentColumns);
  const top = renderTopStrip({ ...input, columns: contentColumns }, view, styles);
  const unsupported = !("epicWidth" in contentLayout);
  const footer = renderFooter(contentColumns, styles, input.footer ?? { type: "normal" }, { help: input.help === true && !unsupported && !input.picker, unsupported, filtersActive: Boolean(filterSummary(view.state.filter)) });
  const body = input.picker
    ? renderPickerBody(input.picker, contentColumns, layout.rows - 2, styles)
    : unsupported
      ? renderResizeBody(contentColumns, layout.rows - 2, contentLayout.reason)
      : input.help
        ? renderHelpBody(contentColumns, layout.rows - 2, styles, input.workflowDefinition ?? DEFAULT_WORKFLOW_DEFINITION)
        : renderThreePaneBody(view, contentLayout, styles, input.workflowDefinition ?? DEFAULT_WORKFLOW_DEFINITION);
  const lines = frameDashboardLines(normalizeLines([top, ...body, footer], contentColumns, layout.rows), styles);

  return paintDashboardSurface(lines, styles);
}

function framedLayout(layout: ReturnType<typeof solveDashboardLayout>, contentColumns: number): ReturnType<typeof solveDashboardLayout> {
  if (!("epicWidth" in layout)) return { ...layout, columns: contentColumns };
  return { ...layout, columns: contentColumns, ticketWidth: Math.max(1, layout.ticketWidth - 2) };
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
  const completed = view.state.showCompleted ? `  completed: ${styles.muted("shown")}` : "";
  const filter = filterSummary(view.state.filter);
  const filterPart = filter ? `  filter: ${styles.muted(filter)}` : "";
  const sync = syncLabel.startsWith("error:") ? styles.error(syncLabel) : syncLabel.startsWith("stale") ? styles.warning(syncLabel) : syncLabel.startsWith("synced") ? styles.success(`✓ ${syncLabel}`) : styles.muted(syncLabel);
  const live = liveSessionCount > 0 ? `${styles.success("●")} ${styles.accent(String(liveSessionCount))}` : styles.muted(String(liveSessionCount));
  const left = `${styles.accent("wf")} dashboard`;
  const center = input.projectName ? `project: ${styles.muted(input.projectName)}` : `source: ${styles.muted(sourcePath)}`;
  const right = `sync: ${sync}  live: ${live}${completed}${filterPart}`;
  return styles.statusLineBg(fit(topStripSegments(left, center, right, input.columns), input.columns));
}

function topStripSegments(left: string, center: string, right: string, width: number): string {
  const leftText = ` ${left}`;
  const rightText = ` ${right}`;
  const leftWidth = visibleWidth(leftText);
  const centerWidth = visibleWidth(center);
  const rightWidth = visibleWidth(rightText);
  const centerStart = Math.max(leftWidth + 2, Math.floor((width - centerWidth) / 2));
  const rightStart = width - rightWidth;

  if (centerStart + centerWidth + 2 <= rightStart) {
    return `${leftText}${" ".repeat(centerStart - leftWidth)}${center}${" ".repeat(rightStart - centerStart - centerWidth)}${rightText}`;
  }

  return ` ${left}  ${center}  ${right}`;
}

function renderFooter(columns: number, styles: DashboardStyles, footer: DashboardFooterMode, state: { help: boolean; unsupported: boolean; filtersActive: boolean }): string {
  if (footer.type === "message") return styles.statusLineBg(fit(` ${styles.muted(footer.message)}`, columns));
  if (footer.type === "send") {
    const error = footer.error ? `  • ${styles.error(footer.error)}` : `  • ${styles.muted("esc cancel")}  • ${styles.muted("enter send")}`;
    return styles.statusLineBg(fit(` send to ${footer.target}: ${footer.value}█${error}`, columns));
  }
  if (footer.type === "workflow") {
    const message = `msg: ${footer.value}█`;
    const tail = footer.error
      ? `  • ${styles.error(footer.error)}${footer.requiresConfirmation ? `  • ${styles.accent("y confirm")}  • ${styles.muted("esc cancel")}` : ""}`
      : footer.requiresConfirmation
        ? `  • ${styles.accent("y confirm")}  • ${styles.muted("esc cancel")}`
        : `  • ${styles.muted("tab action")}  • ${styles.muted("enter send")}  • ${styles.muted("esc cancel")}`;
    return styles.statusLineBg(fit(` workflow ${footer.target}: action ${styles.accent(footer.action)}  ${message}${tail}`, columns));
  }
  if (footer.type === "restart") {
    const tail = footer.error ? `  • ${styles.error(footer.error)}` : `  • ${styles.muted("n new conversation")}  • ${styles.muted("esc cancel")}`;
    return styles.statusLineBg(fit(` restart ${footer.target}: ${styles.accent("r/enter")} ${styles.muted("resume saved history")}${tail}`, columns));
  }
  if (footer.type === "bulk-restart") {
    const tail = footer.error ? `  • ${styles.error(footer.error)}` : `  • ${styles.accent("y confirm")}  • ${styles.muted("n/esc cancel")}`;
    return styles.statusLineBg(fit(` ${bulkRestartSummary(footer.plan)}${tail}`, columns));
  }
  if (footer.type === "forget") {
    const tail = footer.error ? `  • ${styles.error(footer.error)}` : `  • ${styles.muted("n cancel")}  • ${styles.muted("esc cancel")}`;
    return styles.statusLineBg(fit(` forget ${footer.target} session? ${styles.accent("y confirm")} ${styles.muted("stop tmux + clear session state; artifacts preserved")}${tail}`, columns));
  }
  if (footer.type === "filter") {
    const text = footerField("search", footer.text, footer.field === "text", styles);
    const statuses = footerField("status", footer.statuses, footer.field === "statuses", styles);
    const model = footerField("model", footer.model, footer.field === "model", styles);
    const tail = footer.error ? `  • ${styles.error(footer.error)}` : `  • ${styles.muted("tab field")}  • ${styles.muted("enter apply")}  • ${styles.muted("x clear")}  • ${styles.muted("esc cancel")}`;
    return styles.statusLineBg(fit(` filter  ${text}   ${statuses}   ${model}${tail}`, columns));
  }
  if (footer.type === "create") {
    const epic = footerField("epic", footer.epic, footer.field === "epic", styles);
    const description = footerField("desc", footer.description, footer.field === "description", styles);
    const priority = footerField("priority", footer.priority, footer.field === "priority", styles);
    const tail = footer.error ? `  • ${styles.error(footer.error)}` : `  • ${styles.muted("tab field")}  • ${styles.muted("enter create")}  • ${styles.muted("esc cancel")}`;
    return styles.statusLineBg(fit(` new ticket  ${epic}   ${description}   ${priority}${tail}`, columns));
  }

  if (state.help) return styles.statusLineBg(fit(` ${styles.muted("? close help")}      ${styles.muted("Esc close")}      Ctrl-C quit`, columns));
  if (state.unsupported) return styles.statusLineBg(fit(` ${styles.warning("Resize to at least 96 cols × 12 rows")}      Ctrl-C quit`, columns));

  const hints = columns < 140
    ? [
        keyHint("?", "help", styles),
        keyHint("↑↓", "move", styles),
        keyHint("←→", "epic", styles),
        keyHint("c", "", styles),
        keyHint("/", "find", styles),
        ...(state.filtersActive ? [keyHint("x", "clear", styles)] : []),
        keyHint("Enter", "", styles),
        keyHint("r", "", styles),
        keyHint("R", "bulk", styles),
        keyHint("f", "", styles),
        keyHint("n", "", styles),
        keyHint("o", "", styles),
        keyHint("p", "send", styles),
        keyHint("w", "", styles),
        keyHint("s", "", styles),
        keyHint("m", "", styles),
        keyHint("q", "quit", styles),
      ]
    : [
        keyHint("?", "help", styles),
        keyHint("↑↓/jk", "move", styles),
        keyHint("←→", "epic", styles),
        keyHint("c", "completed", styles),
        keyHint("/", "filter", styles),
        ...(state.filtersActive ? [keyHint("x", "clear", styles)] : []),
        keyHint("Enter", "open", styles),
        keyHint("r", "restart", styles),
        keyHint("R", "bulk", styles),
        keyHint("f", "forget", styles),
        keyHint("n", "new", styles),
        keyHint("o", "artifact", styles),
        keyHint("p", "send", styles),
        keyHint("w", "workflow", styles),
        keyHint("s", "skills", styles),
        keyHint("m", "mcp", styles),
        keyHint("q/Ctrl-C", "quit", styles),
      ];
  return styles.statusLineBg(distributeFooterHints(hints, columns));
}

function footerField(label: string, value: string, active: boolean, styles: DashboardStyles): string {
  const text = `${label}: ${value}${active ? "█" : ""}`;
  return active ? text : styles.dim(text);
}

function bulkRestartSummary(plan: BulkRestartPlan): string {
  const resume = plan.targets.filter((target) => target.mode === "resume").map((target) => target.ticketId);
  const fresh = plan.targets.filter((target) => target.mode === "new-conversation").map((target) => target.ticketId);
  const parts = [`bulk restart ${plan.targets.length} ${plan.targets.length === 1 ? "ticket" : "tickets"}`];
  if (resume.length > 0) parts.push(`resume ${compactIds(resume)}`);
  if (fresh.length > 0) parts.push(`new ${compactIds(fresh)}`);
  const busy = plan.skipped.filter((skip) => skip.reason === "busy").length;
  if (busy > 0) parts.push(`skip ${busy} busy`);
  return parts.join(" · ");
}

function compactIds(ids: readonly string[]): string {
  if (ids.length <= 3) return ids.join(",");
  return `${ids.slice(0, 3).join(",")}+${ids.length - 3}`;
}

function keyHint(key: string, label: string, styles: DashboardStyles): string {
  return label ? `${styles.accent(key)} ${styles.muted(label)}` : styles.accent(key);
}

function distributeFooterHints(hints: string[], columns: number): string {
  const totalHintWidth = hints.reduce((total, hint) => total + visibleWidth(hint), 0);
  const gaps = Math.max(1, hints.length - 1);
  const remaining = Math.max(gaps, columns - totalHintWidth - 2);
  const baseGap = Math.floor(remaining / gaps);
  const extra = remaining % gaps;
  const line = ` ${hints.map((hint, index) => index === hints.length - 1 ? hint : `${hint}${" ".repeat(baseGap + (index < extra ? 1 : 0))}`).join("")}`;
  return fit(line, columns);
}

function frameDashboardLines(lines: string[], styles: DashboardStyles): string[] {
  if (lines.length === 0) return lines;
  const innerWidth = visibleWidth(stripAnsi(lines[0] ?? ""));
  return lines.map((line, index) => {
    const [left, right] = index === 0 ? ["╭", "╮"] : index === lines.length - 1 ? ["╰", "╯"] : ["│", "│"];
    return `${styles.border(left)}${fit(line, innerWidth)}${styles.border(right)}`;
  });
}

function paintDashboardSurface(lines: string[], styles: DashboardStyles): string[] {
  if (!styles.surface || lines.length <= 2) return lines;
  return lines.map((line, index) => index === 0 || index === lines.length - 1 ? line : styles.surface?.(line) ?? line);
}

function renderPickerBody(picker: DashboardPickerMode, columns: number, rows: number, styles: DashboardStyles): string[] {
  const pickerLines = renderTwoColumnPicker(picker.state, Math.min(columns, 96), styles);
  const message = picker.message ? [fit(` ${picker.message}`, Math.min(columns, 96))] : [];
  const content = [...pickerLines, ...message];
  const topPad = Math.max(0, Math.floor((rows - content.length) / 2));
  const width = Math.min(columns, 96);
  const leftPad = Math.max(0, Math.floor((columns - width) / 2));
  const lines = [
    ...Array.from({ length: topPad }, () => blank(columns)),
    ...content.map((line) => fit(`${" ".repeat(leftPad)}${line}`, columns)),
  ];
  while (lines.length < rows) lines.push(blank(columns));
  return lines.slice(0, rows);
}

function renderHelpBody(columns: number, rows: number, styles: DashboardStyles, workflowDefinition: WorkflowDefinition): string[] {
  const width = Math.min(columns, 96);
  const leftPad = Math.max(0, Math.floor((columns - width) / 2));
  const content = [
    styles.accent(" WF DASHBOARD HELP"),
    " KEYS",
    " Normal: ↑/↓ or j/k move ticket · ←/→ move epic · c completed · q/Ctrl-C quit",
    " Filter: / filter search/status/model · x clear filters",
    " Global: ? help     n new ticket     o open selected plan/archive artifact",
    " Session: Enter open/switch · r restart selected · R bulk affected · f forget stale session",
    "         p send live session     w workflow step     s skills     m mcp",
    " Create: n new ticket · tab/↑↓ field · enter create · esc cancel",
    " Send: enter send · esc cancel · one-line prompt only",
    " Workflow: w next · tab/↑↓ action · optional msg · enter send · y confirm commit · esc cancel",
    " Restart: r/enter resume · n new conversation · esc cancel",
    " Bulk restart: R summary · y confirm · n/esc cancel · running/starting skipped",
    " Forget: y confirm stop tmux + clear session state; artifacts preserved · n/esc cancel",
    " Picker: ↑/↓ or j/k move · ←/→ or tab column · space toggle · type filter",
    "         enter apply · esc cancel",
    " STATUS LEGEND",
    " PENDING ready or waiting to start",
    " ACTIVE in progress",
    " BLOCKED incomplete dependencies",
    " COMMITTED done and archived/committed",
    " ABANDONED terminal but not successful",
    " SUPERSEDED terminal but not successful",
    "",
    " TIMELINE LEGEND",
    ` ${workflowLegend(workflowDefinition)}`,
    " ● filled nodes show reached/current stages · ○ dim nodes show future or dropped stages",
    " ✓ committed · × abandoned/superseded · ! blocked before next phase",
    " Only listed keys are interactive in this TUI.",
  ];
  const topPad = Math.max(0, Math.floor((rows - content.length) / 2));
  const lines = [
    ...Array.from({ length: topPad }, () => blank(columns)),
    ...content.map((line) => fit(`${" ".repeat(leftPad)}${fit(line, width)}`, columns)),
  ];
  while (lines.length < rows) lines.push(blank(columns));
  return lines.slice(0, rows);
}

function workflowLegend(definition: WorkflowDefinition): string {
  const shorts = definition.actions.map((action) => action.short).join(" ");
  const labels = definition.actions.map((action) => action.label).join(" · ");
  return `${shorts} = ${labels}`;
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

function renderThreePaneBody(view: DashboardView, layout: ThreePaneLayout, styles: DashboardStyles, workflowDefinition: WorkflowDefinition): string[] {
  const paneRows = Math.max(0, layout.bodyRows - 1);
  const ruleLine = styles.border("─".repeat(layout.columns));
  const epicLines = renderEpicPane(view, styles, layout.epicWidth, paneRows);
  const ticketLines = renderTicketPane(view, layout, styles, paneRows, workflowDefinition);
  const detailLines = renderDetailPane(view, styles, layout.detailWidth, paneRows);
  const separator = styles.border("│");
  const paneBody = Array.from(
    { length: paneRows },
    (_, index) => `${epicLines[index] ?? blank(layout.epicWidth)}${separator}${ticketLines[index] ?? blank(layout.ticketWidth)}${separator}${detailLines[index] ?? blank(layout.detailWidth)}`,
  );
  return [ruleLine, ...paneBody];
}

function renderEpicPane(view: DashboardView, styles: DashboardStyles, width: number, rows: number): string[] {
  const pane = new PaneBuilder({ width, rows, styles });
  pane.heading("EPICS").blank();

  if (view.epics.length === 0) {
    pane.text(emptyMessage(view));
    return pane.finalize(styles.pane ?? ((text) => text));
  }

  for (const epic of view.epics) {
    const left = `${epic.selected ? selectedBorder("▎", styles) : " "}${epic.activeCount > 0 ? styles.accent(epic.title) : epic.title}`;
    const count = styles.muted(String(epic.visibleCount));
    const line = splitRow(left, count, pane.innerWidth);
    pane.push(epic.selected ? (styles.selected?.(line) ?? line) : line);
    if (view.state.showCompleted && epic.doneCount > 0 && pane.innerWidth >= 20) pane.push(padInner(`  ${styles.muted(`${epic.doneCount}/${epic.totalCount} done`)}`, pane.innerWidth));
  }

  return pane.finalize(styles.pane ?? ((text) => text));
}

function renderTicketPane(view: DashboardView, layout: ThreePaneLayout, styles: DashboardStyles, rows: number, workflowDefinition: WorkflowDefinition): string[] {
  const pane = new PaneBuilder({ width: layout.ticketWidth, rows, styles });

  if (!view.selectedEpic) {
    pane.heading("EPIC: —").blank().text(`${view.totals.visibleTickets} tickets`).blank().text(emptyMessage(view)).text("No visible tickets");
    return pane.finalize(styles.pane ?? ((text) => text));
  }

  const blockedCount = view.selectedEpic.tickets.filter((ticket) => ticket.blocked).length;
  const committedCount = view.selectedEpic.tickets.filter((ticket) => ticket.status === "done").length;
  const activeChip = view.selectedEpic.activeCount > 0 ? styles.accent("[active]") : "";
  pane.push(splitRow(`${styles.muted("EPIC:")} ${view.selectedEpic.title}`, activeChip, pane.innerWidth));
  pane.blank();
  const blockedLabel = blockedCount > 0 ? styles.warning(`${blockedCount} blocked`) : styles.muted(`${blockedCount} blocked`);
  pane.push(padInner(`${view.selectedEpic.visibleCount} tickets  •  ${blockedLabel}  •  ${styles.success(`${committedCount} committed`)}`, pane.innerWidth));
  const filter = filterSummary(view.state.filter);
  if (filter) pane.blank().push(padInner(styles.muted(`FILTER / ${filter}   ${view.totals.visibleTickets} matches`), pane.innerWidth));
  pane.blank().heading(`TICKETS (${view.selectedEpic.visibleCount})`).rule();

  if (view.selectedEpic.tickets.length === 0) {
    pane.blank().text("No visible tickets");
    return pane.finalize(styles.card ?? styles.pane ?? ((text) => text));
  }

  const blocks = view.selectedEpic.tickets.map((ticket, index) => ({
    ticketId: ticket.id,
    lines: [
      ...renderTicketCard(ticket, layout, styles, pane.innerWidth, workflowDefinition),
      ...(index < view.selectedEpic!.tickets.length - 1 ? [...Array.from({ length: SPACING.cardGap }, () => ""), rule(pane.innerWidth, styles)] : []),
    ],
  }));
  const availableRows = Math.max(0, rows - pane.lineCount);
  const totalBlockRows = blocks.reduce((total, block) => total + block.lines.length, 0);
  const hasOverflow = totalBlockRows > availableRows;
  const viewport = selectTicketViewport(blocks, view.selectedTicket?.id, Math.max(0, availableRows - (hasOverflow ? 1 : 0)));

  if (hasOverflow) pane.push(ticketViewportAffordance(viewport, blocks.length, pane.innerWidth, styles));
  pane.push(...viewport.visibleBlocks.flatMap((block) => block.lines));

  return pane.finalize(styles.card ?? styles.pane ?? ((text) => text));
}

interface TicketBlock {
  ticketId: string;
  lines: string[];
}

function selectTicketViewport(blocks: TicketBlock[], selectedId: string | undefined, rows: number): { startIndex: number; visibleBlocks: TicketBlock[]; hiddenBefore: number; hiddenAfter: number } {
  if (blocks.length === 0) return { startIndex: 0, visibleBlocks: [], hiddenBefore: 0, hiddenAfter: 0 };

  const selectedIndex = Math.max(0, blocks.findIndex((block) => block.ticketId === selectedId));
  let startIndex = selectedIndex;
  let endIndex = selectedIndex + 1;
  let usedRows = blocks[selectedIndex]?.lines.length ?? 0;

  while (startIndex > 0 && usedRows + blocks[startIndex - 1]!.lines.length <= rows) {
    startIndex -= 1;
    usedRows += blocks[startIndex]!.lines.length;
  }
  while (endIndex < blocks.length && usedRows + blocks[endIndex]!.lines.length <= rows) {
    usedRows += blocks[endIndex]!.lines.length;
    endIndex += 1;
  }

  return {
    startIndex,
    visibleBlocks: blocks.slice(startIndex, endIndex),
    hiddenBefore: startIndex,
    hiddenAfter: blocks.length - endIndex,
  };
}

function ticketViewportAffordance(viewport: ReturnType<typeof selectTicketViewport>, total: number, innerWidth: number, styles: DashboardStyles): string {
  const first = viewport.startIndex + 1;
  const last = viewport.startIndex + viewport.visibleBlocks.length;
  const before = viewport.hiddenBefore > 0 ? `↑${viewport.hiddenBefore}` : "";
  const after = viewport.hiddenAfter > 0 ? `↓${viewport.hiddenAfter}` : "";
  const hidden = [before, after].filter(Boolean).join(" ");
  return padInner(styles.muted(`showing ${first}-${last}/${total}${hidden ? `  ${hidden}` : ""}`), innerWidth);
}

function renderTicketCard(ticket: DashboardTicketCard, layout: ThreePaneLayout, styles: DashboardStyles, innerWidth: number, workflowDefinition: WorkflowDefinition = DEFAULT_WORKFLOW_DEFINITION): string[] {
  const contentWidth = ticket.selected ? Math.max(0, innerWidth - 2) : innerWidth;
  const rightWidth = layout.tier === "lg" ? 10 : 14;
  const leftWidth = Math.max(16, contentWidth - rightWidth - 1);
  const index = styles.muted(String(ticket.index + 1));
  const id = styles.accent(ticket.id);
  const priority = styles.warning(`P${ticket.priority}`);
  const model = ticket.modelLabel.trim() === "—" ? "" : ticket.modelLabel.trim();
  const date = ticket.ticket.ticket.created_at ?? "";
  const description = ticketPreviewLines(ticket.description, leftWidth, layout.tier === "lg" ? 1 : 2);
  const minDescriptionRows = date && layout.tier !== "lg" ? 2 : 1;
  const descriptionRows = layout.tier === "lg" ? description : [...description, ...Array.from({ length: Math.max(0, minDescriptionRows - description.length) }, () => "")];
  const status = workflowStatusLabel(ticket.ticket, styles);
  const spec = timelineSpec(ticket.ticket, workflowDefinition);
  const badge = timelineBadge(spec, styles);
  const title = `${index}   ${id}   ${styles.dim("│")}   ${priority}`;
  const metaLabel = model ? styles.muted("agent") : "";
  const metaName = model ? styles.muted(`◦ ${model}`) : "";
  const lines = [
    splitRow(title, metaLabel, contentWidth),
    ...descriptionRows.map((line, lineIndex) => splitRow(`    ${line.trimEnd()}`, lineIndex === 0 ? metaName : styles.muted(date), contentWidth)),
    splitRow(`    ${timelineNodes(spec, styles)}`, `${badge ? `${badge} ` : ""}${status}`, contentWidth),
    padInner(`    ${timelineLabels(styles, workflowDefinition)}`, contentWidth),
  ];

  if (!ticket.selected) return lines;
  return box("", lines, innerWidth, (line) => selectedBorder(line, styles)).map((line) => styles.selected?.(line) ?? line);
}

function ticketPreviewLines(description: string, width: number, maxRows: number): string[] {
  const wrapped = wrapInner(description, width);
  const visible = wrapped.slice(0, maxRows);
  if (wrapped.length > maxRows && visible.length > 0) visible[visible.length - 1] = fit(`${visible[visible.length - 1].trimEnd()}…`, width);
  return visible;
}

function renderDetailPane(view: DashboardView, styles: DashboardStyles, width: number, rows: number): string[] {
  const pane = new PaneBuilder({ width, rows, styles });
  const card = view.selectedTicket;

  if (!card) {
    pane.heading("TICKET —").text("No visible tickets").blank().heading("ARTIFACTS").text("No workflow artifacts linked").blank().heading("AGENT SESSIONS (tmux)").text("No active session").blank().heading("METADATA").text("—");
    return pane.finalize(styles.card ?? ((text) => text));
  }

  renderTicketSummary(pane, card, styles);
  renderSummaryOutcome(pane, card, styles);
  renderArtifacts(pane, card, styles);
  renderSessions(pane, card, styles);
  renderIntegrations(pane, card, styles);
  renderMetadata(pane, card, styles);

  return pane.finalize(styles.card ?? ((text) => text));
}

function selectedBorder(text: string, styles: DashboardStyles): string {
  return styles.selectedBorder?.(text) ?? styles.border(text);
}

function renderTicketSummary(pane: PaneBuilder, card: DashboardTicketCard, styles: DashboardStyles): void {
  pane.push(splitRow(`${styles.accent("TICKET")} ${card.id}`, statusChip(card.ticket, styles), pane.innerWidth));
  pane.text(card.description).blank(SPACING.sectionGap);
}

function renderSummaryOutcome(pane: PaneBuilder, card: DashboardTicketCard, styles: DashboardStyles): void {
  if (!card.outcome?.parsed) return;
  const completed = card.outcome.sections.completed.map((value) => value.trim()).filter(Boolean).slice(0, 3);
  const deferred = card.outcome.sections.deferred.map((value) => value.trim()).filter(Boolean).slice(0, 3);
  if (completed.length === 0 && deferred.length === 0) return;

  pane.heading("SUMMARY");
  if (completed.length) pane.push(padInner(styles.accent("Completed"), pane.innerWidth), ...checklist(completed, pane.innerWidth, styles));
  if (deferred.length) pane.blank().push(padInner(styles.accent("Deferred"), pane.innerWidth), ...bullets(deferred, pane.innerWidth, styles));
  pane.rule().blank(SPACING.sectionGap);
}

const MAX_RENDERED_SESSION_ROWS = 4;

function renderSessions(pane: PaneBuilder, card: DashboardTicketCard, styles: DashboardStyles): void {
  pane.heading("AGENT SESSIONS (tmux)");
  if (card.sessions.length === 0) {
    pane.text(styles.muted("No active session"));
    pane.rule().blank(SPACING.sectionGap);
    return;
  }

  const widths = sessionTableWidths(pane.innerWidth);
  const rows = card.sessions.slice(0, MAX_RENDERED_SESSION_ROWS).map((session) => [
    sessionLabel(session),
    session.tmuxSession,
    sessionStatus(session, styles),
    sessionSync(session),
  ]);
  pane.push(...table(["agent", "session", "status", "sync"], rows, widths, styles));
  if (card.sessions.length > MAX_RENDERED_SESSION_ROWS) pane.text(`+${card.sessions.length - MAX_RENDERED_SESSION_ROWS} more agent rows`);
  pane.rule().blank(SPACING.sectionGap);
}

function renderArtifacts(pane: PaneBuilder, card: DashboardTicketCard, styles: DashboardStyles): void {
  pane.heading("ARTIFACTS");
  if (!card.artifacts) {
    pane.text("No workflow artifacts linked");
    pane.rule().blank(SPACING.sectionGap);
    return;
  }
  const current = card.artifacts.current;
  pane.push(...keyValue(current.kind, current.path, pane.innerWidth, styles));
  card.artifacts.links
    .filter((link) => link.kind !== "features" && link.kind !== "ticket_scratch" && (link.kind !== current.kind || link.path !== current.path))
    .slice(0, 3)
    .forEach((link) => pane.push(...keyValue(link.kind, link.path, pane.innerWidth, styles)));
  card.artifacts.missing.slice(0, 2).forEach((issue) => pane.push(...keyValue("missing", issue.path, pane.innerWidth, styles)));
  pane.rule().blank(SPACING.sectionGap);
}

function renderIntegrations(pane: PaneBuilder, card: DashboardTicketCard, styles: DashboardStyles): void {
  if (!card.skills && !card.mcp) return;
  if (hasEmptyIntegrations(card)) {
    pane.heading("INTEGRATIONS");
    pane.push(splitRow(`${styles.muted("skills")} 0 project`, `${styles.muted("mcp")} 0 project`, pane.innerWidth));
    pane.blank(SPACING.sectionGap);
    return;
  }

  renderSkills(pane, card, styles);
  renderMcp(pane, card, styles);
}

function hasEmptyIntegrations(card: DashboardTicketCard): boolean {
  if (!card.skills || !card.mcp) return false;
  return card.skills.count === 0 && card.mcp.count === 0 && card.skills.names.length === 0 && card.mcp.names.length === 0;
}

function renderSkills(pane: PaneBuilder, card: DashboardTicketCard, styles: DashboardStyles): void {
  if (!card.skills) return;
  const names = compactNames(card.skills.names);
  const restart = card.sessions.some((session) => session.restartToApplySkills) ? " restart to apply" : "";
  pane.heading("SKILLS").text(`${card.skills.count} enabled (project)${names ? `: ${names}` : ""}${restart}`).blank(SPACING.sectionGap);
}

function renderMcp(pane: PaneBuilder, card: DashboardTicketCard, styles: DashboardStyles): void {
  if (!card.mcp) return;
  const names = compactNames(card.mcp.names);
  const restart = card.sessions.some((session) => session.restartToApplyMcp) ? " restart to apply" : "";
  pane.heading("MCP").text(`${card.mcp.count} enabled (project)${names ? `: ${names}` : ""}${restart}`).blank(SPACING.sectionGap);
}

function renderMetadata(pane: PaneBuilder, card: DashboardTicketCard, styles: DashboardStyles): void {
  const ticket = card.ticket.ticket;
  pane.heading("METADATA");
  pane.push(padInner(`Priority P${ticket.priority}`, pane.innerWidth));
  pane.push(splitRow(`${styles.muted("Created ")}${ticket.created_at ?? "—"}`, `${styles.muted("Completed ")}${ticket.completed_at ?? "—"}`, pane.innerWidth));
  pane.push(splitRow(`${styles.muted("Dependencies ")}${ticket.depends_on.length > 0 ? ticket.depends_on.join(", ") : "—"}`, `${styles.muted("References ")}${String(ticket.references?.length ?? 0)}`, pane.innerWidth));
}

function sessionSync(session: DashboardTicketSessionRow): string {
  return session.statusNote ?? session.freshness ?? "unknown";
}

function sessionStatus(session: DashboardTicketSessionRow, styles: DashboardStyles): string {
  if (session.status === "running") return styles.success(session.status);
  if (session.status === "error") return styles.error(session.status);
  if (session.status === "stopped") return styles.warning(session.status);
  return styles.muted(session.status);
}

function sessionLabel(session: DashboardTicketSessionRow): string {
  if (session.kind !== "subagent") return session.agentName?.trim() || "main";
  const depth = Math.max(1, session.depth ?? 1);
  return `${"  ".repeat(depth)}↳ ${session.agentName?.trim() || session.id}`;
}

function compactNames(names: readonly string[]): string {
  const visible = names.slice(0, 3).join(", ");
  const extra = names.length > 3 ? ` +${names.length - 3}` : "";
  return `${visible}${extra}`;
}

function timelineSpec(ticket: WorkflowTicket, definition: WorkflowDefinition): TimelineSpec {
  return { stage: ticket.stage.stage, status: ticket.ticket.status, blocked: ticket.blocked, definition };
}

function workflowStatusLabel(ticket: WorkflowTicket, styles: DashboardStyles): string {
  if (ticket.ticket.status === "done") return styles.success("COMMITTED");
  if (ticket.ticket.status === "abandoned") return styles.dim("ABANDONED");
  if (ticket.ticket.status === "superseded") return styles.dim("SUPERSEDED");
  if (ticket.blocked) return styles.warning("BLOCKED");
  if (ticket.ticket.status === "in_progress") return styles.accent("ACTIVE");
  return styles.muted("PENDING");
}

function statusGlyph(ticket: WorkflowTicket, styles: DashboardStyles): string {
  if (ticket.ticket.status === "done") return styles.success("✓");
  if (ticket.ticket.status === "abandoned" || ticket.ticket.status === "superseded") return styles.dim("×");
  if (ticket.blocked) return styles.warning("!");
  return "";
}

function statusChip(ticket: WorkflowTicket, styles: DashboardStyles): string {
  const label = workflowStatusLabel(ticket, styles);
  const glyph = statusGlyph(ticket, styles);
  const text = ` ${label}${glyph ? ` ${glyph}` : ""} `;
  if (ticket.ticket.status === "done") return styles.nodeFill?.(text) ?? styles.success(text);
  if (ticket.ticket.status === "in_progress") return styles.selected?.(text) ?? styles.accent(text);
  if (ticket.blocked) return styles.warning(text);
  return styles.muted(text);
}

function emptyMessage(view: DashboardView): string {
  if (view.emptyReason === "completed-hidden") return "All work is completed — completed tickets are hidden";
  if (view.emptyReason === "filter-no-epics" || view.emptyReason === "filter-no-tickets") return "No epics match filter";
  return "No epics in features.yaml";
}

function filterSummary(filter: DashboardFilterState): string {
  const parts = [];
  if (filter.text.trim()) parts.push(filter.text.trim());
  if (filter.statuses.length > 0) parts.push(`status:${filter.statuses.map(filterStatusLabel).join(",")}`);
  if (filter.model.trim()) parts.push(`model:${filter.model.trim()}`);
  return parts.join(" ");
}

function filterStatusLabel(status: DashboardStatusFilter): string {
  if (status === "pending") return "PENDING";
  if (status === "in_progress") return "ACTIVE";
  if (status === "done") return "COMMITTED";
  if (status === "abandoned") return "ABANDONED";
  if (status === "superseded") return "SUPERSEDED";
  if (status === "blocked") return "BLOCKED";
  return status;
}

function normalizeLines(lines: string[], columns: number, rows: number): string[] {
  const fitted = lines.map((line) => fit(line, columns));
  while (fitted.length < rows) fitted.push(blank(columns));
  return fitted.slice(0, rows);
}
