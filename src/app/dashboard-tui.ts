import { DEFAULT_FEATURES_PATH } from "../core/features.js";
import { formatSyncLabel, initialRefreshState, reduceRefreshState, type RefreshState } from "../core/refresh.js";
import { blank, fit } from "../tui/layout.js";
import { defaultDashboardState, type DashboardState } from "../tui/dashboard-state.js";
import { renderWorkflowDashboard } from "../tui/workflow-view.js";
import { readDashboardRefreshData, type DashboardRefreshData, type ReadDashboardRefreshDataInput } from "./dashboard-refresh.js";
import { createDashboardRefreshWatcher, type DashboardRefreshWatcher } from "./refresh-watch.js";

export interface RunDashboardTuiInput {
  cwd: string;
}

export interface DashboardTuiOutput {
  columns?: number;
  rows?: number;
  write(chunk: string): unknown;
}

export interface DashboardTuiWatcherInput {
  onChange(): void;
  onRefresh(): void | Promise<void>;
  onError(error: unknown): void;
}

export type DashboardTuiWatcher = DashboardRefreshWatcher;

export interface StartDashboardTuiOptions {
  cwd: string;
  columns?: number;
  rows?: number;
  output?: DashboardTuiOutput;
  now?: () => number;
  readData?: (input: ReadDashboardRefreshDataInput) => Promise<DashboardRefreshData>;
  createWatcher?: (input: DashboardTuiWatcherInput) => DashboardTuiWatcher;
}

export interface DashboardTuiController {
  ready: Promise<void>;
  stop(): void;
}

export function startDashboardTui(options: StartDashboardTuiOptions): DashboardTuiController {
  const output = options.output ?? process.stdout;
  const now = options.now ?? Date.now;
  const readData = options.readData ?? readDashboardRefreshData;
  let dashboardState: DashboardState = defaultDashboardState;
  let refreshState: RefreshState = initialRefreshState;
  let lastData: DashboardRefreshData | undefined;
  let stopped = false;
  let loading = false;
  let reloadRequested = false;

  async function requestLoad(): Promise<void> {
    if (loading) {
      reloadRequested = true;
      return;
    }

    loading = true;
    try {
      do {
        reloadRequested = false;
        await loadOnce();
      } while (reloadRequested && !stopped);
    } finally {
      loading = false;
    }
  }

  async function loadOnce(): Promise<void> {
    refreshState = reduceRefreshState(refreshState, { type: "refreshStarted", now: now() });
    try {
      const data = await readData({ projectRoot: options.cwd, state: dashboardState });
      dashboardState = data.state;
      lastData = data;
      if (!reloadRequested) refreshState = reduceRefreshState(refreshState, { type: "refreshSucceeded", now: now() });
    } catch (error) {
      if (!reloadRequested) refreshState = reduceRefreshState(refreshState, { type: "refreshFailed", now: now(), error: errorMessage(error) });
    }
    render();
  }

  function render(): void {
    if (stopped) return;
    const columns = options.columns ?? output.columns ?? 120;
    const rows = options.rows ?? output.rows ?? 30;
    const syncLabel = formatSyncLabel(refreshState, now());
    const body = lastData
      ? renderWorkflowDashboard({
          snapshot: lastData.snapshot,
          columns,
          rows,
          sourcePath: lastData.sourcePath,
          syncLabel,
          liveSessionCount: lastData.liveSessionCount,
          state: dashboardState,
          artifactsByTicketId: lastData.artifactsByTicketId,
          outcomeByTicketId: lastData.outcomeByTicketId,
          actionsByTicketId: lastData.actionsByTicketId,
          sessionsByTicketId: lastData.sessionsByTicketId,
          modelByTicketId: lastData.modelByTicketId,
        })
      : renderDashboardError({ columns, rows, syncLabel, message: refreshState.error ?? "Dashboard has not loaded" });
    output.write(`\x1b[2J\x1b[H${body}`);
  }

  const watcher = (options.createWatcher ?? defaultWatcherFactory(options.cwd))({
    onChange() {
      refreshState = reduceRefreshState(refreshState, { type: "sourceChanged", now: now() });
      render();
    },
    onRefresh() {
      return requestLoad();
    },
    onError(error) {
      refreshState = reduceRefreshState(refreshState, { type: "refreshFailed", now: now(), error: errorMessage(error) });
      render();
    },
  });

  const ready = (async () => {
    await watcher.start();
    if (!stopped) await requestLoad();
  })();

  return {
    ready,
    stop() {
      stopped = true;
      watcher.stop();
    },
  };
}

export async function runDashboardTui(input: RunDashboardTuiInput): Promise<void> {
  const controller = startDashboardTui({ cwd: input.cwd });
  await controller.ready;
  await new Promise<void>((resolve) => {
    const stop = () => {
      controller.stop();
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      resolve();
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
}

function defaultWatcherFactory(projectRoot: string): (input: DashboardTuiWatcherInput) => DashboardTuiWatcher {
  return (input) =>
    createDashboardRefreshWatcher({
      projectRoot,
      onChange: input.onChange,
      onRefresh: input.onRefresh,
      onError: input.onError,
    });
}

function renderDashboardError(input: { columns: number; rows: number; syncLabel: string; message: string }): string {
  const lines = [
    fit(` wf dashboard  source: ${DEFAULT_FEATURES_PATH}  sync: ${input.syncLabel}  live: 0  completed: hidden`, input.columns),
    blank(input.columns),
    fit(" Unable to load dashboard", input.columns),
    fit(` ${input.message}`, input.columns),
    blank(input.columns),
    fit(" Fix the file error and the dashboard will refresh automatically.", input.columns),
  ];
  while (lines.length < input.rows) lines.push(blank(input.columns));
  return lines.slice(0, input.rows).join("\n");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
