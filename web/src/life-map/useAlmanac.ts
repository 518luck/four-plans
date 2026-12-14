import { useEffect, useState } from "react";
import { ApiError, request } from "../api";
import { almanac } from "./almanacData";
import { type Almanac, appendEdition } from "./annualAlmanac";

const cacheKey = (year: number) => "four-plans-pmo:" + year;
const lastYear = (table: Almanac) => Number(Object.keys(table).at(-1));

function cachedTable() {
  let table = almanac;
  try {
    for (let year = lastYear(table); ; year++) {
      const text = localStorage.getItem(cacheKey(year));
      if (!text) break;
      table = appendEdition(table, year, text);
    }
  } catch {
    // Re-fetch from the first missing or invalid edition.
  }
  return table;
}

async function readEdition(data: ArrayBuffer) {
  const [pdf, { default: worker }] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = worker;
  const task = pdf.getDocument({ data, cMapUrl: "/pdfjs/cmaps/" });
  try {
    const doc = await task.promise;
    let text = "";
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const { items } = await page.getTextContent();
      for (const item of items) if ("str" in item) text += item.str;
    }
    return text.replace(/\s/g, "");
  } finally {
    await task.destroy();
  }
}

export function useAlmanac(onUnauthorized: () => void) {
  const [table, setTable] = useState(cachedTable);
  const [status, setStatus] = useState<"checking" | "ready" | "error">(
    "checking",
  );
  const year = lastYear(table);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function sync() {
      try {
        const data = await request<ArrayBuffer | undefined>(
          "/api/life-map/almanac?year=" + year,
          { signal },
          (response) => response.arrayBuffer(),
        );
        if (signal.aborted) return;
        if (!data) {
          setStatus("ready");
          return;
        }
        setStatus("checking");
        const text = await readEdition(data);
        if (signal.aborted) return;
        const updated = appendEdition(table, year, text);
        try {
          localStorage.setItem(cacheKey(year), text);
        } catch {
          // The verified dates still work in this tab when storage is disabled.
        }
        setTable(updated);
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setStatus("error");
      }
    }
    void sync();
    const timer = setInterval(sync, 6 * 60 * 60 * 1000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [table, year, onUnauthorized]);
  return { table, year, status };
}
