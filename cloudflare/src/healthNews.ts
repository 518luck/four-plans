import {
  healthArticlePageSize,
  healthNewsSource,
  type HealthArticle,
  type HealthArticleContent,
  type HealthNews,
} from "../../shared/health";
import { beijingDate } from "../../shared/planDates.mjs";
import { beijingTime } from "../../shared/chatSchedule.mts";
import { logger } from "../../shared/logger";
import { HttpError } from "./domain";
import { httpErrorFields } from "./http";

type DB = Pick<D1Database, "prepare" | "batch">;
const origin = new URL(healthNewsSource).origin;
const pathPattern = /^\/zh-hans\/evidence\/(CD\d{6})_[a-z0-9-]+$/;
const order = "ORDER BY published_on DESC, id DESC";
const columns = "id,url,title,published_on AS date,category";

// 首批四组候选与随后发现的综述使用相同的准入条件。
const startingPaths = [
  "/zh-hans/evidence/CD004366_exercise-effective-treating-depression",
  "/zh-hans/evidence/CD010596_exercise-versus-no-exercise-occurrence-severity-and-duration-acute-respiratory-infections",
  "/zh-hans/evidence/CD011881_non-medicine-interventions-sleep-problems-dementia",
  "/zh-hans/evidence/CD015176_does-cognitive-behavioural-therapy-insomnia-cbt-i-help-people-cancer",
  "/zh-hans/evidence/CD010639_changing-shift-workers-schedules-improve-sleep-quality-and-duration-and-reduce-sleepiness",
  "/zh-hans/evidence/CD013258_reducing-fall-hazards-within-environment",
  "/zh-hans/evidence/CD010618_peer-support-interventions-parents-and-carers-children-complex-needs",
  "/zh-hans/evidence/CD012760_families-and-schools-together",
  "/zh-hans/evidence/CD012424_exercise-preventing-falls-older-people-living-community",
  "/zh-hans/evidence/CD013358_does-meditation-help-prevent-people-developing-cardiovascular-disease-or-worsening-cardiovascular",
  "/zh-hans/evidence/CD016064_how-effective-are-interventions-designed-reduce-falls-older-people-care-facilities",
];

function category(title: string) {
  if (
    /亲子|同伴|社交|社会支持|孤独|家庭与学校|人际|社会联系|照顾者|沟通/.test(
      title,
    )
  )
    return "社会健康";
  if (/抑郁|焦虑|心理|精神|情绪|认知行为|冥想|正念|压力管理/.test(title))
    return "心理健康";
  if (/跌倒|预防|筛查|接种|卫生|疫苗|轮班|环境|戒烟|事故|污染|安全/.test(title))
    return "生活保障";
  return "身体健康";
}

async function download(url: string) {
  const response = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(16000),
  });
  if (!response.ok)
    throw new HttpError(
      502,
      "证据来源 HTTP " + response.status,
      "health_source_failed",
      { upstreamStatus: response.status, reason: "http_error" },
    );
  return response;
}

async function latestPaths() {
  const paths: string[] = [];
  await new HTMLRewriter()
    .on(".reviews-list a[href]", {
      element(link) {
        const path = link.getAttribute("href") ?? "";
        if (pathPattern.test(path)) paths.push(path);
      },
    })
    .transform(await download(healthNewsSource))
    .text();
  if (!paths.length)
    throw new HttpError(
      502,
      "未找到 Cochrane 最新综述",
      "health_source_failed",
      { reason: "missing_reviews" },
    );
  return paths;
}

interface Review extends Omit<HealthArticle, "id"> {
  reviewId: string;
  doi: string;
  citation: string;
  paragraphs: string[];
}

function plain(text: string) {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

async function readReview(
  path: string,
): Promise<Review | { withdrawn: string } | null> {
  const reviewId = pathPattern.exec(path)?.[1];
  if (!reviewId) return null;
  const url = origin + path;
  let title = "",
    date = "",
    citation = "",
    summary = "",
    related = false;
  await new HTMLRewriter()
    .on("h1 .title", {
      text(t) {
        title += t.text;
      },
    })
    .on(".review-info time[datetime]", {
      element(el) {
        date = el.getAttribute("datetime")?.slice(0, 10) ?? "";
      },
    })
    .on(".citation div", {
      text(t) {
        citation += t.text;
      },
    })
    .on(".field-pls .related-content", {
      element(el) {
        related = true;
        el.onEndTag(() => {
          related = false;
        });
      },
    })
    .on(".field-pls p, .field-pls h3, .field-pls li, .field-pls br", {
      element() {
        summary += "\n";
      },
    })
    .on(".field-pls", {
      text(t) {
        if (!related) summary += t.text;
      },
    })
    .transform(await download(url))
    .text();
  title = plain(title);
  citation = plain(citation);
  if (/撤回|撤稿|已撤销|withdrawn|retracted/i.test(title + " " + citation))
    return { withdrawn: reviewId };
  const doi = /\bDOI:\s*(10\.1002\/14651858\.(CD\d{6})(?:\.pub\d+)?)\.?$/i.exec(
    citation,
  );
  if (
    !doi ||
    doi[2] !== reviewId ||
    !citation.includes("Cochrane Database of Systematic Reviews") ||
    !/\p{Script=Han}/u.test(title) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    /研究方案|protocol/i.test(title + " " + citation) ||
    !/证据|确定性|局限性/.test(summary)
  )
    return null;
  return {
    reviewId,
    title,
    date,
    url,
    category: category(title),
    doi: doi[1],
    citation,
    paragraphs: summary.split("\n").map(plain).filter(Boolean),
  };
}

interface RecordInfo {
  source?: string;
  pmid?: string;
  doi?: string;
  title?: string;
  firstPublicationDate?: string;
  journalInfo?: { journal?: { medlineAbbreviation?: string } };
  pubTypeList?: { pubType?: string[] };
  commentCorrectionList?: { commentCorrection?: { type: string }[] };
  abstractText?: string;
}

async function pubmed(reviews: Review[]) {
  const query = reviews.map((r) => 'DOI:"' + r.doi + '"').join(" OR ");
  const params = new URLSearchParams({
    query: "SRC:MED AND (" + query + ")",
    pageSize: "25",
    resultType: "core",
    format: "json",
  });
  const response = await download(
    "https://www.ebi.ac.uk/europepmc/webservices/rest/search?" + params,
  );
  const data = await response
    .json<{ resultList: { result: RecordInfo[] } }>()
    .catch((cause) => {
      throw new HttpError(502, "文献索引读取失败", "health_source_failed", {
        upstreamStatus: response.status,
        reason: cause instanceof SyntaxError ? "invalid_json" : "read_failed",
        cause,
      });
    });
  if (!Array.isArray(data?.resultList?.result))
    throw new HttpError(502, "文献索引格式不正确", "health_source_failed", {
      upstreamStatus: response.status,
      reason: "invalid_index",
    });
  return new Map(
    data.resultList.result.map((record) => [record.doi?.toLowerCase(), record]),
  );
}

function retired(record: RecordInfo) {
  return (
    /withdrawn|retract|expression of concern/i.test(
      [record.title, ...(record.pubTypeList?.pubType ?? [])].join(" "),
    ) ||
    record.commentCorrectionList?.commentCorrection?.some((c) =>
      /retract|withdraw|expression of concern|update in/i.test(c.type),
    )
  );
}

function verifiedPmid(review: Review, record: RecordInfo) {
  const types = record.pubTypeList?.pubType ?? [];
  const abstract = record.abstractText ?? "";
  // PubMed 也会把研究计划标为系统综述。新旧两版结构化摘要都须有方法、结果和作者结论。
  if (
    record.source !== "MED" ||
    !record.pmid ||
    !/^\d+$/.test(record.pmid) ||
    record.journalInfo?.journal?.medlineAbbreviation !==
      "Cochrane Database Syst Rev" ||
    record.firstPublicationDate !== review.date ||
    !types.some((type) => /^systematic[ -]review$/i.test(type)) ||
    /protocol/i.test([record.title, ...types].join(" ")) ||
    !/<h4>Search methods<\/h4>[^<]*\w/i.test(abstract) ||
    !/<h4>(Main results|Synthesis of results)<\/h4>[^<]*\w/i.test(abstract) ||
    !/<h4>Authors' conclusions<\/h4>[^<]*\w/i.test(abstract)
  )
    return null;
  return record.pmid;
}

async function refresh(db: DB, now: Date, last: string | null) {
  const today = beijingDate(now),
    time = beijingTime(now);
  if (last && last >= today + (time >= "18:05" ? " 18:05" : " 00:00"))
    return last;
  const checkedAt = today + " " + time;
  const latest = await latestPaths();

  const stored = await db
    .prepare("SELECT url FROM health_reviews ORDER BY verified_at, id LIMIT 12")
    .all<{ url: string }>();
  const candidates = new Map<string, string>();
  for (const path of [
    ...(last ? [] : startingPaths),
    ...stored.results.map((row) => new URL(row.url).pathname),
    ...latest,
  ]) {
    const id = pathPattern.exec(path)?.[1];
    if (id) candidates.set(id, path);
  }

  const reviews: Review[] = [];
  const remove = (id: string) =>
    db.prepare("DELETE FROM health_reviews WHERE review_id=?").bind(id);
  const paths = Array.from(candidates.values());
  for (let i = 0; i < paths.length; i += 4) {
    const batch = await Promise.all(
      paths.slice(i, i + 4).map((path) =>
        readReview(path).catch((error) => {
          logger.warn({
            event: "health.review_read_failed",
            path,
            ...httpErrorFields(error),
          });
          return null;
        }),
      ),
    );
    for (const item of batch) {
      if (!item) continue;
      if ("withdrawn" in item) await remove(item.withdrawn).run();
      else reviews.push(item);
    }
  }
  if (!reviews.length) return last;
  const records = await pubmed(reviews);
  const writes: D1PreparedStatement[] = [];
  for (const review of reviews) {
    const record = records.get(review.doi.toLowerCase());
    if (!record) continue;
    if (retired(record)) {
      writes.push(remove(review.reviewId));
      continue;
    }
    const pmid = verifiedPmid(review, record);
    if (!pmid) continue;
    const { reviewId, url, title, date, category, doi, citation, paragraphs } =
      review;
    const content: HealthArticleContent = { doi, pmid, citation, paragraphs };
    writes.push(
      db
        .prepare(
          `INSERT INTO health_reviews(review_id,url,title,published_on,category,content_json,verified_at)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(review_id) DO UPDATE SET url=excluded.url,title=excluded.title,
      published_on=excluded.published_on,category=excluded.category,content_json=excluded.content_json,verified_at=excluded.verified_at`,
        )
        .bind(
          reviewId,
          url,
          title,
          date,
          category,
          JSON.stringify(content),
          checkedAt,
        ),
    );
  }
  if (!writes.length) return last;
  writes.push(
    db
      .prepare(
        "INSERT OR REPLACE INTO health_news_sync(id,checked_at) VALUES(1,?)",
      )
      .bind(checkedAt),
  );
  await db.batch(writes);
  return checkedAt;
}

export async function syncHealthNews(
  db: DB,
  now: Date,
  ctx?: Pick<ExecutionContext, "waitUntil">,
) {
  const last = await db
    .prepare("SELECT checked_at FROM health_news_sync WHERE id=1")
    .first<string>("checked_at");
  const task = refresh(db, now, last).catch((error) => {
    logger.warn({ event: "health.sync_failed", ...httpErrorFields(error) });
    return last;
  });
  // 访问已有书库时直接读本地数据。首次建库和定时任务等待核验完成。
  if (!ctx || !last) return task;
  ctx.waitUntil(task);
  return last;
}

export async function healthNews(
  db: DB,
  now: Date,
  ctx: Pick<ExecutionContext, "waitUntil">,
): Promise<HealthNews> {
  const checkedAt = await syncHealthNews(db, now, ctx);
  const counts = await db
    .prepare(
      "SELECT category,count(*) AS total FROM health_reviews GROUP BY category",
    )
    .all<{ category: string; total: number }>();
  const items = await db
    .prepare(`SELECT ${columns} FROM health_reviews ${order} LIMIT 6`)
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
        `SELECT ${columns} FROM health_reviews WHERE category=? ${order} LIMIT ? OFFSET ?`,
      )
      .bind(group, healthArticlePageSize, page * healthArticlePageSize)
      .all<HealthArticle>()
  ).results;
}

export async function healthArticle(
  db: DB,
  id: number,
): Promise<HealthArticleContent | null> {
  const json = await db
    .prepare("SELECT content_json FROM health_reviews WHERE id=?")
    .bind(id)
    .first<string>("content_json");
  return json ? JSON.parse(json) : null;
}
