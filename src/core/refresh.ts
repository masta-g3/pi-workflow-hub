export type RefreshStatus = "init" | "synced" | "stale" | "error";

export interface RefreshState {
  status: RefreshStatus;
  generation: number;
  lastChangeAt?: number;
  lastAttemptAt?: number;
  lastSuccessAt?: number;
  error?: string;
}

export type RefreshAction =
  | { type: "sourceChanged"; now: number }
  | { type: "refreshStarted"; now: number }
  | { type: "refreshSucceeded"; now: number }
  | { type: "refreshFailed"; now: number; error: string };

export const initialRefreshState: RefreshState = { status: "init", generation: 0 };

export function reduceRefreshState(state: RefreshState, action: RefreshAction): RefreshState {
  switch (action.type) {
    case "sourceChanged":
      return { ...state, status: "stale", lastChangeAt: action.now };
    case "refreshStarted":
      return { ...state, lastAttemptAt: action.now };
    case "refreshSucceeded":
      return {
        status: "synced",
        generation: state.generation + 1,
        lastChangeAt: state.lastChangeAt,
        lastAttemptAt: state.lastAttemptAt,
        lastSuccessAt: action.now,
      };
    case "refreshFailed":
      return {
        ...state,
        status: "error",
        lastAttemptAt: action.now,
        error: cleanError(action.error),
      };
  }
}

export function formatSyncLabel(state: RefreshState, now: number): string {
  if (state.status === "init") return "—";
  if (state.status === "synced") return `synced ${formatAge(state.lastSuccessAt, now, "now", true)}`;
  if (state.status === "stale") return `stale ${formatAge(state.lastChangeAt, now, "0s", false)}`;
  return `error: ${state.error || "refresh failed"}`;
}

function formatAge(timestamp: number | undefined, now: number, currentLabel: string, suffixAgo: boolean): string {
  if (timestamp === undefined) return currentLabel;
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1_000));
  if (seconds === 0) return currentLabel;
  return suffixAgo ? `${seconds}s ago` : `${seconds}s`;
}

function cleanError(error: string): string {
  const clean = error.replace(/\s+/g, " ").trim();
  return clean.length > 0 ? clean.slice(0, 120) : "refresh failed";
}
