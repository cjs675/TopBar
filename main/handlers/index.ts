/**
 * Handler Registration
 *
 * Register all your IPC handlers here
 */

import * as path from "path";
import { fileURLToPath } from "url";

import { app, ipcMain, logger, Menu, screen } from "@glaze/core/backend";

import { getSettingsWindow, openSettingsWindow } from "../windows/settings-window.js";
import { relayoutBarWindows } from "../windows/bar-windows.js";
import { loadSettings, saveSettings } from "../services/settings-service.js";
import { getBattery, startBatteryPolling } from "../services/battery-service.js";
import { getNetwork, startNetworkPolling } from "../services/network-service.js";
import { getStorage, startStoragePolling } from "../services/storage-service.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function registerHandlers(): void {
  logger.info("handlers", "Registering IPC handlers...");

  // ── Settings ─────────────────────────────────────────────────────────
  ipcMain.handle("settings:get", async () => {
    return await loadSettings();
  });

  ipcMain.handle("settings:set", async (_event, patch: unknown) => {
    const next = await saveSettings(patch);
    // Bar height may have changed — resize/reposition all bar windows.
    relayoutBarWindows();
    return next;
  });

  // ── Battery ──────────────────────────────────────────────────────────
  // One shared 60s timer + instant plug/unplug refresh; renderers only subscribe.
  startBatteryPolling();
  ipcMain.handle("battery:get", async () => {
    return await getBattery();
  });

  // ── Network ──────────────────────────────────────────────────────────
  // One shared 2s timer; renderers only subscribe.
  startNetworkPolling();
  ipcMain.handle("network:get", async () => {
    return await getNetwork();
  });

  // ── Storage ──────────────────────────────────────────────────────────
  // One shared 30s timer; storage changes slowly; renderers only subscribe.
  startStoragePolling();
  ipcMain.handle("storage:get", async () => {
    return await getStorage();
  });

  // ── Settings window ──────────────────────────────────────────────────
  ipcMain.handle("window:openSettings", async () => {
    await openSettingsWindow();
  });

  ipcMain.handle("window:closeSettings", async () => {
    getSettingsWindow()?.close();
  });

  // ── Bar context menu (Settings… / Quit) ───────────────────────────────
  ipcMain.handle("bar:showContextMenu", async () => {
    const menu = Menu.buildFromTemplate([
      {
        label: "Settings…",
        click: async () => {
          await openSettingsWindow();
        },
      },
      { type: "separator" },
      {
        label: "Quit TopBar",
        accelerator: "Command+Q",
        click: () => {
          app.quit();
        },
      },
    ]);
    const { x, y } = screen.getCursorScreenPoint();
    menu.popup({ x, y });
  });

  // Return the .glaze project path (used for deep links back to the host)
  ipcMain.handle("app:getProjectPath", async () => {
    return path.join(__dirname, "..", "..");
  });

  logger.info("handlers", "✓ IPC handlers registered");
}
