# sess-006 — MCP Picker and Project MCP State

## Summary

Implemented project-scoped MCP server enablement for wf-pi, parallel to the existing project Skills flow. The dashboard can show and edit enabled MCP server IDs for the current checkout with the `m` picker, ticket-session launches/restarts snapshot MCP state into registry/env, and the workflow extension registers direct MCP tools from that launch snapshot.

## Implemented

- Added workflow MCP config support in `$PI_CODING_AGENT_DIR/wf-pi/config.json` or `~/.pi/agent/wf-pi/config.json` via `mcp.catalogPath`.
- Added default MCP catalog path resolution at `$PI_CODING_AGENT_DIR/wf-pi/mcp.json` or `~/.pi/agent/wf-pi/mcp.json`.
- Added project MCP state at `<project>/.pi/sessions/mcp.json` with sorted enabled server IDs.
- Added strict MCP server ID validation using safe flat labels: `[A-Za-z0-9][A-Za-z0-9._-]*`.
- Added direct stdio/HTTP MCP registration through `@modelcontextprotocol/sdk`.
- Kept pooled MCP out of scope; `pool: true` is rejected/unsupported rather than starting a daemon.
- Added ticket-session `mcp` launch snapshots in `agent-work/tickets/<ticket-id>/session.json`.
- Added predictable launch env:
  - `WF_PI_MCP_STATE_PATH`
  - `WF_PI_MCP_COUNT`
  - `WF_PI_MCP`
- Made `WF_PI_MCP` launch env authoritative for extension tool registration, so running sessions do not hot-reload after project MCP state changes.
- Added extension MCP cleanup on shutdown and cleanup-on-partial-failure behavior; shutdown heartbeats are still attempted if MCP cleanup fails.
- Added dashboard refresh injection and stale-session comparison for MCP restart-to-apply hints.
- Added `m` dashboard picker using the existing two-column picker pattern with title `MCP servers for project`.
- Kept dashboard display names-only: counts/server IDs and restart hints, not commands, args, env, headers, URLs, or tool details.
- Updated README and structure docs with MCP config/state, picker behavior, direct-only limitation, dependency, and launch/extension flow.

## Validation

- `npm test` — passed, 253 tests.
- `git diff --check` — passed.
- `node dist/cli.js help` — passed.
- `npm run package:check` — passed, including package dry run.

## Notes

- MCP state is project-scoped, not ticket-scoped.
- Existing live sessions with no MCP snapshot are treated as stale when current project MCP state is non-empty.
- Changing MCP selections requires an explicit ticket-session restart to apply tools.
- Agent Hub borrowing was limited to direct MCP config/client/tool-registration patterns and the existing shared picker shape; wf-pi remains ticket/workflow focused.
