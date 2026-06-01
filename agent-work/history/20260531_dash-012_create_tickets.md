# dash-012 — Create tickets from the dashboard

Implemented live dashboard ticket creation with the `n new` shortcut. The TUI now opens a compact footer form with `epic`, `desc`, and `priority` fields; Tab/arrow keys cycle fields, Enter creates, and Esc cancels. The new ticket is appended, the dashboard refreshes, and the created ticket is selected with a confirmation message.

Added `createFeatureTicket` in `src/core/feature-mutations.ts` as the package-owned YAML append boundary. It validates safe epic labels and non-empty descriptions, computes the next `<epic>-NNN` id and default priority under the feature-file lock, creates missing parent directories for fresh projects, appends a minimal `pending` row, preserves existing YAML/comments where practical, validates the result, and writes atomically. The dashboard defers unedited priority to core so defaults stay authoritative.

Updated dashboard rendering and controller tests for create-mode footer behavior, normal-mode key scoping, validation, no-snapshot guards, and post-create selection. Added core mutation tests for id allocation, priority handling, missing-file creation, stale hashes, input validation, and lock cleanup.

Updated user/developer/dashboard docs to describe `n new`, create-field semantics, the minimal pending row, and the intended follow-up refinement flow for dependencies, references, steps, and `it_works_when`. Visual QA artifacts were captured under `agent-work/tickets/dash-012/`.

Verification:
- `npm test` passed.
- `npm run visual:check -- dash-012` passed.
- Independent delegate smoke check passed.
- `git diff --check` passed.
