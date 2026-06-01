# dash-000 Workflow Dashboard UI
Goal: build the main three-pane terminal dashboard inspired by `agent-work/pi-workflow-hub.png`.
Scope: terminal UI layout, view models, navigation, help, completed visibility, theme, and responsive behavior.
Constraints: every UI/UX ticket must involve `frontend-designer` for a detailed design/implementation plan before coding.
Reference: `docs/DASHBOARD_REFERENCE.md` is the durable UI/product contract.
Design anchors: epic sidebar, ticket list/progress, selected-ticket detail boxes, top sync/live status, bottom hotkeys.
Features:
- dash-001: have `frontend-designer` define information architecture, layout grid, keyboard model, and component specs.
- dash-002: implement the three-pane render model matching the screenshot.
- dash-003: implement ticket cards, completed toggle, filters, epic sidebar, sorting, and keyboard navigation.
- dash-004: implement selected-ticket detail boxes with preview, metadata, and model/session rows.
- dash-005: implement workflow progress timeline and status grammar widgets.
- dash-006: implement help, legends, resize behavior, empty states, and narrow-screen states.
- dash-007: polish theme, tmux chrome, and Pi visual alignment.
