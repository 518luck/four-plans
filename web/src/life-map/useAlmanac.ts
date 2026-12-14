import { useEffect, useState } from "react";
import type { Almanac } from "../../../shared/pmo";
import { ApiError, request } from "../api";

export function useAlmanac(onUnauthorized: () => void) {
  const [table, setTable] = useState<Almanac>({});
  const [status, setStatus] = useState<"checking" | "ready" | "error">(
    "checking",
  );
  useEffect(() => {
    let controller: AbortController;
    async function read() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      try {
        const dates = await request<Almanac>("/api/life-map/almanac", {
          signal,
        });
        if (signal.aborted) return;
        setTable(dates);
        setStatus("ready");
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setStatus("error");
      }
    }
    void read();
    window.addEventListener("focus", read);
    return () => {
      controller.abort();
      window.removeEventListener("focus", read);
    };
  }, [onUnauthorized]);
  return { table, year: Object.keys(table).at(-1), status };
}
