/**
 * Battery service — reads macOS battery level via `pmset -g batt`.
 *
 * `powerMonitor` exposes on-battery/on-AC transitions but no percentage, so we
 * shell out to `/usr/bin/pmset` (execFile, no shell interpolation). To stay
 * lightweight there is a SINGLE backend timer (one `pmset` spawn per minute)
 * that refreshes the cache and broadcasts `battery:changed` to every bar
 * window — renderers never poll. Plug/unplug transitions refresh instantly via
 * `powerMonitor` listeners.
 */

import { execFile } from "child_process";
import { promisify } from "util";

import { ipcMain, logger, powerMonitor } from "@glaze/core/backend";

const execFileAsync = promisify(execFile);

export interface BatteryState {
  /** Battery charge percentage, or null when no battery is present. */
  percent: number | null;
  /** True when drawing from AC power (plugged in / charging). */
  charging: boolean;
  /** True when a built-in battery was detected. */
  present: boolean;
}

const POLL_INTERVAL_MS = 60_000;

let state: BatteryState = { percent: null, charging: false, present: false };
let hasFetched = false;
let pollTimer: NodeJS.Timeout | null = null;
let listenersWired = false;

function parsePmset(stdout: string): BatteryState {
  // Example output:
  //   Now drawing from 'AC Power'
  //    -InternalBattery-0 (id=1)	100%; charged; 0:00 remaining present: true
  const charging = /Now drawing from 'AC Power'/i.test(stdout);
  const present = /present:\s*true/i.test(stdout);
  const match = stdout.match(/(\d+)%/);
  const percent = match ? Number.parseInt(match[1], 10) : null;
  return { percent, charging, present };
}

async function readBattery(): Promise<BatteryState> {
  try {
    const { stdout } = await execFileAsync("/usr/bin/pmset", ["-g", "batt"], {
      maxBuffer: 1024 * 1024,
      timeout: 5_000,
    });
    return parsePmset(stdout);
  } catch (err) {
    logger.warn("battery", "pmset failed", err);
    return { percent: null, charging: false, present: false };
  }
}

async function refresh(): Promise<BatteryState> {
  state = await readBattery();
  hasFetched = true;
  return state;
}

/** Returns cached state, reading once on first call. */
export async function getBattery(): Promise<BatteryState> {
  if (hasFetched) return state;
  return refresh();
}

/** Force a re-read and notify all windows. */
export async function refreshBattery(): Promise<BatteryState> {
  await refresh();
  ipcMain.broadcast("battery:changed", state);
  return state;
}

/**
 * Start the single shared polling timer + power-transition listeners. One
 * `pmset` spawn per minute regardless of how many bar windows are open.
 */
export function startBatteryPolling(): void {
  initBatteryListeners();
  if (pollTimer) return;
  // Refresh now so the first broadcast is prompt, then every 60s.
  void refreshBattery().catch(() => {});
  pollTimer = setInterval(() => {
    void refreshBattery().catch(() => {});
  }, POLL_INTERVAL_MS);
}

/** Stop the polling timer (called on before-quit). */
export function stopBatteryPolling(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

/** Wire power-source transition listeners once. Safe to call multiple times. */
export function initBatteryListeners(): void {
  if (listenersWired) return;
  listenersWired = true;
  powerMonitor.on("on-ac", () => {
    void refreshBattery().catch(() => {});
  });
  powerMonitor.on("on-battery", () => {
    void refreshBattery().catch(() => {});
  });
}

