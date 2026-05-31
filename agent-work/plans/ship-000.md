# ship-000 Packaging, QA, and Documentation
Goal: make the extension installable, testable, diagnosable, and maintainable.
Scope: CLI/package commands, fixtures, smoke tests, docs, release checks, and demo project.
Constraints: keep tests deterministic; no cloud service; no broad repo scanning; document Agent Hub reuse decisions.
References: `docs/DASHBOARD_REFERENCE.md` and `docs/AGENT_HUB_FEATURES_TO_BORROW.md` must stay aligned with implementation.
Features:
- ship-001: finish CLI/package commands for local use and Pi package installation.
- ship-002: build fixture-driven tests for features, sessions, rendering, and actions.
- ship-003: add tmux smoke tests and doctor diagnostics.
- ship-004: write user/developer docs including Agent Hub reuse guidance.
- ship-005: prepare package checks and an example demo workflow project.
