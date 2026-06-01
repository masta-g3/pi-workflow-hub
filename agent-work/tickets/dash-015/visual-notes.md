# Visual QA notes — dash-015

Reference target: `reference-target.txt` defines the intended overflow affordance, selected-ticket visibility, compact filter footer, and no new sort controls.

Before/current capture: `before-current.txt` records the prior clipped-pane behavior and the missing interactive dashboard filter editor.

After/result capture: `after-result.txt` captures the new lower selected overflow ticket view plus the compact filter footer with search/status/model fields.

Comparison: the after result shows the selected lower ticket in the middle column with a `showing` affordance and keeps filter controls in the footer; intentional differences from the reference are text/ANSI captures instead of PNG because this terminal automation path is non-interactive.
