import { ipcRenderer, contextBridge } from "@glaze/core/preload";

// @ts-ignore dev-only parity probes; in renderer/dev/ (excluded from scaffolded apps)
import { registerParityProbes } from "./dev/parity-preload.js";

type GlazeIpcEvent = {
  channel?: string;
  ports: MessagePort[];
};

type GlazeIpcListener = (event: GlazeIpcEvent, ...args: unknown[]) => void;

function toGlazeIpcEvent(event: { channel?: string }): GlazeIpcEvent {
  return {
    channel: event.channel,
    ports: [],
  };
}

function addGlazeIpcListener(
  channel: string,
  callback: GlazeIpcListener,
  once: boolean,
): () => void {
  const listener = (event: { channel?: string }, ...args: unknown[]) => {
    callback(toGlazeIpcEvent(event), ...args);
  };

  if (once) {
    ipcRenderer.once(channel, listener);
  } else {
    ipcRenderer.on(channel, listener);
  }

  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const glazeAPI = {
  glaze: {
    ipc: {
      invoke: <T = unknown>(channel: string, ...args: unknown[]): Promise<T> =>
        ipcRenderer.invoke(channel, ...args),

      send: (channel: string, ...args: unknown[]): void => ipcRenderer.send(channel, ...args),

      on: (channel: string, callback: GlazeIpcListener): (() => void) =>
        addGlazeIpcListener(channel, callback, false),

      once: (channel: string, callback: GlazeIpcListener): (() => void) =>
        addGlazeIpcListener(channel, callback, true),

      disconnect: (): void => ipcRenderer.disconnect(),
    },
  },
};

const preloadURL = new URL(window.location.href);

function exposeGlazeAPI(): void {
  contextBridge.exposeInMainWorld("glazeAPI", glazeAPI);
}

if (
  // eslint-disable-next-line no-undef
  process.env.GLAZE_DEV_HARNESS === "1" &&
  preloadURL.searchParams.get("glazeParityDefaultPendingStub") === "1"
) {
  window.setTimeout(exposeGlazeAPI, 200);
} else {
  exposeGlazeAPI();
}

// eslint-disable-next-line no-undef
if (process.env.GLAZE_DEV_HARNESS === "1") {
  registerParityProbes(contextBridge, ipcRenderer);
}

export type GlazeAPI = typeof glazeAPI;
