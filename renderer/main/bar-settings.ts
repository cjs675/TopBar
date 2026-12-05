/**
 * Shared bar settings types, defaults, and color presets.
 *
 * Used by both the bar renderer (home-view) and the settings window. The
 * canonical shape lives in the backend settings service; this mirrors it for
 * the renderer with helpers for merging untrusted IPC payloads and applying
 * presets.
 */

export interface BarWidgets {
  clock: boolean;
  date: boolean;
  battery: boolean;
  network: boolean;
  center: boolean;
  storage: boolean;
}

export interface BarSettings {
  widgets: BarWidgets;
  showSeconds: boolean;
  use24Hour: boolean;
  barColor: string;
  textColor: string;
  accentColor: string;
  barHeight: number;
  themePreset: string;
  fontFamily: string;
  centerGlyph: string;
}

/**
 * Narrow ASCII glyphs for the center of the bar. Kept short (max 9 columns) so
 * they stay clear of the date/time and widget groups on any display width.
 * Mirrors `CENTER_GLYPHS` in the backend settings service.
 */
export const CENTER_GLYPHS = ["(=^.^=)", "(=o.o=)", "(=~_~=)", "(=-.-)", "(=^o.^=)"] as const;

export const DEFAULT_SETTINGS: BarSettings = {
  widgets: { clock: true, date: true, battery: true, network: true, center: false, storage: false },
  showSeconds: false,
  use24Hour: false,
  barColor: "#1c1c1e",
  textColor: "#f5f5f7",
  accentColor: "#0a84ff",
  barHeight: 28,
  themePreset: "midnight",
  fontFamily: "jetbrains",
  centerGlyph: "(=^.^=)",
};

export interface FontOption {
  id: string;
  name: string;
  stack: string;
}

/**
 * Selectable fonts. JetBrains Mono is bundled via @font-face (see styles.css),
 * so it renders even when not installed system-wide. The others rely on the
 * built-in macOS fonts.
 */
export const FONT_OPTIONS: FontOption[] = [
  {
    id: "jetbrains",
    name: "JetBrains Mono",
    stack: '"JetBrains Mono", "SF Mono", "Menlo", "Monaco", monospace',
  },
  { id: "sf-mono", name: "SF Mono", stack: '"SF Mono", "Menlo", "Monaco", monospace' },
  { id: "menlo", name: "Menlo", stack: '"Menlo", "Monaco", monospace' },
  { id: "monaco", name: "Monaco", stack: '"Monaco", monospace' },
  { id: "system", name: "System", stack: '-apple-system, "SF Pro Text", system-ui, sans-serif' },
];

/** Resolve a font-family id into a CSS font-family stack. */
export function fontStack(id: string): string {
  return FONT_OPTIONS.find((f) => f.id === id)?.stack ?? FONT_OPTIONS[0].stack;
}

export interface ThemePreset {
  id: string;
  name: string;
  appearance: "light" | "dark";
  barColor: string;
  textColor: string;
  accentColor: string;
}

/**
 * Built-in color presets. The bar is an opaque renderer-drawn surface (no
 * vibrancy compositing), so colors render exactly as authored — no saturation
 * inflation needed.
 */
export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "midnight",
    name: "Midnight",
    appearance: "dark",
    barColor: "#1c1c1e",
    textColor: "#f5f5f7",
    accentColor: "#0a84ff",
  },
  {
    id: "graphite",
    name: "Graphite",
    appearance: "dark",
    barColor: "#3a3a3c",
    textColor: "#ffffff",
    accentColor: "#8e8e93",
  },
  {
    id: "ocean",
    name: "Ocean",
    appearance: "dark",
    barColor: "#0d1b2a",
    textColor: "#cfe3f0",
    accentColor: "#5ac8fa",
  },
  {
    id: "rose",
    name: "Rose",
    appearance: "dark",
    barColor: "#2a1a1f",
    textColor: "#ffd6e0",
    accentColor: "#ff375f",
  },
  {
    id: "solar",
    name: "Solar",
    appearance: "light",
    barColor: "#fdf6e3",
    textColor: "#3a2f14",
    accentColor: "#b8860b",
  },
  {
    id: "mist",
    name: "Mist",
    appearance: "light",
    barColor: "#eef2f7",
    textColor: "#1d1d1f",
    accentColor: "#007aff",
  },
  {
    id: "custom",
    name: "Custom",
    appearance: "dark",
    barColor: "#1c1c1e",
    textColor: "#f5f5f7",
    accentColor: "#0a84ff",
  },
];

export function getPreset(id: string): ThemePreset | undefined {
  return THEME_PRESETS.find((p) => p.id === id);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Merge an untrusted IPC payload onto the defaults. */
export function mergeSettings(raw: unknown): BarSettings {
  const base: BarSettings = {
    ...DEFAULT_SETTINGS,
    widgets: { ...DEFAULT_SETTINGS.widgets },
  };
  if (!isObject(raw)) return base;

  const widgets: BarWidgets = { ...base.widgets };
  if (isObject(raw.widgets)) {
    if (typeof raw.widgets.clock === "boolean") widgets.clock = raw.widgets.clock;
    if (typeof raw.widgets.date === "boolean") widgets.date = raw.widgets.date;
    if (typeof raw.widgets.battery === "boolean") widgets.battery = raw.widgets.battery;
    if (typeof raw.widgets.network === "boolean") widgets.network = raw.widgets.network;
    if (typeof raw.widgets.center === "boolean") widgets.center = raw.widgets.center;
    if (typeof raw.widgets.storage === "boolean") widgets.storage = raw.widgets.storage;
  }

  return {
    widgets,
    showSeconds: typeof raw.showSeconds === "boolean" ? raw.showSeconds : base.showSeconds,
    use24Hour: typeof raw.use24Hour === "boolean" ? raw.use24Hour : base.use24Hour,
    barColor: typeof raw.barColor === "string" ? raw.barColor : base.barColor,
    textColor: typeof raw.textColor === "string" ? raw.textColor : base.textColor,
    accentColor: typeof raw.accentColor === "string" ? raw.accentColor : base.accentColor,
    barHeight: typeof raw.barHeight === "number" ? raw.barHeight : base.barHeight,
    themePreset: typeof raw.themePreset === "string" ? raw.themePreset : base.themePreset,
    fontFamily: typeof raw.fontFamily === "string" ? raw.fontFamily : base.fontFamily,
    centerGlyph:
      typeof raw.centerGlyph === "string" &&
      (CENTER_GLYPHS as readonly string[]).includes(raw.centerGlyph)
        ? raw.centerGlyph
        : base.centerGlyph,
  };
}
