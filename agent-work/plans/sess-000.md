# sess-000 Ticket Agent Sessions, Skills, and MCP
Goal: manage ticket-scoped Pi sessions and reuse Agent Hub session infrastructure for real agent work.
Scope: spawn/attach/return/restart/direct-send, skills, MCP, subagent rows, model labels, and session status.
Constraints: ticket identity drives session names and rows; Agent Hub behavior is adapted, not cloned wholesale.
Reference: `docs/AGENT_HUB_FEATURES_TO_BORROW.md` defines what to port, adapt, defer, or skip.
Features:
- sess-001: define ticket session registry and tmux naming conventions.
- sess-002: implement spawn/attach/return flow for ticket Pi sessions.
- sess-003: implement restart, resume, and new-conversation choices.
- sess-004: implement direct prompt/send-to-agent from dashboard.
- sess-005: reuse/adapt Agent Hub project Skills picker for ticket sessions.
- sess-006: reuse/adapt Agent Hub MCP picker and project MCP state handling.
- sess-007: show multi-agent/subagent rows nested under tickets with live model/status.
