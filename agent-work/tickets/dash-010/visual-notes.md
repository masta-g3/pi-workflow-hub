# dash-010 visual QA notes

## Reference inspected

Reference target image `agent-work/tickets/dash-010/reference-target.png` was compared directly against the new dashboard capture; the visual target is the same dark three-pane screenshot language as `agent-work/wf-pi-extension.png`.

## Before/current baseline inspected

Before/current image `agent-work/tickets/dash-010/before-current-user.png` shows the rejected light-background dashboard with raw table-like rows, weak selected emphasis, harsh pane rules, and wall-of-text detail rendering.

## Baseline live capture note

Before live tmux capture artifacts `before-live.ansi` and `before-live.txt` were collected before implementation, but that run showed an error screen because a tracked row with `plan_file: null` prevented the dashboard from loading; the user-provided PNG remains the authoritative before visual baseline.

## After/result capture

After/result artifacts `after-live.ansi`, `after-live.txt`, and `after-live.png` were captured from the live tmux render after implementation; `after-live-size.txt` records the intended 150x45 pane size used for the capture.

## Screenshot blocker and closest image artifact

Native macOS screenshot capture was attempted with `screencapture -x`, but it failed in this non-interactive environment with `could not create image from display` (recorded in `screenshot-blocker.txt`); `after-live.png` is therefore the closest image artifact, rendered from the tmux ANSI capture with the ticket-local `render_ansi_png.py` renderer rather than a WindowServer screenshot.

## Visual comparison result

Compared with the before/current screenshot, the after/result image now has a full-screen dark surface, dark header/footer chrome, subtle pane separators, strong blue selected epic and ticket emphasis, dense selected ticket card treatment, sectioned detail panel dividers, and semantic status/timeline accents.

## Remaining differences from reference

Compared with the reference target, content density remains lower because the real project data currently has one visible active `dash-010` ticket and no live sessions/outcome rows; no fake data, unimplemented hotkeys, or non-visual product features were added to make the screenshot artificially match.

## Parent inspection requirement

Parent review must inspect `agent-work/tickets/dash-010/after-live.png` against `agent-work/tickets/dash-010/reference-target.png` and `agent-work/tickets/dash-010/before-current-user.png` before accepting visual parity.
