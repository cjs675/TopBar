// Main process entry point - Node.js backend for TopBar.
//
// TopBar is an accessory (Dock-less) app that renders a lightweight widget bar
// at the very top of every display. The glaze CLI runtime handles all framework
// wiring (IPC server, native bridge, lifecycle, signal handlers) before this
// file runs; this entry point uses only APIs.

import { app, Menu, logger, screen, initDevToolsButtonState } from "@glaze/core/backend";

import { registerHandlers } from "./handlers/index.js";
import { openSettingsWindow } from "./windows/settings-window.js";
import { createBarWindows, relayoutBarWindows, destroyBarWindows } from "./windows/bar-windows.js";
import { stopBatteryPolling } from "./services/battery-service.js";
import { stopNetworkPolling } from "./services/network-service.js";
import { stopStoragePolling } from "./services/storage-service.js";

// ── IPC Handlers ──────────────────────────────────────────────────────
// ipcMain is already wired to the IPC server by the runtime bootstrap.
registerHandlers();

// ── Dev-only parity harness ───────────────────────────────────────────
type DevHarness = {
  applyParityScenarioStartup(): void;
  runParityAutotestIfRequested(): Promise<void>;
};
type AppAiDevHarness = {
  runAppAiAutotest(): Promise<void>;
};
let devHarness: DevHarness | null = null;
let appAiDevHarness: AppAiDevHarness | null = null;
if (process.env.GLAZE_DEV_HARNESS === "1") {
  // @ts-ignore dev-only harness; present only in the template, excluded from scaffolded apps
  devHarness = (await import("./dev/parity-autotest.js")) as DevHarness;
  devHarness.applyParityScenarioStartup();
  // @ts-ignore dev-only harness; present only in the template, excluded from scaffolded apps
  appAiDevHarness = (await import("./dev/app-ai-autotest.js")) as AppAiDevHarness;
}

// ── Application menu ──────────────────────────────────────────────────
async function setupApplicationMenu() {
  await initDevToolsButtonState();
  const menu = Menu.buildFromTemplate([
    {
      label: "TopBar",
      submenu: [
        { role: "about" },
        { type: "separator" },
        {
          label: "Settings…",
          icon: "gearshape",
          accelerator: "Command+,",
          click: async () => await openSettingsWindow(),
        },
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    { role: "fileMenu" },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
  ]);
  Menu.setApplicationMenu(menu);
  logger.info("main", "Application menu configured with Settings");
}

// ── Lifecycle events ──────────────────────────────────────────────────
app.on("window-all-closed", () => {
  // Accessory app: keep running with no windows. The bar windows are
  // always-on-top overlays, so this rarely fires; if it does, recreate bars.
});

app.on("activate", () => {
  // Stay Dock-less even if macOS tries to show the Dock on activate.
  app.dock.hide();
  if (screen.getAllDisplays().length > 0) {
    void createBarWindows();
  }
});

app.on("before-quit", () => {
  logger.info("main", "App before-quit, cleaning up...");
  stopBatteryPolling();
  stopNetworkPolling();
  stopStoragePolling();
  destroyBarWindows();
});

// ── App ready ─────────────────────────────────────────────────────────
const startTime = Date.now();
logger.info("main", "⏱️ [COLD_START] Waiting for app ready...", {
  timestamp: new Date().toISOString(),
});

app.whenReady().then(async () => {
  // Accessory app: no Dock icon or Cmd+Tab tile.
  app.dock.hide();

  await devHarness?.runParityAutotestIfRequested();
  await appAiDevHarness?.runAppAiAutotest();

  await setupApplicationMenu();

  // Recreate/reposition bars when the display layout changes.
  screen.on("display-added", () => relayoutBarWindows());
  screen.on("display-removed", () => relayoutBarWindows());
  screen.on("display-metrics-changed", () => relayoutBarWindows());

  await createBarWindows();

  const readyEnd = Date.now();
  logger.info("main", "⏱️ [COLD_START] TopBar ready", {
    timestamp: new Date().toISOString(),
    duration_ms: readyEnd - startTime,
  });
});
