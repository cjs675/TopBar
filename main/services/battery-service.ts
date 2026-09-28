/**
 * Battery service — reads macOS battery level via `pmset -g batt`.
 *
 * `powerMonitor` exposes on-battery/on-AC transitions but no percentage, so we
 * shell out to `/usr/bin/pmset` (execFile, no shell interpolation) and cache the
 * result with a short TTL. On power-source transitions we invalidate the cache
 * and broadcast `battery:changed` so bar windows refresh immediately.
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

let state: BatteryState = { percent: null, charging: false, present: false };
let lastFetch = 0;
const CACHE_TTL_MS = 10_000;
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
  lastFetch = Date.now();
  return state;
}

/** Returns cached state if fresh, otherwise re-reads. */
export async function getBattery(): Promise<BatteryState> {
  if (Date.now() - lastFetch < CACHE_TTL_MS) return state;
  return refresh();
}

/** Force a re-read and notify all windows. */
export async function refreshBattery(): Promise<BatteryState> {
  await refresh();
  ipcMain.broadcast("battery:changed", state);
  return state;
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
