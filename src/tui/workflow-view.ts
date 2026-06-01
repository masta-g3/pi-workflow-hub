import { visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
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
import { plainStyles, stripAnsi, type DashboardStyles } from "./theme.js";
import { renderTwoColumnPicker, type PickerState } from "./two-column-picker.js";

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
}

export interface DashboardPickerMode {
  state: PickerState;
  message?: string;
}

export type DashboardFooterMode =
  | { type: "normal" }
  | { type: "message"; message: string }
  | { type: "send"; target: string; value: string; error?: string };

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
  const top = renderTopStrip({ ...input, columns: layout.columns }, view, styles);
  const unsupported = !("epicWidth" in layout);
  const footer = renderFooter(layout.columns, styles, input.footer ?? { type: "normal" }, { help: input.help === true && !unsupported && !input.picker, unsupported });
  const body = input.picker
    ? renderPickerBody(input.picker, layout.columns, layout.rows - 2, styles)
    : unsupported
      ? renderResizeBody(layout.columns, layout.rows - 2, layout.reason)
      : input.help
        ? renderHelpBody(layout.columns, layout.rows - 2, styles)
        : renderThreePaneBody(view, layout, styles);
  const lines = normalizeLines([top, ...body, footer], layout.columns, layout.rows);

  return paintDashboardSurface(lines, styles);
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
  const completed = styles.muted(view.state.showCompleted ? "shown" : "hidden");
  const filter = filterSummary(view.state.filter);
  const filterPart = filter ? `  filter: ${styles.muted(filter)}` : "";
  const sync = syncLabel.startsWith("error:") ? styles.error(syncLabel) : syncLabel.startsWith("stale") ? styles.warning(syncLabel) : styles.muted(syncLabel);
  const live = liveSessionCount > 0 ? `${styles.success("●")} ${styles.accent(String(liveSessionCount))}` : styles.muted(String(liveSessionCount));
  const left = `${styles.accent("wf")} dashboard`;
  const center = `source: ${styles.muted(sourcePath)}`;
  const right = `sync: ${sync}  live: ${live}  completed: ${completed}${filterPart}`;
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

function renderFooter(columns: number, styles: DashboardStyles, footer: DashboardFooterMode, state: { help: boolean; unsupported: boolean }): string {
  if (footer.type === "message") return styles.statusLineBg(fit(` ${styles.muted(footer.message)}`, columns));
  if (footer.type === "send") {
    const error = footer.error ? `  • ${styles.error(footer.error)}` : `  • ${styles.muted("esc cancel")}  • ${styles.muted("enter send")}`;
    return styles.statusLineBg(fit(` send to ${footer.target}: ${footer.value}█${error}`, columns));
  }

  if (state.help) return styles.statusLineBg(fit(` ${styles.muted("? close help")}      ${styles.muted("Esc close")}      Ctrl-C quit`, columns));
  if (state.unsupported) return styles.statusLineBg(fit(` ${styles.warning("Resize to at least 96 cols × 12 rows")}      Ctrl-C quit`, columns));

  const gap = columns >= 120 ? "   " : "  ";
  const hints = [
    keyHint("?", "help", styles),
    keyHint("↑↓/jk", "move", styles),
    keyHint("←→", "epic", styles),
    keyHint("c", "completed", styles),
    keyHint("p", "send", styles),
    keyHint("s", "skills", styles),
    keyHint("m", "mcp", styles),
    keyHint("q/Ctrl-C", "quit", styles),
  ];
  return styles.statusLineBg(fit(` ${hints.join(gap)}`, columns));
}

function keyHint(key: string, label: string, styles: DashboardStyles): string {
  return `${styles.accent(key)} ${styles.muted(label)}`;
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

function renderHelpBody(columns: number, rows: number, styles: DashboardStyles): string[] {
  const width = Math.min(columns, 96);
  const leftPad = Math.max(0, Math.floor((columns - width) / 2));
  const content = [
    styles.accent(" WF DASHBOARD HELP"),
    "",
    " KEYS",
    " Normal: ↑/↓ or j/k move ticket · ←/→ move epic · c completed · q/Ctrl-C quit",
    " Global: ? help     p send selected live session     s skills     m mcp",
    " Send: enter send · esc cancel · one-line prompt only",
    " Picker: ↑/↓ or j/k move · ←/→ or tab column · space toggle · type filter",
    "         enter apply · esc cancel",
    " CLI: wf-pi open-ticket · restart-ticket · dispatch · open-plan · open-archive",
    "",
    " STATUS LEGEND",
    " PENDING ready or waiting to start",
    " ACTIVE in progress",
    " BLOCKED incomplete dependencies",
    " COMMITTED done and archived/committed",
    " ABANDONED terminal but not successful",
    " SUPERSEDED terminal but not successful",
    "",
    " TIMELINE LEGEND",
    " I→P→E→R→F→C = init/prime → plan → execute → review → reflect → commit",
    " [E] current slot · uppercase completed · lowercase future",
    " ✓ committed · × abandoned/superseded · ! blocked before next phase",
    "",
    " Only listed single-letter keys are interactive in this TUI.",
  ];
  const topPad = Math.max(0, Math.floor((rows - content.length) / 2));
  const lines = [
    ...Array.from({ length: topPad }, () => blank(columns)),
    ...content.map((line) => fit(`${" ".repeat(leftPad)}${fit(line, width)}`, columns)),
  ];
  while (lines.length < rows) lines.push(blank(columns));
  return lines.slice(0, rows);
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

function renderThreePaneBody(view: DashboardView, layout: ThreePaneLayout, styles: DashboardStyles): string[] {
  const epicLines = padPane(renderEpicPane(view, styles, layout.epicWidth), layout.epicWidth, layout.bodyRows);
  const ticketLines = padPane(renderTicketPane(view, layout, styles), layout.ticketWidth, layout.bodyRows);
  const detailLines = padPane(renderDetailPane(view, styles, layout.detailWidth, layout.bodyRows <= 28), layout.detailWidth, layout.bodyRows);
  const separator = styles.border("│");

  return Array.from({ length: layout.bodyRows }, (_, index) => `${epicLines[index] ?? blank(layout.epicWidth)}${separator}${ticketLines[index] ?? blank(layout.ticketWidth)}${separator}${detailLines[index] ?? blank(layout.detailWidth)}`);
}

function renderEpicPane(view: DashboardView, styles: DashboardStyles, width: number): string[] {
  const lines = ["", section("EPICS", styles), ""];

  if (view.epics.length === 0) {
    lines.push(` ${emptyMessage(view)}`);
    return lines;
  }

  for (const epic of view.epics) {
    const marker = epic.selected ? "▶" : " ";
    const active = epic.activeCount > 0 ? `  ${epic.activeCount}a` : "";
    const completed = view.state.showCompleted ? `  ${epic.doneCount}/${epic.totalCount}d` : epic.hiddenCompletedCount > 0 ? `  ${epic.hiddenCompletedCount}h` : "";
    const row = ` ${marker} ${epic.title}  ${epic.visibleCount}v${styles.accent(active)}${styles.dim(completed)}`;
    lines.push(epic.selected ? selectedEpicSurface(row, width, styles) : paneSurface(row, width, styles));
  }

  return lines;
}

function selectedEpicSurface(line: string, width: number, styles: DashboardStyles): string {
  const accented = `${selectedBorder("│", styles)}${line.slice(1)}`;
  const fitted = fit(accented, width);
  return styles.selected?.(fitted) ?? fitted;
}

function paneSurface(line: string, width: number, styles: DashboardStyles): string {
  const fitted = fit(line, width);
  return styles.pane?.(fitted) ?? fitted;
}

function renderTicketPane(view: DashboardView, layout: ThreePaneLayout, styles: DashboardStyles): string[] {
  if (!view.selectedEpic) {
    const lines = ["", section("EPIC: —", styles), ` ${view.totals.visibleTickets} tickets`, ""];
    const filter = filterSummary(view.state.filter);
    if (filter) lines.push(` FILTER / ${filter}   ${view.totals.visibleTickets} matches`, "");
    lines.push(` ${emptyMessage(view)}`, " No visible tickets");
    return lines;
  }

  const blockedCount = view.selectedEpic.tickets.filter((ticket) => ticket.blocked).length;
  const hidden = view.selectedEpic.hiddenCompletedCount > 0 ? ` • ${view.selectedEpic.hiddenCompletedCount} hidden` : "";
  const lines = [
    "",
    section(`EPIC: ${view.selectedEpic.title}`, styles),
    ` ${view.selectedEpic.visibleCount} tickets • ${blockedCount} blocked${styles.dim(hidden)}`,
    "",
  ];

  const filter = filterSummary(view.state.filter);
  if (filter) lines.push(` ${styles.muted(`FILTER / ${filter}`)}   ${view.totals.visibleTickets} matches`, "");

  lines.push(section(`TICKETS (${view.selectedEpic.visibleCount})`, styles), styles.border(" ──────────────────────────────────────────────────────────────────────────────"));

  if (view.selectedEpic.tickets.length === 0) {
    lines.push(" No visible tickets");
    return lines;
  }

  for (const ticket of view.selectedEpic.tickets) {
    lines.push(...renderTicketCard(ticket, layout, styles));
  }

  return lines;
}

function renderTicketCard(ticket: DashboardTicketCard, layout: ThreePaneLayout, styles: DashboardStyles): string[] {
  const marker = ticket.selected ? ">" : " ";
  const timeline = workflowTimelineField(ticket.ticket, styles);
  const status = workflowStatusLabel(ticket.ticket, styles);
  const model = `model: ${ticket.modelLabel}`;
  const width = layout.ticketWidth;

  if (layout.tier === "lg") {
    const blockers = ticket.blockedBy.length > 0 ? ` blocked:${ticket.blockedBy.join(",")}` : "";
    return [ticketSurface(` ${marker} ${ticket.id} P${ticket.priority} ${timeline} ${status} ${model}${blockers}`, width, ticket.selected, styles)];
  }

  const blockers = ticket.blockedBy.length > 0 ? `blocked: ${ticket.blockedBy.join(", ")}` : "ready";
  if (!ticket.selected) {
    return [
      ticketSurface(`   ${ticket.id}  P${ticket.priority}  ${timeline}  ${status}   ${model}`, width, false, styles),
      ticketSurface(`   ${blockers}  ${ticket.artifactLabel}  ${ticket.description}`, width, false, styles),
      ` ${styles.border("─".repeat(Math.max(0, width - 2)))}`,
    ];
  }

  const title = ` ${ticket.id} `;
  const rule = "─".repeat(Math.max(0, width - title.length - 4));
  return [
    ticketSurface(selectedBorder(` ╭─${title}${rule}╮`, styles), width, true, styles),
    ticketSurface(`${selectedBorder(" │", styles)} ${marker} ${ticket.id}  P${ticket.priority}  ${timeline}  ${status}   ${model}`, width, true, styles),
    ticketSurface(`${selectedBorder(" │", styles)}   ${blockers}  ${ticket.artifactLabel}  ${ticket.description}`, width, true, styles),
    ticketSurface(selectedBorder(` ╰${"─".repeat(Math.max(0, width - 3))}╯`, styles), width, true, styles),
  ];
}

function renderDetailPane(view: DashboardView, styles: DashboardStyles, width: number, compact = false): string[] {
  const card = view.selectedTicket;
  const lines = card
    ? [
        ...renderTicketSummary(card, styles),
        ...renderSummaryOutcome(card, styles, compact),
        ...workflowExplanationLines(card.ticket, styles),
        ...renderPreview(card),
        ...renderArtifacts(card),
        ...renderSessions(card),
        ...renderSkills(card),
        ...renderMcp(card),
        ...renderMetadata(card),
      ]
    : renderEmptyDetailPane();

  return styleDetailPane(lines, width, styles);
}

function selectedBorder(text: string, styles: DashboardStyles): string {
  return styles.selectedBorder?.(text) ?? styles.border(text);
}

function ticketSurface(line: string, width: number, selected: boolean, styles: DashboardStyles): string {
  const fitted = fit(line, width);
  if (selected) return styles.selected?.(fitted) ?? fitted;
  return styles.card?.(fitted) ?? fitted;
}

function styleDetailPane(lines: string[], width: number, styles: DashboardStyles): string[] {
  return lines.map((line) => {
    const title = detailSectionTitle(line);
    const raw = title ? detailSectionLine(title, width, styles) : line;
    const fitted = fit(raw, width);
    return raw.trim() === "" ? fitted : styles.card?.(fitted) ?? fitted;
  });
}

function detailSectionTitle(line: string): string | undefined {
  const value = stripAnsi(line).trim();
  return DETAIL_SECTION_TITLES.has(value) ? value : undefined;
}

function detailSectionLine(title: string, width: number, styles: DashboardStyles): string {
  const suffix = "─".repeat(Math.max(0, width - title.length - 5));
  return ` ${styles.border("─")} ${styles.accent(title)} ${styles.border(suffix)}`;
}

const DETAIL_SECTION_TITLES = new Set(["SUMMARY", "WORKFLOW", "PREVIEW", "ARTIFACTS", "AGENT SESSIONS (tmux)", "SKILLS", "MCP", "METADATA"]);

function renderEmptyDetailPane(): string[] {
  return [
    "",
    " TICKET —",
    " No visible tickets",
    " SUMMARY",
    " No artifact selected",
    " PREVIEW",
    " No preview available",
    " ARTIFACTS",
    " No workflow artifacts linked",
    " AGENT SESSIONS (tmux)",
    " No active session",
    " METADATA",
    " —",
  ];
}

function renderTicketSummary(card: DashboardTicketCard, styles: DashboardStyles): string[] {
  const lines = ["", `${section(`TICKET ${card.id}`, styles)} ${workflowStatusLabel(card.ticket, styles)}`];
  lines.push(...wrapTextWithAnsi(` ${card.description}`, 80).slice(0, 2).map((line) => line.startsWith(" ") ? line : ` ${line}`));
  lines.push(` model: ${card.modelLabel}  stage: ${card.stage}  artifact: ${currentArtifactKind(card)}`);
  return lines;
}

function renderSummaryOutcome(card: DashboardTicketCard, styles: DashboardStyles, compact = false): string[] {
  const lines = [section("SUMMARY", styles), ` Current artifact ${currentArtifactPath(card)}`, ` Outcome: ${artifactOutcome(card)}`];
  if (card.outcome?.parsed && !compact) {
    lines.push(...renderOutcomeSection("OUTCOME", card.outcome.sections.outcome));
    lines.push(...renderOutcomeSection("COMPLETED", card.outcome.sections.completed));
    lines.push(...renderOutcomeSection("DEFERRED", card.outcome.sections.deferred));
  }
  lines.push(...renderActions(card, compact));
  return lines;
}

function renderOutcomeSection(label: string, values: string[]): string[] {
  const first = values.map((value) => value.trim()).find(Boolean);
  return first ? [` ${label} ${first}`] : [];
}

function renderActions(card: DashboardTicketCard, compact = false): string[] {
  const actions = compact ? card.actions.filter((action) => action.enabled).slice(0, 1) : card.actions.slice(0, 2);
  if (actions.length === 0) return [];
  return actions.map((action, index) => {
    const prefix = index === 0 ? " ACTIONS" : "        ";
    const target = action.enabled && action.path ? action.path : `unavailable: ${action.disabledReason ?? "no target"}`;
    return `${prefix} ${actionCommand(action.id)} ${target}`;
  });
}

function actionCommand(id: string): string {
  return id === "open-plan" ? "CLI open-plan" : "CLI open-archive";
}

function renderPreview(card: DashboardTicketCard): string[] {
  const lines = [" PREVIEW"];
  const preview = card.previewLines.map((line) => line.trim()).filter(Boolean).slice(0, 3);
  if (preview.length === 0) return [...lines, " No preview available"];
  return [...lines, ...preview.map((line, index) => ` ${index + 1}. ${line}`)];
}

function renderArtifacts(card: DashboardTicketCard): string[] {
  const lines = [" ARTIFACTS"];
  if (!card.artifacts) return [...lines, " No workflow artifacts linked"];

  lines.push(` ${card.artifacts.current.kind} ${card.artifacts.current.path}`);
  lines.push(...card.artifacts.missing.slice(0, 2).map((issue) => ` missing ${issue.path}`));
  lines.push(...card.artifacts.unsupported.slice(0, 2).map((issue) => ` unsupported ${issue.path}`));

  const current = card.artifacts.current;
  const extraLinks = card.artifacts.links.filter((link) => link.kind !== "features" && (link.kind !== current.kind || link.path !== current.path)).slice(0, 3);
  lines.push(...extraLinks.map((link) => ` ${link.kind} ${link.path}`));
  return lines;
}

const MAX_RENDERED_SESSION_ROWS = 4;

function renderSessions(card: DashboardTicketCard): string[] {
  const lines = [" AGENT SESSIONS (tmux)"];
  if (card.sessions.length === 0) return [...lines, " No active session"];

  const visible = card.sessions.slice(0, MAX_RENDERED_SESSION_ROWS).map((session) => renderSessionRow(card, session));
  const overflow = card.sessions.length > MAX_RENDERED_SESSION_ROWS ? [` +${card.sessions.length - MAX_RENDERED_SESSION_ROWS} more agent rows`] : [];
  return [...lines, ...visible, ...overflow];
}

function renderSessionRow(card: DashboardTicketCard, session: DashboardTicketSessionRow): string {
  const model = sessionModelLabel(card, session);
  const label = sessionLabel(session);
  const note = session.statusNote ?? session.freshness ?? "unknown heartbeat";
  const restart = session.kind === "subagent" ? "" : restartChoices(session);
  const detail = safeSessionDetail(session.kind === "subagent" ? session.taskPreview : session.message);
  return ` ${session.status}  ${label}  ${model}${restart}  ${note}  ${session.tmuxSession}${detail ? `  ${detail}` : ""}`;
}

function sessionModelLabel(card: DashboardTicketCard, session: DashboardTicketSessionRow): string {
  const model = session.modelLabel?.trim();
  if (model) return model;
  if (session.kind === "subagent") return "—";
  return card.modelLabel !== "—" ? card.modelLabel : "—";
}

function safeSessionDetail(value: string | undefined): string | undefined {
  const detail = value?.trim();
  if (!detail) return undefined;
  if (/https?:\/\/|authorization|token=|\btoken\b|api[_-]?key|task\.md|result\.md/i.test(detail)) return undefined;
  return detail;
}

function sessionLabel(session: DashboardTicketSessionRow): string {
  if (session.kind !== "subagent") return session.agentName?.trim() || "main";
  const depth = Math.max(1, session.depth ?? 1);
  return `${"  ".repeat(depth)}↳ ${session.agentName?.trim() || session.id}`;
}

function renderSkills(card: DashboardTicketCard): string[] {
  const summary = card.skills;
  if (!summary) return [];
  const names = skillNames(summary.names);
  const restart = card.sessions.some((session) => session.restartToApplySkills) ? "  restart to apply" : "";
  return [" SKILLS", ` ${summary.count} enabled (project)   s edit${names ? `: ${names}` : ""}${restart}`];
}

function renderMcp(card: DashboardTicketCard): string[] {
  const summary = card.mcp;
  if (!summary) return [];
  const names = compactNames(summary.names);
  const restart = card.sessions.some((session) => session.restartToApplyMcp) ? "  restart to apply" : "";
  return [" MCP", ` ${summary.count} enabled (project)   m edit${names ? `: ${names}` : ""}${restart}`];
}

function skillNames(names: readonly string[]): string {
  return compactNames(names);
}

function compactNames(names: readonly string[]): string {
  const visible = names.slice(0, 3).join(", ");
  const extra = names.length > 3 ? ` +${names.length - 3}` : "";
  return `${visible}${extra}`;
}

function restartChoices(session: DashboardTicketSessionRow): string {
  if (session.status !== "stopped" && session.status !== "error") return "";
  return session.piSessionFile ? "  restart: resume/new" : "  restart: new";
}

function renderMetadata(card: DashboardTicketCard): string[] {
  const ticket = card.ticket.ticket;
  const lines = [
    " METADATA",
    ` Priority P${ticket.priority}  Created ${ticket.created_at ?? "—"}  Completed ${ticket.completed_at ?? "—"}`,
    ` Dependencies ${ticket.depends_on.length > 0 ? ticket.depends_on.join(", ") : "—"}`,
    ` References ${ticket.references?.length ?? 0}${ticket.plan_file ? `  Plan file ${ticket.plan_file}` : ""}`,
  ];
  return lines;
}

function currentArtifactKind(card: DashboardTicketCard): string {
  return card.artifacts?.current.kind ?? card.ticket.artifact.kind;
}

function currentArtifactPath(card: DashboardTicketCard): string {
  return card.artifacts?.current.path ?? card.ticket.artifact.path;
}

function artifactOutcome(card: DashboardTicketCard): string {
  if (card.outcome) return card.outcome.message;
  if (card.artifacts?.current.exists === false || card.ticket.artifact.missing) return `${currentArtifactKind(card).replaceAll("_", " ")} file is missing`;
  if (card.artifacts?.current.exists) return `${currentArtifactKind(card).replaceAll("_", " ")} file exists`;
  return card.ticket.stage.evidence[0]?.detail ?? "no durable workflow artifacts found";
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

function workflowExplanationLines(ticket: WorkflowTicket, styles: DashboardStyles): string[] {
  const lines = [" WORKFLOW", ` timeline ${workflowTimeline(ticket, styles)}`, ` status ${workflowStatusLabel(ticket, styles)}  stage ${ticket.stage.stage}`];
  const blockers = [...ticket.blockedBy, ...ticket.blockedByMissing];
  if (blockers.length > 0) lines.push(` blocked by ${blockers.join(", ")}`);
  lines.push(...ticket.stage.evidence.slice(0, 2).map((item) => ` evidence ${item.detail}`));
  return lines;
}

function workflowTimeline(ticket: WorkflowTicket, styles: DashboardStyles): string {
  if (ticket.ticket.status === "done") return styles.success("I→P→E→R→F→C✓");
  if (ticket.ticket.status === "abandoned" || ticket.ticket.status === "superseded") return styles.dim("I→P→E→R→F→C×");
  if (ticket.blocked) return styles.warning("!I→p→e→r→f→c");

  const activeIndex = workflowSlotIndex(ticket.stage.stage);
  const timeline = TIMELINE_SLOTS.map((slot, index) => {
    if (index < activeIndex) return slot.done;
    if (index === activeIndex) return `[${slot.done}]`;
    return slot.future;
  }).join("→");

  return ticket.ticket.status === "in_progress" ? styles.accent(timeline) : styles.muted(timeline);
}

function workflowTimelineField(ticket: WorkflowTicket, styles: DashboardStyles): string {
  return fit(workflowTimeline(ticket, styles), WORKFLOW_TIMELINE_WIDTH);
}

function workflowStatusLabel(ticket: WorkflowTicket, styles: DashboardStyles): string {
  if (ticket.ticket.status === "done") return styles.success("COMMITTED");
  if (ticket.ticket.status === "abandoned") return styles.dim("ABANDONED");
  if (ticket.ticket.status === "superseded") return styles.dim("SUPERSEDED");
  if (ticket.blocked) return styles.warning("BLOCKED");
  if (ticket.ticket.status === "in_progress") return styles.accent("ACTIVE");
  return styles.muted("PENDING");
}

function workflowSlotIndex(stage: WorkflowTicket["stage"]["stage"]): number {
  if (stage === "plan") return 1;
  if (stage === "execute") return 2;
  if (stage === "review") return 3;
  if (stage === "reflect") return 4;
  if (stage === "commit") return 5;
  return 0;
}

const WORKFLOW_TIMELINE_WIDTH = 13;

const TIMELINE_SLOTS = [
  { done: "I", future: "i" },
  { done: "P", future: "p" },
  { done: "E", future: "e" },
  { done: "R", future: "r" },
  { done: "F", future: "f" },
  { done: "C", future: "c" },
] as const;

function section(label: string, styles: DashboardStyles): string {
  return ` ${styles.accent(label)}`;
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
