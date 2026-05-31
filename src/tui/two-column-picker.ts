import { fit } from "./layout.js";
import { plainStyles, type DashboardStyles } from "./theme.js";

export interface PickerItem {
  name: string;
  enabled: boolean;
  sourcePath: string;
}

export interface PickerState {
  title: string;
  items: PickerItem[];
  selected: number;
  filter: string;
}

export function togglePickerItem(state: PickerState): PickerState {
  const selected = selectedIndex(state);
  if (selected === undefined) return state;
  const items = state.items.slice();
  const item = items[selected];
  if (item) items[selected] = { ...item, enabled: !item.enabled };
  return { ...state, selected, items };
}

export function movePickerSelection(state: PickerState, delta: number): PickerState {
  const selected = selectedIndex(state);
  const selectedItem = selected === undefined ? undefined : state.items[selected];
  const indexes = selectedItem ? visibleColumnIndexes(state, selectedItem.enabled) : visibleIndexes(state);
  if (!indexes.length) return state;
  const current = selected !== undefined && indexes.includes(selected) ? selected : indexes[0] ?? 0;
  const position = Math.max(0, indexes.indexOf(current));
  return { ...state, selected: indexes[(position + delta + indexes.length) % indexes.length] ?? current };
}

export function switchPickerColumn(state: PickerState): PickerState {
  const selected = selectedIndex(state);
  if (selected === undefined) return state;
  const selectedItem = state.items[selected];
  if (!selectedItem) return state;
  const source = visibleColumnIndexes(state, selectedItem.enabled);
  const target = visibleColumnIndexes(state, !selectedItem.enabled);
  if (!target.length) return state;
  const row = Math.max(0, source.indexOf(selected));
  return { ...state, selected: target[Math.min(row, target.length - 1)] ?? selected };
}

export function updatePickerFilter(state: PickerState, filter: string): PickerState {
  const next = { ...state, filter };
  const selected = selectedIndex(next);
  return { ...next, selected: selected ?? 0 };
}

export function renderTwoColumnPicker(state: PickerState, width: number, styles: DashboardStyles = plainStyles()): string[] {
  const inner = Math.max(20, width - 2);
  const visible = visibleItems(state);
  const enabled = visible.filter((item) => item.enabled);
  const available = visible.filter((item) => !item.enabled);
  const rows = Math.max(enabled.length, available.length, 1);
  const col = Math.max(8, Math.floor((inner - 3) / 2));
  const lines = [styles.accent(state.title), `search: ${state.filter}█`, "", `${pad("Enabled", col)}   Available`];

  if (!visible.length) lines.push(styles.muted("No items match the current search."));
  else {
    for (let index = 0; index < rows; index += 1) {
      lines.push(`${pad(formatItem(state, enabled[index]), col)}   ${formatItem(state, available[index])}`);
    }
  }

  lines.push("", styles.muted("type search · ↑↓/j/k move · ←→/tab column · space toggle · enter apply · esc cancel"));

  return [
    `${styles.border("┌")}${styles.border("─".repeat(inner))}${styles.border("┐")}`,
    ...lines.map((line) => `${styles.border("│")}${pad(line, inner)}${styles.border("│")}`),
    `${styles.border("└")}${styles.border("─".repeat(inner))}${styles.border("┘")}`,
  ].map((line) => fit(line, width));
}

function formatItem(state: PickerState, item: PickerItem | undefined): string {
  if (!item) return "";
  const selected = state.items[selectedIndex(state) ?? -1]?.name === item.name;
  return `${selected ? ">" : " "} ${item.enabled ? "✓" : " "} ${item.name}`;
}

function visibleItems(state: PickerState): PickerItem[] {
  const filter = state.filter.trim().toLowerCase();
  return filter ? state.items.filter((item) => item.name.toLowerCase().includes(filter)) : state.items;
}

function visibleIndexes(state: PickerState): number[] {
  return [...visibleColumnIndexes(state, true), ...visibleColumnIndexes(state, false)];
}

function visibleColumnIndexes(state: PickerState, enabled: boolean): number[] {
  const filter = state.filter.trim().toLowerCase();
  return state.items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.enabled === enabled && (!filter || item.name.toLowerCase().includes(filter)))
    .map(({ index }) => index);
}

function selectedIndex(state: PickerState): number | undefined {
  const indexes = visibleIndexes(state);
  if (!indexes.length) return undefined;
  return indexes.includes(state.selected) ? state.selected : indexes[0];
}

function pad(value: string, width: number): string {
  const text = fit(value, width);
  return `${text}${" ".repeat(Math.max(0, width - stripAnsi(text).length))}`;
}

function stripAnsi(value: string): string {
  return value.replace(/\u001B\[[0-9;]*m/g, "");
}
