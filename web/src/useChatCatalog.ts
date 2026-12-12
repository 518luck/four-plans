import { useEffect, useState } from "react";
import { ApiError } from "./api";

export function useChatCatalog<T>(
  visible: boolean,
  load: (signal: AbortSignal) => Promise<T[]>,
  onUnauthorized: () => void,
) {
  const [items, setItems] = useState<T[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!visible || items !== null) return;
    const controller = new AbortController();
    setLoadError("");
    void load(controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setItems(result);
      },
      (error: Error) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setLoadError(error.message);
      },
    );
    return () => controller.abort();
  }, [visible, load, items, attempt, onUnauthorized]);

  return {
    items,
    setItems,
    loadError,
    retry: () => setAttempt((value) => value + 1),
  };
}
