import React from "react";
import ReactDOM from "react-dom/client";
import { HomeView } from "./home-view";
import "../styles.css";
import { initLogging } from "@glaze/core/utils";

declare const __APP_DISPLAY_NAME__: string | undefined;

initLogging();

document.title = __APP_DISPLAY_NAME__ || document.title;

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element not found");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <HomeView />
  </React.StrictMode>,
);

// Hot Module Replacement (HMR) support
if (import.meta.hot) {
  import.meta.hot.accept();
}
