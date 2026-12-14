import { almanacSource, annualEditions } from "../../shared/pmo.ts";
import { bad, HttpError } from "./domain";

export async function annualAlmanac(value: string | null) {
  if (!value || !/^\d{4}$/.test(value) || Number(value) < 2027)
    bad("请选择有效的历书年份");
  const year = Number(value);
  const options = {
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  } as const;
  try {
    const index = await fetch(almanacSource, options);
    if (!index.ok) throw new Error();
    const files = annualEditions(await index.text());
    const file = files.get(year);
    const headers = new Headers({ "Cache-Control": "private, max-age=21600" });
    if (!file) {
      if (year <= Math.max(...files.keys())) throw new Error();
      return new Response(null, { status: 204, headers });
    }
    const pdf = await fetch(new URL(file, almanacSource), options);
    if (
      !pdf.ok ||
      !pdf.headers.get("Content-Type")?.startsWith("application/pdf")
    )
      throw new Error();
    headers.set("Content-Type", "application/pdf");
    headers.set("Content-Disposition", "attachment");
    return new Response(pdf.body, { headers });
  } catch {
    throw new HttpError(502, "暂时无法读取紫金山天文台历书", "unverified");
  }
}
