import { useEffect, useState } from "react";
import { SKIN_NAMES, type BoopFaceSkin } from "boopface";

type Theme = "light" | "dark";
type Skin = BoopFaceSkin | null;
const defaults: Record<Theme, Skin> = { light: null, dark: "711" };
const keys = {
  light: "four-plans-mascot-skin-light",
  dark: "four-plans-mascot-skin-dark",
};

function readSkin(theme: Theme): Skin {
  try {
    const saved = localStorage.getItem(keys[theme]);
    if (saved === "original") return null;
    return SKIN_NAMES.find((id) => id === saved) ?? defaults[theme];
  } catch {
    return defaults[theme];
  }
}

function readSkins() {
  return { light: readSkin("light"), dark: readSkin("dark") };
}

export function useMascotSkin(theme: Theme) {
  const [skins, setSkins] = useState(readSkins);

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (
        event.key === null ||
        event.key === keys.light ||
        event.key === keys.dark
      )
        setSkins(readSkins());
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  function selectSkin(skin: Skin) {
    setSkins((current) => ({ ...current, [theme]: skin }));
    try {
      localStorage.setItem(keys[theme], skin ?? "original");
    } catch {
      // Keep the choice for this visit if browser storage is unavailable.
    }
  }
  return { skin: skins[theme], selectSkin };
}
