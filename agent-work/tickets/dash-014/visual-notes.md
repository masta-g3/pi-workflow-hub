# dash-014 visual QA notes

Reference/target: `reference-target-session-keys.txt` records the desired dashboard-first session controls: Enter opens/switches the selected ticket session and r starts resume/new restart choices.

Before/current: `before-current-footer.txt` records the pre-change dashboard footer/help behavior where Enter and r were not advertised and help directed users to CLI open/restart commands.

After/result: `after-result-dashboard.ansi` captures the rendered dashboard help after implementation, including the Session line for Enter open/switch, r restart/resume/new, and p send live session.

Comparison: The after/result capture replaces CLI-first session guidance with concise dashboard-first keys while keeping the existing terminal style, spacing, and status-line treatment; no persistent unavailable labels were added.
