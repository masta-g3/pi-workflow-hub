import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_FEATURES_PATH } from "../core/features.js";
import { readSubagentJobsFingerprint } from "../core/subagent-jobs.js";

export const DEFAULT_DASHBOARD_POLL_INTERVAL_MS = 1_000;
export const DEFAULT_DASHBOARD_DEBOUNCE_MS = 250;

export interface RefreshTimerApi {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface DebouncedCallback {
  schedule(): void;
  cancel(): void;
}

export interface DashboardRefreshWatcher {
  start(): Promise<void>;
  stop(): void;
}

export interface CreateDashboardRefreshWatcherOptions {
  projectRoot: string;
  pollIntervalMs?: number;
  debounceMs?: number;
  onChange(): void;
  onRefresh(): void | Promise<void>;
  onError(error: unknown): void;
  readFingerprint?: (projectRoot: string) => Promise<string>;
  timers?: RefreshTimerApi;
}

interface FingerprintEntry {
  path: string;
  directory: boolean;
  missing?: boolean;
  size?: number;
  mtimeMs?: number;
}

const realTimers: RefreshTimerApi = {
  setTimeout(callback, ms) {
    return setTimeout(callback, ms);
  },
  clearTimeout(handle) {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
  setInterval(callback, ms) {
    return setInterval(callback, ms);
  },
  clearInterval(handle) {
    clearInterval(handle as ReturnType<typeof setInterval>);
  },
};

export function createDebouncedCallback(callback: () => void | Promise<void>, delayMs: number, timers: Pick<RefreshTimerApi, "setTimeout" | "clearTimeout"> = realTimers): DebouncedCallback {
  let pending: unknown;

  return {
    schedule() {
      if (pending !== undefined) timers.clearTimeout(pending);
      pending = timers.setTimeout(() => {
        pending = undefined;
        void callback();
      }, delayMs);
    },
    cancel() {
      if (pending !== undefined) timers.clearTimeout(pending);
      pending = undefined;
    },
  };
}

export function createDashboardRefreshWatcher(options: CreateDashboardRefreshWatcherOptions): DashboardRefreshWatcher {
  const timers = options.timers ?? realTimers;
  const readFingerprint = options.readFingerprint ?? readDashboardSourceFingerprint;
  const debounce = createDebouncedCallback(options.onRefresh, options.debounceMs ?? DEFAULT_DASHBOARD_DEBOUNCE_MS, timers);
  let currentFingerprint: string | undefined;
  let interval: unknown;
  let stopped = false;
  let polling = false;

  async function poll(): Promise<void> {
    if (polling || stopped) return;
    polling = true;
    try {
      const nextFingerprint = await readFingerprint(options.projectRoot);
      if (currentFingerprint === undefined) {
        currentFingerprint = nextFingerprint;
        return;
      }
      if (nextFingerprint !== currentFingerprint) {
        currentFingerprint = nextFingerprint;
        options.onChange();
        debounce.schedule();
      }
    } catch (error) {
      options.onError(error);
    } finally {
      polling = false;
    }
  }

  return {
    async start() {
      await poll();
      if (stopped) return;
      interval = timers.setInterval(() => {
        void poll();
      }, options.pollIntervalMs ?? DEFAULT_DASHBOARD_POLL_INTERVAL_MS);
    },
    stop() {
      stopped = true;
      debounce.cancel();
      if (interval !== undefined) timers.clearInterval(interval);
      interval = undefined;
    },
  };
}

export async function readDashboardSourceFingerprint(projectRoot: string, options: { subagentJobsRoot?: string } = {}): Promise<string> {
  const entries: FingerprintEntry[] = [];
  entries.push(await statEntry(projectRoot, DEFAULT_FEATURES_PATH, { missingAllowed: true }));
  entries.push(await statEntry(projectRoot, "agent-work/workflow.json", { missingAllowed: true }));
  entries.push(await statEntry(projectRoot, ".pi/sessions/skills.json", { missingAllowed: true }));
  entries.push(await statEntry(projectRoot, ".pi/sessions/mcp.json", { missingAllowed: true }));
  entries.push(...(await directEntries(projectRoot, "agent-work/plans", { optional: true })));
  entries.push(...(await directEntries(projectRoot, "agent-work/history", { optional: true })));

  const ticketRootEntries = await directEntries(projectRoot, "agent-work/tickets", { optional: true });
  entries.push(...ticketRootEntries);

  for (const entry of ticketRootEntries.filter((item) => item.directory && !item.missing)) {
    entries.push(...(await directEntries(projectRoot, entry.path, { optional: true })));
  }

  entries.push(...(await readSubagentJobsFingerprint(projectRoot, { jobsRoot: options.subagentJobsRoot })));

  return entries
    .sort((left, right) => left.path.localeCompare(right.path))
    .map((entry) => `${entry.path}|${entry.directory ? "d" : "f"}|${entry.missing ? "missing" : `${entry.size ?? 0}:${Math.floor(entry.mtimeMs ?? 0)}`}`)
    .join("\n");
}

async function directEntries(projectRoot: string, dir: string, options: { optional: boolean }): Promise<FingerprintEntry[]> {
  try {
    const entries = await readdir(join(projectRoot, dir), { withFileTypes: true });
    return Promise.all(entries.map((entry) => statEntry(projectRoot, `${dir}/${entry.name}`, { directory: entry.isDirectory(), missingAllowed: false })));
  } catch (error) {
    if (options.optional && isNotFoundError(error)) return [];
    throw new Error(`Unable to inspect ${dir}: ${errorMessage(error)}`);
  }
}

async function statEntry(
  projectRoot: string,
  path: string,
  options: { missingAllowed: boolean; directory?: boolean },
): Promise<FingerprintEntry> {
  try {
    const stats = await stat(join(projectRoot, path));
    return { path, directory: options.directory ?? stats.isDirectory(), size: stats.size, mtimeMs: stats.mtimeMs };
  } catch (error) {
    if (options.missingAllowed && isNotFoundError(error)) return { path, directory: false, missing: true };
    throw new Error(`Unable to inspect ${path}: ${errorMessage(error)}`);
  }
}

function isNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
