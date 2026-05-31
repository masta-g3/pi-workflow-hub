# infra-000 Core Infrastructure and Agent Hub Reuse
Goal: establish the reusable backend substrate for workflow tickets, project state, tmux control, and Pi extension bridging.
Scope: borrow/adapt Agent Hub patterns without turning this package into a generic session hub.
Constraints: keep workflow state project-local where possible; centralize tmux shelling; write pure tested core modules first.
Reference: `docs/AGENT_HUB_FEATURES_TO_BORROW.md` is the borrowing contract.
Borrow from `../pi-command-center`: tmux lifecycle, registry/heartbeat ideas, restart/return bindings, extension idempotency, package checks.
Features:
- infra-001: audit Agent Hub reuse boundaries and produce an adaptation map.
- infra-002: implement typed workflow domain model and `agent-work/features.yaml` reader.
- infra-003: define project-local registry, heartbeat, and atomic persistence paths.
- infra-004: port/adapt tmux command substrate and stable dashboard launcher.
- infra-005: implement Pi extension heartbeat bridge and `/wf` integration.
- infra-006: harden shared-library boundary with compatibility tests against Agent Hub-derived behavior.
