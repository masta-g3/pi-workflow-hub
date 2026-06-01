import { spawn } from "node:child_process";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { DASHBOARD_SESSION_NAME, ticketSessionDisplayTitle } from "../core/names.js";
import { formatSyncLabel, initialRefreshState, reduceRefreshState, type RefreshState } from "../core/refresh.js";
import { blank, fit } from "../tui/layout.js";
import { defaultDashboardState, reduceDashboardState, resolveDashboardView, type DashboardAction, type DashboardState, type DashboardStatusFilter, type DashboardTicketSessionRow, type ResolveDashboardViewOptions } from "../tui/dashboard-state.js";
import { createFeatureTicket } from "../core/feature-mutations.js";
import type { TicketArtifactAction } from "../core/artifacts.js";
import { UNGROUPED_EPIC } from "../core/features.js";
import { sendPromptToTicketSession, isSendableSessionStatus, type SendPromptToTicketSessionResult } from "./session-send.js";
import { dispatchWorkflowAction, type DispatchWorkflowActionResult } from "./workflow-dispatch.js";
import { renderWorkflowDashboard, type DashboardFilterField, type DashboardFooterMode } from "../tui/workflow-view.js";
import { defaultWorkflowActionForStage, getWorkflowActionDefinition, type WorkflowActionId } from "../core/workflow-actions.js";
import { DEFAULT_WORKFLOW_DEFINITION, type WorkflowDefinition } from "../core/workflow-definition.js";
import { dashboardStyles, dashboardThemeKey, loadEffectiveDashboardTheme, type DashboardStyles, type DashboardTheme } from "../tui/theme.js";
import { listSkillPool, type SkillCatalogEntry } from "../skills/catalog.js";
import { loadProjectSkillsState, setProjectSkills, type ProjectSkillSelection, type ProjectSkillsState } from "../skills/attach.js";
import { loadMcpCatalog, loadProjectMcpState, setProjectMcpServers, type McpCatalog, type ProjectMcpState } from "../mcp/config.js";
import {
  movePickerSelection,
  switchPickerColumn,
  togglePickerItem,
  updatePickerFilter,
  type PickerItem,
  type PickerState,
} from "../tui/two-column-picker.js";
import { readDashboardRefreshData, readSelectedDashboardActiveTheme, type DashboardRefreshData, type ReadDashboardRefreshDataInput } from "./dashboard-refresh.js";
import { planBulkRestart, type BulkRestartPlan, type BulkRestartTarget } from "../tui/bulk-restart.js";
import { configureDashboardStatusBar, configureTicketSessionStatusBar } from "../core/tmux.js";
import { createDashboardRefreshWatcher, type DashboardRefreshWatcher, type RefreshTimerApi } from "./refresh-watch.js";
import {
  forgetTicketSession,
  openTicketSession,
  restartTicketSession,
  type ForgetTicketSessionOptions,
  type ForgetTicketSessionResult,
  type OpenTicketSessionOptions,
  type RestartTicketSessionOptions,
} from "./ticket-session.js";
import { cliTuiCommand } from "../core/cli-command.js";

export interface RunDashboardTuiInput {
  cwd: string;
  dashboardCommand?: string;
}

export interface DashboardTuiOutput {
  columns?: number;
  rows?: number;
  write(chunk: string): unknown;
}

export interface DashboardTuiInputStream {
  isTTY?: boolean;
  setRawMode?(enabled: boolean): void;
  resume?(): void;
  pause?(): void;
  on(event: "data", listener: (chunk: Buffer | string) => void): unknown;
  off(event: "data", listener: (chunk: Buffer | string) => void): unknown;
}

export interface DashboardTuiWatcherInput {
  onChange(): void;
  onRefresh(): void | Promise<void>;
  onError(error: unknown): void;
}

export type DashboardTuiWatcher = DashboardRefreshWatcher;

export interface DashboardSkillsDeps {
  listSkillPool(env?: Record<string, string | undefined>): Promise<SkillCatalogEntry[]>;
  loadProjectSkillsState(projectRoot: string): Promise<ProjectSkillsState>;
  setProjectSkills(projectRoot: string, selections: ProjectSkillSelection[]): Promise<ProjectSkillsState>;
}

export interface DashboardMcpDeps {
  loadMcpCatalog(): Promise<McpCatalog>;
  loadProjectMcpState(projectRoot: string): Promise<ProjectMcpState>;
  setProjectMcpServers(projectRoot: string, enabledServers: string[]): Promise<ProjectMcpState>;
}

export const DEFAULT_DASHBOARD_STATUS_REFRESH_MS = 15_000;
export const DEFAULT_DASHBOARD_THEME_REFRESH_MS = 1_000;

export interface DashboardThemeChromeSyncInput {
  cwd: string;
  theme: DashboardTheme;
  data?: DashboardRefreshData;
  state: DashboardState;
  selectedTicket?: { id: string; description: string };
  selectedSession?: DashboardTicketSessionRow;
}

export interface CreateDashboardTicketRequest {
  cwd: string;
  epic: string;
  description: string;
  priority?: number;
}

export interface CreateDashboardTicketResult {
  ticket: { id: string; epic?: string };
}

export interface OpenDashboardArtifactRequest {
  cwd: string;
  ticketId: string;
  actionId: TicketArtifactAction["id"];
  path: string;
}

export interface StartDashboardTuiOptions {
  cwd: string;
  columns?: number;
  rows?: number;
  output?: DashboardTuiOutput;
  now?: () => number;
  readData?: (input: ReadDashboardRefreshDataInput) => Promise<DashboardRefreshData>;
  createWatcher?: (input: DashboardTuiWatcherInput) => DashboardTuiWatcher;
  timers?: Pick<RefreshTimerApi, "setInterval" | "clearInterval">;
  statusRefreshIntervalMs?: number;
  themeRefreshIntervalMs?: number;
  readActiveTheme?: typeof readSelectedDashboardActiveTheme;
  syncThemeChrome?: (input: DashboardThemeChromeSyncInput) => void | Promise<void>;
  input?: DashboardTuiInputStream;
  sendPromptToTicketSession?: typeof sendPromptToTicketSession;
  dispatchWorkflowAction?: typeof dispatchWorkflowAction;
  createFeatureTicket?: (input: CreateDashboardTicketRequest) => Promise<CreateDashboardTicketResult>;
  openArtifactPath?: (input: OpenDashboardArtifactRequest) => Promise<void>;
  openTicketSession?: (input: OpenTicketSessionOptions) => Promise<unknown>;
  restartTicketSession?: (input: RestartTicketSessionOptions) => Promise<unknown>;
  forgetTicketSession?: (input: ForgetTicketSessionOptions) => Promise<ForgetTicketSessionResult>;
  env?: Record<string, string | undefined>;
  dashboardCommand?: string;
  skills?: DashboardSkillsDeps;
  mcp?: DashboardMcpDeps;
}

export interface DashboardTuiController {
  ready: Promise<void>;
  done: Promise<void>;
  stop(): void;
}

const realStatusRefreshTimers: Pick<RefreshTimerApi, "setInterval" | "clearInterval"> = {
  setInterval(callback, ms) {
    return setInterval(callback, ms);
  },
  clearInterval(handle) {
    clearInterval(handle as ReturnType<typeof setInterval>);
  },
};

export function startDashboardTui(options: StartDashboardTuiOptions): DashboardTuiController {
  const output = options.output ?? process.stdout;
  const now = options.now ?? Date.now;
  const readData = options.readData ?? readDashboardRefreshData;
  const readActiveTheme = options.readActiveTheme ?? readSelectedDashboardActiveTheme;
  const sendPrompt = options.sendPromptToTicketSession ?? sendPromptToTicketSession;
  const dispatchWorkflow = options.dispatchWorkflowAction ?? dispatchWorkflowAction;
  const createTicket = options.createFeatureTicket ?? defaultCreateFeatureTicket;
  const openArtifact = options.openArtifactPath ?? defaultOpenArtifactPath;
  const openTicket = options.openTicketSession ?? openTicketSession;
  const restartTicket = options.restartTicketSession ?? restartTicketSession;
  const forgetTicket = options.forgetTicketSession ?? forgetTicketSession;
  const env = options.env ?? process.env;
  const dashboardCommand = options.dashboardCommand ?? currentDashboardCommand();
  const syncThemeChrome = options.syncThemeChrome ?? defaultThemeChromeSync;
  const timers = options.timers ?? realStatusRefreshTimers;
  const skillsDeps = options.skills ?? defaultSkillsDeps;
  const mcpDeps = options.mcp ?? defaultMcpDeps;
  let dashboardState: DashboardState = defaultDashboardState;
  let refreshState: RefreshState = initialRefreshState;
  let lastData: DashboardRefreshData | undefined;
  let styles: DashboardStyles = dashboardStyles();
  let activeThemeKey: string | undefined;
  let stopped = false;
  let loading = false;
  let themeLoading = false;
  let initialChromeSynced = false;
  let reloadRequested = false;
  let footer: DashboardFooterMode = { type: "normal" };
  let helpOpen = false;
  let sending = false;
  let workflowDispatching = false;
  let creating = false;
  let opening = false;
  let openingSession = false;
  let restartingSession = false;
  let bulkRestarting = false;
  let forgettingSession = false;
  let createPriorityEdited = false;
  let sendTargetId: string | undefined;
  let workflowTargetId: string | undefined;
  let restartTargetId: string | undefined;
  let bulkRestartPlan: BulkRestartPlan | undefined;
  let forgetTargetId: string | undefined;
  let pickerTargetId: string | undefined;
  let pickerMode: "skills" | "mcp" | undefined;
  let picker: PickerState | undefined;
  let applyingPicker = false;
  let statusRefreshInterval: unknown;
  let themeRefreshInterval: unknown;
  let resolveDone!: () => void;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  output.write("\x1b[?25l");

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
      const requestedState = dashboardState;
      const data = await readData({ projectRoot: options.cwd, state: requestedState, env });
      const theme = await loadEffectiveDashboardTheme(data.activeTheme, { cwd: options.cwd });
      dashboardState = dashboardState === requestedState ? data.state : resolveDashboardView(data.snapshot, dashboardState, optionsFromData(data)).state;
      lastData = data;
      applyTheme(theme, { forceChrome: !initialChromeSynced, render: false });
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
          projectName: projectName(options.cwd),
          syncLabel,
          liveSessionCount: lastData.liveSessionCount,
          state: dashboardState,
          artifactsByTicketId: lastData.artifactsByTicketId,
          outcomeByTicketId: lastData.outcomeByTicketId,
          actionsByTicketId: lastData.actionsByTicketId,
          sessionsByTicketId: lastData.sessionsByTicketId,
          skillsByTicketId: lastData.skillsByTicketId,
          mcpByTicketId: lastData.mcpByTicketId,
          modelByTicketId: lastData.modelByTicketId,
          footer,
          picker: picker ? { state: picker, message: applyingPicker ? `applying ${pickerMode ?? "selection"}...` : undefined } : undefined,
          help: helpOpen,
          styles,
          workflowDefinition: lastData.workflowDefinition,
        })
      : renderDashboardError({
          columns,
          rows,
          projectName: projectName(options.cwd),
          syncLabel,
          message: footer.type === "message" ? footer.message : refreshState.error ?? "Dashboard has not loaded",
        });
    output.write(`\x1b[?25l\x1b[2J\x1b[H${body}`);
  }

  function dashboardOptions(): ResolveDashboardViewOptions {
    return lastData ? optionsFromData(lastData) : {};
  }

  function applyTheme(theme: DashboardTheme, applyOptions: { forceChrome?: boolean; render?: boolean } = {}): void {
    const nextThemeKey = dashboardThemeKey(theme);
    const changed = nextThemeKey !== activeThemeKey;
    if (changed) {
      activeThemeKey = nextThemeKey;
      styles = dashboardStyles(theme);
    }
    if (changed || applyOptions.forceChrome) {
      initialChromeSynced = true;
      const target = selectedThemeChromeTarget();
      void (async () => {
        try {
          await syncThemeChrome({ cwd: options.cwd, theme, data: lastData, state: dashboardState, ...target });
        } catch {
          // Theme chrome refresh should not crash the dashboard.
        }
      })();
    }
    if (changed && applyOptions.render) render();
  }

  async function refreshTheme(): Promise<void> {
    if (stopped || themeLoading || !lastData) return;
    themeLoading = true;
    try {
      const activeTheme = await readActiveTheme(options.cwd, dashboardState.selectedTicketId);
      const theme = await loadEffectiveDashboardTheme(activeTheme, { cwd: options.cwd });
      if (!stopped) applyTheme(theme, { render: true });
    } catch {
      // Keep the last good theme if settings/theme files are observed mid-write.
    } finally {
      themeLoading = false;
    }
  }

  function selectedThemeChromeTarget(): Pick<DashboardThemeChromeSyncInput, "selectedTicket" | "selectedSession"> {
    const ticket = selectedTicket();
    if (!ticket || !lastData) return {};
    const selectedSession = lastData.sessionsByTicketId.get(ticket.id)?.find((session) => session.kind === "main" || !session.kind);
    return { selectedTicket: { id: ticket.id, description: ticket.description }, ...(selectedSession ? { selectedSession } : {}) };
  }

  function applyDashboardAction(action: DashboardAction): void {
    if (!lastData) return;
    dashboardState = reduceDashboardState(lastData.snapshot, dashboardState, action, dashboardOptions());
    footer = { type: "normal" };
    render();
  }

  function toggleCompletedVisibility(): void {
    dashboardState = { ...dashboardState, showCompleted: !dashboardState.showCompleted };
    footer = { type: "normal" };
    render();
    void requestLoad();
  }

  const onInput = (chunk: Buffer | string) => handleInput(String(chunk));
  if (options.input) {
    options.input.on("data", onInput);
    options.input.resume?.();
    if (options.input.isTTY && options.input.setRawMode) options.input.setRawMode(true);
  }

  statusRefreshInterval = timers.setInterval(() => {
    if (!stopped && lastRefreshHadSessionRows(lastData)) void requestLoad();
  }, options.statusRefreshIntervalMs ?? DEFAULT_DASHBOARD_STATUS_REFRESH_MS);

  themeRefreshInterval = timers.setInterval(() => {
    void refreshTheme();
  }, options.themeRefreshIntervalMs ?? DEFAULT_DASHBOARD_THEME_REFRESH_MS);

  const watcher = (options.createWatcher ?? defaultWatcherFactory(options.cwd))({
    onChange() {
      refreshState = reduceRefreshState(refreshState, { type: "sourceChanged", now: now() });
      if (!lastData) render();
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
    try {
      await watcher.start();
      if (!stopped) await requestLoad();
    } catch (error) {
      stop();
      throw error;
    }
  })();

  return {
    ready,
    done,
    stop,
  };

  function handleInput(data: string): void {
    for (const token of inputTokens(data)) {
      if (token === "\u0003") {
        stop();
        return;
      }
      if (picker) handlePickerInput(token);
      else if (footer.type === "send") handleSendInput(token);
      else if (footer.type === "workflow") handleWorkflowInput(token);
      else if (footer.type === "filter") handleFilterInput(token);
      else if (footer.type === "create") handleCreateInput(token);
      else if (footer.type === "restart") handleRestartInput(token);
      else if (footer.type === "bulk-restart") handleBulkRestartInput(token);
      else if (footer.type === "forget") handleForgetInput(token);
      else handleNormalInput(token);
    }
  }

  function handleNormalInput(char: string): void {
    if (helpOpen) {
      if (char === "?" || char === "\u001b") {
        helpOpen = false;
        footer = { type: "normal" };
        render();
      }
      return;
    }
    if (char === "?") {
      helpOpen = true;
      footer = { type: "normal" };
      render();
      return;
    }
    if (char === "s") {
      openSkillsPicker();
      return;
    }
    if (char === "m") {
      openMcpPicker();
      return;
    }
    if (char === "q") {
      stop();
      return;
    }
    if (char === "\u001b[A" || char === "k") {
      applyDashboardAction({ type: "moveTicket", delta: -1 });
      return;
    }
    if (char === "\u001b[B" || char === "j") {
      applyDashboardAction({ type: "moveTicket", delta: 1 });
      return;
    }
    if (char === "\u001b[D") {
      applyDashboardAction({ type: "moveEpic", delta: -1 });
      return;
    }
    if (char === "\u001b[C") {
      applyDashboardAction({ type: "moveEpic", delta: 1 });
      return;
    }
    if (char === "c") {
      toggleCompletedVisibility();
      return;
    }
    if (char === "/") {
      openFilterFooter();
      return;
    }
    if (char === "x") {
      clearDashboardFilters();
      return;
    }
    if (char === "n") {
      openCreateForm();
      return;
    }
    if (char === "\r" || char === "\n") {
      openSelectedTicketSession();
      return;
    }
    if (char === "r") {
      openRestartChoice();
      return;
    }
    if (char === "R") {
      openBulkRestartChoice();
      return;
    }
    if (char === "f") {
      openForgetChoice();
      return;
    }
    if (char === "o") {
      openSelectedArtifact();
      return;
    }
    if (char === "w") {
      openWorkflowDispatchFooter();
      return;
    }
    if (char !== "p") return;
    const ticket = selectedTicket();
    if (!ticket) {
      showMessage("send unavailable: no selected ticket");
      return;
    }
    const session = lastData?.sessionsByTicketId.get(ticket.id)?.[0];
    if (!session) {
      showMessage(`send unavailable: no session; run wf-pi open-ticket ${ticket.id}`);
      return;
    }
    if (!isSendableSessionStatus(session.status)) {
      const message = session.status === "starting"
        ? "send unavailable: session is starting; wait for running/waiting/idle"
        : `send unavailable: session is ${session.status}; run wf-pi restart-ticket ${ticket.id} <resume|new>`;
      showMessage(message);
      return;
    }
    helpOpen = false;
    sendTargetId = ticket.id;
    footer = { type: "send", target: ticket.id, value: "" };
    render();
  }

  function openSelectedTicketSession(): void {
    helpOpen = false;
    if (openingSession) {
      showMessage("open already in progress");
      return;
    }
    if (restartingSession) {
      showMessage("restart already in progress");
      return;
    }
    if (bulkRestarting) {
      showMessage("bulk restart already in progress");
      return;
    }
    if (forgettingSession) {
      showMessage("forget already in progress");
      return;
    }
    const ticket = selectedTicket();
    if (!ticket) {
      showMessage("open unavailable: no selected ticket");
      return;
    }

    openingSession = true;
    footer = { type: "message", message: `opening ${ticket.id}...` };
    render();
    const request: OpenTicketSessionOptions = {
      cwd: options.cwd,
      ticketId: ticket.id,
      insideTmux: Boolean(env.TMUX),
      dashboardCommand,
      env,
    };
    const task = () => openTicket(request);
    void (options.openTicketSession ? task() : withReleasedTerminal(task))
      .then(() => {
        openingSession = false;
        showMessage(`opened ${ticket.id}`);
      })
      .catch((error: unknown) => {
        openingSession = false;
        showMessage(sessionActionErrorMessage("open", error));
      });
  }

  function openRestartChoice(): void {
    helpOpen = false;
    if (restartingSession) {
      showMessage("restart already in progress");
      return;
    }
    if (bulkRestarting) {
      showMessage("bulk restart already in progress");
      return;
    }
    if (openingSession) {
      showMessage("open already in progress");
      return;
    }
    if (forgettingSession) {
      showMessage("forget already in progress");
      return;
    }
    const ticket = selectedTicket();
    if (!ticket) {
      showMessage("restart unavailable: no selected ticket");
      return;
    }

    restartTargetId = ticket.id;
    footer = { type: "restart", target: ticket.id };
    render();
  }

  function openBulkRestartChoice(): void {
    helpOpen = false;
    if (bulkRestarting) {
      showMessage("bulk restart already in progress");
      return;
    }
    if (openingSession) {
      showMessage("open already in progress");
      return;
    }
    if (restartingSession) {
      showMessage("restart already in progress");
      return;
    }
    if (forgettingSession) {
      showMessage("forget already in progress");
      return;
    }
    if (!lastData) {
      showMessage("bulk restart unavailable: dashboard not loaded");
      return;
    }

    const plan = planBulkRestart({
      visibleTicketIds: visibleTicketIds(),
      selectedTicketId: dashboardState.selectedTicketId,
      sessionsByTicketId: lastData.sessionsByTicketId,
    });
    if (plan.targets.length === 0) {
      const busy = plan.skipped.filter((skip) => skip.reason === "busy").length;
      showMessage(busy > 0 ? `bulk restart unavailable: skipped ${busy} busy affected ${busy === 1 ? "session" : "sessions"}` : "bulk restart unavailable: no stale/apply-needed sessions in visible tickets");
      return;
    }

    bulkRestartPlan = plan;
    footer = { type: "bulk-restart", plan };
    render();
  }

  function openForgetChoice(): void {
    helpOpen = false;
    if (forgettingSession) {
      showMessage("forget already in progress");
      return;
    }
    if (openingSession) {
      showMessage("open already in progress");
      return;
    }
    if (restartingSession) {
      showMessage("restart already in progress");
      return;
    }
    if (bulkRestarting) {
      showMessage("bulk restart already in progress");
      return;
    }
    const ticket = selectedTicket();
    if (!ticket) {
      showMessage("forget unavailable: no selected ticket");
      return;
    }

    forgetTargetId = ticket.id;
    footer = { type: "forget", target: ticket.id };
    render();
  }

  function openWorkflowDispatchFooter(): void {
    helpOpen = false;
    const ticket = selectedWorkflowTicket();
    if (!ticket) {
      showMessage("workflow unavailable: no selected ticket");
      return;
    }

    const definition = lastData?.workflowDefinition ?? DEFAULT_WORKFLOW_DEFINITION;
    const action = defaultWorkflowActionForStage(ticket.stage.stage, definition);
    if (!action) {
      showMessage(`workflow unavailable: ticket is ${ticket.stage.stage}`);
      return;
    }

    const session = lastData?.sessionsByTicketId.get(ticket.ticket.id)?.[0];
    if (!session) {
      showMessage(`workflow unavailable: no session; press Enter to open ${ticket.ticket.id}`);
      return;
    }
    if (!isSendableSessionStatus(session.status)) {
      const message = session.status === "starting"
        ? "workflow unavailable: session is starting; wait for running/waiting/idle"
        : `workflow unavailable: session is ${session.status}; press r to restart ${ticket.ticket.id}`;
      showMessage(message);
      return;
    }

    workflowTargetId = ticket.ticket.id;
    footer = workflowFooter(ticket.ticket.id, action, "", definition);
    render();
  }

  function handleWorkflowInput(char: string): void {
    if (footer.type !== "workflow" || workflowDispatching) return;
    if (char === "\u001b") {
      footer = { type: "normal" };
      workflowTargetId = undefined;
      render();
      return;
    }
    if (char === "\t" || char === "\u001b[A" || char === "\u001b[B") {
      footer = workflowFooter(footer.target, cycleWorkflowAction(footer.action, char === "\u001b[A" ? -1 : 1, lastData?.workflowDefinition ?? DEFAULT_WORKFLOW_DEFINITION), footer.value, lastData?.workflowDefinition ?? DEFAULT_WORKFLOW_DEFINITION);
      render();
      return;
    }
    if (char === "\r" || char === "\n") {
      if (footer.requiresConfirmation) {
        footer = { ...footer, error: "press y to confirm" };
        render();
        return;
      }
      submitWorkflowDispatch(false);
      return;
    }
    if (char === "y" && footer.requiresConfirmation && footer.error) {
      submitWorkflowDispatch(true);
      return;
    }
    if (char === "\u007f" || char === "\b") {
      footer = { ...footer, value: [...footer.value].slice(0, -1).join(""), error: undefined };
      render();
      return;
    }
    if (char >= " " && char !== "\u007f") {
      footer = { ...footer, value: `${footer.value}${char}`, error: undefined };
      render();
    }
  }

  function submitWorkflowDispatch(confirmed: boolean): void {
    if (footer.type !== "workflow" || workflowDispatching) return;
    const ticketId = workflowTargetId;
    if (!ticketId) {
      showMessage("workflow unavailable: no selected ticket");
      return;
    }

    workflowDispatching = true;
    const action = footer.action;
    const customMessage = footer.value.trim();
    footer = { type: "message", message: `sending ${action} workflow step...` };
    render();
    void dispatchWorkflow({ cwd: options.cwd, ticketId, action, customMessage, ...(confirmed ? { confirmed } : {}), ...(options.env ? { env } : {}) })
      .then((result) => {
        workflowDispatching = false;
        workflowTargetId = undefined;
        showMessage(workflowDispatchResultMessage(result));
      })
      .catch((error: unknown) => {
        workflowDispatching = false;
        workflowTargetId = undefined;
        showMessage(`workflow send failed: ${errorMessage(error)}`);
      });
  }

  function handleRestartInput(char: string): void {
    if (footer.type !== "restart" || restartingSession) return;
    if (char === "\u001b") {
      footer = { type: "normal" };
      restartTargetId = undefined;
      render();
      return;
    }
    if (char === "\r" || char === "\n" || char === "r" || char === "1") {
      restartSelectedTicketSession("resume");
      return;
    }
    if (char === "n" || char === "2") {
      restartSelectedTicketSession("new-conversation");
    }
  }

  function restartSelectedTicketSession(mode: RestartTicketSessionOptions["mode"]): void {
    const ticketId = restartTargetId;
    if (!ticketId) {
      showMessage("restart unavailable: no selected ticket");
      return;
    }

    restartingSession = true;
    footer = {
      type: "message",
      message: mode === "resume" ? `restarting ${ticketId} from saved history...` : `starting new conversation for ${ticketId}...`,
    };
    render();
    const request: RestartTicketSessionOptions = {
      cwd: options.cwd,
      ticketId,
      mode,
      insideTmux: Boolean(env.TMUX),
      dashboardCommand,
      env,
    };
    const task = () => restartTicket(request);
    void (options.restartTicketSession ? task() : withReleasedTerminal(task))
      .then(() => {
        restartingSession = false;
        restartTargetId = undefined;
        showMessage(mode === "resume" ? `restarted ${ticketId} from saved history` : `restarted ${ticketId} with new conversation`);
      })
      .catch((error: unknown) => {
        restartingSession = false;
        restartTargetId = undefined;
        showMessage(sessionActionErrorMessage("restart", error));
      });
  }

  function handleBulkRestartInput(char: string): void {
    if (footer.type !== "bulk-restart" || bulkRestarting) return;
    if (char === "\u001b" || char === "n") {
      footer = { type: "normal" };
      bulkRestartPlan = undefined;
      render();
      return;
    }
    if (char === "\r" || char === "\n") {
      footer = { ...footer, error: "press y to confirm" };
      render();
      return;
    }
    if (char === "y") bulkRestartAffectedSessions();
  }

  function bulkRestartAffectedSessions(): void {
    const plan = bulkRestartPlan;
    if (!plan || plan.targets.length === 0) {
      showMessage("bulk restart unavailable: no stale/apply-needed sessions in visible tickets");
      return;
    }

    bulkRestarting = true;
    footer = { type: "message", message: `bulk restarting ${plan.targets.length} ${plan.targets.length === 1 ? "ticket" : "tickets"}...` };
    render();
    void (async () => {
      const failures: Array<{ target: BulkRestartTarget; error: string }> = [];
      const successes: BulkRestartTarget[] = [];
      for (const target of plan.targets) {
        try {
          await restartTicket({
            cwd: options.cwd,
            ticketId: target.ticketId,
            mode: target.mode,
            activate: false,
            insideTmux: Boolean(env.TMUX),
            dashboardCommand,
            env,
          });
          successes.push(target);
        } catch (error) {
          failures.push({ target, error: errorMessage(error) });
        }
      }
      await requestLoad();
      bulkRestarting = false;
      bulkRestartPlan = undefined;
      showMessage(bulkRestartResultMessage({ successes, failures, skippedBusy: plan.skipped.filter((skip) => skip.reason === "busy").length }));
    })().catch((error: unknown) => {
      bulkRestarting = false;
      bulkRestartPlan = undefined;
      showMessage(`bulk restart failed: ${errorMessage(error)}`);
    });
  }

  function handleForgetInput(char: string): void {
    if (footer.type !== "forget" || forgettingSession) return;
    if (char === "\u001b" || char === "n") {
      footer = { type: "normal" };
      forgetTargetId = undefined;
      render();
      return;
    }
    if (char === "y") forgetSelectedTicketSession();
  }

  function forgetSelectedTicketSession(): void {
    const ticketId = forgetTargetId;
    if (!ticketId) {
      showMessage("forget unavailable: no selected ticket");
      return;
    }

    forgettingSession = true;
    footer = { type: "message", message: `forgetting ${ticketId} session...` };
    render();
    void forgetTicket({ cwd: options.cwd, ticketId })
      .then(async (result) => {
        forgettingSession = false;
        forgetTargetId = undefined;
        await requestLoad();
        showMessage(forgetResultMessage(result));
      })
      .catch((error: unknown) => {
        forgettingSession = false;
        forgetTargetId = undefined;
        showMessage(`forget failed: ${errorMessage(error)}`);
      });
  }

  function handleSendInput(char: string): void {
    if (footer.type !== "send" || sending) return;
    if (char === "\u001b" || char.startsWith("\u001b[")) {
      footer = { type: "normal" };
      sendTargetId = undefined;
      render();
      return;
    }
    if (char === "\r" || char === "\n") {
      submitSendPrompt();
      return;
    }
    if (char === "\u007f" || char === "\b") {
      footer = { ...footer, value: [...footer.value].slice(0, -1).join(""), error: undefined };
      render();
      return;
    }
    if (char >= " " && char !== "\u007f") {
      footer = { ...footer, value: `${footer.value}${char}`, error: undefined };
      render();
    }
  }

  function openCreateForm(): void {
    helpOpen = false;
    if (!lastData) {
      showMessage("create unavailable: dashboard not loaded");
      return;
    }

    const selectedEpic = dashboardState.selectedEpicId && dashboardState.selectedEpicId !== UNGROUPED_EPIC ? dashboardState.selectedEpicId : "";
    const priority = selectedEpic ? String(defaultPriorityForEpic(selectedEpic)) : "1";
    createPriorityEdited = false;
    footer = {
      type: "create",
      epic: selectedEpic,
      description: "",
      priority,
      field: selectedEpic ? "description" : "epic",
    };
    render();
  }

  function openSelectedArtifact(): void {
    helpOpen = false;
    if (opening) {
      showMessage("open already in progress");
      return;
    }
    const ticket = selectedTicket();
    if (!ticket) {
      showMessage("open unavailable: no selected ticket");
      return;
    }

    const action = selectedOpenArtifactAction(lastData?.actionsByTicketId.get(ticket.id) ?? []);
    if (!action?.path) {
      showMessage(`open unavailable: no plan or archive artifact for ${ticket.id}`);
      return;
    }

    opening = true;
    footer = { type: "message", message: `opening artifact for ${ticket.id}...` };
    render();
    const request = { cwd: options.cwd, ticketId: ticket.id, actionId: action.id, path: action.path };
    const task = () => openArtifact(request);
    void (options.openArtifactPath ? task() : withReleasedTerminal(task))
      .then(() => {
        opening = false;
        footer = { type: "normal" };
        render();
      })
      .catch((error: unknown) => {
        opening = false;
        showMessage(errorMessage(error));
      });
  }

  async function withReleasedTerminal<T>(task: () => Promise<T>): Promise<T> {
    output.write("\x1b[?25h");
    if (options.input?.isTTY && options.input.setRawMode) options.input.setRawMode(false);
    try {
      return await task();
    } finally {
      if (!stopped) {
        if (options.input?.isTTY && options.input.setRawMode) options.input.setRawMode(true);
        output.write("\x1b[?25l");
      }
    }
  }

  function openFilterFooter(): void {
    helpOpen = false;
    const filter = dashboardState.filter;
    footer = {
      type: "filter",
      text: filter.text,
      statuses: filter.statuses.map(filterStatusInputLabel).join(","),
      model: filter.model,
      field: "text",
    };
    render();
  }

  function handleFilterInput(char: string): void {
    if (footer.type !== "filter") return;
    if (char === "\u001b") {
      footer = { type: "normal" };
      render();
      return;
    }
    if (char === "x") {
      clearDashboardFilters();
      return;
    }
    if (char === "\t" || char === "\u001b[B") {
      footer = { ...footer, field: nextFilterField(footer.field, 1), error: undefined };
      render();
      return;
    }
    if (char === "\u001b[A") {
      footer = { ...footer, field: nextFilterField(footer.field, -1), error: undefined };
      render();
      return;
    }
    if (char === "\r" || char === "\n") {
      submitFilter();
      return;
    }
    if (char === "\u007f" || char === "\b") {
      footer = updateFilterField(footer, [...filterFieldValue(footer)].slice(0, -1).join(""));
      render();
      return;
    }
    if (char >= " " && char !== "\u007f") {
      footer = updateFilterField(footer, `${filterFieldValue(footer)}${char}`);
      render();
    }
  }

  function submitFilter(): void {
    if (footer.type !== "filter") return;
    if (!lastData) {
      showMessage("filter unavailable: dashboard not loaded");
      return;
    }

    const parsed = parseDashboardStatusFilters(footer.statuses);
    if (parsed.error) {
      footer = { ...footer, field: "statuses", error: parsed.error };
      render();
      return;
    }

    const next = {
      ...dashboardState,
      filter: {
        text: footer.text.trim(),
        statuses: parsed.statuses,
        model: footer.model.trim(),
      },
    };
    dashboardState = resolveDashboardView(lastData.snapshot, next, dashboardOptions()).state;
    footer = { type: "normal" };
    render();
  }

  function clearDashboardFilters(): void {
    if (!lastData) {
      dashboardState = { ...dashboardState, filter: { ...defaultDashboardState.filter } };
    } else {
      dashboardState = reduceDashboardState(lastData.snapshot, dashboardState, { type: "clearFilters" }, dashboardOptions());
    }
    footer = { type: "normal" };
    render();
  }

  function handleCreateInput(char: string): void {
    if (footer.type !== "create" || creating) return;
    if (char === "\u001b") {
      footer = { type: "normal" };
      createPriorityEdited = false;
      render();
      return;
    }
    if (char === "\t" || char === "\u001b[B") {
      footer = { ...footer, field: nextCreateField(footer.field, 1), error: undefined };
      render();
      return;
    }
    if (char === "\u001b[A") {
      footer = { ...footer, field: nextCreateField(footer.field, -1), error: undefined };
      render();
      return;
    }
    if (char === "\r" || char === "\n") {
      submitCreate();
      return;
    }
    if (char === "\u007f" || char === "\b") {
      footer = updateCreateField(footer, [...createFieldValue(footer)].slice(0, -1).join(""));
      if (footer.field === "priority") createPriorityEdited = true;
      render();
      return;
    }
    if (char >= " " && char !== "\u007f") {
      footer = updateCreateField(footer, `${createFieldValue(footer)}${char}`);
      if (footer.field === "priority") createPriorityEdited = true;
      render();
    }
  }

  function submitCreate(): void {
    if (footer.type !== "create" || creating) return;
    const epic = footer.epic.trim();
    const description = footer.description.trim();
    const priorityText = footer.priority.trim();

    if (!epic) {
      footer = { ...footer, field: "epic", error: "epic is required" };
      render();
      return;
    }
    if (!description) {
      footer = { ...footer, field: "description", error: "description is required" };
      render();
      return;
    }

    let priority: number | undefined;
    if (createPriorityEdited && priorityText) {
      priority = Number.parseInt(priorityText, 10);
      if (!/^\d+$/.test(priorityText) || !Number.isInteger(priority)) {
        footer = { ...footer, field: "priority", error: "priority must be a number" };
        render();
        return;
      }
    }

    creating = true;
    footer = { type: "message", message: "creating ticket..." };
    render();
    void createTicket({ cwd: options.cwd, epic, description, priority })
      .then(async (result) => {
        dashboardState = { ...dashboardState, selectedEpicId: result.ticket.epic ?? epic, selectedTicketId: result.ticket.id };
        await requestLoad();
        showMessage(`created ${result.ticket.id}`);
      })
      .catch((error: unknown) => {
        showMessage(errorMessage(error));
      })
      .finally(() => {
        creating = false;
        createPriorityEdited = false;
      });
  }

  function openSkillsPicker(): void {
    helpOpen = false;
    const ticket = selectedTicket();
    if (!ticket) {
      showMessage("skills unavailable: no selected ticket");
      return;
    }

    showMessage("loading skills...");
    void Promise.all([skillsDeps.listSkillPool(), skillsDeps.loadProjectSkillsState(options.cwd)])
      .then(([pool, state]) => {
        helpOpen = false;
        pickerTargetId = ticket.id;
        pickerMode = "skills";
        picker = { title: "Skills for project", selected: 0, filter: "", items: buildSkillItems(pool, state) };
        footer = { type: "message", message: "enter apply  •  esc cancel" };
        render();
      })
      .catch((error: unknown) => {
        helpOpen = false;
        showMessage(errorMessage(error));
      });
  }

  function openMcpPicker(): void {
    helpOpen = false;
    const ticket = selectedTicket();
    if (!ticket) {
      showMessage("mcp unavailable: no selected ticket");
      return;
    }

    showMessage("loading mcp...");
    void Promise.all([mcpDeps.loadMcpCatalog(), mcpDeps.loadProjectMcpState(options.cwd)])
      .then(([catalog, state]) => {
        helpOpen = false;
        pickerTargetId = ticket.id;
        pickerMode = "mcp";
        picker = { title: "MCP servers for project", selected: 0, filter: "", items: buildMcpItems(catalog, state) };
        footer = { type: "message", message: "enter apply  •  esc cancel" };
        render();
      })
      .catch((error: unknown) => {
        helpOpen = false;
        showMessage(errorMessage(error));
      });
  }

  function handlePickerInput(token: string): void {
    if (!picker || applyingPicker) return;
    if (token === "\u001b") {
      picker = undefined;
      pickerTargetId = undefined;
      pickerMode = undefined;
      footer = { type: "normal" };
      render();
      return;
    }
    if (token === "\r" || token === "\n") {
      submitPicker();
      return;
    }
    if (token === " " || token === "Space") picker = togglePickerItem(picker);
    else if (token === "\u001b[A" || token === "k") picker = movePickerSelection(picker, -1);
    else if (token === "\u001b[B" || token === "j") picker = movePickerSelection(picker, 1);
    else if (token === "\u001b[C" || token === "\u001b[D" || token === "\t") picker = switchPickerColumn(picker);
    else if (token === "\u007f" || token === "\b") picker = updatePickerFilter(picker, [...picker.filter].slice(0, -1).join(""));
    else if (token.length === 1 && token >= " " && token !== "\u007f") picker = updatePickerFilter(picker, `${picker.filter}${token}`);
    render();
  }

  function submitPicker(): void {
    if (!picker || !pickerMode || applyingPicker) return;
    if (pickerMode === "skills") submitSkills();
    else submitMcp();
  }

  function submitSkills(): void {
    if (!picker || applyingPicker) return;
    const ticketId = pickerTargetId;
    if (!ticketId) {
      showMessage("skills unavailable: no selected ticket");
      return;
    }

    const selections = picker.items.map((item) => ({ name: item.name, sourcePath: item.sourcePath, enabled: item.enabled }));
    applyingPicker = true;
    render();
    void skillsDeps.setProjectSkills(options.cwd, selections)
      .then(() => requestLoad())
      .then(() => {
        applyingPicker = false;
        picker = undefined;
        pickerTargetId = undefined;
        pickerMode = undefined;
        const hasLiveSession = (lastData?.sessionsByTicketId.get(ticketId) ?? []).some((session) => isSendableSessionStatus(session.status) || session.status === "starting");
        showMessage(hasLiveSession ? "skills saved; restart wf-pi ticket session to load changes" : "skills saved");
      })
      .catch((error: unknown) => {
        applyingPicker = false;
        footer = { type: "message", message: errorMessage(error) };
        render();
      });
  }

  function submitMcp(): void {
    if (!picker || applyingPicker) return;
    const ticketId = pickerTargetId;
    if (!ticketId) {
      showMessage("mcp unavailable: no selected ticket");
      return;
    }

    const enabledServers = picker.items.filter((item) => item.enabled).map((item) => item.name);
    applyingPicker = true;
    render();
    void mcpDeps.setProjectMcpServers(options.cwd, enabledServers)
      .then(() => requestLoad())
      .then(() => {
        applyingPicker = false;
        picker = undefined;
        pickerTargetId = undefined;
        pickerMode = undefined;
        const hasStaleSession = (lastData?.sessionsByTicketId.get(ticketId) ?? []).some((session) => session.restartToApplyMcp);
        showMessage(hasStaleSession ? "mcp saved; restart wf-pi ticket session to load changes" : "mcp saved");
      })
      .catch((error: unknown) => {
        applyingPicker = false;
        footer = { type: "message", message: errorMessage(error) };
        render();
      });
  }

  function submitSendPrompt(): void {
    if (footer.type !== "send" || sending) return;
    const prompt = footer.value.trim();
    if (!prompt) {
      footer = { ...footer, error: "message is required" };
      render();
      return;
    }
    if (/[\r\n]/.test(prompt)) {
      footer = { ...footer, error: "message must be one line" };
      render();
      return;
    }

    const ticketId = sendTargetId;
    if (!ticketId) {
      showMessage("send unavailable: no selected ticket");
      return;
    }

    sending = true;
    footer = { type: "message", message: "sending message..." };
    render();
    void sendPrompt({ cwd: options.cwd, ticketId, prompt })
      .then((result) => {
        sending = false;
        showMessage(sendResultMessage(result));
      })
      .catch((error: unknown) => {
        sending = false;
        showMessage(errorMessage(error));
      });
  }

  function defaultPriorityForEpic(epic: string): number {
    let maxPriority = 0;
    for (const ticket of lastData?.snapshot.tickets ?? []) {
      const match = /^(.+)-(\d+)$/.exec(ticket.ticket.id);
      if (match?.[1] === epic) maxPriority = Math.max(maxPriority, ticket.ticket.priority);
    }
    return maxPriority + 1;
  }

  function visibleTicketIds(): string[] {
    if (!lastData) return [];
    const view = resolveDashboardView(lastData.snapshot, dashboardState, optionsFromData(lastData));
    return view.epics.flatMap((epic) => epic.tickets.map((ticket) => ticket.id));
  }

  function selectedWorkflowTicket() {
    const ticketId = dashboardState.selectedTicketId;
    if (!ticketId) return undefined;
    return lastData?.snapshot.tickets.find((ticket) => ticket.ticket.id === ticketId);
  }

  function selectedTicket(): { id: string; description: string } | undefined {
    return selectedWorkflowTicket()?.ticket;
  }

  function showMessage(message: string): void {
    footer = { type: "message", message };
    render();
  }

  function stop(): void {
    if (stopped) return;
    stopped = true;
    watcher.stop();
    if (statusRefreshInterval !== undefined) timers.clearInterval(statusRefreshInterval);
    statusRefreshInterval = undefined;
    if (themeRefreshInterval !== undefined) timers.clearInterval(themeRefreshInterval);
    themeRefreshInterval = undefined;
    output.write("\x1b[?25h");
    if (options.input) {
      options.input.off("data", onInput);
      if (options.input.isTTY && options.input.setRawMode) options.input.setRawMode(false);
      options.input.pause?.();
    }
    resolveDone();
  }
}

export async function runDashboardTui(input: RunDashboardTuiInput): Promise<void> {
  const controller = startDashboardTui({ cwd: input.cwd, input: process.stdin, dashboardCommand: input.dashboardCommand });
  let stopRequested = false;
  let requestStop!: () => void;
  const stopSignal = new Promise<void>((resolve) => {
    requestStop = () => {
      stopRequested = true;
      resolve();
    };
  });
  const ready = controller.ready.catch((error: unknown) => {
    if (!stopRequested) throw error;
  });

  process.once("SIGINT", requestStop);
  process.once("SIGTERM", requestStop);
  try {
    await Promise.race([ready, controller.done, stopSignal]);
    await Promise.race([controller.done, stopSignal]);
  } finally {
    stopRequested = true;
    controller.stop();
    process.off("SIGINT", requestStop);
    process.off("SIGTERM", requestStop);
  }
}

function nextFilterField(field: DashboardFilterField, delta: 1 | -1): DashboardFilterField {
  const fields = ["text", "statuses", "model"] as const;
  const index = fields.indexOf(field);
  return fields[(index + delta + fields.length) % fields.length] ?? field;
}

function filterFieldValue(footer: Extract<DashboardFooterMode, { type: "filter" }>): string {
  if (footer.field === "text") return footer.text;
  if (footer.field === "statuses") return footer.statuses;
  return footer.model;
}

function updateFilterField(footer: Extract<DashboardFooterMode, { type: "filter" }>, value: string): Extract<DashboardFooterMode, { type: "filter" }> {
  if (footer.field === "text") return { ...footer, text: value, error: undefined };
  if (footer.field === "statuses") return { ...footer, statuses: value, error: undefined };
  return { ...footer, model: value, error: undefined };
}

function filterStatusInputLabel(status: DashboardStatusFilter): string {
  if (status === "in_progress") return "active";
  if (status === "done") return "committed";
  return status;
}

function parseDashboardStatusFilters(input: string): { statuses: DashboardStatusFilter[]; error?: string } {
  const statuses: DashboardStatusFilter[] = [];
  const seen = new Set<DashboardStatusFilter>();
  for (const token of input.split(/[\s,]+/).map((value) => value.trim()).filter(Boolean)) {
    const status = FILTER_STATUS_ALIASES[token.toLowerCase()];
    if (!status) return { statuses: [], error: `unknown filter: ${token}` };
    if (!seen.has(status)) {
      seen.add(status);
      statuses.push(status);
    }
  }
  return { statuses };
}

const FILTER_STATUS_ALIASES: Record<string, DashboardStatusFilter> = {
  pending: "pending",
  active: "in_progress",
  in_progress: "in_progress",
  done: "done",
  committed: "done",
  abandoned: "abandoned",
  superseded: "superseded",
  blocked: "blocked",
  init: "init",
  prime: "prime",
  plan: "plan",
  execute: "execute",
  review: "review",
  reflect: "reflect",
  commit: "commit",
};

function nextCreateField(field: "epic" | "description" | "priority", delta: 1 | -1): "epic" | "description" | "priority" {
  const fields = ["epic", "description", "priority"] as const;
  const index = fields.indexOf(field);
  return fields[(index + delta + fields.length) % fields.length] ?? field;
}

function createFieldValue(footer: Extract<DashboardFooterMode, { type: "create" }>): string {
  if (footer.field === "epic") return footer.epic;
  if (footer.field === "description") return footer.description;
  return footer.priority;
}

function updateCreateField(footer: Extract<DashboardFooterMode, { type: "create" }>, value: string): Extract<DashboardFooterMode, { type: "create" }> {
  if (footer.field === "epic") return { ...footer, epic: value, error: undefined };
  if (footer.field === "description") return { ...footer, description: value, error: undefined };
  return { ...footer, priority: value, error: undefined };
}

function workflowFooter(target: string, action: WorkflowActionId, value: string, definition: WorkflowDefinition): Extract<DashboardFooterMode, { type: "workflow" }> {
  return { type: "workflow", target, action, value, requiresConfirmation: getWorkflowActionDefinition(action, definition).requiresConfirmation };
}

function cycleWorkflowAction(action: WorkflowActionId, delta: 1 | -1, definition: WorkflowDefinition): WorkflowActionId {
  const actions = definition.actions.map((item) => item.id);
  const index = actions.indexOf(action);
  return actions[(index + delta + actions.length) % actions.length] ?? action;
}

function lastRefreshHadSessionRows(data: DashboardRefreshData | undefined): boolean {
  return [...(data?.sessionsByTicketId.values() ?? [])].some((sessions) => sessions.length > 0);
}

function selectedOpenArtifactAction(actions: readonly TicketArtifactAction[]): TicketArtifactAction | undefined {
  return actions.find((action) => action.id === "open-plan" && action.enabled && action.path)
    ?? actions.find((action) => action.id === "open-archive" && action.enabled && action.path);
}

async function defaultOpenArtifactPath(input: OpenDashboardArtifactRequest): Promise<void> {
  const editor = process.env.VISUAL || process.env.EDITOR;
  if (!editor) throw new Error("open unavailable: VISUAL or EDITOR is required");

  const target = resolveProjectRelativePath(input.cwd, input.path);
  await new Promise<void>((resolvePromise, reject) => {
    const child = spawn(`${editor} ${shellQuote(target)}`, { shell: true, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      reject(new Error(signal ? `open failed: editor exited on ${signal}` : `open failed: editor exited with ${code ?? "unknown status"}`));
    });
  });
}

function resolveProjectRelativePath(cwd: string, path: string): string {
  if (isAbsolute(path)) throw new Error("open unavailable: artifact path must be project-relative");
  const root = resolve(cwd);
  const target = resolve(root, path);
  const relativePath = relative(root, target);
  if (relativePath.startsWith("..") || isAbsolute(relativePath)) throw new Error("open unavailable: artifact path resolves outside project");
  return target;
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`;
}

async function defaultCreateFeatureTicket(input: CreateDashboardTicketRequest): Promise<CreateDashboardTicketResult> {
  const result = await createFeatureTicket(join(input.cwd, "agent-work", "features.yaml"), {
    epic: input.epic,
    description: input.description,
    ...(input.priority === undefined ? {} : { priority: input.priority }),
  });
  return { ticket: { id: result.ticket.id, epic: result.ticket.epic } };
}

async function defaultThemeChromeSync(input: DashboardThemeChromeSyncInput): Promise<void> {
  if (!process.env.TMUX) return;
  const tasks: Promise<void>[] = [configureDashboardStatusBar({ name: DASHBOARD_SESSION_NAME, cwd: input.cwd, theme: input.theme })];
  if (input.selectedTicket && input.selectedSession) {
    tasks.push(configureTicketSessionStatusBar({
      name: input.selectedSession.tmuxSession,
      title: ticketSessionDisplayTitle({ ticketId: input.selectedTicket.id, agent: input.selectedSession.agentName, description: input.selectedTicket.description }),
      cwd: input.cwd,
      theme: input.theme,
    }));
  }
  await Promise.allSettled(tasks);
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

function optionsFromData(data: DashboardRefreshData): ResolveDashboardViewOptions {
  return {
    artifactsByTicketId: data.artifactsByTicketId,
    outcomeByTicketId: data.outcomeByTicketId,
    actionsByTicketId: data.actionsByTicketId,
    sessionsByTicketId: data.sessionsByTicketId,
    skillsByTicketId: data.skillsByTicketId,
    mcpByTicketId: data.mcpByTicketId,
    modelByTicketId: data.modelByTicketId,
  };
}

function renderDashboardError(input: { columns: number; rows: number; projectName: string; syncLabel: string; message: string }): string {
  const lines = [
    fit(` wf dashboard  project: ${input.projectName}  sync: ${input.syncLabel}  live: 0  completed: hidden`, input.columns),
    blank(input.columns),
    fit(" Unable to load dashboard", input.columns),
    fit(` ${input.message}`, input.columns),
    blank(input.columns),
    fit(" Fix the file error and the dashboard will refresh automatically.", input.columns),
  ];
  while (lines.length < input.rows) lines.push(blank(input.columns));
  return lines.slice(0, input.rows).join("\n");
}

function projectName(cwd: string): string {
  return basename(resolve(cwd)) || cwd;
}

function sendResultMessage(result: SendPromptToTicketSessionResult): string {
  return result.sent ? `sent → ${result.ticketId}` : `not sent: ${result.reason}${result.status ? ` (${result.status})` : ""}`;
}

function bulkRestartResultMessage(input: { successes: BulkRestartTarget[]; failures: Array<{ target: BulkRestartTarget; error: string }>; skippedBusy: number }): string {
  const successCount = input.successes.length;
  const failureCount = input.failures.length;
  const resumeCount = input.successes.filter((target) => target.mode === "resume").length;
  const newCount = input.successes.filter((target) => target.mode === "new-conversation").length;
  const skipped = input.skippedBusy > 0 ? `; skipped ${input.skippedBusy} busy` : "";

  if (failureCount === 0) {
    return `bulk restart: restarted ${successCount} ${successCount === 1 ? "ticket" : "tickets"} (${resumeCount} resume, ${newCount} new)${skipped}`;
  }

  const failureSummary = input.failures.map((failure) => `${failure.target.ticketId}: ${failure.error}`).join("; ");
  if (successCount === 0) return `bulk restart: no tickets restarted; failed ${failureCount} (${failureSummary})${skipped}`;
  return `bulk restart: restarted ${successCount}, failed ${failureCount} (${failureSummary})${skipped}`;
}

function workflowDispatchResultMessage(result: DispatchWorkflowActionResult): string {
  if (result.sent) return `sent ${result.action} → ${result.ticketId}`;
  if (result.reason === "no-session") return `workflow unavailable: no session; press Enter to open ${result.ticketId}`;
  if (result.reason === "session-not-live") {
    return result.status === "starting"
      ? "workflow unavailable: session is starting; wait for running/waiting/idle"
      : `workflow unavailable: session is ${result.status ?? "not live"}; press r to restart ${result.ticketId}`;
  }
  if (result.reason === "session-not-running") return `workflow unavailable: tmux session is not running; press r to restart ${result.ticketId}`;
  if (result.reason === "confirmation-required") return "workflow unavailable: confirmation required";
  return "workflow unavailable: custom message must be one line";
}

function forgetResultMessage(result: ForgetTicketSessionResult): string {
  if (result.stoppedTmuxSession && result.tmuxSession) return `forgot ${result.ticketId} session; stopped ${result.tmuxSession}; artifacts preserved`;
  if (!result.tmuxAvailable) return `forgot ${result.ticketId} session state; tmux unavailable; artifacts preserved`;
  if (!result.hadRegistrySession) return `forgot ${result.ticketId} session state; no recorded session; artifacts preserved`;
  return `forgot ${result.ticketId} session state; no live tmux session; artifacts preserved`;
}

function sessionActionErrorMessage(action: "open" | "restart", error: unknown): string {
  const message = errorMessage(error);
  if (action === "open" && message.startsWith("ticket session is not running; choose `wf-pi restart-ticket")) {
    return "open failed: ticket session is not running; press r then resume or new";
  }
  if (action === "restart" && message === "Pi session history is not saved yet") {
    return "restart unavailable: Pi session history is not saved yet";
  }
  if (action === "restart" && message === "no existing session; use open-ticket first") {
    return "restart unavailable: no existing session; press Enter to open first";
  }
  return `${action} failed: ${message}`;
}

function currentDashboardCommand(): string {
  return cliTuiCommand({ nodePath: process.execPath, cliPath: process.argv[1] ?? "wf-pi" });
}

const defaultSkillsDeps: DashboardSkillsDeps = {
  listSkillPool,
  loadProjectSkillsState,
  setProjectSkills,
};

const defaultMcpDeps: DashboardMcpDeps = {
  loadMcpCatalog: () => loadMcpCatalog(),
  loadProjectMcpState,
  setProjectMcpServers,
};

function buildSkillItems(pool: SkillCatalogEntry[], state: ProjectSkillsState): PickerItem[] {
  const items = new Map<string, PickerItem>();
  for (const skill of pool) items.set(skill.name, { name: skill.name, sourcePath: skill.path, enabled: false });
  for (const attachment of state.attached) {
    items.set(attachment.name, { name: attachment.name, sourcePath: attachment.sourcePath, enabled: true });
  }
  return [...items.values()].sort((left, right) => left.name.localeCompare(right.name));
}

function buildMcpItems(catalog: McpCatalog, state: ProjectMcpState): PickerItem[] {
  const items = new Map<string, PickerItem>();
  for (const name of Object.keys(catalog.servers).sort((left, right) => left.localeCompare(right))) {
    items.set(name, { name, sourcePath: name, enabled: false });
  }
  for (const name of state.enabledServers) {
    items.set(name, { name, sourcePath: name, enabled: true });
  }
  return [...items.values()].sort((left, right) => left.name.localeCompare(right.name));
}

function inputTokens(data: string): string[] {
  const tokens: string[] = [];
  for (let index = 0; index < data.length;) {
    const char = data[index];
    const sequence = data.slice(index, index + 3);
    if (sequence === "\u001b[A" || sequence === "\u001b[B" || sequence === "\u001b[C" || sequence === "\u001b[D") {
      tokens.push(sequence);
      index += 3;
      continue;
    }
    tokens.push(char ?? "");
    index += 1;
  }
  return tokens.filter(Boolean);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
