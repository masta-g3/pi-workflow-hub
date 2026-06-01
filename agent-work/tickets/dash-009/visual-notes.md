# dash-009 Visual and Interaction Notes

Reference target: `reference-target.png` preserves the package dashboard reference image for this UI/TUI ticket; dash-009 intentionally does not attempt screenshot-level visual parity.

Before/current capture: `before-current.txt` and `before-current.ansi` show the live TUI before navigation keys, with `nav-001` selected in the smoke project's `alpha` epic and completed work hidden.

After/result captures: `after-down.txt`, `after-epic.txt`, and `after-completed-toggle.txt` show the implemented interactions: Down moved selection to `nav-002`, Right moved to `beta-001`, and `c` changed the header to `completed: shown` with the completed-only `done` epic visible.

Interaction comparison: `selector-movement.diff` compares the before/current capture with the after/result Down capture so reviewers can see the selected ticket changed without relying on pure reducer tests.

Cursor and quit proof: `raw-terminal.log` contains `\x1b[?25l` and `\x1b[?25h` cursor hide/restore escape sequences, while `after-quit-command.txt` shows the pane returned to `bash` after pressing `q`.

Remaining visual difference: the captures use a small ticket-local smoke project to prove interaction behavior reliably; broader screenshot-level visual parity remains out of scope for dash-009 and belongs to dash-010.
