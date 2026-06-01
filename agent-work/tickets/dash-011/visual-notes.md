# dash-011 visual notes

Reference inspected: `reference-target.png` and source target `agent-work/wf-pi-extension.png` show a calm three-pane workflow dashboard with dark full-screen surface, rounded outer chrome, clear epic sidebar, spaced ticket cards, graphic workflow progress, and a structured detail column with compact bottom actions.

Before inspected: `before-current.png` shows the rejected/current dashboard state: cramped cards, horizontal detail clipping, flat text timeline, weak spacing, and a less coherent pane/card hierarchy.

After inspected: `after-live.png` was rendered from live tmux ANSI capture at 150x45 using `render_ansi_png.py`; `after-live.ansi`, `after-live.txt`, and `after-live-size.txt` are preserved as diagnostics.

Comparison: the after result is materially closer to the reference than the before image. It has framed dashboard chrome, full dark surface, padded three-pane structure, selected epic fill, selected ticket card with blue border, a two-line node timeline (`●────●────●────○────○────○` plus `I P E R F C` labels), status chips in the detail header, sectioned detail content, evenly distributed footer hints, and no detail-pane horizontal overflow in the captured render.

Polish passes completed: the detail pane removes noisy inline `CLI open-*` rows and uses a compact action row (`open plan`, `open archive`) near ARTIFACTS; SUMMARY highlights the artifact path in green and separates Outcome/Completed/Deferred like the reference; ticket cards have a clearer right meta column for agent/model/date; empty model/date placeholders are hidden; timeline connectors are dimmer and labels are more legible.

Final convergence pass: the epic pane is slightly narrower and the ticket pane slightly wider, matching the target proportions better at 150 columns. Sparse live tickets now compact empty Skills/MCP state into one INTEGRATIONS section instead of rendering two separate empty areas, which keeps the right pane more intentional without fabricating data. Ticket-card meta spacing was tightened with a wider right column and subtler model marker.

Intentional differences: live project data currently has one visible active dashboard ticket and no active sessions, so the middle pane is sparser than the reference; no fake tickets, sessions, models, or unimplemented hotkeys were added for visual density. The footer remains honest to implemented live keys rather than copying the reference's unimplemented shortcuts. The timeline remains terminal-native with labels below nodes because prior glyph experiments were less readable across terminal fonts.

Native screenshot note: this run uses the same ANSI-to-PNG fallback path as dash-010 rather than a WindowServer screenshot; the PNG is still an image artifact suitable for visual comparison in this environment.

Additional UI smoke review: a read-only delegate inspected the target screenshot, latest render PNG, and `after-live.txt`; result was PASS with no obvious clipping, visual regressions, or broken dashboard usability.

Clipping affordance update: middle-column ticket description previews now append an ellipsis when the wrapped text is clipped by the card row limit. In the latest live render, dash-011's second description line ends with `dashboard…`, making the truncation explicit while keeping the card compact.
