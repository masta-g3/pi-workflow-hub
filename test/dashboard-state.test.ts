import assert from "node:assert/strict";
import { test } from "node:test";
import { buildWorkflowSnapshot, parseFeaturesYaml } from "../src/core/features.js";
import type { TicketArtifactInventory } from "../src/core/artifacts.js";
import type { TicketOutcomeSummary } from "../src/core/outcomes.js";
import {
  defaultDashboardState,
  reduceDashboardState,
  resolveDashboardView,
  type DashboardState,
  type DashboardTicketSessionRow,
} from "../src/tui/dashboard-state.js";
import { fixtureTicketIds, fullWorkflowSnapshot } from "./fixtures/features.js";

const modelByTicketId = {
  "dash-active": "opus",
  "api-ready": "sonnet",
};

const artifactsByTicketId: Record<string, TicketArtifactInventory> = {
  "dash-active": {
    ticketId: "dash-active",
    current: { kind: "active_plan", path: "agent-work/plans/dash-active.md", exists: true, source: "plan_file" },
    links: [
      { kind: "features", path: "agent-work/features.yaml", exists: true, source: "features" },
      { kind: "active_plan", path: "agent-work/plans/dash-active.md", exists: true, source: "plan_file" },
    ],
    missing: [],
    unsupported: [],
  },
};

const previewLinesByTicketId = {
  "dash-active": ["**Feature:** dash-active", "Implement active dashboard work"],
};

const outcomeByTicketId: Record<string, TicketOutcomeSummary> = {
  "dash-active": {
    ticketId: "dash-active",
    artifactPath: "agent-work/history/dash-active.md",
    artifactKind: "history",
    parsed: true,
    message: "archived history parsed",
    sections: {
      outcome: ["Rendered archive outcome data"],
      completed: ["Added dashboard assertions"],
      deferred: ["Interactive key loop"],
    },
  },
};

const sessionsByTicketId: Record<string, DashboardTicketSessionRow[]> = {
  "dash-active": [
    {
      id: "session-1",
      status: "running",
      tmuxSession: "wf-pi-ticket-session-1",
      modelLabel: "opus",
      piSessionFile: ".pi/sessions/session-1.json",
      updatedAt: 1_764_000_000_000,
      message: "executing plan",
    },
  ],
};

function snapshot() {
  return buildWorkflowSnapshot(
    parseFeaturesYaml(`
- id: dash-done
  status: done
  description: Completed dashboard card
  priority: 1
  depends_on: []
  epic: dash
  plan_file: agent-work/history/dash-done.md
- id: dash-blocker
  status: pending
  description: Waiting dependency
  priority: 9
  depends_on: []
  epic: dash
- id: docs-done
  status: superseded
  description: Old docs path
  priority: 1
  depends_on: []
  epic: docs
  plan_file: agent-work/history/docs-done.md
- id: api-ready
  status: pending
  description: API filter surface
  priority: 1
  depends_on: []
  epic: api
- id: dash-blocked
  status: pending
  description: Blocked dashboard card
  priority: 1
  depends_on:
  - dash-blocker
  epic: dash
- id: dash-active
  status: in_progress
  description: Active dashboard work
  priority: 5
  depends_on: []
  epic: dash
  plan_file: agent-work/plans/dash-active.md
- id: dash-ready
  status: pending
  description: Ready dashboard card
  priority: 2
  depends_on: []
  epic: dash
`),
    { showCompleted: true },
  );
}

function selectedIds(state: DashboardState) {
  return { epic: state.selectedEpicId, ticket: state.selectedTicketId };
}

test("fixture dashboard view filters and navigates realistic workflow epics", () => {
  const snapshot = fullWorkflowSnapshot();
  const models = { [fixtureTicketIds.activeSession]: "opus", [fixtureTicketIds.readyAction]: "sonnet" };

  const initial = resolveDashboardView(snapshot, defaultDashboardState, { modelByTicketId: models });
  assert.deepEqual(
    initial.epics.map((epic) => epic.id),
    ["agents", "telemetry", "planner"],
  );
  assert.equal(initial.selectedTicket?.id, fixtureTicketIds.activeSession);
  assert.equal(initial.totals.hiddenCompletedTickets, 1);

  const activeFilter = resolveDashboardView(
    snapshot,
    { ...defaultDashboardState, filter: { ...defaultDashboardState.filter, statuses: ["in_progress"], model: "op" } },
    { modelByTicketId: models },
  );
  assert.deepEqual(activeFilter.epics.flatMap((epic) => epic.tickets.map((ticket) => ticket.id)), [fixtureTicketIds.activeSession]);

  const completedShown = reduceDashboardState(snapshot, initial.state, { type: "toggleCompleted" }, { modelByTicketId: models });
  const completedView = resolveDashboardView(snapshot, completedShown, { modelByTicketId: models });
  assert.equal(completedShown.showCompleted, true);
  assert.deepEqual(
    completedView.epics.map((epic) => epic.id),
    ["tui", "agents", "telemetry", "planner"],
  );
  assert.equal(completedView.epics[0]?.tickets[0]?.id, fixtureTicketIds.completedTui);

  const moved = reduceDashboardState(
    snapshot,
    { ...defaultDashboardState, selectedEpicId: "agents", selectedTicketId: fixtureTicketIds.activeSession },
    { type: "moveEpic", delta: 1 },
    { modelByTicketId: models },
  );
  assert.deepEqual(selectedIds(moved), { epic: "telemetry", ticket: fixtureTicketIds.blockedTelemetry });
});

test("dashboard view hides completed work by default and preserves core ticket sorting", () => {
  const view = resolveDashboardView(snapshot(), defaultDashboardState, { modelByTicketId, artifactsByTicketId });

  assert.deepEqual(
    view.epics.map((epic) => epic.id),
    ["dash", "api"],
  );
  assert.equal(view.totals.totalTickets, 7);
  assert.equal(view.totals.visibleTickets, 5);
  assert.equal(view.totals.hiddenCompletedTickets, 2);
  assert.equal(view.totals.filteredOutTickets, 0);
  assert.equal(view.totals.activeTickets, 1);
  assert.equal(view.totals.readyTickets, 3);
  assert.equal(view.totals.blockedTickets, 1);
  assert.deepEqual(view.nextWork, {
    activeCount: 1,
    readyCount: 3,
    blockedCount: 1,
    recommendedTicketId: "dash-active",
    suggestedPlanFile: "agent-work/plans/dash-active.md",
  });

  const completedShown = resolveDashboardView(snapshot(), { ...defaultDashboardState, showCompleted: true }, { modelByTicketId });
  assert.equal(completedShown.totals.hiddenCompletedTickets, 0);
  assert.equal(completedShown.totals.readyTickets, 3);

  const dash = view.epics.find((epic) => epic.id === "dash");
  assert.equal(dash?.visibleCount, 4);
  assert.equal(dash?.hiddenCompletedCount, 1);
  assert.equal(dash?.activeCount, 1);
  assert.equal(dash?.readyCount, 2);
  assert.equal(dash?.blockedCount, 1);
  assert.deepEqual(
    dash?.tickets.map((card) => card.id),
    ["dash-active", "dash-ready", "dash-blocker", "dash-blocked"],
  );
  assert.equal(view.selectedEpic?.id, "dash");
  assert.equal(view.selectedTicket?.id, "dash-active");
  assert.deepEqual(view.selectedTicket?.artifacts, artifactsByTicketId["dash-active"]);

  const blocked = resolveDashboardView(snapshot(), { ...defaultDashboardState, selectedEpicId: "dash", selectedTicketId: "dash-blocked" }, { modelByTicketId });
  assert.deepEqual(blocked.selectedTicket?.blockerReasons, [
    { id: "dash-blocker", missing: false, status: "pending", description: "Waiting dependency" },
  ]);

  const filtered = resolveDashboardView(snapshot(), { ...defaultDashboardState, filter: { ...defaultDashboardState.filter, text: "dash-ready" } }, { modelByTicketId });
  assert.equal(filtered.epics[0]?.visibleCount, 1);
  assert.equal(filtered.epics[0]?.readyCount, 2);
  assert.equal(filtered.epics[0]?.blockedCount, 1);
});

test("dashboard view exposes injected preview, outcome, actions, and session rows without inferring models", () => {
  const view = resolveDashboardView(snapshot(), defaultDashboardState, {
    modelByTicketId,
    artifactsByTicketId,
    previewLinesByTicketId,
    outcomeByTicketId,
    sessionsByTicketId,
  });

  assert.deepEqual(view.selectedTicket?.previewLines, previewLinesByTicketId["dash-active"]);
  assert.deepEqual(view.selectedTicket?.outcome, outcomeByTicketId["dash-active"]);
  assert.deepEqual(view.selectedTicket?.actions, [
    {
      id: "open-plan",
      label: "open plan",
      enabled: true,
      path: "agent-work/plans/dash-active.md",
    },
    {
      id: "open-archive",
      label: "open archive",
      enabled: false,
      disabledReason: "no archive linked",
    },
  ]);
  assert.deepEqual(view.selectedTicket?.sessions, sessionsByTicketId["dash-active"]);
  assert.equal(view.selectedTicket?.modelLabel, "opus");

  const withSkills = resolveDashboardView(snapshot(), defaultDashboardState, {
    skillsByTicketId: { "dash-active": { statePath: "/repo/.pi/sessions/skills.json", names: ["docs"], count: 1, loaded: true } },
  });
  assert.deepEqual(withSkills.selectedTicket?.skills, { statePath: "/repo/.pi/sessions/skills.json", names: ["docs"], count: 1, loaded: true });

  const missing = resolveDashboardView(snapshot(), { ...defaultDashboardState, selectedEpicId: "dash", selectedTicketId: "dash-ready" }, { modelByTicketId });
  assert.deepEqual(missing.selectedTicket?.previewLines, []);
  assert.equal(missing.selectedTicket?.outcome, undefined);
  assert.deepEqual(missing.selectedTicket?.actions, []);
  assert.deepEqual(missing.selectedTicket?.sessions, []);
  assert.equal(missing.selectedTicket?.skills, undefined);
  assert.equal(missing.selectedTicket?.modelLabel, "—");
});

test("dashboard completed toggle shows terminal tickets and recovers hidden selections", () => {
  const full = reduceDashboardState(snapshot(), defaultDashboardState, { type: "toggleCompleted" }, { modelByTicketId });
  assert.equal(full.showCompleted, true);

  const fullView = resolveDashboardView(snapshot(), full, { modelByTicketId });
  assert.deepEqual(
    fullView.epics.map((epic) => epic.id),
    ["dash", "docs", "api"],
  );
  assert.deepEqual(
    fullView.epics.find((epic) => epic.id === "dash")?.tickets.map((card) => card.id),
    ["dash-active", "dash-ready", "dash-blocker", "dash-blocked", "dash-done"],
  );

  const movedFromTerminalTicket = reduceDashboardState(
    snapshot(),
    { ...full, selectedEpicId: "dash", selectedTicketId: "dash-done" },
    { type: "toggleCompleted" },
    { modelByTicketId },
  );
  assert.deepEqual(selectedIds(movedFromTerminalTicket), { epic: "dash", ticket: "dash-blocked" });

  const movedFromTerminalEpic = reduceDashboardState(
    snapshot(),
    { ...full, selectedEpicId: "docs", selectedTicketId: "docs-done" },
    { type: "toggleCompleted" },
    { modelByTicketId },
  );
  assert.deepEqual(selectedIds(movedFromTerminalEpic), { epic: "api", ticket: "api-ready" });
});

test("dashboard filters match text, status, stage, artifact, and injected model labels", () => {
  const full = snapshot();

  assert.deepEqual(
    resolveDashboardView(full, { ...defaultDashboardState, filter: { ...defaultDashboardState.filter, text: "OPUS" } }, { modelByTicketId }).epics.flatMap((epic) => epic.tickets.map((card) => card.id)),
    ["dash-active"],
  );
  assert.deepEqual(
    resolveDashboardView(full, { ...defaultDashboardState, filter: { ...defaultDashboardState.filter, text: "api" } }, { modelByTicketId }).epics.flatMap((epic) => epic.tickets.map((card) => card.id)),
    ["api-ready"],
  );
  assert.deepEqual(
    resolveDashboardView(full, { ...defaultDashboardState, filter: { ...defaultDashboardState.filter, statuses: ["blocked"] } }, { modelByTicketId }).epics.flatMap((epic) => epic.tickets.map((card) => card.id)),
    ["dash-blocked"],
  );
  assert.deepEqual(
    resolveDashboardView(full, { ...defaultDashboardState, filter: { ...defaultDashboardState.filter, statuses: ["init"] } }, { modelByTicketId }).epics.flatMap((epic) => epic.tickets.map((card) => card.id)),
    ["dash-ready", "dash-blocker", "api-ready"],
  );
  assert.deepEqual(
    resolveDashboardView(full, { ...defaultDashboardState, filter: { ...defaultDashboardState.filter, model: "son" } }, { modelByTicketId }).epics.flatMap((epic) => epic.tickets.map((card) => card.id)),
    ["api-ready"],
  );
  assert.deepEqual(
    resolveDashboardView(full, { ...defaultDashboardState, filter: { ...defaultDashboardState.filter, model: "—" } }, { modelByTicketId }).epics,
    [],
  );

  const historyFilter = resolveDashboardView(
    full,
    { ...defaultDashboardState, showCompleted: true, filter: { ...defaultDashboardState.filter, text: "history" } },
    { modelByTicketId },
  );
  assert.deepEqual(historyFilter.epics.flatMap((epic) => epic.tickets.map((card) => card.id)), ["dash-done", "docs-done"]);
  assert.equal(historyFilter.totals.filteredOutTickets, 5);
});

test("dashboard filters compose after completed visibility and report empty reasons", () => {
  const full = snapshot();

  const hiddenHistory = resolveDashboardView(full, { ...defaultDashboardState, filter: { ...defaultDashboardState.filter, text: "history" } }, { modelByTicketId });
  assert.deepEqual(hiddenHistory.epics, []);
  assert.equal(hiddenHistory.emptyReason, "filter-no-epics");
  assert.equal(hiddenHistory.totals.hiddenCompletedTickets, 2);
  assert.equal(hiddenHistory.totals.filteredOutTickets, 5);

  assert.equal(resolveDashboardView(buildWorkflowSnapshot([], { showCompleted: true }), defaultDashboardState).emptyReason, "no-epics");

  const completedOnly = buildWorkflowSnapshot(
    parseFeaturesYaml(`
- id: docs-done
  status: done
  description: Complete
  priority: 1
  depends_on: []
  epic: docs
`),
    { showCompleted: true },
  );
  assert.equal(resolveDashboardView(completedOnly, defaultDashboardState).emptyReason, "completed-hidden");

  const cleared = reduceDashboardState(
    full,
    { ...defaultDashboardState, selectedEpicId: "api", selectedTicketId: "api-ready", filter: { text: "dash", statuses: ["pending"], model: "sonnet" } },
    { type: "clearFilters" },
    { modelByTicketId },
  );
  assert.deepEqual(selectedIds(cleared), { epic: "api", ticket: "api-ready" });
  assert.deepEqual(cleared.filter, defaultDashboardState.filter);
});

test("dashboard ticket navigation moves through visible cards and clamps without wrapping", () => {
  const full = snapshot();

  const start = resolveDashboardView(full, defaultDashboardState, { modelByTicketId }).state;
  assert.deepEqual(selectedIds(start), { epic: "dash", ticket: "dash-active" });

  const down1 = reduceDashboardState(full, start, { type: "moveTicket", delta: 1 }, { modelByTicketId });
  assert.deepEqual(selectedIds(down1), { epic: "dash", ticket: "dash-ready" });
  const down2 = reduceDashboardState(full, down1, { type: "moveTicket", delta: 1 }, { modelByTicketId });
  assert.deepEqual(selectedIds(down2), { epic: "dash", ticket: "dash-blocker" });

  const last = { ...defaultDashboardState, selectedEpicId: "dash", selectedTicketId: "dash-blocked" };
  assert.deepEqual(selectedIds(reduceDashboardState(full, last, { type: "moveTicket", delta: 1 }, { modelByTicketId })), {
    epic: "dash",
    ticket: "dash-blocked",
  });
  assert.deepEqual(selectedIds(reduceDashboardState(full, down2, { type: "moveTicket", delta: -1 }, { modelByTicketId })), {
    epic: "dash",
    ticket: "dash-ready",
  });
});

test("dashboard epic navigation preserves row position and ignores invisible selections", () => {
  const full = snapshot();
  const state = { ...defaultDashboardState, selectedEpicId: "dash", selectedTicketId: "dash-ready" };

  const movedEpic = reduceDashboardState(full, state, { type: "moveEpic", delta: 1 }, { modelByTicketId });
  assert.deepEqual(selectedIds(movedEpic), { epic: "api", ticket: "api-ready" });
  assert.deepEqual(selectedIds(reduceDashboardState(full, movedEpic, { type: "moveEpic", delta: 1 }, { modelByTicketId })), {
    epic: "api",
    ticket: "api-ready",
  });

  assert.deepEqual(selectedIds(reduceDashboardState(full, state, { type: "selectEpic", epicId: "docs" }, { modelByTicketId })), {
    epic: "dash",
    ticket: "dash-ready",
  });
  assert.deepEqual(selectedIds(reduceDashboardState(full, state, { type: "selectTicket", ticketId: "docs-done" }, { modelByTicketId })), {
    epic: "dash",
    ticket: "dash-ready",
  });
});

test("dashboard selection is stable across refreshed snapshots when selected ids remain visible", () => {
  const refreshed = buildWorkflowSnapshot(
    parseFeaturesYaml(`
- id: api-ready
  status: pending
  description: API filter surface
  priority: 1
  depends_on: []
  epic: api
- id: dash-ready
  status: pending
  description: Ready dashboard card with changed file order
  priority: 2
  depends_on: []
  epic: dash
- id: dash-active
  status: in_progress
  description: Active dashboard work
  priority: 5
  depends_on: []
  epic: dash
  plan_file: agent-work/plans/dash-active.md
`),
    { showCompleted: true },
  );

  const view = resolveDashboardView(refreshed, { ...defaultDashboardState, selectedEpicId: "dash", selectedTicketId: "dash-ready" }, { modelByTicketId });
  assert.deepEqual(selectedIds(view.state), { epic: "dash", ticket: "dash-ready" });
  assert.equal(view.selectedTicketMoved, false);
});

test("dashboard filter reducers preserve visible selected ids and stable sorted order", () => {
  const full = snapshot();
  const selected = { ...defaultDashboardState, selectedEpicId: "dash", selectedTicketId: "dash-ready" };

  const narrowed = reduceDashboardState(full, selected, { type: "setFilterText", text: "dash" }, { modelByTicketId });
  const narrowedView = resolveDashboardView(full, narrowed, { modelByTicketId });
  assert.deepEqual(selectedIds(narrowed), { epic: "dash", ticket: "dash-ready" });
  assert.deepEqual(
    narrowedView.selectedEpic?.tickets.map((ticket) => ticket.id),
    ["dash-active", "dash-ready", "dash-blocker", "dash-blocked"],
  );

  const noMatch = reduceDashboardState(full, narrowed, { type: "setModelFilter", model: "missing-model" }, { modelByTicketId });
  assert.deepEqual(resolveDashboardView(full, noMatch, { modelByTicketId }).epics, []);

  const cleared = reduceDashboardState(full, noMatch, { type: "clearFilters" }, { modelByTicketId });
  const clearedView = resolveDashboardView(full, cleared, { modelByTicketId });
  assert.deepEqual(selectedIds(cleared), { epic: "dash", ticket: "dash-active" });
  assert.deepEqual(
    clearedView.selectedEpic?.tickets.map((ticket) => ticket.id),
    ["dash-active", "dash-ready", "dash-blocker", "dash-blocked"],
  );
});
