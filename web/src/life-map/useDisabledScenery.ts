import { useEffect, useState } from "react";
import { choices, type Piece } from "./scenery";

const changed = "life-map-scenery-change";
const prefix = (username: string) =>
  "four-plans-scenery-off:" + encodeURIComponent(username) + ":";

export function setEnabled(username: string, id: Piece, enabled: boolean) {
  const key = prefix(username) + id;
  if (enabled) localStorage.removeItem(key);
  else localStorage.setItem(key, "1");
  window.dispatchEvent(new Event(changed));
}

export function useDisabledScenery(username: string) {
  const key = prefix(username);
  function read() {
    try {
      return new Set(
        choices.filter((id) => localStorage.getItem(key + id) === "1"),
      );
    } catch {
      return new Set<Piece>();
    }
  }
  const [disabled, setDisabled] = useState(read);
  useEffect(() => {
    const sync = (event: Event) => {
      if (
        event instanceof StorageEvent &&
        event.key &&
        !event.key.startsWith(key)
      )
        return;
      setDisabled(read());
    };
    window.addEventListener(changed, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(changed, sync);
      window.removeEventListener("storage", sync);
    };
  }, [key]);
  return disabled;
}
