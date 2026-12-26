import { savePreference } from "./localPreferences";
import { errorFields, logger } from "../../shared/logger.ts";
import { useEffect, useLayoutEffect, useState, type MouseEvent } from "react";
import { flushSync } from "react-dom";

export type Theme = "light" | "dark";
export type ThemeMode = Theme | "system";

export const themePalettes = {
  "four-plans": "四格计划",
  "base-vega": "Base Vega",
  "doom-64": "Doom 64",
} as const;

export type ThemePalette = keyof typeof themePalettes;

type ThemePreferences = {
  mode: ThemeMode;
  palettes: Record<Theme, ThemePalette>;
};

const modeKey = "four-plans-theme";
const paletteKeys = {
  light: "four-plans-palette-light",
  dark: "four-plans-palette-dark",
} as const;
const systemThemeQuery = "(prefers-color-scheme: dark)";
const defaults: ThemePreferences = {
  mode: "system",
  palettes: { light: "four-plans", dark: "four-plans" },
};

function readPalette(key: string): ThemePalette {
  const saved = localStorage.getItem(key);
  return saved && Object.hasOwn(themePalettes, saved)
    ? (saved as ThemePalette)
    : "four-plans";
}

function readPreferences(): ThemePreferences {
  try {
    const mode = localStorage.getItem(modeKey);
    return {
      mode: mode === "light" || mode === "dark" ? mode : defaults.mode,
      palettes: {
        light: readPalette(paletteKeys.light),
        dark: readPalette(paletteKeys.dark),
      },
    };
  } catch (error) {
    logger.warn({
      event: "storage.read_failed",
      area: "localStorage",
      ...errorFields(error),
    });
    return defaults;
  }
}

export function useThemePreferences() {
  const [{ mode, palettes }, setPreferences] = useState(readPreferences);
  const [systemTheme, setSystemTheme] = useState<Theme>(() =>
    matchMedia(systemThemeQuery).matches ? "dark" : "light",
  );
  const theme = mode === "system" ? systemTheme : mode;
  const palette = palettes[theme];

  useEffect(() => {
    const media = matchMedia(systemThemeQuery);
    const syncSystemTheme = () =>
      setSystemTheme(media.matches ? "dark" : "light");
    const syncPreferences = (event: StorageEvent) => {
      if (
        event.storageArea === localStorage &&
        (event.key === null ||
          event.key === modeKey ||
          event.key === paletteKeys.light ||
          event.key === paletteKeys.dark)
      ) {
        setPreferences(readPreferences());
      }
    };
    syncSystemTheme();
    media.addEventListener("change", syncSystemTheme);
    window.addEventListener("storage", syncPreferences);
    return () => {
      media.removeEventListener("change", syncSystemTheme);
      window.removeEventListener("storage", syncPreferences);
    };
  }, []);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.themeMode = mode;
    root.dataset.palette = palette;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute(
        "content",
        getComputedStyle(root).getPropertyValue("--background").trim(),
      );
  }, [theme, mode, palette]);

  function setMode(nextMode: ThemeMode) {
    savePreference(modeKey, nextMode);
    setPreferences((current) => ({ ...current, mode: nextMode }));
  }

  function chooseTheme(event: MouseEvent<HTMLElement>, nextTheme: Theme) {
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

  function setPalette(nextTheme: Theme, nextPalette: ThemePalette) {
    savePreference(paletteKeys[nextTheme], nextPalette);
    setPreferences((current) => ({
      ...current,
      palettes: { ...current.palettes, [nextTheme]: nextPalette },
    }));
  }

  function reset() {
    savePreference(modeKey, defaults.mode);
    savePreference(paletteKeys.light, defaults.palettes.light);
    savePreference(paletteKeys.dark, defaults.palettes.dark);
    setPreferences(defaults);
  }

  return { mode, theme, palettes, setMode, chooseTheme, setPalette, reset };
}
