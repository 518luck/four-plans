import { readUpstreamJson, upstreamDetails, upstreamError } from "./upstream";
import { HttpError } from "./domain";
import {
  almanacSource,
  annualEditions,
  type Almanac,
} from "../../shared/pmo.ts";
import { almanac } from "./almanacData.ts";
import { appendEdition } from "./annualAlmanac.ts";
import type { Env } from "./http";

const firstMissing = Number(Object.keys(almanac).at(-1));

export async function readAlmanac(db: Pick<D1Database, "prepare">) {
  const { results } = await db
    .prepare(
      "SELECT dates_json FROM life_map_almanac WHERE year >= ? ORDER BY year",
    )
    .bind(firstMissing)
    .all<{ dates_json: string }>();
  const table: Almanac = { ...almanac };
  for (const row of results) Object.assign(table, JSON.parse(row.dates_json));
  return table;
}

// PDF.js runs in Cloudflare Browser Run, outside the scheduled Worker's CPU budget.
// Only the public PDF and our own static PDF.js modules enter the isolated page.
async function editionText(env: Env, bytes: Uint8Array) {
  const assets = new URL("/pdfjs/", env.PUBLIC_ORIGIN).href;
  const response = await env.BROWSER.quickAction("content", {
    html: `<!doctype html><body><script type="module">
      import {getDocument} from "${assets}pdf.min.mjs";
      import "${assets}pdf.worker.min.mjs";
      const doc = await getDocument({data: Uint8Array.fromBase64("${bytes.toBase64()}")}).promise;
      let text = "";
      for (let i = 1; i <= doc.numPages; i++) {
        const {items} = await (await doc.getPage(i)).getTextContent();
        for (const item of items) text += item.str || "";
      }
      document.body.textContent = text;
      document.body.id = "almanac";
    </script>`,
    waitForSelector: { selector: "#almanac", timeout: 30000 },
  });
  if (!response.ok)
    throw new HttpError(
      502,
      "云端解析历书失败 " + response.status,
      "almanac_failed",
      await upstreamError(response),
    );
  const { data, raw } =
    await readUpstreamJson<BrowserRunContentSuccessResponse>(
      response,
      502,
      "云端解析历书失败",
      "almanac_failed",
    );
  const result = data?.result;
  const text = /<body id="almanac">([^<]+)<\/body>/.exec(result)?.[1];
  if (!text)
    throw new HttpError(
      502,
      "未读取到历书正文",
      "almanac_failed",
      upstreamDetails(response, result ? undefined : raw),
    );
  return text;
}

export async function syncAlmanac(env: Env) {
  const known = await readAlmanac(env.DB);
  const year = Number(Object.keys(known).at(-1));
  const options = {
    redirect: "manual",
    signal: AbortSignal.timeout(30000),
  } as const;
  const index = await fetch(almanacSource, options);
  if (!index.ok)
    throw new HttpError(
      502,
      "读取历书目录失败 " + index.status,
      "almanac_failed",
      await upstreamError(index),
    );
  const files = annualEditions(await index.text());
  const file = files.get(year);
  if (!file) {
    if (year <= Math.max(...files.keys()))
      throw new Error("历书目录缺少 " + year + " 年");
    return;
  }
  const url = new URL(file, almanacSource);
  const pdf = await fetch(url, options);
  if (
    !pdf.ok ||
    !pdf.headers.get("Content-Type")?.startsWith("application/pdf")
  )
    throw new HttpError(
      502,
      "下载历书失败 " + year,
      "almanac_failed",
      await upstreamError(pdf),
    );
  const text = await editionText(env, await pdf.bytes());
  const updated = appendEdition(known, year, text);
  const dates = { [year]: updated[year], [year + 1]: updated[year + 1] };
  await env.DB.prepare(
    `INSERT INTO life_map_almanac(year, dates_json, source, synced_at)
     VALUES (?, ?, ?, ?) ON CONFLICT(year) DO NOTHING`,
  )
    .bind(year, JSON.stringify(dates), url.href, new Date().toISOString())
    .run();
}
