import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { box, bullets, checklist, columns, keyValue, padInner, PaneBuilder, sessionTableWidths, splitRow, table, timelineBadge, timelineLabels, timelineNodes, wrapInner } from "../src/tui/compose.js";
import { plainStyles, SPACING, stripAnsi } from "../src/tui/theme.js";

test("composition primitives keep visible widths exact", () => {
  const styles = plainStyles();
  assert.deepEqual(wrapInner("alpha beta gamma", 8), ["alpha", "beta", "gamma"]);
  assert.equal(visibleWidth(padInner("界面", 6)), 6);
  assert.equal(padInner("abcdef", 4), "abc…");
  assert.equal(visibleWidth(splitRow("left side too long", "RIGHT", 12)), 12);
  assert.equal(stripAnsi(splitRow("left side too long", "RIGHT", 12)).endsWith("RIGHT"), true);
  assert.equal(visibleWidth(splitRow("left", "right side too long", 8)), 8);
  assert.equal(visibleWidth(columns([{ text: "a", width: 3 }, { text: "b", width: 3, align: "right" }], 2)), 8);
  assert.equal(visibleWidth(table(["agent", "status"], [["codex", "running"]], [6, 8], styles)[0] ?? ""), 15);
});

test("timeline nodes are fixed width and preserve stage order", () => {
  const styles = plainStyles();
  for (const spec of [
    { stage: "init", status: "pending", blocked: false },
    { stage: "execute", status: "in_progress", blocked: false },
    { stage: "commit", status: "done", blocked: false },
    { stage: "init", status: "pending", blocked: true },
    { stage: "commit", status: "abandoned", blocked: false },
  ] as const) {
    const line = timelineNodes(spec, styles);
    assert.equal(visibleWidth(line), 26);
    assert.match(stripAnsi(line), /[●○].*[●○].*[●○].*[●○].*[●○].*[●○]/);
  }
  assert.equal(stripAnsi(timelineLabels(styles)), "PR  PL  EX  RV  RF  CM    ");
  assert.equal(stripAnsi(timelineLabels(styles, { version: 1, actions: [
    { id: "discover", label: "discover", skill: "discover", short: "DS", requiresConfirmation: false, defaultForStages: ["init"] },
    { id: "ship", label: "ship", skill: "ship", short: "SH", requiresConfirmation: true, defaultForStages: ["commit"] },
  ] })), "DS  SH                    ");
  assert.match(stripAnsi(timelineBadge({ stage: "commit", status: "done", blocked: false }, styles)), /✓/);
  assert.match(stripAnsi(timelineBadge({ stage: "init", status: "pending", blocked: true }, styles)), /!/);
});

test("detail helpers wrap with hanging indents and exact widths", () => {
  const styles = plainStyles();
  for (const line of checklist(["completed a very long thing that wraps"], 16, styles)) assert.equal(visibleWidth(line), 16);
  for (const line of bullets(["deferred a very long thing that wraps"], 16, styles)) assert.equal(visibleWidth(line), 16);
  const kv = keyValue("Plan file", "agent-work/history/20260531_dash-011_total_dashboard_refactor.md", 24, styles);
  assert.ok(kv.length > 1);
  assert.equal(kv.every((line) => visibleWidth(line) === 24), true);
});

test("box and pane builder finalize to requested dimensions", () => {
  const styles = plainStyles();
  const boxed = box("dash-011", ["hello", "world"], 20, styles.border);
  assert.equal(boxed.length, 4);
  assert.equal(boxed.every((line) => visibleWidth(line) === 20), true);
  assert.match(boxed[0] ?? "", /^╭ dash-011 /);

  const pane = new PaneBuilder({ width: 24, rows: 5, styles })
    .heading("section")
    .text("hello world")
    .finalize((text) => text);
  assert.equal(pane.length, 5);
  assert.equal(pane.every((line) => visibleWidth(line) === 24), true);
  assert.equal(SPACING.gutter, 2);
});

test("session table widths fit compact and xl detail panes", () => {
  for (const innerWidth of [30, 40, 50]) {
    const widths = sessionTableWidths(innerWidth);
    assert.equal(widths.reduce((total, width) => total + width, 0) + 3, innerWidth);
    assert.equal(widths.length, 4);
  }
});
