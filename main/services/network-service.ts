/**
 * Network service — reads macOS interface byte counters to derive up/down speed.
 *
 * `pmset` has no network equivalent, so we shell out to `/usr/sbin/netstat -ib`
 * (execFile, no shell interpolation) and diff the cumulative byte counters across
 * polls. There is a SINGLE backend timer (one `netstat` spawn per interval)
 * that refreshes the cache and broadcasts `network:changed` to every bar
 * window — renderers never poll.
 *
 * Two details that make or break correctness:
 *
 * 1. Interface selection. `netstat -ib` emits interfaces in link-index order,
 *    not activity order, and a Mac has many idle `en*` ports (Thunderbolt,
 *    unused NICs) that are permanently zero. Picking "the first en*" reads a
 *    dead port and reports 0 B/s forever. We resolve the interface that owns
 *    the default route instead — the one actually carrying traffic.
 *
 * 2. Counter resets. Cumulative counters are unsigned and wrap on 32-bit
 *    boundaries, and switching networks moves traffic to a different interface
 *    whose counters are *lower*. Either case makes the naive delta negative. We
 *    treat that as a baseline reset (re-baseline, report 0) rather than
 *    clamping, so the widget recovers on the next tick instead of sticking.
 *
 * The resolved interface is cached and only re-resolved when a counter goes
 * backwards, so the extra `route` spawn happens on network changes — not on
 * every tick.
 */

import { execFile } from "child_process";
import { promisify } from "util";

import { ipcMain, logger } from "@glaze/core/backend";

const execFileAsync = promisify(execFile);

export interface NetworkState {
  /** Download throughput in bytes/second. */
  downloadSpeed: number;
  /** Upload throughput in bytes/second. */
  uploadSpeed: number;
}

/** Poll cadence. 2s keeps the readout responsive without meaningful CPU cost. */
const POLL_INTERVAL_MS = 2_000;

/**
 * Broadcast threshold. Speeds are quantized before comparison so that changes
 * too small to alter the rendered string ("1.2 MB/s") don't wake every bar
 * window and trigger a re-render. This is the single largest saving in this
 * service — idle networks generate no broadcasts at all.
 */
const BROADCAST_EPSILON_DOWNLOAD = 512;
const BROADCAST_EPSILON_UPLOAD = 512;

let state: NetworkState = { downloadSpeed: 0, uploadSpeed: 0 };
let pollTimer: NodeJS.Timeout | null = null;

/** Interface currently believed to own the default route. */
let activeInterface: string | null = null;
/** True once we have a usable previous sample to diff against. */
let hasBaseline = false;
let lastBytesIn = 0;
let lastBytesOut = 0;
let lastSampleAt = 0;

function parseCounters(
  stdout: string,
  iface: string,
): { bytesIn: number; bytesOut: number } | null {
  // Column layout from the `netstat -ib` header:
  //   Name Mtu Network Address Ipkts Ierrs Ibytes Opkts Oerrs Obytes Coll
  //                          ^0   ^1   ^2      ^3    ^4    ^5    ^6   ^7    ^8
  // Scanning the lines and splitting on runs of whitespace keeps this aligned
  // with the header rather than hand-counted capture groups.
  //
  // Only the <Link#N> row is considered: it always carries a non-empty Address
  // (the hardware MAC), so every column is populated. `netstat` repeats an
  // interface once per address family (link / IPv4 / IPv6) with identical
  // cumulative totals, and IPv6 rows render the counters as "-" — taking the
  // first match keeps the numbers single-counted and always numeric.
  for (const line of stdout.split("\n")) {
    const fields = line.trim().split(/\s+/);
    if (fields.length < 11) continue;
    if (fields[0] !== iface) continue;
    if (!fields[2].startsWith("<Link#")) continue;

    const bytesIn = Number.parseInt(fields[6], 10);
    const bytesOut = Number.parseInt(fields[9], 10);
    if (!Number.isFinite(bytesIn) || !Number.isFinite(bytesOut)) continue;
    return { bytesIn, bytesOut };
  }
  return null;
}

/** Ask the routing table which interface carries default traffic. */
async function resolveDefaultInterface(): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync("/sbin/route", ["-n", "get", "default"], {
      maxBuffer: 64 * 1024,
      timeout: 3_000,
    });
    const match = stdout.match(/^\s*interface:\s*(\S+)\s*$/m);
    return match ? match[1] : null;
  } catch (err) {
    logger.warn("network", "route -n get default failed", err);
    return null;
  }
}

async function readCounters(): Promise<{ bytesIn: number; bytesOut: number } | null> {
  try {
    const { stdout } = await execFileAsync("/usr/sbin/netstat", ["-ib"], {
      maxBuffer: 1024 * 1024,
      timeout: 5_000,
    });
    if (!activeInterface) {
      activeInterface = await resolveDefaultInterface();
      if (!activeInterface) return null;
    }
    return parseCounters(stdout, activeInterface);
  } catch (err) {
    logger.warn("network", "netstat -ib failed", err);
    return null;
  }
}

function quantize(speed: number, epsilon: number): number {
  // Round to the nearest display increment so sub-visible changes collapse.
  return Math.round(speed / epsilon) * epsilon;
}

async function refresh(): Promise<NetworkState> {
  const counters = await readCounters();
  if (!counters) return state;

  const now = Date.now();

  if (hasBaseline) {
    const elapsedSec = (now - lastSampleAt) / 1000;
    // Counters never move backwards within one interface unless the interface
    // itself was replaced or the network switched. Re-resolve the route and
    // re-baseline rather than reporting a clamped zero forever.
    if (counters.bytesIn < lastBytesIn || counters.bytesOut < lastBytesOut) {
      activeInterface = null;
      hasBaseline = false;
      state = { downloadSpeed: 0, uploadSpeed: 0 };
    } else if (elapsedSec > 0) {
      const download = (counters.bytesIn - lastBytesIn) / elapsedSec;
      const upload = (counters.bytesOut - lastBytesOut) / elapsedSec;
      state = {
        downloadSpeed: quantize(Math.max(0, download), BROADCAST_EPSILON_DOWNLOAD),
        uploadSpeed: quantize(Math.max(0, upload), BROADCAST_EPSILON_UPLOAD),
      };
    }
  }

  lastBytesIn = counters.bytesIn;
  lastBytesOut = counters.bytesOut;
  lastSampleAt = now;
  hasBaseline = true;

  return state;
}

function differs(a: NetworkState, b: NetworkState): boolean {
  return a.downloadSpeed !== b.downloadSpeed || a.uploadSpeed !== b.uploadSpeed;
}

export async function getNetwork(): Promise<NetworkState> {
  return state;
}

export async function refreshNetwork(): Promise<NetworkState> {
  const previous = state;
  const next = await refresh();
  if (differs(previous, next)) {
    ipcMain.broadcast("network:changed", next);
  }
  return next;
}

export function startNetworkPolling(): void {
  if (pollTimer) return;
  void refreshNetwork().catch(() => {});
  pollTimer = setInterval(() => {
    void refreshNetwork().catch(() => {});
  }, POLL_INTERVAL_MS);
}

export function stopNetworkPolling(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}
