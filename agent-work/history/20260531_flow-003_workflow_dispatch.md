# flow-003 — Workflow action dispatch

## Outcome

Implemented a narrow dispatch seam for sending workflow skill prompts to an already-live ticket Pi/tmux session.

## Implemented

- Added `src/core/workflow-actions.ts` with the canonical workflow action ids: `prime`, `plan-md`, `execute`, `review`, `reflect`, and `commit`.
- Added phase-limited prompt generation that includes:
  - ticket id and description
  - project boundary
  - `SKILLS_ROOT` setup and selected skill path
  - tracked plan/history context where relevant
  - explicit guards against non-selected phases, unsafe completion, and unintended archive/commit work
- Added commit confirmation metadata and app-level confirmation gating for `commit`.
- Added `sendTextToSession()` in `src/core/tmux.ts`, using `tmux set-buffer`, `paste-buffer`, and `send-keys Enter` for multiline prompt delivery without shell quoting.
- Added `WorkflowDispatchStatus` / `lastDispatch` to `session.json` registry state to record pending prompt delivery without mutating canonical feature workflow data.
- Added `src/app/workflow-dispatch.ts` to compose feature lookup, registry lookup, live tmux-session check, prompt send, and pending dispatch state update.
- Added `wf-pi dispatch <ticket-id> <action> [--yes]` as a narrow CLI seam for the future dashboard action path.
- Updated `docs/STRUCTURE.md` with the dispatch helper, prompt safety rules, tmux send helper, and `lastDispatch` semantics.

## Behavior

Dispatch requires an existing registry row and a live tmux session. It does not start, restart, or attach ticket sessions; users should open a ticket session first. Missing registry state returns `no-session`; missing tmux state returns `session-not-running`; unconfirmed commit returns `confirmation-required`.

Successful dispatch sends the generated prompt and then records:

```json
{
  "lastDispatch": {
    "action": "execute",
    "status": "pending",
    "dispatchedAt": 100,
    "promptSummary": "sent execute; awaiting response"
  }
}
```

The dispatch helper does not mutate `features.yaml` status, completion dates, plan files, or history archives.

## Validation

- Baseline `npm run build` passed before implementation.
- Targeted dispatch-related tests passed.
- Full `npm test` passed after review/reflect: 163 tests.
- `git diff --check` passed.
- Review used `code-critic`; fixed the prompt-safety finding by adding explicit phase guards to review, reflect, and commit prompts.

## Deferred

- `lastDispatch.status: "pending"` is not acknowledged or cleared by heartbeat yet. Future work can add explicit acknowledgement/clear behavior if the dashboard needs it.
