export type Almanac = Record<
  number,
  { months: [number, string][]; solar: number[] }
>;

export const almanacSource =
  "https://pmo.cas.cn/xwdt2019/kpdt2019/202203/t20220309_6386774.html";

export function annualEditions(html: string) {
  const files = new Map<number, string>();
  for (const [, href, label] of html.matchAll(
    /<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>(.*?)<\/a>/gis,
  )) {
    const title = label.replace(/<[^>]*>|\s|&nbsp;/g, "");
    const year = Number(/^《(\d{4})年日历资料》$/.exec(title)?.[1]);
    if (!year || year < 2027) continue;
    const file = /^(?:\.\/)?(P\d+\.pdf)$/.exec(href)?.[1];
    if (!file || (files.has(year) && files.get(year) !== file))
      throw new Error(year + " 年历书链接异常");
    files.set(year, file);
  }
  if (!files.size) throw new Error("找不到年度日历资料");
  return files;
}
