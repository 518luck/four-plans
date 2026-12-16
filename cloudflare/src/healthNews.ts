import { healthNewsSource, type HealthNews } from "../../shared/health";
import { beijingDate } from "../../shared/planDates.mjs";

async function latestArticles() {
  const response = await fetch(healthNewsSource, {
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("健康生活 HTTP " + response.status);
  const items: HealthNews["items"] = [];
  await new HTMLRewriter()
    .on(".weinei_left_con_line_text a[title]", {
      element(link) {
        if (items.length >= 6) return;
        const title = link.getAttribute("title")?.trim();
        const href = link.getAttribute("href") ?? "";
        // 栏目中同一标题有桌面和手机两个截断版本，完整标题在 title 中。
        const match = /^\.\/(\d{4})(\d{2})\/t\1\2(\d{2})_\d+\.html$/.exec(href);
        if (!title || !match || title.includes("直播预告")) return;
        const url = new URL(href, healthNewsSource).href;
        if (items.some((item) => item.url === url)) return;
        items.push({ title, url, date: match.slice(1).join("-") });
      },
    })
    .transform(response)
    .text();
  if (!items.length) throw new Error("健康生活栏目未找到文章");
  return items;
}

export async function healthNews(
  db: Pick<D1Database, "prepare">,
  now: Date,
): Promise<HealthNews | null> {
  const checkedOn = beijingDate(now);
  const row = await db
    .prepare("SELECT checked_on, items_json FROM health_news WHERE id = 1")
    .first<{ checked_on: string; items_json: string }>();
  const previous = row && {
    checkedOn: row.checked_on,
    items: JSON.parse(row.items_json),
  };
  if (previous?.checkedOn === checkedOn) return previous;

  let items;
  try {
    items = await latestArticles();
  } catch (error) {
    console.warn("健康科普更新失败", error);
    return previous;
  }
  await db
    .prepare(
      `INSERT INTO health_news (id, checked_on, items_json) VALUES (1, ?, ?)
    ON CONFLICT(id) DO UPDATE SET checked_on = excluded.checked_on, items_json = excluded.items_json`,
    )
    .bind(checkedOn, JSON.stringify(items))
    .run();
  return { checkedOn, items };
}
