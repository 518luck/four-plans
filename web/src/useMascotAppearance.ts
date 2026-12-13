import { useEffect, useState } from "react";
import { SKIN_NAMES, type BoopFaceSkin } from "boopface";
import {
  readExpressions,
  readExpressionRules,
  type ExpressionRules,
  type ExpressionSettings,
} from "./mascotExpressions";

export type MascotTheme = "light" | "dark";
type Skin = BoopFaceSkin | null;
export const DEFAULT_MASCOT_NAME = "多云";
const defaults: Record<MascotTheme, Skin> = { light: null, dark: "711" };
const keys = {
  light: "four-plans-mascot-skin-light",
  dark: "four-plans-mascot-skin-dark",
  name: "four-plans-mascot-name",
  rules: "four-plans-mascot-expression-rules",
  expressions: "four-plans-mascot-expressions",
  readAloud: "four-plans-mascot-read-aloud",
};

function readPreference(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function savePreference(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Keep the choice for this visit if browser storage is unavailable.
  }
}

function readSkin(theme: MascotTheme): Skin {
  const saved = readPreference(keys[theme]);
  if (saved === "original") return null;
  return SKIN_NAMES.find((id) => id === saved) ?? defaults[theme];
}

function readAppearance() {
  return {
    rules: readExpressionRules(readPreference(keys.rules)),
    expressions: readExpressions(readPreference(keys.expressions)),
    readAloud: readPreference(keys.readAloud) === "on",
    name: readPreference(keys.name)?.trim() || DEFAULT_MASCOT_NAME,
    skins: { light: readSkin("light"), dark: readSkin("dark") },
  };
}

export function useMascotAppearance() {
  const [appearance, setAppearance] = useState(readAppearance);

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === null || Object.values(keys).includes(event.key))
        setAppearance(readAppearance());
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  function selectSkin(theme: MascotTheme, skin: Skin) {
    setAppearance((current) => ({
      ...current,
      skins: { ...current.skins, [theme]: skin },
    }));
    savePreference(keys[theme], skin ?? "original");
  }

  function rename(value: string) {
    const name = value.trim() || DEFAULT_MASCOT_NAME;
    setAppearance((current) => ({ ...current, name }));
    savePreference(keys.name, name);
  }

  function setReadAloud(readAloud: boolean) {
    setAppearance((current) => ({ ...current, readAloud }));
    savePreference(keys.readAloud, readAloud ? "on" : "off");
  }

  function setExpressions(
    expressions: ExpressionSettings,
    rules: ExpressionRules = appearance.rules,
  ) {
    setAppearance((current) => ({ ...current, expressions, rules }));
    if (expressions !== appearance.expressions)
      savePreference(keys.expressions, JSON.stringify(expressions));
    if (rules !== appearance.rules)
      savePreference(keys.rules, JSON.stringify(rules));
  }

  return { ...appearance, selectSkin, rename, setReadAloud, setExpressions };
}

export type MascotAppearance = ReturnType<typeof useMascotAppearance>;
