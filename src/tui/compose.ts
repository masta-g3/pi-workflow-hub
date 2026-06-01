import { visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { WorkflowTicket } from "../core/features.js";
import { fit } from "./layout.js";
import { SPACING, type DashboardStyles } from "./theme.js";

export const TIMELINE_WIDTH = 26;

export interface PaneSpec {
  width: number;
  rows: number;
  styles: DashboardStyles;
}

export interface TimelineSpec {
  stage: WorkflowTicket["stage"]["stage"];
  status: WorkflowTicket["ticket"]["status"];
  blocked: boolean;
}

export function wrapInner(text: string, innerWidth: number): string[] {
  if (innerWidth <= 0) return [];
  const wrapped = wrapTextWithAnsi(text.trim(), innerWidth);
  return wrapped.length ? wrapped.map((line) => padInner(line, Math.min(innerWidth, visibleWidth(line) > innerWidth ? innerWidth : visibleWidth(line)))) : [""];
}

export function padInner(text: string, innerWidth: number): string {
  if (innerWidth <= 0) return "";
  const fitted = fit(text, innerWidth);
  const pad = Math.max(0, innerWidth - visibleWidth(fitted));
  return `${fitted}${" ".repeat(pad)}`;
}

export function splitRow(left: string, right: string, innerWidth: number): string {
  if (innerWidth <= 0) return "";
  const safeRight = fit(right, innerWidth).trimEnd();
  const rightWidth = visibleWidth(safeRight);
  if (rightWidth >= innerWidth) return padInner(safeRight, innerWidth);
  const gap = 1;
  const leftWidth = Math.max(0, innerWidth - rightWidth - gap);
  const safeLeft = fit(left, leftWidth).trimEnd();
  return padInner(`${safeLeft}${" ".repeat(Math.max(gap, innerWidth - visibleWidth(safeLeft) - rightWidth))}${safeRight}`, innerWidth);
}

export function columns(cells: { text: string; width: number; align?: "left" | "right" }[], sep = 1): string {
  return cells
    .map((cell) => alignCell(cell.text, cell.width, cell.align ?? "left"))
    .join(" ".repeat(Math.max(0, sep)));
}

export function rule(innerWidth: number, styles: DashboardStyles): string {
  return styles.border("─".repeat(Math.max(0, innerWidth)));
}

export function heading(label: string, innerWidth: number, styles: DashboardStyles): string {
  return padInner(styles.accent(label.toUpperCase()), innerWidth);
}

export function checklist(items: string[], innerWidth: number, styles: DashboardStyles): string[] {
  return items.flatMap((item) => hangingLine(styles.success("✓"), item, innerWidth, styles.text));
}

export function bullets(items: string[], innerWidth: number, styles: DashboardStyles): string[] {
  return items.flatMap((item) => hangingLine(styles.muted("•"), item, innerWidth, styles.muted));
}

export function keyValue(key: string, value: string, innerWidth: number, styles: DashboardStyles): string[] {
  const label = `${key} `;
  const available = Math.max(1, innerWidth - visibleWidth(label));
  const wrapped = wrapInner(value, available);
  return wrapped.map((line, index) => {
    const prefix = index === 0 ? styles.muted(label) : " ".repeat(visibleWidth(label));
    return padInner(`${prefix}${line.trimEnd()}`, innerWidth);
  });
}

export function table(headers: string[], rows: string[][], widths: number[], styles: DashboardStyles): string[] {
  const header = columns(headers.map((text, index) => ({ text: styles.muted(text), width: widths[index] ?? 1 })), 1);
  return [header, ...rows.map((row) => columns(row.map((text, index) => ({ text, width: widths[index] ?? 1 })), 1))];
}

export function sessionTableWidths(innerWidth: number): number[] {
  const separators = 3;
  const agent = Math.min(8, Math.max(5, Math.floor(innerWidth * 0.18)));
  const status = Math.min(10, Math.max(7, Math.floor(innerWidth * 0.2)));
  const sync = Math.min(8, Math.max(5, Math.floor(innerWidth * 0.16)));
  const session = Math.max(8, innerWidth - separators - agent - status - sync);
  return [agent, session, status, sync];
}

export function timelineNodes(spec: TimelineSpec, styles: DashboardStyles): string {
  const activeIndex = workflowSlotIndex(spec.stage);
  const terminal = spec.status === "done" ? "committed" : spec.status === "abandoned" || spec.status === "superseded" ? "dropped" : spec.blocked ? "blocked" : undefined;
  const graph = TIMELINE_SLOTS.map((_, index) => {
    if (terminal === "committed") return styles.success("●");
    if (terminal === "dropped" || terminal === "blocked") return styles.dim("○");
    if (index <= activeIndex) return index === activeIndex ? styles.accent("●") : styles.text("●");
    return styles.dim("○");
  }).join(styles.dim("────"));
  return padInner(graph, TIMELINE_WIDTH);
}

export function timelineLabels(styles: DashboardStyles): string {
  return padInner(TIMELINE_SLOTS.map((slot) => styles.muted(slot.done)).join("    "), TIMELINE_WIDTH);
}

export function timelineBadge(spec: TimelineSpec, styles: DashboardStyles): string {
  if (spec.status === "done") return styles.success("✓");
  if (spec.status === "abandoned" || spec.status === "superseded") return styles.dim("×");
  if (spec.blocked) return styles.warning("!");
  return "";
}

export function box(title: string, contentLines: string[], innerWidth: number, style: (s: string) => string): string[] {
  const bodyWidth = Math.max(0, innerWidth - 2);
  const titleText = title ? ` ${title} ` : "";
  const topRule = Math.max(0, bodyWidth - visibleWidth(titleText));
  const top = `${style("╭")}${titleText}${style("─".repeat(topRule))}${style("╮")}`;
  const bottom = `${style("╰")}${style("─".repeat(bodyWidth))}${style("╯")}`;
  const body = contentLines.map((line) => `${style("│")}${padInner(line, bodyWidth)}${style("│")}`);
  return [top, ...body, bottom].map((line) => padInner(line, innerWidth));
}

export class PaneBuilder {
  private lines: string[] = [];

  constructor(private spec: PaneSpec) {}

  get innerWidth(): number {
    return Math.max(0, this.spec.width - SPACING.gutter * 2);
  }

  get lineCount(): number {
    return this.lines.length;
  }

  push(...inner: string[]): this {
    this.lines.push(...inner);
    return this;
  }

  blank(n = 1): this {
    for (let index = 0; index < n; index += 1) this.lines.push("");
    return this;
  }

  text(text: string): this {
    this.lines.push(...wrapInner(text, this.innerWidth));
    return this;
  }

  heading(label: string): this {
    this.lines.push(heading(label, this.innerWidth, this.spec.styles));
    return this;
  }

  rule(): this {
    this.lines.push(rule(this.innerWidth, this.spec.styles));
    return this;
  }

  finalize(background: (text: string) => string): string[] {
    const gutter = " ".repeat(SPACING.gutter);
    const out = this.lines.map((inner) => background(`${gutter}${padInner(inner, this.innerWidth)}${gutter}`));
    while (out.length < this.spec.rows) out.push(background(" ".repeat(this.spec.width)));
    return out.slice(0, this.spec.rows);
  }
}

function hangingLine(marker: string, value: string, innerWidth: number, style: (text: string) => string): string[] {
  const prefixWidth = 2;
  const wrapped = wrapInner(value, Math.max(1, innerWidth - prefixWidth));
  return wrapped.map((line, index) => padInner(`${index === 0 ? marker : " "} ${style(line.trimEnd())}`, innerWidth));
}

function alignCell(text: string, width: number, align: "left" | "right"): string {
  const fitted = fit(text, Math.max(0, width));
  const pad = " ".repeat(Math.max(0, width - visibleWidth(fitted)));
  return align === "right" ? `${pad}${fitted}` : `${fitted}${pad}`;
}

function workflowSlotIndex(stage: WorkflowTicket["stage"]["stage"]): number {
  if (stage === "plan") return 1;
  if (stage === "execute") return 2;
  if (stage === "review") return 3;
  if (stage === "reflect") return 4;
  if (stage === "commit") return 5;
  return 0;
}

const TIMELINE_SLOTS = [
  { done: "I", future: "i" },
  { done: "P", future: "p" },
  { done: "E", future: "e" },
  { done: "R", future: "r" },
  { done: "F", future: "f" },
  { done: "C", future: "c" },
] as const;
