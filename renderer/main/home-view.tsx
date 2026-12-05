/**
 * TopBar — the widget bar rendered at the top of every display.
 *
 * A frameless, transparent, always-on-top window draws an opaque bar with the
 * user's chosen colors. It shows date, time, and battery percentage (each
 * toggleable), plus a gear button that opens the Settings window. Right-click
 * the gear for a Settings/Quit context menu. State is owned by the backend and
 * synced here via the `settings:changed` broadcast.
 */

import { useCallback, useEffect, useState, type MouseEvent as ReactMouseEvent } from "react";
import {
  Settings as SettingsIcon,
  BatteryCharging,
  BatteryLow,
  BatteryMedium,
  BatteryFull,
  Battery,
  ArrowDown,
  ArrowUp,
} from "lucide-react";

import {
  DEFAULT_SETTINGS,
  fontStack,
  getPreset,
  mergeSettings,
  type BarSettings,
} from "./bar-settings";

interface BatteryState {
  percent: number | null;
  charging: boolean;
  present: boolean;
}

interface NetworkState {
  downloadSpeed: number;
  uploadSpeed: number;
}

interface StorageState {
  free: number;
  used: number;
  total: number;
}

const EMPTY_BATTERY: BatteryState = { percent: null, charging: false, present: false };
const EMPTY_NETWORK: NetworkState = { downloadSpeed: 0, uploadSpeed: 0 };
const EMPTY_STORAGE: StorageState = { free: 0, used: 0, total: 0 };

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function useSettings(): [BarSettings, (patch: Partial<BarSettings>) => void] {
  const [settings, setSettings] = useState<BarSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    let mounted = true;
    void window.glazeAPI.glaze.ipc
      .invoke<BarSettings>("settings:get")
      .then((raw) => {
        if (mounted) setSettings(mergeSettings(raw));
      })
      .catch(() => {});

    const unsubscribe = window.glazeAPI.glaze.ipc.on("settings:changed", (_event, raw) => {
      setSettings(mergeSettings(raw));
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const update = useCallback((patch: Partial<BarSettings>) => {
    void window.glazeAPI.glaze.ipc.invoke("settings:set", patch).catch(() => {});
  }, []);

  return [settings, update];
}

function useBattery(enabled: boolean): BatteryState {
  const [battery, setBattery] = useState<BatteryState>(EMPTY_BATTERY);

  useEffect(() => {
    if (!enabled) {
      setBattery(EMPTY_BATTERY);
      return;
    }

    let mounted = true;
    // One initial fetch; all further updates come from the backend's single
    // `battery:changed` broadcast (driven by one 60s timer + power events).
    void window.glazeAPI.glaze.ipc
      .invoke<BatteryState>("battery:get")
      .then((state) => {
        if (mounted) setBattery(state);
      })
      .catch(() => {});

    const unsubscribe = window.glazeAPI.glaze.ipc.on("battery:changed", (_event, state) => {
      setBattery(state as BatteryState);
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [enabled]);

  return battery;
}

function useNetwork(enabled: boolean): NetworkState {
  const [network, setNetwork] = useState<NetworkState>(EMPTY_NETWORK);

  useEffect(() => {
    if (!enabled) {
      setNetwork(EMPTY_NETWORK);
      return;
    }

    let mounted = true;
    void window.glazeAPI.glaze.ipc
      .invoke<NetworkState>("network:get")
      .then((state) => {
        if (mounted) setNetwork(state);
      })
      .catch(() => {});

    const unsubscribe = window.glazeAPI.glaze.ipc.on("network:changed", (_event, state) => {
      setNetwork(state as NetworkState);
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [enabled]);

  return network;
}

function useStorage(enabled: boolean): StorageState {
  const [storage, setStorage] = useState<StorageState>(EMPTY_STORAGE);

  useEffect(() => {
    if (!enabled) {
      setStorage(EMPTY_STORAGE);
      return;
    }

    let mounted = true;
    void window.glazeAPI.glaze.ipc
      .invoke<StorageState>("storage:get")
      .then((state) => {
        if (mounted) setStorage(state);
      })
      .catch(() => {});

    const unsubscribe = window.glazeAPI.glaze.ipc.on("storage:changed", (_event, state) => {
      setStorage(state as StorageState);
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [enabled]);

  return storage;
}

/**
 * Clock hook. When seconds are shown we tick every 1s. Otherwise we align the
 * first tick to the next minute boundary and then tick every 60s, so an idle
 * bar wakes roughly once per minute instead of 60 times.
 */
function useClock(showSeconds: boolean): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (showSeconds) {
      const id = window.setInterval(() => setNow(new Date()), 1000);
      return () => window.clearInterval(id);
    }

    let timeoutId = 0;
    let intervalId = 0;
    const msToNextMinute = 60_000 - (Date.now() % 60_000);
    timeoutId = window.setTimeout(() => {
      setNow(new Date());
      intervalId = window.setInterval(() => setNow(new Date()), 60_000);
    }, msToNextMinute);

    return () => {
      window.clearTimeout(timeoutId);
      window.clearInterval(intervalId);
    };
  }, [showSeconds]);

  return now;
}

function formatTime(now: Date, use24Hour: boolean, showSeconds: boolean): string {
  const h24 = now.getHours();
  const h = use24Hour ? h24 : h24 % 12 || 12;
  let time = `${pad(h)}:${pad(now.getMinutes())}`;
  if (showSeconds) time += `:${pad(now.getSeconds())}`;
  if (!use24Hour) time += ` ${h24 >= 12 ? "PM" : "AM"}`;
  return time;
}

function formatDate(now: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(now);
}

function formatSpeed(bytesPerSec: number): string {
  if (bytesPerSec < 1024) return `${Math.round(bytesPerSec)} B/s`;
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function NetworkWidget({ network }: { network: NetworkState }) {
  return (
    <div className="no-drag flex items-center gap-2.5">
      <div className="flex items-center gap-1.5">
        <ArrowDown className="shrink-0" size={13} strokeWidth={2} />
        <span className="tabular-nums">{formatSpeed(network.downloadSpeed)}</span>
      </div>
      <span className="shrink-0 opacity-30" aria-hidden="true">
        |
      </span>
      <div className="flex items-center gap-1.5">
        <ArrowUp className="shrink-0" size={13} strokeWidth={2} />
        <span className="tabular-nums">{formatSpeed(network.uploadSpeed)}</span>
      </div>
    </div>
  );
}

function StorageWidget({ storage }: { storage: StorageState }) {
  const usedPct = storage.total > 0 ? Math.round((storage.used / storage.total) * 100) : 0;
  return (
    <div className="no-drag flex items-center gap-1.5 shrink-0 min-w-0">
      <span className="tabular-nums truncate">{`F: ${formatBytes(storage.free)}`}</span>
      <span className="shrink-0 opacity-30" aria-hidden="true">
        |
      </span>
      <span className="tabular-nums truncate">{`U: ${formatBytes(storage.used)}`}</span>
      <span className="shrink-0 opacity-15 text-xs ml-1">
        {usedPct}%
      </span>
    </div>
  );
}

function BatteryWidget({ battery, settings }: { battery: BatteryState; settings: BarSettings }) {
  if (!battery.present || battery.percent === null) return null;

  const low = battery.percent < 20 && !battery.charging;
  const color = battery.charging || low ? settings.accentColor : settings.textColor;

  let Icon: typeof Battery = Battery;
  if (battery.charging) Icon = BatteryCharging;
  else if (battery.percent >= 90) Icon = BatteryFull;
  else if (battery.percent >= 50) Icon = BatteryMedium;
  else if (battery.percent < 20) Icon = BatteryLow;

  return (
    <div className="no-drag flex items-center gap-1.5" style={{ color }}>
      <Icon className="shrink-0" size={13} strokeWidth={2} />
      <span className="tabular-nums">{battery.percent}%</span>
    </div>
  );
}

export function HomeView() {
  const [settings] = useSettings();
  const now = useClock(settings.showSeconds);
  const battery = useBattery(settings.widgets.battery);
  const network = useNetwork(settings.widgets.network);
  const storage = useStorage(settings.widgets.storage);

  // Apply the active preset's colors unless the user is on "custom".
  const preset = getPreset(settings.themePreset);
  const barColor =
    settings.themePreset === "custom" ? settings.barColor : (preset?.barColor ?? settings.barColor);
  const textColor =
    settings.themePreset === "custom"
      ? settings.textColor
      : (preset?.textColor ?? settings.textColor);
  const accentColor =
    settings.themePreset === "custom"
      ? settings.accentColor
      : (preset?.accentColor ?? settings.accentColor);
  const effectiveSettings: BarSettings = { ...settings, barColor, textColor, accentColor };

  const openSettings = useCallback(() => {
    void window.glazeAPI.glaze.ipc.invoke("window:openSettings").catch(() => {});
  }, []);

  const showContextMenu = useCallback((event: ReactMouseEvent) => {
    event.preventDefault();
    void window.glazeAPI.glaze.ipc.invoke("bar:showContextMenu").catch(() => {});
  }, []);

  const fontSize = Math.max(11, Math.min(15, Math.round(settings.barHeight * 0.5)));

  const showClock = settings.widgets.clock;
  const showDate = settings.widgets.date;
  const showBattery = settings.widgets.battery && battery.present;
  const showNetwork = settings.widgets.network;
  const showStorage = settings.widgets.storage;
  const showCenter = settings.widgets.center;
  const hasLeft = showClock || showDate;

  return (
    <div
      className="drag-region relative h-full w-full flex items-center justify-between select-none overflow-hidden"
      style={{
        background: barColor,
        color: textColor,
        fontSize,
        fontFamily: fontStack(settings.fontFamily),
        paddingLeft: 14,
        paddingRight: 10,
        borderBottom: `1px solid ${accentColor}22`,
      }}
      onContextMenu={showContextMenu}
    >
      {/* Center position: storage widget or center glyph. Absolutely positioned so it stays
          centered regardless of left/right group widths. */}
      {showStorage ? (
        <span
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 truncate"
          style={{ maxWidth: "50%" }}
          aria-hidden="true"
        >
          <StorageWidget storage={storage} />
        </span>
      ) : showCenter && (
        <span
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 truncate opacity-80"
          style={{ maxWidth: "30%" }}
          aria-hidden="true"
        >
          {settings.centerGlyph}
        </span>
      )}

      {/* Left group: date + clock */}
      <div className="flex items-center gap-2.5 min-w-0">
        {showDate && <span className="shrink-0 truncate">{formatDate(now)}</span>}
        {showDate && showClock && (
          <span className="shrink-0 opacity-30" aria-hidden="true">
            |
          </span>
        )}
        {showClock && (
          <span className="shrink-0 tabular-nums font-medium">
            {formatTime(now, settings.use24Hour, settings.showSeconds)}
          </span>
        )}
      </div>

      {/* Right group: network + battery + gear */}
      <div className="flex items-center gap-2.5 min-w-0">
        {showNetwork && <NetworkWidget network={network} />}
        {showNetwork && showBattery && (
          <span className="shrink-0 opacity-30" aria-hidden="true">
            |
          </span>
        )}
        {showBattery && <BatteryWidget battery={battery} settings={effectiveSettings} />}
        {hasLeft || showBattery || showNetwork ? (
          <span className="shrink-0 opacity-30" aria-hidden="true">
            |
          </span>
        ) : null}
        <button
          type="button"
          className="no-drag shrink-0 flex items-center justify-center rounded-md transition-colors"
          style={{ color: textColor, width: 22, height: 22 }}
          onClick={openSettings}
          onContextMenu={showContextMenu}
          aria-label="TopBar settings"
          title="Settings"
        >
          <SettingsIcon size={14} strokeWidth={2} />
        </button>
      </div>
    </div>
  );
}
