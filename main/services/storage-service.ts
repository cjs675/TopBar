/**
 * Storage service — reads macOS APFS container capacity via `diskutil apfs list`.
 *
 * On modern macOS with APFS, `df -k /` only reports the sealed System snapshot
 * volume (~13 GB used), not the user's actual data. `diskutil apfs list`
 * reports container-level stats (total, used, free) which is what users see
 * in Disk Utility and other menu bar apps.
 *
 * Storage changes slowly, so there is one shared timer (one `diskutil` spawn
 * per 30 seconds) that refreshes the cache and broadcasts `storage:changed`
 * to every bar window — renderers never poll.
 */

import { execFile } from "child_process";
import { promisify } from "util";

import { ipcMain, logger } from "@glaze/core/backend";

const execFileAsync = promisify(execFile);

export interface StorageState {
  /** Free space in bytes. */
  free: number;
  /** Used space in bytes. */
  used: number;
  /** Total space in bytes. */
  total: number;
}

/** Poll cadence. Storage is static between reboots; 30s is generous. */
const POLL_INTERVAL_MS = 30_000;

let state: StorageState = { free: 0, used: 0, total: 0 };
let pollTimer: NodeJS.Timeout | null = null;
let listenersWired = false;

/**
 * Parse `diskutil apfs list` output for container-level stats.
 *
 * Example output per container:
 *
 *   +-- Container disk3 D8E63148-...
 *       ====================================================
 *       APFS Container Reference:     disk3
 *       Size (Capacity Ceiling):      494384795648 B (494.4 GB)
 *       Capacity In Use By Volumes:   260484333568 B (260.5 GB) (52.7% used)
 *       Capacity Not Allocated:       233900462080 B (233.9 GB) (47.3% free)
 *
 * We split into container sections and return the first complete set — most
 * Macs have a single main APFS container anyway.
 */
function parseDiskutil(stdout: string): StorageState | null {
  const containerSections = stdout.split(/(?=\+\--\s+Container\s+disk)/);

  for (const section of containerSections) {
    if (!section.includes("Container disk")) continue;

    const totalMatch = section.match(/Size\s*\(Capacity Ceiling\):\s+(\d+)\s+B/);
    const usedMatch = section.match(/Capacity In Use By Volumes:\s+(\d+)\s+B/);
    const freeMatch = section.match(/Capacity Not Allocated:\s+(\d+)\s+B/);

    if (!totalMatch || !usedMatch || !freeMatch) continue;

    const total = Number.parseInt(totalMatch[1], 10);
    const used = Number.parseInt(usedMatch[1], 10);
    const free = Number.parseInt(freeMatch[1], 10);

    if (Number.isFinite(total) && Number.isFinite(used) && Number.isFinite(free)) {
      return { free, used, total };
    }
  }

  return null;
}

async function readStorage(): Promise<StorageState> {
  try {
    const { stdout } = await execFileAsync("/usr/sbin/diskutil", ["apfs", "list"], {
      maxBuffer: 1024 * 1024,
      timeout: 5_000,
    });
    const parsed = parseDiskutil(stdout);
    if (parsed) return parsed;
  } catch (err) {
    logger.warn("storage", "diskutil apfs list failed", err);
  }
  return { free: 0, used: 0, total: 0 };
}

async function refresh(): Promise<StorageState> {
  state = await readStorage();
  return state;
}

export async function getStorage(): Promise<StorageState> {
  return state;
}

export async function refreshStorage(): Promise<StorageState> {
  await refresh();
  ipcMain.broadcast("storage:changed", state);
  return state;
}

export function startStoragePolling(): void {
  if (pollTimer) return;
  void refreshStorage().catch(() => {});
  pollTimer = setInterval(() => {
    void refreshStorage().catch(() => {});
  }, POLL_INTERVAL_MS);
}

export function stopStoragePolling(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

export function initStorageListeners(): void {
  if (listenersWired) return;
  listenersWired = true;
  // Placeholder hook for future instant-refresh triggers (e.g. mount events).
}
