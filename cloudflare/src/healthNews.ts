import {
  healthArticlePageSize,
  healthNewsSource,
  type HealthArticle,
  type HealthArticleContent,
  type HealthNews,
} from "../../shared/health";
import { addDays, beijingDate } from "../../shared/planDates.mjs";
import { beijingTime } from "../../shared/chatSchedule.mts";

type DB = Pick<D1Database, "prepare">;
type Entry = Omit<HealthArticle, "id">;

function category(title: string) {
  if (
    /亲子|医患|沟通|人际|社交|社会支持|陪伴|照护|家庭关系|孤独感|邻里|同伴|夫妻关系/.test(
      title,
    )
  )
    return "社会健康";
  if (
    /心理|情绪|抑郁|焦虑|精神科|精神障碍|心理压力|减压|自我成长|心境|强迫症|恐惧|烦躁|应激/.test(
      title,
    )
  )
    return "心理健康";
  if (
    /预防|防范|防护|疫苗|接种|免疫日|体检|筛查|检查|检测|报告|标本|安全|防中毒|急救|跌倒|久坐|戒烟|控烟|喝酒|饮酒|用药|助眠药|抗生素|献血|医保|环境|洗手|消毒|空气污染|辐射|CT|核磁|X线/i.test(
      title,
    )
  )
    return "生活保障";
  return "身体健康";
}

async function download(url: string) {
  const response = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("健康生活 HTTP " + response.status);
  return response;
}

async function readPage(page: number) {
  const response = await download(
    healthNewsSource + (page ? "index_" + page + ".html" : ""),
  );
  const entries: Entry[] = [];
  let title = "",
    href = "",
    date = "";
  const html = await new HTMLRewriter()
    .on(".weinei_left_con_line_text a[title]", {
      element(link) {
        title = link.getAttribute("title")?.trim() ?? "";
        href = link.getAttribute("href") ?? "";
      },
    })
    .on(".weinei_left_con_line_date", {
      element(el) {
        date = "";
        el.onEndTag(() => {
          // 部分稿件在发布后重新编辑，网址中的日期与栏目发布日期不同。
          if (
            title &&
            /^\.\/\d{6}\/t\d{8}_\d+\.html$/.test(href) &&
            /^\d{4}-\d{2}-\d{2}$/.test(date.trim())
          ) {
            entries.push({
              title,
              url: new URL(href, healthNewsSource).href,
              date: date.trim(),
              category: category(title),
            });
          }
          title = href = "";
        });
      },
      text(chunk) {
        date += chunk.text;
      },
    })
    .transform(response)
    .text();
  if (!entries.length) throw new Error("健康生活栏目未找到文章");
  const pages = Number(/Pager\(\{size:(\d+)/.exec(html)?.[1] ?? 1);
  return { entries, hasMore: page + 1 < pages };
}

async function storeEntries(db: DB, rows: Entry[]) {
  if (!rows.length) return;
  await db
    .prepare(
      `INSERT INTO health_articles (url,title,published_on,category)
    SELECT json_extract(value,'$.url'), json_extract(value,'$.title'),
           json_extract(value,'$.date'), json_extract(value,'$.category')
    FROM json_each(?) WHERE true
    ON CONFLICT(url) DO UPDATE SET title=excluded.title, published_on=excluded.published_on, category=excluded.category`,
    )
    .bind(JSON.stringify(rows))
    .run();
}

async function refresh(db: DB, now: Date) {
  const today = beijingDate(now);
  const time = beijingTime(now);
  const checkedAt = today + " " + time;
  const last = await db
    .prepare("SELECT checked_at FROM health_news_sync WHERE id=1")
    .first<string>("checked_at");
  if (last && last >= today + (time >= "18:05" ? " 18:05" : " 00:00"))
    return last;
  if (!last) {
    const old = await db
      .prepare(
        "SELECT url,title,published_on AS date FROM health_articles WHERE category=''",
      )
      .all<Omit<Entry, "category">>();
    await storeEntries(
      db,
      old.results.map((item) => ({ ...item, category: category(item.title) })),
    );
  }
  // 首次补齐最近 30 天，之后覆盖上次检查日及其前一天，保留更早的入库记录。
  const since = last ? addDays(last.slice(0, 10), -1) : addDays(today, -30);
  try {
    for (let page = 0; ; page++) {
      const { entries, hasMore } = await readPage(page);
      await storeEntries(
        db,
        entries
          .filter(
            (item) => item.date >= since && !item.title.includes("直播预告"),
          )
          .reverse(),
      );
      if (!hasMore || entries.some((item) => item.date < since)) break;
    }
  } catch (error) {
    console.warn("健康科普目录更新失败", error);
    return last;
  }
  await db
    .prepare(
      "INSERT OR REPLACE INTO health_news_sync(id,checked_at) VALUES (1,?)",
    )
    .bind(checkedAt)
    .run();
  return checkedAt;
}

const columns = "id,url,title,published_on AS date,category";
const order = "ORDER BY published_on DESC, id DESC";

export async function healthNews(db: DB, now: Date): Promise<HealthNews> {
  const checkedAt = await refresh(db, now);
  const counts = await db
    .prepare(
      "SELECT category,count(*) AS total FROM health_articles GROUP BY category",
    )
    .all<{ category: string; total: number }>();
  const items = await db
    .prepare(`SELECT ${columns} FROM health_articles ${order} LIMIT 6`)
    .all<HealthArticle>();
  return {
    checkedAt,
    counts: Object.fromEntries(
      counts.results.map((row) => [row.category, row.total]),
    ),
    items: items.results,
  };
}

export async function healthArticles(db: DB, group: string, page: number) {
  return (
    await db
      .prepare(
        `SELECT ${columns} FROM health_articles WHERE category=? ${order} LIMIT ? OFFSET ?`,
      )
      .bind(group, healthArticlePageSize, page * healthArticlePageSize)
      .all<HealthArticle>()
  ).results;
}

async function extractContent(url: string) {
  if (!url.startsWith(healthNewsSource)) throw new Error("无效来源");
  const response = await download(url);
  const content: HealthArticleContent = {
    source: "",
    paragraphs: [],
    hasImages: false,
  };
  let paragraph = "";
  await new HTMLRewriter()
    .on('meta[name="ContentSource"]', {
      element(el) {
        content.source = el.getAttribute("content")?.trim() ?? "";
      },
    })
    .on("#zoom .TRS_UEDITOR img", {
      element() {
        content.hasImages = true;
      },
    })
    .on("#zoom .TRS_UEDITOR p br", {
      element() {
        paragraph += "\n";
      },
    })
    .on("#zoom .TRS_UEDITOR p", {
      element(el) {
        paragraph = "";
        el.onEndTag(() => {
          const text = paragraph
            .replace(/&nbsp;/gi, " ")
            .replace(/&lt;/gi, "<")
            .replace(/&gt;/gi, ">")
            .replace(/&quot;/gi, '"')
            .replace(/&amp;/gi, "&")
            .trim();
          if (text) content.paragraphs.push(text);
        });
      },
      text(chunk) {
        paragraph += chunk.text;
      },
    })
    .transform(response)
    .text();
  if (!content.paragraphs.length && !content.hasImages)
    throw new Error("未找到科普正文");
  return content;
}

async function saveContent(db: DB, article: Pick<HealthArticle, "id" | "url">) {
  const content = await extractContent(article.url);
  await db
    .prepare("UPDATE health_articles SET content_json=? WHERE id=?")
    .bind(JSON.stringify(content), article.id)
    .run();
  return content;
}

export async function healthArticle(
  db: DB,
  id: number,
): Promise<HealthArticleContent | null> {
  const article = await db
    .prepare("SELECT id,url,content_json FROM health_articles WHERE id=?")
    .bind(id)
    .first<{ id: number; url: string; content_json: string | null }>();
  if (!article) return null;
  if (article.content_json) return JSON.parse(article.content_json);
  return saveContent(db, article);
}

export async function syncHealthNews(db: DB, now: Date) {
  await refresh(db, now);
  const pending = await db
    .prepare(
      `SELECT id,url FROM health_articles WHERE content_json IS NULL ${order} LIMIT 20`,
    )
    .all<Pick<HealthArticle, "id" | "url">>();
  for (let i = 0; i < pending.results.length; i += 4) {
    await Promise.all(
      pending.results
        .slice(i, i + 4)
        .map((article) =>
          saveContent(db, article).catch((error) =>
            console.warn("健康科普正文暂未收录", article.id, error),
          ),
        ),
    );
  }
}
