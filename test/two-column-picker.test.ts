import assert from "node:assert/strict";
import test from "node:test";
import { movePickerSelection, renderTwoColumnPicker, switchPickerColumn, togglePickerItem, updatePickerFilter } from "../src/tui/two-column-picker.js";

const item = (name: string, enabled = false) => ({ name, enabled, sourcePath: `/skills/${name}` });

test("picker toggles selected item", () => {
  const state = { title: "Skills", selected: 0, filter: "", items: [item("a")] };
  assert.equal(togglePickerItem(state).items[0]?.enabled, true);
});

test("picker moves selection with wraparound", () => {
  const state = { title: "Skills", selected: 0, filter: "", items: [item("a"), item("b")] };
  assert.equal(movePickerSelection(state, -1).selected, 1);
});

test("picker switches between enabled and available columns", () => {
  let state = {
    title: "Skills",
    selected: 0,
    filter: "",
    items: [item("available-a"), item("enabled-a", true), item("enabled-b", true), item("available-b")],
  };

  state = switchPickerColumn(state);
  assert.equal(state.selected, 1);
  state = movePickerSelection(state, 1);
  assert.equal(state.selected, 2);
  state = switchPickerColumn(state);
  assert.equal(state.selected, 3);
});

test("picker filters items and repairs selection", () => {
  const state = updatePickerFilter({ title: "Skills", selected: 0, filter: "", items: [item("docs"), item("tests", true)] }, "test");

  assert.equal(state.selected, 1);
  assert.match(renderTwoColumnPicker(state, 80).join("\n"), /tests/);
  assert.doesNotMatch(renderTwoColumnPicker(state, 80).join("\n"), /docs/);
});

test("picker filters realistic skills and MCP-style names without global state", () => {
  const state = updatePickerFilter(
    {
      title: "Project tools",
      selected: 0,
      filter: "git",
      items: [item("docs", true), item("tests"), item("filesystem", true), item("github"), item("planner")],
    },
    "git",
  );

  assert.equal(state.selected, 3);
  const rendered = renderTwoColumnPicker(state, 80).join("\n");
  assert.match(rendered, /github/);
  assert.doesNotMatch(rendered, /filesystem/);
  assert.doesNotMatch(rendered, /planner/);
});

test("picker renders enabled and available columns", () => {
  const lines = renderTwoColumnPicker({ title: "Skills", selected: 0, filter: "", items: [item("a", true), item("b")] }, 80);
  assert.match(lines.join("\n"), /Enabled\s+Available/);
  assert.match(lines.join("\n"), /> ✓ a/);
  assert.match(lines.join("\n"), /b/);
});

test("picker renders no-match state and keeps width", () => {
  const lines = renderTwoColumnPicker({ title: "Skills", selected: 0, filter: "zzz", items: [item("long-name".repeat(4), true)] }, 50);
  assert.match(lines.join("\n"), /No items match/);
  for (const line of lines) assert.ok(line.length <= 50, line);
});
