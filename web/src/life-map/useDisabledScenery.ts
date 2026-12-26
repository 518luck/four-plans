import { errorFields, logger } from "../../../shared/logger.ts";
import { useEffect, useState } from "react";
import { effects, type Asset, type Effect } from "./sky";
import { regionalIds } from "./regions";
import { choices } from "./scenery";

const assets: Asset[] = [
  ...choices,
  ...regionalIds,
  ...(Object.keys(effects) as Effect[]),
];
const changed = "life-map-scenery-change";
const prefix = (username: string) =>
  "four-plans-scenery-off:" + encodeURIComponent(username) + ":";

export function setEnabled(username: string, id: Asset, enabled: boolean) {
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
        assets.filter((id) => localStorage.getItem(key + id) === "1"),
      );
    } catch (error) {
      logger.warn({
        event: "storage.read_failed",
        area: "localStorage",
        ...errorFields(error, [key]),
      });
      return new Set<Asset>();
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
