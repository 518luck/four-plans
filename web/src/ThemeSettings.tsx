import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Button } from "@/components/ui/button";
import type { MouseEvent } from "react";
import { flushSync } from "react-dom";
import { Check } from "lucide-react";
import { Moon, Sun } from "./icons";
import {
  themePalettes,
  type Theme,
  type ThemePalette,
  type useThemePreferences,
} from "./useThemePreferences";
import "./theme-settings.css";

const themes = [
  { mode: "light", label: "浅色主题", Icon: Sun },
  { mode: "dark", label: "深色主题", Icon: Moon },
] as const;
const palettes = Object.keys(themePalettes) as ThemePalette[];

export default function ThemeSettings({
  mode,
  theme,
  palettes: selectedPalettes,
  setMode,
  setPalette,
  reset,
}: ReturnType<typeof useThemePreferences>) {
  function chooseTheme(event: MouseEvent<HTMLButtonElement>, nextTheme: Theme) {
    if (
      theme === nextTheme ||
      !document.startViewTransition ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setMode(nextTheme);
      return;
    }

    const { left, top, width, height } =
      event.currentTarget.getBoundingClientRect();
    const x = event.detail === 0 ? left + width / 2 : event.clientX;
    const y = event.detail === 0 ? top + height / 2 : event.clientY;
    const radius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );
    const { style } = document.documentElement;
    style.setProperty("--theme-reveal-origin", `${x}px ${y}px`);
    style.setProperty("--theme-reveal-radius", `${radius}px`);
    document.startViewTransition(() => flushSync(() => setMode(nextTheme)));
  }

  return (
    <div className="theme-settings">
      <div className="theme-settings-toolbar">
        <Label>
          外观模式
          <NativeSelect
            value={mode === "system" ? "system" : "custom"}
            onChange={(event) =>
              setMode(event.target.value === "system" ? "system" : theme)
            }
          >
            <NativeSelectOption value="system">跟随系统</NativeSelectOption>
            <NativeSelectOption value="custom">自定义</NativeSelectOption>
          </NativeSelect>
        </Label>
        <Button variant="outline" size="sm" type="button" onClick={reset}>
          恢复默认
        </Button>
      </div>

      <div className="theme-settings-grid">
        {themes.map(({ mode: cardTheme, label, Icon }) => {
          const selected = theme === cardTheme;
          const palette = selectedPalettes[cardTheme];
          return (
            <div
              className="theme-settings-card"
              key={cardTheme}
              data-active={selected}
            >
              <Button
                variant="ghost"
                type="button"
                className="theme-preview-button"
                aria-label={label}
                aria-pressed={selected}
                onClick={(event) => chooseTheme(event, cardTheme)}
              >
                <span className="theme-preview-heading">
                  <Icon size={17} aria-hidden="true" />
                  <span>{label}</span>
                  {selected && (
                    <span className="theme-preview-current">
                      <Check size={12} aria-hidden="true" /> 使用中
                    </span>
                  )}
                </span>
                <span
                  className="theme-preview-scene theme-sample"
                  data-theme={cardTheme}
                  data-palette={palette}
                  aria-hidden="true"
                >
                  <span className="theme-preview-sidebar">
                    <span />
                    <span />
                    <span />
                  </span>
                  <span className="theme-preview-workspace">
                    <span className="theme-preview-header">
                      <span />
                      <span />
                    </span>
                    <span className="theme-preview-plans">
                      <span />
                      <span />
                      <span />
                      <span />
                    </span>
                  </span>
                </span>
              </Button>

              <div className="theme-palette-row">
                <ToggleGroup
                  value={[palette]}
                  onValueChange={([next]) => {
                    const selected = palettes.find((option) => option === next);
                    if (selected) setPalette(cardTheme, selected);
                  }}
                  aria-label={`${label}配色`}
                  className="theme-palette-options"
                >
                  {palettes.map((option) => (
                    <ToggleGroupItem
                      value={option}
                      size="sm"
                      aria-label={`${label} · ${themePalettes[option]}`}
                      className="theme-palette-option"
                      key={option}
                      title={themePalettes[option]}
                    >
                      <span className="theme-swatch-frame" aria-hidden="true">
                        <span
                          className="theme-swatch theme-sample"
                          data-theme={cardTheme}
                          data-palette={option}
                        />
                      </span>
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <span className="theme-palette-name">
                  {themePalettes[palette]}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
