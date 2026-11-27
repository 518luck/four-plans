import type {
  QuitEventKind,
  QuitState,
  QuitTriggerStat,
} from "../../shared/contracts";
import { input, randomToken } from "./auth";
import {
  bad,
  HttpError,
  parseTimestamp,
  quitEventFromRow,
  quitProfileFromRow,
  text,
  type Row,
} from "./domain";
import {
  addAdviceFavorite,
  deleteAdviceFavorite,
  generateQuitAdvice,
  loadAdviceConfig,
  loadAdviceFavorites,
} from "./quitAdvice";
import { pickQuitWarnings, proxyQuitWarningImage } from "./quitWarnings";
import {
  loadQuitCoachState,
  quitCoachRoute,
  resetQuitCoachMemory,
} from "./quitCoach";

type DB = Pick<D1Database, "prepare" | "batch">;

function validateProfileInput(body: Record<string, unknown>, now: Date) {
  const startedAt = parseTimestamp(body.startedAt, "开始戒烟时间");
  if (Date.parse(startedAt) > now.getTime() + 60000) {
    bad("开始戒烟时间不能晚于当前时间");
  }
  const cigarettesPerDay = body.cigarettesPerDay;
  if (
    typeof cigarettesPerDay !== "number" ||
    !Number.isInteger(cigarettesPerDay) ||
    cigarettesPerDay < 1 ||
    cigarettesPerDay > 200
  ) {
    bad("原日均抽烟支数需要为 1–200 的整数");
  }
  const pricePerPackRaw = body.pricePerPack;
  if (
    typeof pricePerPackRaw !== "number" ||
    !Number.isFinite(pricePerPackRaw) ||
    pricePerPackRaw < 0 ||
    pricePerPackRaw > 10000
  ) {
    throw new HttpError(400, "每包香烟价格需要为 0–10000 之间的数字");
  }
  const pricePerPack = Math.round(pricePerPackRaw * 100) / 100;
  const cigarettesPerPack =
    body.cigarettesPerPack === undefined ? 20 : body.cigarettesPerPack;
  if (
    typeof cigarettesPerPack !== "number" ||
    !Number.isInteger(cigarettesPerPack) ||
    cigarettesPerPack < 1 ||
    cigarettesPerPack > 100
  ) {
    bad("每包支数需要为 1–100 的整数");
  }
  return { startedAt, cigarettesPerDay, pricePerPack, cigarettesPerPack };
}

export async function loadQuitState(
  db: DB,
  now: Date,
  full = false,
): Promise<QuitState> {
  const profileRow = await db
    .prepare("SELECT * FROM quit_profiles WHERE user_id=1")
    .first<Row>();
  const eventRows = (
    await db
      .prepare(
        `SELECT * FROM quit_events WHERE user_id=1 ORDER BY occurred_at DESC, created_at DESC${full ? "" : " LIMIT 200"}`,
      )
      .all<Row>()
  ).results;
  const statRows = (
    await db
      .prepare(
        "SELECT kind, trigger_tag, COUNT(*) AS count FROM quit_events WHERE user_id=1 GROUP BY kind, trigger_tag",
      )
      .all<Row>()
  ).results;

  let cravingCount = 0;
  let relapseEventsCount = 0;
  const triggerMap = new Map<string, QuitTriggerStat>();

  for (const row of statRows) {
    const kind = String(row.kind) as QuitEventKind;
    const count = Number(row.count || 0);
    if (kind === "craving") cravingCount += count;
    else if (kind === "relapse") relapseEventsCount += count;

    const tag = String(row.trigger_tag || "").trim() || "未标注场景";
    const entry = triggerMap.get(tag) || {
      tag,
      cravingCount: 0,
      relapseCount: 0,
      totalCount: 0,
    };
    if (kind === "craving") entry.cravingCount += count;
    else if (kind === "relapse") entry.relapseCount += count;
    entry.totalCount += count;
    triggerMap.set(tag, entry);
  }

  const profile = profileRow ? quitProfileFromRow(profileRow) : null;
  const triggerStats = [...triggerMap.values()].sort(
    (a, b) => b.totalCount - a.totalCount || a.tag.localeCompare(b.tag, "zh-CN"),
  );
  const [favorites, adviceConfig] = await Promise.all([
    loadAdviceFavorites(db),
    loadAdviceConfig(db),
  ]);

  return {
    profile,
    events: eventRows.map(quitEventFromRow),
    cravingCount,
    relapseCount: profile ? profile.relapseCount : relapseEventsCount,
    triggerStats,
    favorites,
    aiEnabled: Boolean(
      adviceConfig.enabled &&
        adviceConfig.baseUrl &&
        adviceConfig.model &&
        adviceConfig.apiKey,
    ),
    serverNow: now.toISOString(),
  };
}

export async function exportQuitState(db: DB, now: Date) {
  const [quit, coach] = await Promise.all([
    loadQuitState(db, now, true),
    loadQuitCoachState(db, now, true),
  ]);
  return { ...quit, coach };
}

export async function quitRoute(
  request: Request,
  db: DB,
  now: Date,
  subpath: string,
): Promise<Response> {
  const stamp = now.toISOString();

  if (subpath === "/coach" || subpath.startsWith("/coach/")) {
    return quitCoachRoute(request, db, now, subpath);
  }

  if (subpath === "" && request.method === "GET") {
    return Response.json(await loadQuitState(db, now));
  }

  if (subpath === "" && request.method === "DELETE") {
    await db.batch([
      db.prepare("DELETE FROM quit_events WHERE user_id=1"),
      db.prepare("DELETE FROM quit_profiles WHERE user_id=1"),
      ...resetQuitCoachMemory(db, now.getTime()),
    ]);
    return Response.json(await loadQuitState(db, now));
  }

  if (subpath === "/advice" && request.method === "POST") {
    const body = await input(request, ["excludeText"]);
    const excludeText = text(body.excludeText, "").trim();
    const state = await loadQuitState(db, now);
    return Response.json(await generateQuitAdvice(db, state, now, excludeText));
  }

  if (subpath === "/advice/favorites" && request.method === "POST") {
    const body = await input(request, ["text", "category", "source"]);
    const favorites = await addAdviceFavorite(db, body, stamp);
    return Response.json({ favorites }, { status: 201 });
  }

  const favoriteMatch = subpath.match(/^\/advice\/favorites\/([a-f0-9]{24})$/);
  if (favoriteMatch && request.method === "DELETE") {
    const favorites = await deleteAdviceFavorite(db, favoriteMatch[1]);
    return Response.json({ favorites });
  }

  if (subpath === "/warnings" && request.method === "GET") {
    const url = new URL(request.url);
    const mode =
      url.searchParams.get("mode") === "recovery" ? "recovery" : "warning";
    const limitParam = Number(url.searchParams.get("limit") || "4");
    const excludeParam = url.searchParams.get("exclude") || "";
    const excludeIds = excludeParam
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return Response.json(
      await pickQuitWarnings({
        mode,
        limit: Number.isFinite(limitParam) ? limitParam : 4,
        excludeIds,
      }),
    );
  }

  if (subpath === "/warning-image" && request.method === "GET") {
    const url = new URL(request.url);
    return proxyQuitWarningImage(url.searchParams.get("url"));
  }

  if (subpath === "/profile" && request.method === "PUT") {
    const body = await input(request, [
      "startedAt",
      "cigarettesPerDay",
      "pricePerPack",
      "cigarettesPerPack",
    ]);
    const { startedAt, cigarettesPerDay, pricePerPack, cigarettesPerPack } =
      validateProfileInput(body, now);
    const existing = await db
      .prepare("SELECT initial_started_at FROM quit_profiles WHERE user_id=1")
      .first<Row>();
    const initialStartedAt =
      existing && String(existing.initial_started_at) < startedAt
        ? String(existing.initial_started_at)
        : startedAt;

    await db
      .prepare(
        `INSERT INTO quit_profiles(user_id, started_at, initial_started_at, cigarettes_per_day, price_per_pack, cigarettes_per_pack, longest_streak_seconds, relapse_count, updated_at)
         VALUES(1, ?, ?, ?, ?, ?, 0, 0, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           started_at=excluded.started_at,
           initial_started_at=excluded.initial_started_at,
           cigarettes_per_day=excluded.cigarettes_per_day,
           price_per_pack=excluded.price_per_pack,
           cigarettes_per_pack=excluded.cigarettes_per_pack,
           updated_at=excluded.updated_at`,
      )
      .bind(
        startedAt,
        initialStartedAt,
        cigarettesPerDay,
        pricePerPack,
        cigarettesPerPack,
        stamp,
      )
      .run();

    return Response.json(await loadQuitState(db, now));
  }

  if (subpath === "/events" && request.method === "POST") {
    const profileRow = await db
      .prepare("SELECT * FROM quit_profiles WHERE user_id=1")
      .first<Row>();
    if (!profileRow) throw new HttpError(400, "请先完成戒烟设定");

    const body = await input(request, [
      "kind",
      "triggerTag",
      "notes",
      "occurredAt",
    ]);
    const kind = text(body.kind);
    if (kind !== "craving" && kind !== "relapse") {
      bad("记录类型无效");
    }
    const triggerTag = text(body.triggerTag, "").trim();
    if ([...triggerTag].length > 32) {
      bad("触发原因最多 32 个字");
    }
    const notes = text(body.notes, "").trim();
    if ([...notes].length > 500) {
      bad("备注最多 500 个字");
    }
    const occurredAt =
      body.occurredAt !== undefined && body.occurredAt !== ""
        ? parseTimestamp(body.occurredAt, "发生时间")
        : stamp;
    const occurredMs = Date.parse(occurredAt);
    if (occurredMs > now.getTime() + 60000) {
      bad("记录时间不能晚于当前时间");
    }

    const startedMs = Date.parse(String(profileRow.started_at));
    if (kind === "relapse" && occurredMs < startedMs) {
      bad("复吸时间不能早于当前戒烟周期开始时间");
    }
    const streakSeconds = Math.max(0, Math.floor((occurredMs - startedMs) / 1000));
    const id = randomToken(12);

    const insertEvent = db
      .prepare(
        "INSERT INTO quit_events(id, user_id, kind, trigger_tag, notes, streak_seconds, occurred_at, created_at) VALUES(?, 1, ?, ?, ?, ?, ?, ?)",
      )
      .bind(id, kind, triggerTag, notes, streakSeconds, occurredAt, stamp);

    if (kind === "relapse") {
      await db.batch([
        insertEvent,
        db
          .prepare(
            "UPDATE quit_profiles SET started_at=?, longest_streak_seconds=MAX(longest_streak_seconds, ?), relapse_count=relapse_count+1, updated_at=? WHERE user_id=1",
          )
          .bind(occurredAt, streakSeconds, stamp),
      ]);
    } else {
      await insertEvent.run();
    }

    return Response.json(await loadQuitState(db, now), { status: 201 });
  }

  const deleteMatch = subpath.match(/^\/events\/([a-f0-9]{24})$/);
  if (deleteMatch && request.method === "DELETE") {
    const result = await db
      .prepare("DELETE FROM quit_events WHERE id=? AND user_id=1")
      .bind(deleteMatch[1])
      .run();
    if (!result.meta.changes) {
      throw new HttpError(404, "这条记录已被移除", "not_found");
    }
    return Response.json(await loadQuitState(db, now));
  }

  throw new HttpError(404, "接口不存在", "not_found");
}
