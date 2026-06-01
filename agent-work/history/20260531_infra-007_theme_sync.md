# infra-007 — Inherit automatic Pi theme sync

## Outcome

Dashboard rendering and tmux chrome now share a centralized effective theme source order:

1. selected live ticket heartbeat `activeTheme` when it matches the active registry session and is not shutdown;
2. project Pi settings/theme files;
3. global Pi settings/theme files;
4. built-in light/dark tokens, then the dark token fallback.

## Implemented

- Added `DASHBOARD_THEME_TOKENS`, `loadEffectiveDashboardTheme()`, and `dashboardThemeKey()` in `src/tui/theme.ts`.
- Exported `readSelectedDashboardActiveTheme()` from `src/app/dashboard-refresh.ts` so the live TUI can refresh theme state without a full dashboard data reload.
- Added a serialized dashboard theme refresh loop in `src/app/dashboard-tui.ts`:
  - skips until initial dashboard data exists;
  - avoids overlapping theme loads;
  - compares stable token keys;
  - rerenders only when effective tokens change;
  - keeps the last good theme on transient settings/theme read errors;
  - ignores late in-flight updates after stop.
- Synced dashboard and selected ticket tmux status chrome from the same effective theme on initial load and token changes while the dashboard TUI is alive.
- Refactored ticket-session theme selection to use the centralized effective theme helper.
- Documented the durable theme-sync behavior in `docs/STRUCTURE.md`.

## Validation

- `npm run build` passed during execution.
- Targeted tests passed during execution:
  - `node --test dist/test/theme.test.js dist/test/ticket-session.test.js dist/test/dashboard-tui.test.js dist/test/dashboard-refresh.test.js dist/test/tmux.test.js`
- Full `npm test` passed during execution before unrelated concurrent dash-012 edits appeared.
- Review fix was covered by `npm run build && node --test dist/test/dashboard-tui.test.js` before concurrent work made the shared worktree build fail.

## Follow-up Notes

- Automatic ticket chrome refresh depends on the dashboard TUI process being alive; no background daemon was added.
- Heartbeat-backed active theme freshness is limited by the ticket session heartbeat cadence.
- Future package-theme discovery parity with Agent Hub can be tracked separately if users rely on package manifest theme entries not represented by heartbeat source paths or tokens.
