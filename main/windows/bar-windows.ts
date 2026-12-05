/**
 * Bar window manager — one frameless, always-on-top window per display,
 * pinned to the very top of each display's bounds.
 *
 * Reconciles the live window set with `screen.getAllDisplays()` so displays
 * added/removed/resized at runtime are tracked.
 */

import { BrowserWindow, logger, screen } from "@glaze/core/backend";
import type { Display } from "@glaze/core/backend";

import { getPreloadPath, getWindowUrl } from "./window-paths.js";
import { getBarHeight, loadSettings } from "../services/settings-service.js";

const barWindows = new Map<number, BrowserWindow>();

function createBarWindow(display: Display): BrowserWindow {
  const height = getBarHeight();
  const win = new BrowserWindow({
    windowKey: `bar-${display.id}`,
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height,
    frame: false,
    transparent: false,
    backgroundColor: "#00000000",
    hasShadow: false,
    alwaysOnTop: true,
    visibleOnAllWorkspaces: true,
    hiddenInMissionControl: true,
    show: false,
    webPreferences: {
      preload: getPreloadPath(),
      backgroundThrottling: false,
    },
  });

  win.setAlwaysOnTop(true, "floating");
  win.setSkipTaskbar(true);

  win.once("ready-to-show", () => {
    if (!win.isDestroyed()) win.showInactive();
  });

  win.on("closed", () => {
    // Remove any mapping whose window is this one (defensive against id reuse).
    for (const [id, w] of barWindows) {
      if (w === win) barWindows.delete(id);
    }
  });

  const urlPromise = getWindowUrl("main-window.html");
  urlPromise
    .then((url) => {
      if (!win.isDestroyed()) void win.loadURL(url);
    })
    .catch((err) => logger.error("bar", "Failed to resolve bar window URL", err));

  return win;
}

/** Create bar windows for every currently-attached display. */
export async function createBarWindows(): Promise<void> {
  await loadSettings();
  for (const display of screen.getAllDisplays()) {
    if (barWindows.has(display.id)) continue;
    barWindows.set(display.id, createBarWindow(display));
  }
  logger.info("bar", `Created ${barWindows.size} bar window(s)`);
}

/**
 * Reconcile the window set with the current displays: create windows for new
 * displays, close windows for removed displays, and reposition/resize the rest.
 */
export function relayoutBarWindows(): void {
  const displays = screen.getAllDisplays();
  const seen = new Set<number>();

  for (const display of displays) {
    seen.add(display.id);
    const existing = barWindows.get(display.id);
    const height = getBarHeight();
    if (!existing || existing.isDestroyed()) {
      barWindows.set(display.id, createBarWindow(display));
    } else {
      existing.setBounds({
        x: display.bounds.x,
        y: display.bounds.y,
        width: display.bounds.width,
        height,
      });
    }
  }

  for (const [id, win] of barWindows) {
    if (!seen.has(id)) {
      win.close();
      barWindows.delete(id);
    }
  }
}

export function destroyBarWindows(): void {
  for (const win of barWindows.values()) {
    if (!win.isDestroyed()) win.close();
  }
  barWindows.clear();
}

export function getBarWindowCount(): number {
  return barWindows.size;
}
