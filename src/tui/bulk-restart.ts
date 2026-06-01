import type { DashboardTicketSessionRow } from "./dashboard-state.js";

export type BulkRestartMode = "resume" | "new-conversation";

export type BulkRestartReason = "skills" | "mcp" | "theme" | "stale";
export type BulkRestartSkipReason = "busy";

export interface BulkRestartTarget {
  ticketId: string;
  mode: BulkRestartMode;
  reasons: BulkRestartReason[];
}

export interface BulkRestartSkip {
  ticketId: string;
  reason: BulkRestartSkipReason;
  status?: string;
}

export interface BulkRestartPlan {
  targets: BulkRestartTarget[];
  skipped: BulkRestartSkip[];
}

export interface PlanBulkRestartInput {
  visibleTicketIds: readonly string[];
  selectedTicketId?: string;
  sessionsByTicketId: ReadonlyMap<string, readonly DashboardTicketSessionRow[]>;
}

export function planBulkRestart(input: PlanBulkRestartInput): BulkRestartPlan {
  const ids = selectedFirst(input.visibleTicketIds, input.selectedTicketId);
  const targets: BulkRestartTarget[] = [];
  const skipped: BulkRestartSkip[] = [];

  for (const ticketId of ids) {
    const session = mainSession(input.sessionsByTicketId.get(ticketId) ?? []);
    if (!session) continue;

    const reasons = restartReasons(session);
    if (reasons.length === 0) continue;

    if (session.status === "running" || session.status === "starting") {
      skipped.push({ ticketId, reason: "busy", status: session.status });
      continue;
    }

    targets.push({
      ticketId,
      mode: session.piSessionFile ? "resume" : "new-conversation",
      reasons,
    });
  }

  return { targets, skipped };
}

function selectedFirst(ids: readonly string[], selectedTicketId: string | undefined): string[] {
  const unique = [...new Set(ids)];
  if (!selectedTicketId || !unique.includes(selectedTicketId)) return unique;
  return [selectedTicketId, ...unique.filter((id) => id !== selectedTicketId)];
}

function mainSession(rows: readonly DashboardTicketSessionRow[]): DashboardTicketSessionRow | undefined {
  return rows.find((row) => row.kind === "main" || !row.kind);
}

function restartReasons(session: DashboardTicketSessionRow): BulkRestartReason[] {
  return [
    ...(session.restartToApplySkills ? ["skills" as const] : []),
    ...(session.restartToApplyMcp ? ["mcp" as const] : []),
    ...(session.restartToApplyTheme ? ["theme" as const] : []),
    ...(session.freshness === "stale" ? ["stale" as const] : []),
  ];
}
