## TopBar — a minimal, Dock-less macOS menu bar widget that runs at the top of every display.

### What it shows:

- Date, time (12/24-hour, optional seconds), battery percentage, and network upload/download speeds
- Storage usage (F: xxx GB | U: yyy GB) via APFS container stats
- Each item is toggleable in a Settings window
  
### Customization:

- Bar height, font, and colors (bar background, text, accent) — either built-in presets (Midnight, Graphite, Ocean, Rose, Solar, Mist) or custom hex colors
- A small center glyph (optional ASCII cat face)
  
### How it's built:

- Glaze SDK accessory app (no Dock icon, always-on-top frameless windows — one per display)
- React renderer, minimal dependencies
- Single shared backend polls for battery (60s), network (2s), and storage (30s); renderers subscribe via IPC broadcasts — no per-window polling
Battery impact: Near-zero. Discrete polls, minute-aligned clock ticks, transparency disabled, and broadcasts skipped when values don't visibly change.
