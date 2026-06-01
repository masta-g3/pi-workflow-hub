**Feature:** flow-008 → Dashboard workflow transitions with custom message

## Outcome

Implemented dashboard-first workflow dispatch from the selected ticket via `w workflow`. The footer now shows the target ticket, selected workflow action, and optional one-line custom message before sending; unavailable sessions direct users to dashboard actions such as Enter to open or `r` to restart.

## Completed

- Added centralized workflow action helpers for default next action by durable workflow stage:
  - `init → prime`
  - `prime/plan → plan-md`
  - `execute → review`
  - `review → reflect`
  - `reflect/commit → commit`
  - `blocked/done → no default dispatch`
- Extended workflow prompts with an optional `Additional caller message:` section so custom messages append to, rather than replace, standard workflow instructions.
- Extended `dispatchWorkflowAction` to reject multiline custom messages before tmux send, require sendable live session status, preserve commit confirmation, send through the existing tmux buffer path, and leave registry state unchanged on send failure.
- Added dashboard workflow footer mode:
  - `w` opens workflow dispatch in normal mode.
  - Tab/arrow cycles actions.
  - printable text edits the optional custom message.
  - Enter sends non-commit actions.
  - `commit` requires Enter to arm confirmation, then `y` to confirm so users can type `y` in custom messages before confirmation.
  - Esc cancels.
- Kept dashboard dispatch scoped out of send/create/restart/forget/picker/help modes.
- Updated README and durable docs to describe dashboard `w`, default next action, optional custom messages, commit confirmation, dashboard-first no-session/restart guidance, and the boundary that dispatch does not mutate `features.yaml` or directly advance statuses.
- Captured visual QA evidence under `agent-work/tickets/flow-008/`.

## Key files

- `src/core/workflow-actions.ts`
- `src/app/workflow-dispatch.ts`
- `src/app/dashboard-tui.ts`
- `src/tui/workflow-view.ts`
- `src/index.ts`
- `README.md`
- `docs/USER_GUIDE.md`
- `docs/DASHBOARD_REFERENCE.md`
- `docs/DEVELOPER_GUIDE.md`
- `docs/STRUCTURE.md`
- `test/workflow-actions.test.ts`
- `test/workflow-dispatch.test.ts`
- `test/dashboard-tui.test.ts`
- `test/workflow-view.test.ts`

## Validation

Passed during execute/review:

```sh
npm run build
node --test dist/test/workflow-actions.test.js dist/test/workflow-dispatch.test.js dist/test/dashboard-tui.test.js dist/test/workflow-view.test.js dist/test/cli.test.js
npm run visual:check -- flow-008
git diff --check
npm test
```

## Follow-up

- Future configurable workflows (`flow-009`) can replace the centralized default-action mapping without changing dashboard footer mechanics.
