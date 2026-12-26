import { errorFields, logger } from "../../shared/logger.ts";

type StorageArea = "localStorage" | "sessionStorage";

export function readPreference(
  key: string,
  area: StorageArea = "localStorage",
) {
  try {
    return globalThis[area]?.getItem(key);
  } catch (error) {
    logger.warn({
      event: "storage.read_failed",
      area,
      ...errorFields(error, [key]),
    });
    return null;
  }
}

export function savePreference(
  key: string,
  value: string | null,
  area: StorageArea = "localStorage",
) {
  try {
    const storage = globalThis[area];
    if (!storage) return false;
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
    return true;
  } catch (error) {
    // Keys may contain usernames. Keep the choice in memory for this visit.
    logger.warn({
      event: value === null ? "storage.remove_failed" : "storage.write_failed",
      area,
      ...errorFields(error, value === null ? [key] : [key, value]),
    });
    return false;
  }
}
