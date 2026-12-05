import { useCallback, useEffect, useState } from "react";
import {
  ColorWell,
  Field,
  FieldContent,
  FieldGroup,
  FieldLabel,
  FieldSet,
  Label,
  RadioGroup,
  RadioGroupItem,
  ScrollArea,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Slider,
  Switch,
  Text,
  Toolbar,
  ToolbarContent,
  ToolbarTitle,
  toast,
} from "@glaze/core/components";
import type { NativeThemeInfo } from "@glaze/core/ipc";

import {
  CENTER_GLYPHS,
  DEFAULT_SETTINGS,
  FONT_OPTIONS,
  THEME_PRESETS,
  getPreset,
  mergeSettings,
  type BarSettings,
} from "../main/bar-settings";

export function SettingsView() {
  const [settings, setSettings] = useState<BarSettings>(DEFAULT_SETTINGS);
  const [themeInfo, setThemeInfo] = useState<NativeThemeInfo | null>(null);
  const [loaded, setLoaded] = useState(false);

  // Close settings window on Escape, unless an interactive element is focused or a popover is open.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const el = document.activeElement;
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement ||
        (el instanceof HTMLElement && el.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector("[data-radix-popper-content-wrapper]")) return;
      event.preventDefault();
      window.glazeAPI.glaze.ipc.invoke("window:closeSettings");
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Load settings + subscribe to cross-window changes.
  useEffect(() => {
    let mounted = true;
    void window.glazeAPI.glaze.ipc
      .invoke<BarSettings>("settings:get")
      .then((raw) => {
        if (mounted) setSettings(mergeSettings(raw));
      })
      .catch(() => {})
      .finally(() => mounted && setLoaded(true));

    const unsubscribe = window.glazeAPI.glaze.ipc.on("settings:changed", (_event, raw) => {
      setSettings(mergeSettings(raw));
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  // Native theme (affects this settings window's chrome).
  const refreshThemeInfo = useCallback(async () => {
    try {
      const info = await window.glazeAPI.nativeTheme.getInfo();
      setThemeInfo(info);
    } catch (error) {
      toast.error(`Failed to get theme info: ${error}`);
    }
  }, []);

  useEffect(() => {
    void refreshThemeInfo();
  }, [refreshThemeInfo]);

  const handleThemeChange = useCallback(
    async (value: string) => {
      const source = value as "system" | "light" | "dark";
      try {
        await window.glazeAPI.nativeTheme.setThemeSource(source);
        await refreshThemeInfo();
      } catch (error) {
        toast.error(`Failed to set theme: ${error}`);
      }
    },
    [refreshThemeInfo],
  );

  // Send a patch to the backend (which persists + broadcasts back to us).
  const patch = useCallback((p: Partial<BarSettings>) => {
    setSettings((prev) => mergeSettings({ ...prev, ...p }));
    void window.glazeAPI.glaze.ipc.invoke("settings:set", p).catch(() => {});
  }, []);

  const setWidget = (key: keyof BarSettings["widgets"], value: boolean) => {
    patch({ widgets: { ...settings.widgets, [key]: value } });
  };

  const selectPreset = (id: string) => {
    const preset = getPreset(id);
    if (!preset) return;
    patch({
      themePreset: id,
      barColor: preset.barColor,
      textColor: preset.textColor,
      accentColor: preset.accentColor,
    });
  };

  const setColor = (key: "barColor" | "textColor" | "accentColor", value: string) => {
    patch({ [key]: value, themePreset: "custom" });
  };

  const isCustom = settings.themePreset === "custom";
  const displayBarColor = isCustom
    ? settings.barColor
    : (getPreset(settings.themePreset)?.barColor ?? settings.barColor);
  const displayTextColor = isCustom
    ? settings.textColor
    : (getPreset(settings.themePreset)?.textColor ?? settings.textColor);
  const displayAccent = isCustom
    ? settings.accentColor
    : (getPreset(settings.themePreset)?.accentColor ?? settings.accentColor);

  return (
    <ScrollArea
      toolbar={
        <Toolbar>
          <ToolbarContent>
            <ToolbarTitle>TopBar Settings</ToolbarTitle>
          </ToolbarContent>
        </Toolbar>
      }
    >
      <div className="px-4 flex flex-col gap-6 mb-8">
        {/* Appearance — controls this settings window's chrome */}
        <FieldSet title="Appearance">
          <FieldGroup>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="theme">Window theme</FieldLabel>
              </FieldContent>
              <RadioGroup
                value={themeInfo?.themeSource ?? "system"}
                onValueChange={handleThemeChange}
                orientation="horizontal"
              >
                <Label>
                  <RadioGroupItem value="system" /> Auto
                </Label>
                <Label>
                  <RadioGroupItem value="light" /> Light
                </Label>
                <Label>
                  <RadioGroupItem value="dark" /> Dark
                </Label>
              </RadioGroup>
            </Field>
          </FieldGroup>
        </FieldSet>

        {/* Bar colors */}
        <FieldSet title="Bar colors">
          <FieldGroup>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel>Preset</FieldLabel>
              </FieldContent>
              <Select value={settings.themePreset} onValueChange={selectPreset}>
                <SelectTrigger size="small" variant="transparent" className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {THEME_PRESETS.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="bar-color">Bar background</FieldLabel>
              </FieldContent>
              <ColorWell
                id="bar-color"
                aria-label="Bar background color"
                size="small"
                value={displayBarColor}
                onChange={(v) => setColor("barColor", v)}
              />
            </Field>

            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="text-color">Text</FieldLabel>
              </FieldContent>
              <ColorWell
                id="text-color"
                aria-label="Text color"
                size="small"
                value={displayTextColor}
                onChange={(v) => setColor("textColor", v)}
              />
            </Field>

            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="accent-color">Accent</FieldLabel>
                <Text color="tertiary" className="text-xs">
                  Charging &amp; low battery
                </Text>
              </FieldContent>
              <ColorWell
                id="accent-color"
                aria-label="Accent color"
                size="small"
                value={displayAccent}
                onChange={(v) => setColor("accentColor", v)}
              />
            </Field>
          </FieldGroup>
        </FieldSet>

        {/* Bar size */}
        <FieldSet title="Bar">
          <FieldGroup>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel>Font</FieldLabel>
              </FieldContent>
              <Select value={settings.fontFamily} onValueChange={(v) => patch({ fontFamily: v })}>
                <SelectTrigger size="small" variant="transparent" className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FONT_OPTIONS.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="bar-height">Bar height</FieldLabel>
              </FieldContent>
              <div className="flex items-center gap-3 w-48">
                <Slider
                  id="bar-height"
                  value={[settings.barHeight]}
                  min={20}
                  max={60}
                  step={1}
                  onValueChange={(v) => patch({ barHeight: v[0] ?? settings.barHeight })}
                  className="flex-1"
                />
                <Text color="secondary" className="tabular-nums w-8 text-right">
                  {settings.barHeight}
                </Text>
              </div>
            </Field>
          </FieldGroup>
        </FieldSet>

        {/* Widgets */}
        <FieldSet title="Widgets">
          <FieldGroup>
            <Field orientation="horizontal" label="Clock">
              <Switch
                checked={settings.widgets.clock}
                onCheckedChange={(v) => setWidget("clock", v)}
              />
            </Field>
            <Field
              orientation="horizontal"
              label="Seconds"
              description={!settings.widgets.clock ? "Enable Clock to use" : undefined}
              disabled={!settings.widgets.clock}
            >
              <Switch
                checked={settings.showSeconds}
                disabled={!settings.widgets.clock}
                onCheckedChange={(v) => patch({ showSeconds: v })}
              />
            </Field>
            <Field orientation="horizontal" label="24-hour time" disabled={!settings.widgets.clock}>
              <Switch
                checked={settings.use24Hour}
                disabled={!settings.widgets.clock}
                onCheckedChange={(v) => patch({ use24Hour: v })}
              />
            </Field>
            <Field orientation="horizontal" label="Date">
              <Switch
                checked={settings.widgets.date}
                onCheckedChange={(v) => setWidget("date", v)}
              />
            </Field>
            <Field orientation="horizontal" label="Battery">
              <Switch
                checked={settings.widgets.battery}
                onCheckedChange={(v) => setWidget("battery", v)}
              />
            </Field>
            <Field orientation="horizontal" label="Network">
              <Switch
                checked={settings.widgets.network}
                onCheckedChange={(v) => setWidget("network", v)}
              />
            </Field>
            <Field orientation="horizontal" label="Storage">
              <Switch
                checked={settings.widgets.storage}
                onCheckedChange={(v) => setWidget("storage", v)}
              />
            </Field>
            <Field orientation="horizontal" label="Center glyph">
              <Switch
                checked={settings.widgets.center}
                onCheckedChange={(v) => setWidget("center", v)}
              />
            </Field>
            <Field orientation="horizontal" label="Glyph" disabled={!settings.widgets.center}>
              <Select
                value={settings.centerGlyph}
                onValueChange={(v) => patch({ centerGlyph: v })}
                disabled={!settings.widgets.center}
              >
                <SelectTrigger size="small" variant="transparent" className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CENTER_GLYPHS.map((g) => (
                    <SelectItem key={g} value={g}>
                      {g}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </FieldGroup>
        </FieldSet>

        {!loaded && (
          <Text color="tertiary" className="text-xs">
            Loading settings…
          </Text>
        )}
      </div>
    </ScrollArea>
  );
}
