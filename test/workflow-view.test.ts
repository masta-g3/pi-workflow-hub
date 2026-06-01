import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import type { TicketArtifactInventory } from "../src/core/artifacts.js";
import type { TicketOutcomeSummary } from "../src/core/outcomes.js";
import { buildWorkflowSnapshot, type FeatureTicket } from "../src/core/features.js";
import { defaultDashboardState, type DashboardTicketSessionRow } from "../src/tui/dashboard-state.js";
import { classifyDashboardTier, fit, solveDashboardLayout } from "../src/tui/layout.js";
import { renderWorkflowDashboard, renderWorkflowDashboardLines } from "../src/tui/workflow-view.js";
import { dashboardStyles, darkTheme, stripAnsi, type DashboardStyles } from "../src/tui/theme.js";
import { fixtureTicketIds, fullWorkflowSnapshot } from "./fixtures/features.js";

const detailArtifactsByTicketId: Record<string, TicketArtifactInventory> = {
  "dash-001": {
    ticketId: "dash-001",
    current: { kind: "history", path: "agent-work/history/dash-001.md", exists: true, source: "plan_file" },
    links: [
      { kind: "features", path: "agent-work/features.yaml", exists: true, source: "features" },
      { kind: "history", path: "agent-work/history/dash-001.md", exists: true, source: "plan_file" },
      { kind: "active_plan", path: "agent-work/plans/dash-001.md", exists: false, source: "convention" },
    ],
    missing: [],
    unsupported: [],
  },
  "dash-002": {
    ticketId: "dash-002",
    current: { kind: "active_plan", path: "agent-work/plans/dash-002.md", exists: true, source: "plan_file" },
    links: [
      { kind: "features", path: "agent-work/features.yaml", exists: true, source: "features" },
      { kind: "active_plan", path: "agent-work/plans/dash-002.md", exists: true, source: "plan_file" },
      { kind: "summary", path: "agent-work/tickets/dash-002/summary.md", exists: true, source: "ticket_scratch" },
    ],
    missing: [
      {
        path: "agent-work/plans/missing-dash-002.md",
        reason: "missing",
        detail: "expected active_plan artifact is missing",
      },
    ],
    unsupported: [],
  },
};

const detailOutcomeByTicketId: Record<string, TicketOutcomeSummary> = {
  "dash-001": {
    ticketId: "dash-001",
    artifactPath: "agent-work/history/dash-001.md",
    artifactKind: "history",
    parsed: true,
    message: "archived history parsed",
    sections: {
      outcome: ["Designed dashboard information architecture", "This second outcome line should be capped out"],
      completed: ["Documented terminal layout", "This second completed line should be capped out"],
      deferred: ["Keyboard loop remains future work", "This second deferred line should be capped out"],
    },
  },
};

const missingOutcomeByTicketId: Record<string, TicketOutcomeSummary> = {
  "dash-001": {
    ticketId: "dash-001",
    artifactPath: "agent-work/history/missing-dash-001.md",
    artifactKind: "history",
    parsed: false,
    message: "history file is missing",
    sections: { outcome: [], completed: [], deferred: [] },
  },
};

const detailPreviewLinesByTicketId = {
  "dash-002": [
    "**Feature:** dash-002 → Implement the three-pane dashboard render model",
    "## Goal",
    "Render selected-ticket detail boxes without live reads",
    "This fourth line should be clipped by the detail preview",
  ],
};

const detailSessionsByTicketId: Record<string, DashboardTicketSessionRow[]> = {
  "dash-002": [
    {
      id: "session-running",
      status: "running",
      tmuxSession: "wf-pi-ticket-running-session",
      modelLabel: "opus",
      message: "executing plan",
    },
    {
      id: "session-stopped",
      status: "stopped",
      tmuxSession: "wf-pi-ticket-stopped-session",
      modelLabel: "gpt-5.5",
      piSessionFile: ".pi/sessions/stopped.json",
    },
  ],
};


function overflowingTickets(count = 12): FeatureTicket[] {
  return Array.from({ length: count }, (_, index) => {
    const number = String(index + 1).padStart(3, "0");
    return {
      id: `overflow-${number}`,
      status: index === 0 ? "in_progress" : "pending",
      description: `Overflow ticket ${number} with enough description text for a realistic card`,
      priority: index + 1,
      depends_on: [],
      epic: "overflow",
    };
  });
}

const fixtureTickets: FeatureTicket[] = [
  {
    id: "dash-001",
    status: "done",
    description: "Design dashboard information architecture",
    priority: 1,
    depends_on: [],
    created_at: "2026-05-30",
    completed_at: "2026-05-31",
    epic: "dash",
    plan_file: "agent-work/history/20260531_dash-001_dashboard_design.md",
    references: ["docs/DASHBOARD_REFERENCE.md"],
  },
  {
    id: "dash-002",
    status: "in_progress",
    description: "Implement the three-pane dashboard render model matching the screenshot structure.",
    priority: 2,
    depends_on: ["dash-001"],
    created_at: "2026-05-30",
    completed_at: null,
    epic: "dash",
    plan_file: "agent-work/plans/dash-002.md",
    references: ["agent-work/pi-workflow-hub.png", "docs/DASHBOARD_REFERENCE.md"],
  },
  {
    id: "dash-003",
    status: "pending",
    description: "Implement epic sidebar and ticket cards",
    priority: 2,
    depends_on: ["dash-002"],
    created_at: "2026-05-30",
    completed_at: null,
    epic: "dash",
  },
  {
    id: "infra-002",
    status: "done",
    description: "Implement typed workflow domain model",
    priority: 1,
    depends_on: [],
    created_at: "2026-05-30",
    completed_at: "2026-05-31",
    epic: "infra",
    plan_file: "agent-work/history/20260531_infra-002_workflow_model.md",
  },
];

test("workflow dashboard layout classifies responsive tiers", () => {
  assert.equal(classifyDashboardTier(120), "xl");
  assert.equal(classifyDashboardTier(119), "lg");
  assert.equal(classifyDashboardTier(96), "lg");
  assert.equal(classifyDashboardTier(95), "md");
  assert.equal(classifyDashboardTier(72), "md");
  assert.equal(classifyDashboardTier(71), "sm");
  assert.equal(classifyDashboardTier(48), "sm");
  assert.equal(classifyDashboardTier(47), "xs");
});

test("workflow dashboard layout solves xl and lg three-pane widths", () => {
  const xl = solveDashboardLayout({ columns: 150, rows: 45 });
  assert.equal(xl.tier, "xl");
  assert.ok("epicWidth" in xl);
  assert.equal(xl.bodyRows, 43);
  assert.equal(xl.epicWidth + xl.ticketWidth + xl.detailWidth + 2, 150);

  const lg = solveDashboardLayout({ columns: 100, rows: 30 });
  assert.equal(lg.tier, "lg");
  assert.ok("epicWidth" in lg);
  assert.equal(lg.epicWidth + lg.ticketWidth + lg.detailWidth + 2, 100);
  assert.ok(lg.ticketWidth >= 34);
  assert.ok(lg.detailWidth >= 34);
});

test("workflow dashboard layout reports deferred and short sizes", () => {
  assert.deepEqual(solveDashboardLayout({ columns: 44, rows: 10 }), {
    tier: "xs",
    columns: 44,
    rows: 10,
    reason: "too-narrow",
  });
  assert.deepEqual(solveDashboardLayout({ columns: 80, rows: 10 }), {
    tier: "md",
    columns: 80,
    rows: 10,
    reason: "too-short",
  });
  assert.deepEqual(solveDashboardLayout({ columns: 100, rows: 10 }), {
    tier: "lg",
    columns: 100,
    rows: 10,
    reason: "too-short",
  });
  assert.deepEqual(solveDashboardLayout({ columns: 150, rows: 10 }), {
    tier: "xl",
    columns: 150,
    rows: 10,
    reason: "too-short",
  });
});

test("workflow dashboard fit pads and truncates to visible width", () => {
  assert.equal(visibleWidth(fit("界面", 6)), 6);
  assert.equal(fit("界面", 6), "界面  ");
  assert.equal(visibleWidth(fit("界面 dashboard", 8)), 8);
});

test("workflow dashboard render keeps exact dimensions for supported and resize layouts", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });

  for (const [columns, rows] of [
    [150, 45],
    [100, 30],
    [44, 10],
    [80, 10],
    [100, 10],
    [150, 10],
  ] as const) {
    const lines = renderWorkflowDashboardLines({ snapshot, columns, rows, sourcePath: "agent-work/features.yaml", syncLabel: "synced 12s ago", liveSessionCount: 3 });
    assert.equal(lines.length, rows, `${columns}x${rows} row count`);
    assert.equal(lines.every((line) => visibleWidth(line) === columns), true, `${columns}x${rows} width invariant`);
  }
});

test("workflow dashboard styled render paints dark chrome, surface, cards, and selected emphasis", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });
  const lines = renderWorkflowDashboardLines({
    snapshot,
    columns: 150,
    rows: 45,
    sourcePath: "agent-work/features.yaml",
    syncLabel: "synced 12s ago",
    liveSessionCount: 3,
    selectedEpicId: "dash",
    selectedTicketId: "dash-002",
    styles: dashboardStyles(darkTheme),
  });

  assert.match(lines[0] ?? "", /^\u001b\[38;5;240m╭/);
  assert.match(lines[0] ?? "", /\u001b\[48;2;26;27;38m/);
  assert.match(lines.at(-1) ?? "", /^\u001b\[38;5;240m╰/);
  assert.match(lines.at(-1) ?? "", /\u001b\[48;2;26;27;38m/);
  assert.equal(lines.slice(1, -1).every((line) => line.startsWith("\u001b[48;2;7;11;16m")), true);
  assert.match(lines.join("\n"), /\u001b\[48;2;16;35;58m/);
  assert.match(lines.join("\n"), /\u001b\[48;2;15;23;34m/);
  assert.match(lines.join("\n"), /\u001b\[38;2;59;130;246m/);
  assert.match(lines.join("\n"), /\u001b\[48;2;7;11;16m.*\u001b\[48;2;16;35;58m/s);
  const stripped = stripAnsi(lines.join("\n"));
  assert.match(stripped, /TICKET dash-002/);
  assert.match(stripped, /ACTIVE/);
  assert.match(stripped, /●────●────○────○────○────○/);
  assert.match(stripped, /Enter open/);
  assert.match(stripped, /r restart/);
  assert.match(stripped, /R bulk/);
  assert.match(stripped, /f forget/);
  assert.match(stripped, /w workflow/);
  assert.doesNotMatch(stripped, /spawn agent|r refresh/i);
});

const semanticStyles: DashboardStyles = {
  accent: (text) => `\u001b[31m${text}\u001b[0m`,
  success: (text) => `\u001b[32m${text}\u001b[0m`,
  warning: (text) => `\u001b[33m${text}\u001b[0m`,
  error: (text) => `\u001b[34m${text}\u001b[0m`,
  muted: (text) => `\u001b[35m${text}\u001b[0m`,
  dim: (text) => `\u001b[36m${text}\u001b[0m`,
  text: (text) => text,
  border: (text) => `\u001b[37m${text}\u001b[0m`,
  statusLineBg: (text) => `\u001b[40m${text}\u001b[0m`,
};

test("workflow dashboard render includes top strip, footer, and resize banners", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });
  const large = renderWorkflowDashboard({ snapshot, columns: 150, rows: 45, sourcePath: "agent-work/features.yaml", projectName: "wf-pi-extension", syncLabel: "synced 12s ago", liveSessionCount: 3 });
  const topStrip = large.split("\n")[0] ?? "";
  assert.match(topStrip, /wf dashboard/);
  assert.match(topStrip, /project: wf-pi-extension/);
  assert.doesNotMatch(topStrip, /source: agent-work\/features\.yaml/);
  assert.match(topStrip, /sync: ✓ synced 12s ago/);
  assert.ok(topStrip.indexOf("project:") > 50 && topStrip.indexOf("project:") < 70);
  assert.ok(topStrip.indexOf("sync:") > 90);
  assert.match(renderWorkflowDashboard({ snapshot, columns: 150, rows: 45, syncLabel: "stale 1s" }).split("\n")[0] ?? "", /sync: stale 1s/);
  assert.match(renderWorkflowDashboard({ snapshot, columns: 150, rows: 45, syncLabel: "error: invalid YAML" }).split("\n")[0] ?? "", /sync: error: invalid YAML/);
  assert.match(large.split("\n")[0] ?? "", /live: .*3/);
  const footer = large.split("\n").at(-1) ?? "";
  assert.match(footer, /\? help/);
  assert.match(footer, /↑↓\/jk move/);
  assert.match(footer, /←→ epic/);
  assert.match(footer, /c completed/);
  assert.match(footer, /Enter open/);
  assert.match(footer, /r restart/);
  assert.match(footer, /R bulk/);
  assert.match(footer, /f forget/);
  assert.match(footer, /n new/);
  assert.match(footer, /o artifact/);
  assert.match(footer, /p send/);
  assert.match(footer, /w workflow/);
  assert.match(footer, /s skills/);
  assert.match(footer, /m mcp/);
  assert.match(footer, /q\/Ctrl-C quit/);
  assert.doesNotMatch(footer, /n create/);
  assert.match(footer, /\/ filter/);
  assert.doesNotMatch(footer, /x clear/);
  assert.doesNotMatch(footer, /spawn agent/);
  assert.doesNotMatch(footer, /r refresh/);

  const compactFooter = renderWorkflowDashboard({ snapshot, columns: 120, rows: 30 }).split("\n").at(-1) ?? "";
  assert.match(compactFooter, /\/ find/);
  assert.match(compactFooter, /R bulk/);
  assert.match(compactFooter, /m/);
  assert.match(compactFooter, /q quit/);
  assert.equal(visibleWidth(compactFooter), 120);
  assert.doesNotMatch(compactFooter, /…/);

  assert.match(renderWorkflowDashboard({ snapshot, columns: 44, rows: 10 }), /Resize wider/);
  assert.match(renderWorkflowDashboard({ snapshot, columns: 80, rows: 10 }), /Resize taller/);
  assert.match(renderWorkflowDashboard({ snapshot, columns: 150, rows: 10 }), /Resize taller/);

  const resizeFooter = renderWorkflowDashboard({ snapshot, columns: 80, rows: 20 }).split("\n").at(-1) ?? "";
  assert.match(resizeFooter, /Resize to at least 96 cols/);
  assert.match(resizeFooter, /Ctrl-C quit/);
  assert.doesNotMatch(resizeFooter, /\? help|f forget|p send|w workflow|s skills|m mcp/);
});

function assertNoFalseDashboardKeyHints(output: string): void {
  assert.doesNotMatch(output, /n create/);
}

test("workflow dashboard render shows help and legends only on supported layouts", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });

  for (const [columns, rows] of [
    [120, 30],
    [100, 30],
  ] as const) {
    const lines = renderWorkflowDashboardLines({ snapshot, columns, rows, help: true });
    assert.equal(lines.length, rows, `${columns}x${rows} row count`);
    assert.equal(lines.every((line) => visibleWidth(line) === columns), true, `${columns}x${rows} width invariant`);
    const output = lines.join("\n");
    assert.match(output, /WF DASHBOARD HELP/);
    assert.match(output, /\? help/);
    assert.match(output, /↑\/↓ or j\/k move ticket/);
    assert.match(output, /←\/→ move epic/);
    assert.match(output, /c completed/);
    assert.match(output, /\/ filter search\/status\/model/);
    assert.match(output, /x clear filters/);
    assert.match(output, /q\/Ctrl-C quit/);
    assert.match(output, /n new ticket/);
    assert.match(output, /o open selected plan\/archive artifact/);
    assert.match(output, /Session: Enter open\/switch · r restart selected · R bulk affected · f forget stale session/);
    assert.match(output, /p send live session/);
    assert.match(output, /w workflow step/);
    assert.match(output, /Workflow: w next · tab\/↑↓ action · optional msg · enter send · y confirm commit · esc cancel/);
    assert.match(output, /Forget: y confirm stop tmux \+ clear session state; artifacts preserved · n\/esc cancel/);
    assert.match(output, /s skills/);
    assert.match(output, /m mcp/);
    assert.match(output, /Send: enter send · esc cancel/);
    assert.match(output, /Restart: r\/enter resume · n new conversation · esc cancel/);
    assert.match(output, /Bulk restart: R summary · y confirm · n\/esc cancel · running\/starting skipped/);
    assert.match(output, /Picker: ↑\/↓ or j\/k move/);
    assert.match(output, /type filter/);
    assert.match(output, /enter apply · esc cancel/);
    assert.doesNotMatch(output, /CLI: wf-pi open-ticket · restart-ticket/);
    assert.match(output, /PENDING/);
    assert.match(output, /ACTIVE/);
    assert.match(output, /BLOCKED/);
    assert.match(output, /COMMITTED/);
    assert.match(output, /ABANDONED/);
    assert.match(output, /SUPERSEDED/);
    assert.match(output, /PR PL EX RV RF CM = prime · plan · execute · review · reflect · commit/);
    assert.doesNotMatch(output, /I P E R F C/);
    assert.match(output, /● filled nodes show reached\/current stages/);
    assert.match(output, /✓ committed/);
    assert.match(output, /× abandoned/);
    assert.match(output, /! blocked/);
    assert.match(output, /Only listed keys are interactive/);
    assertNoFalseDashboardKeyHints(output);

    const helpFooter = lines.at(-1) ?? "";
    assert.match(helpFooter, /\? close help/);
    assert.match(helpFooter, /Esc close/);
    assert.match(helpFooter, /Ctrl-C quit/);
    assert.doesNotMatch(helpFooter, /f forget|p send|w workflow|s skills|m mcp/);
  }

  const narrow = renderWorkflowDashboard({ snapshot, columns: 80, rows: 20, help: true });
  assert.match(narrow, /Resize wider/);
  assert.doesNotMatch(narrow, /WF DASHBOARD HELP/);

  const short = renderWorkflowDashboard({ snapshot, columns: 120, rows: 10, help: true });
  assert.match(short, /Resize taller/);
  assert.doesNotMatch(short, /WF DASHBOARD HELP/);
});

test("workflow dashboard render shows realistic fixture data without full-screen snapshots", () => {
  const snapshot = fullWorkflowSnapshot();
  const artifactsByTicketId: Record<string, TicketArtifactInventory> = {
    [fixtureTicketIds.activeSession]: {
      ticketId: fixtureTicketIds.activeSession,
      current: { kind: "active_plan", path: "agent-work/plans/agents-001.md", exists: true, source: "plan_file" },
      links: [
        { kind: "features", path: "agent-work/features.yaml", exists: true, source: "features" },
        { kind: "active_plan", path: "agent-work/plans/agents-001.md", exists: true, source: "plan_file" },
        { kind: "summary", path: "agent-work/tickets/agents-001/summary.md", exists: true, source: "ticket_scratch" },
      ],
      missing: [],
      unsupported: [],
    },
  };
  const sessionsByTicketId: Record<string, DashboardTicketSessionRow[]> = {
    [fixtureTicketIds.activeSession]: [
      {
        id: "fixture-agents-001",
        status: "waiting",
        tmuxSession: "wf-pi-ticket-fixture-agents-001",
        modelLabel: "opus",
        message: "waiting for review",
        restartToApplySkills: true,
        restartToApplyMcp: true,
      },
    ],
  };

  const lines = renderWorkflowDashboardLines({
    snapshot,
    columns: 150,
    rows: 45,
    sourcePath: "agent-work/features.yaml",
    projectName: "fixture-project",
    syncLabel: "synced 12s ago",
    liveSessionCount: 1,
    selectedEpicId: "agents",
    selectedTicketId: fixtureTicketIds.activeSession,
    modelByTicketId: { [fixtureTicketIds.activeSession]: "opus", [fixtureTicketIds.readyAction]: "sonnet" },
    artifactsByTicketId,
    outcomeByTicketId: {
      [fixtureTicketIds.activeSession]: {
        ticketId: fixtureTicketIds.activeSession,
        artifactPath: "agent-work/tickets/agents-001/summary.md",
        artifactKind: "summary",
        parsed: true,
        message: "summary parsed",
        sections: { outcome: ["Session data is visible"], completed: ["Rendered heartbeat rows"], deferred: [] },
      },
    },
    sessionsByTicketId,
    skillsByTicketId: { [fixtureTicketIds.activeSession]: { statePath: "/repo/.pi/skills.json", names: ["docs", "tests"], count: 2, loaded: true } },
    mcpByTicketId: { [fixtureTicketIds.activeSession]: { statePath: "/repo/.pi/mcp.json", names: ["filesystem", "github"], count: 2, loaded: true } },
  });

  assert.equal(lines.length, 45);
  assert.equal(lines.every((line) => visibleWidth(line) === 150), true);
  const rendered = lines.join("\n");
  assert.match(lines[0] ?? "", /project: fixture-project/);
  assert.doesNotMatch(lines[0] ?? "", /source: agent-work\/features\.yaml/);
  assert.match(lines[0] ?? "", /sync: ✓ synced 12s ago/);
  assert.match(lines[0] ?? "", /live: .*1/);
  assert.match(rendered, /agents-001/);
  assert.match(rendered, /telemetry/);
  assert.match(rendered, /planner/);
  assert.doesNotMatch(rendered, /CLI open-/);
  assert.doesNotMatch(rendered, /open plan|open archive/);
  assert.match(rendered, /main\s+wf-pi-ticket-fixture.*waiting\s+unknown/);
  assert.match(rendered, /SKILLS/);
  assert.match(rendered, /2 enabled .*docs, tests/);
  assert.match(rendered, /MCP/);
  assert.match(rendered, /2 enabled .*filesystem, github/);

  const telemetry = renderWorkflowDashboard({ snapshot, columns: 120, rows: 32, selectedEpicId: "telemetry", selectedTicketId: fixtureTicketIds.blockedTelemetry });
  assert.match(telemetry, /telemetry-001/);
  assert.match(telemetry, /BLOCKED/);

  const planner = renderWorkflowDashboard({ snapshot, columns: 120, rows: 32, selectedEpicId: "planner", selectedTicketId: fixtureTicketIds.readyAction });
  assert.match(planner, /planner-001/);
  assert.match(planner, /PENDING/);
});

test("workflow dashboard render applies semantic styles without changing dimensions or key hints", () => {
  const snapshot = fullWorkflowSnapshot();
  const lines = renderWorkflowDashboardLines({
    snapshot,
    columns: 150,
    rows: 45,
    selectedEpicId: "agents",
    selectedTicketId: fixtureTicketIds.activeSession,
    syncLabel: "stale 1s",
    liveSessionCount: 2,
    styles: semanticStyles,
  });

  assert.equal(lines.length, 45);
  assert.equal(lines.every((line) => visibleWidth(line) === 150), true);
  const output = lines.join("\n");
  assert.match(lines[0] ?? "", /\u001b\[40m/);
  assert.match(lines[0] ?? "", /sync: \u001b\[33mstale 1s\u001b\[0m/);
  assert.match(lines[0] ?? "", /live: .*\u001b\[31m2\u001b\[0m/);
  assert.match(output, /\u001b\[31mACTIVE\u001b\[0m/);
  assert.match(output, /\u001b\[37m│\u001b\[0m/);
  assertNoFalseDashboardKeyHints(output);

  const error = renderWorkflowDashboard({ snapshot, columns: 120, rows: 30, syncLabel: "error: invalid YAML", styles: semanticStyles });
  assert.match(error.split("\n")[0] ?? "", /sync: \u001b\[34merror: invalid YAML\u001b\[0m/);

  const prompt = renderWorkflowDashboard({
    snapshot,
    columns: 120,
    rows: 30,
    footer: { type: "send", target: "dash-002", value: "fix", error: "message is required" },
    styles: semanticStyles,
  });
  assert.match(prompt.split("\n").at(-1) ?? "", /\u001b\[34mmessage is required\u001b\[0m/);
});

test("workflow dashboard styled render paints dark body surface and selected cards", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });
  const lines = renderWorkflowDashboardLines({
    snapshot,
    columns: 150,
    rows: 45,
    selectedEpicId: "dash",
    selectedTicketId: "dash-002",
    styles: dashboardStyles(darkTheme),
  });

  assert.equal(lines.length, 45);
  assert.equal(lines.every((line) => visibleWidth(line) === 150), true);
  assert.match(lines[1] ?? "", /^\u001b\[48;2;7;11;16m/);
  assert.match(lines.join("\n"), /\u001b\[48;2;16;35;58m/);
  assert.match(lines.join("\n"), /\u001b\[38;2;59;130;246m/);

  const plain = stripAnsi(lines.join("\n"));
  assert.match(plain, /╭─+/);
  assert.doesNotMatch(plain, /SUMMARY/);
  assert.match(plain, /AGENT SESSIONS \(TMUX\)/);
  assertNoFalseDashboardKeyHints(plain);
});

test("workflow dashboard render uses configured workflow timeline labels", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });
  const workflowDefinition = {
    version: 1 as const,
    actions: [
      { id: "discover", label: "discover", skill: "discover", short: "DS", requiresConfirmation: false, defaultForStages: ["init" as const] },
      { id: "spec", label: "spec", skill: "spec", short: "SP", requiresConfirmation: false, defaultForStages: ["plan" as const] },
      { id: "ship", label: "ship", skill: "ship", short: "SH", requiresConfirmation: true, defaultForStages: ["commit" as const] },
    ],
  };

  const output = renderWorkflowDashboard({ snapshot, columns: 150, rows: 45, help: true, workflowDefinition });

  assert.match(output, /DS SP SH = discover · spec · ship/);
  assert.doesNotMatch(output, /PR PL EX RV RF CM/);
});

test("workflow dashboard render supports footer create form", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });
  const output = renderWorkflowDashboard({
    snapshot,
    columns: 150,
    rows: 20,
    footer: { type: "create", epic: "dash", description: "Add export button", priority: "3", field: "description" },
  });
  const footer = stripAnsi(output.split("\n").at(-1) ?? "");

  assert.match(footer, /new ticket/);
  assert.match(footer, /epic: dash/);
  assert.match(footer, /desc: Add export button█/);
  assert.match(footer, /priority: 3/);
  assert.match(footer, /tab field/);
  assert.match(footer, /enter create/);
  assert.match(footer, /esc cancel/);

  const error = renderWorkflowDashboard({
    snapshot,
    columns: 150,
    rows: 20,
    footer: { type: "create", epic: "dash", description: "", priority: "3", field: "description", error: "description is required" },
  });
  assert.match(stripAnsi(error.split("\n").at(-1) ?? ""), /description is required/);
});

test("workflow dashboard render supports footer forget confirmation", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });

  const output = renderWorkflowDashboard({
    snapshot,
    columns: 150,
    rows: 20,
    footer: { type: "forget", target: "dash-002" },
  });
  const footer = stripAnsi(output.split("\n").at(-1) ?? "");

  assert.match(footer, /forget dash-002 session\?/);
  assert.match(footer, /y confirm stop tmux \+ clear session state/);
  assert.match(footer, /artifacts preserved/);
  assert.match(footer, /n cancel/);
  assert.match(footer, /esc cancel/);
  assert.doesNotMatch(footer, /enter/);
});

test("workflow dashboard render supports footer bulk restart confirmation", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });

  const output = renderWorkflowDashboard({
    snapshot,
    columns: 150,
    rows: 20,
    footer: {
      type: "bulk-restart",
      plan: {
        targets: [
          { ticketId: "dash-002", mode: "resume", reasons: ["skills"] },
          { ticketId: "sess-009", mode: "new-conversation", reasons: ["mcp"] },
        ],
        skipped: [{ ticketId: "dash-003", reason: "busy", status: "running" }],
      },
    },
  });
  const footer = stripAnsi(output.split("\n").at(-1) ?? "");

  assert.match(footer, /bulk restart 2 tickets/);
  assert.match(footer, /resume dash-002/);
  assert.match(footer, /new sess-009/);
  assert.match(footer, /skip 1 busy/);
  assert.match(footer, /y confirm/);
  assert.match(footer, /n\/esc cancel/);
  assert.doesNotMatch(footer, /enter/);
});

test("workflow dashboard render supports footer workflow dispatch", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });

  const prompt = renderWorkflowDashboard({
    snapshot,
    columns: 120,
    rows: 20,
    footer: { type: "workflow", target: "dash-002", action: "review", value: "focus footer", requiresConfirmation: false },
  });
  const footer = stripAnsi(prompt.split("\n").at(-1) ?? "");
  assert.match(footer, /workflow dash-002: action review/);
  assert.match(footer, /msg: focus footer█/);
  assert.match(footer, /tab action/);
  assert.match(footer, /enter send/);
  assert.match(footer, /esc cancel/);

  const commit = renderWorkflowDashboard({
    snapshot,
    columns: 120,
    rows: 20,
    footer: { type: "workflow", target: "dash-002", action: "commit", value: "", requiresConfirmation: true, error: "confirmation required" },
  });
  const commitFooter = stripAnsi(commit.split("\n").at(-1) ?? "");
  assert.match(commitFooter, /action commit/);
  assert.match(commitFooter, /y confirm/);
  assert.match(commitFooter, /confirmation required/);
  assert.doesNotMatch(commitFooter, /enter send/);
});


test("workflow dashboard render supports compact filter footer", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });

  const output = renderWorkflowDashboard({
    snapshot,
    columns: 150,
    rows: 20,
    footer: { type: "filter", text: "api", statuses: "pending,blocked", model: "opus", field: "statuses" },
  });
  const footer = stripAnsi(output.split("\n").at(-1) ?? "");
  assert.match(footer, /filter/);
  assert.match(footer, /search: api/);
  assert.match(footer, /status: pending,blocked█/);
  assert.match(footer, /model: opus/);
  assert.match(footer, /tab field/);
  assert.match(footer, /enter apply/);
  assert.match(footer, /x clear/);
  assert.match(footer, /esc cancel/);

  const error = renderWorkflowDashboard({
    snapshot,
    columns: 120,
    rows: 20,
    footer: { type: "filter", text: "", statuses: "bogus", model: "", field: "statuses", error: "unknown filter: bogus" },
  });
  assert.match(stripAnsi(error.split("\n").at(-1) ?? ""), /unknown filter: bogus/);
});

test("workflow dashboard render supports footer send prompt and messages", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });

  const prompt = renderWorkflowDashboard({
    snapshot,
    columns: 80,
    rows: 20,
    footer: { type: "send", target: "dash-002", value: "fix it", error: "message is required" },
  });
  assert.match(prompt.split("\n").at(-1) ?? "", /send to dash-002: fix it█/);
  assert.match(prompt.split("\n").at(-1) ?? "", /message is required/);

  const cleanPrompt = renderWorkflowDashboard({
    snapshot,
    columns: 80,
    rows: 20,
    footer: { type: "send", target: "dash-002", value: "fix it" },
  });
  assert.match(cleanPrompt.split("\n").at(-1) ?? "", /esc cancel/);
  assert.match(cleanPrompt.split("\n").at(-1) ?? "", /enter send/);

  const longPrompt = renderWorkflowDashboard({
    snapshot,
    columns: 50,
    rows: 20,
    footer: { type: "send", target: "dash-002", value: "界".repeat(40) },
  });
  assert.equal(visibleWidth(longPrompt.split("\n").at(-1) ?? ""), 50);

  const message = renderWorkflowDashboard({
    snapshot,
    columns: 80,
    rows: 20,
    footer: { type: "message", message: "sent → dash-002" },
  });
  assert.match(message.split("\n").at(-1) ?? "", /sent → dash-002/);
});

test("workflow dashboard render creates xl and lg three-pane dashboard cards", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });

  const xl = renderWorkflowDashboard({
    snapshot,
    columns: 150,
    rows: 45,
    selectedEpicId: "dash",
    selectedTicketId: "dash-002",
    sourcePath: "agent-work/features.yaml",
    syncLabel: "synced 12s ago",
    liveSessionCount: 3,
  });

  assert.match(xl, /EPICS\s+│\s+EPIC: dash/);
  assert.match(xl, /TICKETS \(2\)/);
  assert.match(xl, /TICKET dash-002/);
  assert.doesNotMatch(xl, /SUMMARY/);
  assert.match(xl, /AGENT SESSIONS \(TMUX\)/);
  assert.match(xl, /No active session/);
  assert.match(xl, /METADATA/);
  assert.match(xl, /2 tickets\s+•\s+1 blocked\s+•\s+0 committed/);
  assert.match(xl, /▎dash\s+2/);
  assert.match(xl, /╭─+/);
  assert.match(xl, /dash-003[\s\S]*○────○────○────○────○────○\s+! BLOCKED/);
  assert.doesNotMatch(xl, /BLOCKED\s+BLOCKED/);
  assert.match(xl, /BLOCKED/);
  assert.doesNotMatch(xl, /\u001B\[/);

  const lg = renderWorkflowDashboard({ snapshot, columns: 100, rows: 30, selectedEpicId: "dash", selectedTicketId: "dash-002" });
  assert.match(lg, /EPICS\s+│\s+EPIC: dash/);
  assert.match(lg, /TICKET dash-002/);
  assert.match(lg, /╭─+/);
  assert.match(lg, /AGENT SESSIONS/);
});


test("workflow dashboard render keeps selected overflowing ticket visible with a scroll affordance", () => {
  const snapshot = buildWorkflowSnapshot(overflowingTickets());

  const firstLines = renderWorkflowDashboardLines({
    snapshot,
    columns: 120,
    rows: 18,
    selectedEpicId: "overflow",
    selectedTicketId: "overflow-001",
  });
  const first = stripAnsi(firstLines.join("\n"));
  assert.equal(firstLines.length, 18);
  assert.equal(firstLines.every((line) => visibleWidth(line) === 120), true);
  assert.match(first, /1\s+overflow-001/);
  assert.match(first, /showing \d+-\d+\/12/);
  assert.match(first, /↓\d+/);
  assert.doesNotMatch(first, /12\s+overflow-012/);

  const lowerLines = renderWorkflowDashboardLines({
    snapshot,
    columns: 120,
    rows: 18,
    selectedEpicId: "overflow",
    selectedTicketId: "overflow-010",
  });
  const lower = stripAnsi(lowerLines.join("\n"));
  assert.equal(lowerLines.length, 18);
  assert.equal(lowerLines.every((line) => visibleWidth(line) === 120), true);
  assert.match(lower, /10\s+overflow-010/);
  assert.match(lower, /showing \d+-\d+\/12/);
  assert.match(lower, /↑\d+/);
  assert.doesNotMatch(lower, /1\s+overflow-001/);
});

test("workflow dashboard render derives the overflowing ticket viewport from current rows", () => {
  const snapshot = buildWorkflowSnapshot(overflowingTickets());

  const short = stripAnsi(renderWorkflowDashboard({
    snapshot,
    columns: 120,
    rows: 18,
    selectedEpicId: "overflow",
    selectedTicketId: "overflow-010",
  }));
  const tall = stripAnsi(renderWorkflowDashboard({
    snapshot,
    columns: 120,
    rows: 34,
    selectedEpicId: "overflow",
    selectedTicketId: "overflow-010",
  }));

  assert.match(short, /10\s+overflow-010/);
  assert.match(tall, /10\s+overflow-010/);
  assert.match(short, /showing \d+-\d+\/12/);
  assert.match(tall, /showing \d+-\d+\/12/);
});

test("workflow dashboard render marks clipped ticket description previews", () => {
  const snapshot = buildWorkflowSnapshot([
    {
      id: "clip-001",
      status: "pending",
      description: "This very long ticket description should visibly indicate when the preview is clipped in the middle ticket column instead of pretending the sentence is complete",
      priority: 1,
      depends_on: [],
      epic: "clip",
    },
  ]);

  const output = renderWorkflowDashboard({ snapshot, columns: 150, rows: 24, selectedEpicId: "clip", selectedTicketId: "clip-001" });

  assert.match(output, /visibly indicate when the preview is clippe…/);
});

test("workflow dashboard render shows injected selected-ticket detail boxes", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });

  const output = renderWorkflowDashboard({
    snapshot,
    columns: 220,
    rows: 45,
    selectedEpicId: "dash",
    selectedTicketId: "dash-002",
    modelByTicketId: { "dash-002": "sonnet" },
    artifactsByTicketId: detailArtifactsByTicketId,
    previewLinesByTicketId: detailPreviewLinesByTicketId,
    sessionsByTicketId: {
      "dash-002": detailSessionsByTicketId["dash-002"].map((session) => ({ ...session, restartToApplyMcp: true })),
    },
    skillsByTicketId: { "dash-002": { statePath: "/repo/.pi/sessions/skills.json", names: ["docs", "repo-rules", "tests", "ux"], count: 4, loaded: true } },
    mcpByTicketId: { "dash-002": { statePath: "/repo/.pi/sessions/mcp.json", names: ["fs"], count: 1, loaded: true } },
  });

  assert.match(output, /TICKET dash-002/);
  assert.match(output, /sonnet/);
  assert.doesNotMatch(output, /SUMMARY/);
  assert.match(output, /agent-work\/plans\/dash-002\.md/);
  assert.doesNotMatch(output, /Outcome/);
  assert.doesNotMatch(output, /active plan file exists/);
  assert.doesNotMatch(output, /PREVIEW/);
  assert.doesNotMatch(output, /\*\*Feature:\*\* dash-002/);
  assert.doesNotMatch(output, /This fourth line should be clipped/);
  assert.doesNotMatch(output, /CLI open-/);
  assert.doesNotMatch(output, /open plan|open archive/);
  assert.match(output, /ARTIFACTS/);
  assert.match(output, /active_plan agent-work\/plans\/dash-002\.md/);
  assert.match(output, /summary agent-work\/tickets\/dash-002\/summary\.md/);
  assert.match(output, /missing agent-work\/plans\/missing-dash-002\.md/);
  assert.match(output, /AGENT SESSIONS \(TMUX\)/);
  assert.match(output, /main\s+wf-pi-ticket-running.*running\s+unknown/);
  assert.match(output, /main\s+wf-pi-ticket-stopped.*stopped\s+unknown/);
  assert.match(output, /SKILLS/);
  assert.match(output, /SKILLS/);
  assert.match(output, /4 enabled \(project\): docs/);
  assert.doesNotMatch(output, /s edit/);
  assert.match(output, /MCP/);
  assert.match(output, /1 enabled \(project\): fs\s+restart to apply/);
  assert.doesNotMatch(output, /m edit/);
  assert.doesNotMatch(output, /mcp-filesystem|Authorization|TOKEN|https:\/\//);
  assert.match(output, /METADATA/);
  assert.match(output, /Priority P2/);
  assert.match(output, /Created 2026-05-30/);
  assert.match(output, /Completed —/);
  assert.match(output, /Dependencies dash-001/);
  assert.doesNotMatch(output, /Plan file/);
  assert.match(output, /References 2/);
  assert.doesNotMatch(output, /codex|claude/);

  const lines = renderWorkflowDashboardLines({
    snapshot,
    columns: 100,
    rows: 30,
    selectedEpicId: "dash",
    selectedTicketId: "dash-002",
    modelByTicketId: { "dash-002": "sonnet" },
    artifactsByTicketId: detailArtifactsByTicketId,
    previewLinesByTicketId: detailPreviewLinesByTicketId,
    sessionsByTicketId: detailSessionsByTicketId,
  });
  assert.equal(lines.every((line) => visibleWidth(line) === 100), true);
  const compact = lines.join("\n");
  assert.doesNotMatch(compact, /PREVIEW/);
  assert.match(compact, /ARTIFACTS/);
  assert.match(compact, /active_plan/);
});

test("workflow dashboard render shows new-conversation restart choice for errored sessions without saved Pi history", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });
  const output = renderWorkflowDashboard({
    snapshot,
    columns: 150,
    rows: 45,
    selectedEpicId: "dash",
    selectedTicketId: "dash-002",
    modelByTicketId: { "dash-002": "sonnet" },
    sessionsByTicketId: {
      "dash-002": [
        {
          id: "session-error",
          status: "error",
          tmuxSession: "wf-pi-ticket-error-session",
          message: "tmux create failed",
        },
      ],
    },
  });

  assert.match(output, /main\s+wf-pi-ticket-error.*error\s+unknown/);
  assert.doesNotMatch(output, /restart: resume\/new/);
});

test("workflow dashboard render shows parsed archive outcomes and compact archive actions", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });

  const output = renderWorkflowDashboard({
    snapshot,
    columns: 150,
    rows: 45,
    state: { ...defaultDashboardState, showCompleted: true, selectedEpicId: "dash", selectedTicketId: "dash-001" },
    artifactsByTicketId: detailArtifactsByTicketId,
    outcomeByTicketId: detailOutcomeByTicketId,
  });

  assert.match(output, /TICKET dash-001/);
  assert.doesNotMatch(output, /archived history parsed/);
  assert.doesNotMatch(output, /Outcome/);
  assert.doesNotMatch(output, /Designed dashboard information architecture/);
  assert.match(output, /SUMMARY[\s\S]*Completed[\s\S]*✓ Documented terminal layout/);
  assert.match(output, /Deferred[\s\S]*• Keyboard loop remains future work/);
  assert.doesNotMatch(output, /This second outcome line should be capped out/);
  assert.doesNotMatch(output, /CLI open-/);
  assert.doesNotMatch(output, /open plan|open archive/);

  const compact = renderWorkflowDashboardLines({
    snapshot,
    columns: 100,
    rows: 30,
    state: { ...defaultDashboardState, showCompleted: true, selectedEpicId: "dash", selectedTicketId: "dash-001" },
    artifactsByTicketId: detailArtifactsByTicketId,
    outcomeByTicketId: detailOutcomeByTicketId,
  });
  assert.equal(compact.every((line) => visibleWidth(line) === 100), true);
  assert.match(compact.join("\n"), /SUMMARY/);
  assert.match(compact.join("\n"), /ARTIFACTS/);
});

test("workflow dashboard render hides empty and diagnostic outcome messages", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });
  const output = renderWorkflowDashboard({
    snapshot,
    columns: 150,
    rows: 45,
    state: { ...defaultDashboardState, showCompleted: true, selectedEpicId: "dash", selectedTicketId: "dash-001" },
    artifactsByTicketId: detailArtifactsByTicketId,
    outcomeByTicketId: missingOutcomeByTicketId,
  });

  assert.doesNotMatch(output, /Outcome/);
  assert.doesNotMatch(output, /history file is missing/);
});

test("workflow dashboard render shows distinct empty detail states", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });
  const output = renderWorkflowDashboard({
    snapshot,
    columns: 150,
    rows: 45,
    selectedEpicId: "dash",
    selectedTicketId: "dash-003",
  });

  assert.match(output, /TICKET dash-003/);
  assert.doesNotMatch(output, /PREVIEW/);
  assert.doesNotMatch(output, /No preview available/);
  assert.match(output, /ARTIFACTS/);
  assert.match(output, /No workflow artifacts linked/);
  assert.match(output, /AGENT SESSIONS \(TMUX\)/);
  assert.match(output, /No active session/);
});

test("workflow dashboard render compacts empty ticket integrations", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });
  const output = renderWorkflowDashboard({
    snapshot,
    columns: 150,
    rows: 45,
    selectedEpicId: "dash",
    selectedTicketId: "dash-002",
    skillsByTicketId: { "dash-002": { statePath: "/repo/.pi/skills.json", names: [], count: 0, loaded: true } },
    mcpByTicketId: { "dash-002": { statePath: "/repo/.pi/mcp.json", names: [], count: 0, loaded: true } },
  });

  assert.match(output, /INTEGRATIONS/);
  assert.match(output, /skills 0 project/);
  assert.match(output, /mcp 0 project/);
  assert.doesNotMatch(output, /s edit|m edit/);
  assert.doesNotMatch(output, /SKILLS[\s\S]*MCP/);
});

test("workflow dashboard render shows workflow timeline and status grammar", () => {
  const tickets: FeatureTicket[] = [
    {
      id: "grammar-blocker",
      status: "pending",
      description: "Dependency not done",
      priority: 9,
      depends_on: [],
      epic: "grammar",
    },
    {
      id: "grammar-pending",
      status: "pending",
      description: "Ready for planning",
      priority: 1,
      depends_on: [],
      epic: "grammar",
    },
    {
      id: "grammar-active",
      status: "in_progress",
      description: "Executing workflow grammar",
      priority: 1,
      depends_on: [],
      epic: "grammar",
      plan_file: "agent-work/plans/grammar-active.md",
    },
    {
      id: "grammar-blocked",
      status: "pending",
      description: "Blocked by dependency",
      priority: 1,
      depends_on: ["grammar-blocker"],
      epic: "grammar",
    },
    {
      id: "grammar-done",
      status: "done",
      description: "Committed grammar",
      priority: 1,
      depends_on: [],
      epic: "grammar",
      plan_file: "agent-work/history/grammar-done.md",
    },
    {
      id: "grammar-abandoned",
      status: "abandoned",
      description: "Dropped grammar path",
      priority: 1,
      depends_on: [],
      epic: "grammar",
    },
  ];
  const snapshot = buildWorkflowSnapshot(tickets, {
    showCompleted: true,
    stageArtifactsByTicketId: {
      "grammar-active": { planFile: { path: "agent-work/plans/grammar-active.md", exists: true, kind: "plan" } },
    },
  });

  const output = renderWorkflowDashboard({
    snapshot,
    columns: 150,
    rows: 45,
    state: { ...defaultDashboardState, showCompleted: true, selectedEpicId: "grammar", selectedTicketId: "grammar-active" },
  });

  assert.match(output, /grammar-pending[\s\S]*●────○────○────○────○────○\s+PENDING/);
  assert.match(output, /╭─+/);
  assert.match(output, /grammar-done[\s\S]*●────●────●────●────●────●\s+✓ COMMITTED/);
  assert.match(output, /grammar-blocked[\s\S]*○────○────○────○────○────○\s+! BLOCKED/);
  assert.match(output, /grammar-abandoned[\s\S]*○────○────○────○────○────○\s+× ABANDONED/);
  assert.doesNotMatch(output, /SUMMARY/);
  assert.match(output, /●────●────●────○────○────○/);
  assert.match(output, /ACTIVE/);
  assert.doesNotMatch(output, /active plan file exists/);
  assert.doesNotMatch(output, /in_progress/);
  assert.doesNotMatch(output, /\u001B\[/);

  const statusFiltered = renderWorkflowDashboard({
    snapshot,
    columns: 150,
    rows: 45,
    state: { ...defaultDashboardState, showCompleted: true, filter: { text: "", statuses: ["in_progress"], model: "" } },
  });
  assert.match(statusFiltered, /filter: status:ACTIVE/);
  assert.doesNotMatch(statusFiltered, /in_progress/);

  const blocked = renderWorkflowDashboard({
    snapshot,
    columns: 150,
    rows: 45,
    state: { ...defaultDashboardState, showCompleted: true, selectedEpicId: "grammar", selectedTicketId: "grammar-blocked" },
  });
  assert.match(blocked, /○────○────○────○────○────○\s+!/);
  assert.match(blocked, /BLOCKED/);
  assert.match(blocked, /Dependencies grammar-blocker/);
  assert.match(blocked, /BLOCKED/);

  const lines = renderWorkflowDashboardLines({ snapshot, columns: 100, rows: 30, selectedEpicId: "grammar", selectedTicketId: "grammar-active", state: { ...defaultDashboardState, showCompleted: true } });
  assert.equal(lines.every((line) => visibleWidth(line) === 100), true);
  const arrowLine = lines.find((line) => line.includes("●────●────●"));
  assert.ok(arrowLine);
  assert.equal(visibleWidth(arrowLine), 100);
  assert.match(lines.join("\n"), /╭─+/);
});

test("workflow dashboard render shows completed, filter, model, and no-match affordances", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });

  const completed = renderWorkflowDashboard({
    snapshot,
    columns: 150,
    rows: 45,
    state: { ...defaultDashboardState, showCompleted: true, selectedEpicId: "dash", selectedTicketId: "dash-001" },
    modelByTicketId: { "dash-002": "sonnet" },
  });
  assert.match(completed, /completed: shown/);
  assert.match(completed, /▎dash\s+3/);
  assert.match(completed, /╭─+/);

  const filtered = renderWorkflowDashboard({
    snapshot,
    columns: 150,
    rows: 45,
    state: { ...defaultDashboardState, filter: { text: "sonnet", statuses: [], model: "" } },
    modelByTicketId: { "dash-002": "sonnet" },
  });
  assert.match(filtered, /filter: sonnet/);
  assert.match(filtered, /FILTER \/ sonnet/);
  assert.match(filtered, /sonnet/);

  const noMatch = renderWorkflowDashboard({
    snapshot,
    columns: 150,
    rows: 45,
    state: { ...defaultDashboardState, filter: { text: "missing", statuses: [], model: "" } },
  });
  assert.match(noMatch, /filter: missing/);
  assert.match(noMatch, /No epics match filter/);

  const completedOnly = renderWorkflowDashboard({
    snapshot: buildWorkflowSnapshot([fixtureTickets[0]], { showCompleted: true }),
    columns: 120,
    rows: 20,
  });
  assert.match(completedOnly, /All work is[\s\S]*completed tickets[\s\S]*are/);
  assert.doesNotMatch(completedOnly, /press c/);
});

test("workflow dashboard render handles empty and CJK snapshots safely", () => {
  const empty = renderWorkflowDashboard({ snapshot: buildWorkflowSnapshot([]), columns: 120, rows: 20 });
  assert.match(empty, /No epics in features\.yaml/);
  assert.match(empty, /No visible tickets/);
  assert.doesNotMatch(empty, /No artifact selected/);
  assert.doesNotMatch(empty, /No preview available/);
  assert.match(empty, /No workflow artifacts linked/);
  assert.match(empty, /No active session/);
  assert.match(empty, /METADATA/);
  assert.match(empty, /—/);

  const cjkSnapshot = buildWorkflowSnapshot([
    {
      id: "dash-cjk",
      status: "pending",
      description: "界面仪表盘 needs a very long placeholder description that should never cross pane separators",
      priority: 1,
      depends_on: [],
      epic: "界面",
    },
  ]);
  const lines = renderWorkflowDashboardLines({ snapshot: cjkSnapshot, columns: 100, rows: 30, selectedEpicId: "界面", selectedTicketId: "dash-cjk" });
  assert.equal(lines.every((line) => visibleWidth(line) === 100), true);
  assert.match(lines.join("\n"), /dash-cjk/);

  const styled = renderWorkflowDashboardLines({ snapshot: cjkSnapshot, columns: 100, rows: 30, selectedEpicId: "界面", selectedTicketId: "dash-cjk", styles: semanticStyles });
  assert.equal(styled.every((line) => visibleWidth(line) === 100), true);
  assert.match(styled.join("\n"), /dash-cjk/);
});

test("workflow dashboard render shows compact nested subagent rows with honest freshness and overflow", () => {
  const snapshot = buildWorkflowSnapshot(fixtureTickets, { showCompleted: true });
  const output = renderWorkflowDashboard({
    snapshot,
    columns: 220,
    rows: 45,
    selectedEpicId: "dash",
    selectedTicketId: "dash-002",
    sessionsByTicketId: {
      "dash-002": [
        { id: "main", kind: "main", depth: 0, status: "waiting", tmuxSession: "wf-pi-ticket-main", modelLabel: "opus", freshness: "fresh", statusNote: "fresh", message: "waiting for review" },
        { id: "designer", kind: "subagent", parentId: "main", depth: 1, agentName: "frontend-designer", taskPreview: "compact row plan with extra words that should be width fitted", status: "running", tmuxSession: "tmux-designer", modelLabel: "opus", freshness: "fresh", statusNote: "fresh" },
        { id: "critic", kind: "subagent", parentId: "designer", depth: 2, agentName: "critic", taskPreview: "https://example.test/secret?token=123 raw result should not appear", status: "running", tmuxSession: "tmux-critic", freshness: "stale", statusNote: "stale 3m" },
        { id: "smoke", kind: "subagent", parentId: "main", depth: 1, agentName: "smoke", status: "stopped", tmuxSession: "tmux-smoke", freshness: "done", statusNote: "done" },
        { id: "extra", kind: "subagent", parentId: "main", depth: 1, agentName: "extra", status: "stopped", tmuxSession: "tmux-extra", freshness: "missing", statusNote: "unknown heartbeat", taskPreview: "https://example.test/secret?token=123 raw result should not appear" },
      ],
    },
  });

  assert.match(output, /main\s+wf-pi-ticket-main\s+waiting\s+fresh/);
  assert.match(output, /↳ fro.*tmux-designer\s+running\s+fresh/);
  assert.match(output, /↳ c.*tmux-critic\s+running\s+stale 3m/);
  assert.match(output, /↳ smo.*tmux-smoke\s+stopped\s+done/);
  assert.match(output, /\+1 more agent rows/);
  assert.doesNotMatch(output, /https:\/\/example\.test|token=123|raw result should not appear/);
});
