import { truncateToWidth } from "@earendil-works/pi-tui";

export type DashboardLayoutTier = "xl" | "lg" | "md" | "sm" | "xs";

export interface DashboardSize {
  columns: number;
  rows: number;
}

export interface ThreePaneLayout {
  tier: "xl" | "lg";
  columns: number;
  rows: number;
  topRows: 1;
  footerRows: 1;
  bodyRows: number;
  epicWidth: number;
  ticketWidth: number;
  detailWidth: number;
}

export type DashboardLayout =
  | ThreePaneLayout
  | {
      tier: DashboardLayoutTier;
      columns: number;
      rows: number;
      reason: "too-narrow" | "too-short";
    };

const MIN_ROWS = 12;

export function classifyDashboardTier(columns: number): DashboardLayoutTier {
  if (columns >= 120) return "xl";
  if (columns >= 96) return "lg";
  if (columns >= 72) return "md";
  if (columns >= 48) return "sm";
  return "xs";
}

export function solveDashboardLayout(size: DashboardSize): DashboardLayout {
  const columns = Math.max(0, Math.floor(size.columns));
  const rows = Math.max(0, Math.floor(size.rows));
  const tier = classifyDashboardTier(columns);

  if (tier === "xs") return { tier, columns, rows, reason: "too-narrow" };
  if (rows < MIN_ROWS) return { tier, columns, rows, reason: "too-short" };
  if (tier === "md" || tier === "sm") return { tier, columns, rows, reason: "too-narrow" };

  const epicWidth = tier === "xl" ? clamp(Math.round(columns * 0.18), 24, 28) : clamp(Math.round(columns * 0.18), 20, 24);
  const detailWidth = tier === "xl" ? clamp(Math.round(columns * 0.36), 44, 56) : clamp(Math.round(columns * 0.36), 34, 44);
  const ticketWidth = Math.max(1, columns - epicWidth - detailWidth - 2);

  return {
    tier,
    columns,
    rows,
    topRows: 1,
    footerRows: 1,
    bodyRows: rows - 2,
    epicWidth,
    ticketWidth,
    detailWidth,
  };
}

export function fit(text: string, width: number): string {
  if (width <= 0) return "";
  const output = truncateToWidth(text, width, "…", true);
  return text.includes("\u001B[") ? output : output.replace(/\u001B\[[0-9;]*m/g, "");
}

export function blank(width: number): string {
  return " ".repeat(Math.max(0, width));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
