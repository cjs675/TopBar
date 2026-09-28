import { Outlet } from "@tanstack/react-router";
import * as React from "react";
import { useTheme } from "@glaze/core/hooks";

/**
 * Minimal root for the bar window. The bar (HomeView) owns its own chrome and
 * drag region, so we keep this transparent and chrome-free — the SplitView
 * shell and dev status badges from the template do not fit a 28px overlay.
 */
export function RootView() {
  useTheme();

  React.useEffect(() => {
    return () => {
      window.glazeAPI?.glaze?.ipc?.disconnect();
    };
  }, []);

  return (
    <div className="h-full w-full">
      <Outlet />
    </div>
  );
}
