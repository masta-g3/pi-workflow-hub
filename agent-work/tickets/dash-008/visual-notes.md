# dash-008 visual QA notes

## Reference inspected

- Target: `agent-work/wf-pi-extension.png` / `agent-work/tickets/dash-008/reference-target.png`
- Current user screenshot: `agent-work/wf-pi-current.png` / `agent-work/tickets/dash-008/before-current-user.png`
- Baseline live capture: `agent-work/tickets/dash-008/before-live.ansi` and `before-live.txt`

## Baseline gaps observed before implementation

- The live body inherits a light terminal background; only the status/header line is dark.
- Panes are separated by harsh vertical rules on a flat surface instead of a cohesive dark dashboard surface.
- The ticket list reads as a raw table row; the selected ticket is primarily a `>` marker.
- The detail panel is a continuous text stack with limited visual sectioning.
- Header/footer content is functional but visually flat compared with the reference chrome.
- Existing footer/help content is honest and does not advertise future navigation keys; this must remain true.

## Baseline commands

```bash
npm run build
SESSION=wf-pi-dash-008-before
tmux kill-session -t "$SESSION" 2>/dev/null || true
tmux new-session -d -x 150 -y 45 -s "$SESSION" 'node dist/cli.js tui'
sleep 2
tmux capture-pane -t "$SESSION" -e -p -S -45 > agent-work/tickets/dash-008/before-live.ansi
tmux capture-pane -t "$SESSION" -p -S -45 > agent-work/tickets/dash-008/before-live.txt
tmux kill-session -t "$SESSION"
```

## After implementation capture

Artifacts:

- `agent-work/tickets/dash-008/after-live.ansi`
- `agent-work/tickets/dash-008/after-live.txt`

After capture command:

```bash
npm run build
SESSION=wf-pi-dash-008-after
tmux kill-session -t "$SESSION" 2>/dev/null || true
tmux new-session -d -x 150 -y 45 -s "$SESSION" 'node dist/cli.js tui'
sleep 2
tmux capture-pane -t "$SESSION" -e -p -S -45 > agent-work/tickets/dash-008/after-live.ansi
tmux capture-pane -t "$SESSION" -p -S -45 > agent-work/tickets/dash-008/after-live.txt
tmux kill-session -t "$SESSION"
```

## Visual comparison result

Accepted improvements compared with `before-current-user.png` and `before-live.txt`:

- The ANSI after-capture now paints the dashboard body with a dark app surface (`#070b10`) instead of relying on the terminal's light background.
- Ticket rows now render as card-like regions; the selected ticket gets a bordered card, selected background, and blue selected border treatment.
- Detail content is separated by section dividers for Summary, Workflow, Preview, Artifacts, Agent Sessions, and Metadata instead of one raw text stack.
- Header/footer remain dark chrome and the footer still advertises only implemented live TUI keys (`?`, `p`, `s`, `m`, `Ctrl-C`) plus CLI command seams.
- Semantic status, timeline, warning/success/accent/muted colors are preserved as text labels plus ANSI color, so stripped output remains understandable.

Remaining differences from the target reference:

- The live TUI does not copy the reference's unimplemented `enter`, `/filter`, spawn/refresh, or archive/plan hotkeys; this is intentional to keep functionality honest.
- The reference screenshot includes richer demo session rows and historical outcomes; the live capture reflects the current project data for `dash-008` instead.
- The evidence is terminal ANSI/text capture rather than a PNG terminal screenshot because the non-interactive tmux capture path is reliable in this environment.

## Review capture update

During review, code-critic identified two in-scope polish gaps: the top strip needed actual left/center/right grouping, and Skills/MCP needed distinct detail sections. Both were fixed, and `after-live.ansi` / `after-live.txt` were refreshed with the same tmux capture command.
