/**
 * Settings service — durable bar settings persisted in userData.
 *
 * Reads/writes `settings.json` atomically and broadcasts `settings:changed`
 * to every renderer window so all bar windows + the settings window stay in
 * sync. Treats only ENOENT as a missing-file default.
 */

import * as fs from "fs";
import * as path from "path";

import { app, ipcMain, logger } from "@glaze/core/backend";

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
 * The renderer mirrors this list in `bar-settings.ts`.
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

function isCenterGlyph(value: unknown): value is string {
  return isString(value) && (CENTER_GLYPHS as readonly string[]).includes(value);
}

let cached: BarSettings | null = null;
let saveInProgress = false;
let saveQueued = false;

function settingsFilePath(): string {
  return path.join(app.getPath("userData"), "settings.json");
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(value);
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const v = Math.round(value);
  return v < min ? min : v > max ? max : v;
}

/** Normalize an untrusted parsed value into a valid BarSettings. */
export function normalizeSettings(raw: unknown): BarSettings {
  const base: BarSettings = { ...DEFAULT_SETTINGS, widgets: { ...DEFAULT_SETTINGS.widgets } };
  if (!isObject(raw)) return base;

  const widgets: BarWidgets = { ...base.widgets };
  if (isObject(raw.widgets)) {
    if (isBoolean(raw.widgets.clock)) widgets.clock = raw.widgets.clock;
    if (isBoolean(raw.widgets.date)) widgets.date = raw.widgets.date;
    if (isBoolean(raw.widgets.battery)) widgets.battery = raw.widgets.battery;
    if (isBoolean(raw.widgets.network)) widgets.network = raw.widgets.network;
    if (isBoolean(raw.widgets.center)) widgets.center = raw.widgets.center;
    if (isBoolean(raw.widgets.storage)) widgets.storage = raw.widgets.storage;
  }

  return {
    widgets,
    showSeconds: isBoolean(raw.showSeconds) ? raw.showSeconds : base.showSeconds,
    use24Hour: isBoolean(raw.use24Hour) ? raw.use24Hour : base.use24Hour,
    barColor: isHexColor(raw.barColor) ? raw.barColor : base.barColor,
    textColor: isHexColor(raw.textColor) ? raw.textColor : base.textColor,
    accentColor: isHexColor(raw.accentColor) ? raw.accentColor : base.accentColor,
    barHeight: clampInt(raw.barHeight, 20, 60, base.barHeight),
    themePreset: isString(raw.themePreset) ? raw.themePreset : base.themePreset,
    fontFamily: isString(raw.fontFamily) ? raw.fontFamily : base.fontFamily,
    centerGlyph: isCenterGlyph(raw.centerGlyph) ? raw.centerGlyph : base.centerGlyph,
  };
}

export async function loadSettings(): Promise<BarSettings> {
  if (cached) return cached;
  try {
    const data = await fs.promises.readFile(settingsFilePath(), "utf-8");
    cached = normalizeSettings(JSON.parse(data));
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      cached = { ...DEFAULT_SETTINGS, widgets: { ...DEFAULT_SETTINGS.widgets } };
    } else {
      logger.error("settings", "Failed to read settings file, using defaults", err);
      cached = { ...DEFAULT_SETTINGS, widgets: { ...DEFAULT_SETTINGS.widgets } };
    }
  }
  return cached;
}

export function getCachedSettings(): BarSettings {
  return cached ?? { ...DEFAULT_SETTINGS, widgets: { ...DEFAULT_SETTINGS.widgets } };
}

export function getBarHeight(): number {
  return getCachedSettings().barHeight;
}

async function persist(): Promise<void> {
  if (saveInProgress) {
    saveQueued = true;
    return;
  }
  saveInProgress = true;
  try {
    const dir = app.getPath("userData");
    await fs.promises.mkdir(dir, { recursive: true });
    const tmpPath = path.join(dir, ".settings.json.tmp");
    await fs.promises.writeFile(tmpPath, JSON.stringify(cached, null, 2), "utf-8");
    await fs.promises.rename(tmpPath, settingsFilePath());
  } catch (err) {
    logger.error("settings", "Failed to write settings file", err);
  } finally {
    saveInProgress = false;
    if (saveQueued) {
      saveQueued = false;
      await persist();
    }
  }
}

/**
 * Apply a partial patch, persist, and broadcast the new full settings to all
 * windows. Returns the resulting settings.
 */
export async function saveSettings(patch: unknown): Promise<BarSettings> {
  const current = await loadSettings();
  const normalizedPatch = normalizeSettings({ ...current, ...(isObject(patch) ? patch : {}) });
  // Only apply fields present in the patch so unspecified fields are preserved.
  const next: BarSettings = { ...current };
  if (isObject(patch)) {
    if (isObject(patch.widgets)) {
      next.widgets = { ...current.widgets, ...normalizedPatch.widgets };
    }
    if (isObject(patch.widgets) && isBoolean(patch.widgets.network))
      next.widgets.network = patch.widgets.network;
    if (isObject(patch.widgets) && isBoolean(patch.widgets.storage))
      next.widgets.storage = patch.widgets.storage;
    if (isBoolean(patch.showSeconds)) next.showSeconds = patch.showSeconds;
    if (isBoolean(patch.use24Hour)) next.use24Hour = patch.use24Hour;
    if (isHexColor(patch.barColor)) next.barColor = patch.barColor;
    if (isHexColor(patch.textColor)) next.textColor = patch.textColor;
    if (isHexColor(patch.accentColor)) next.accentColor = patch.accentColor;
    if (typeof patch.barHeight === "number" && Number.isFinite(patch.barHeight)) {
      next.barHeight = clampInt(patch.barHeight, 20, 60, current.barHeight);
    }
    if (isString(patch.themePreset)) next.themePreset = patch.themePreset;
    if (isString(patch.fontFamily)) next.fontFamily = patch.fontFamily;
    if (isCenterGlyph(patch.centerGlyph)) next.centerGlyph = patch.centerGlyph;
  }
  cached = next;
  await persist();
  ipcMain.broadcast("settings:changed", next);
  return next;
}
