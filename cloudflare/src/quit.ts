import { input, randomToken } from "./auth";
import type { QuitState } from "../../shared/contracts";
import {
  bad,
  HttpError,
  parseTimestamp,
  text,
  quitEventFromRow,
  type Row,
} from "./domain";
import { isQuitAdviceEnabled, loadAdviceFavorites } from "./quitAdvice";
import { loadQuitSummary } from "./quitSummary";
import { loadQuitCoachState, resetQuitCoachMemory } from "./quitCoach";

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
  const [summary, { results: events }, favorites, aiEnabled] =
    await Promise.all([
      loadQuitSummary(db),
      db
        .prepare(
          `SELECT * FROM quit_events WHERE user_id=1 ORDER BY occurred_at DESC, created_at DESC${full ? "" : " LIMIT 200"}`,
        )
        .all<Row>(),
      loadAdviceFavorites(db),
      isQuitAdviceEnabled(db),
    ]);
  return {
    ...summary,
    events: events.map(quitEventFromRow),
    favorites,
    aiEnabled,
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

export async function resetQuitState(db: DB, now: Date) {
  await db.batch([
    db.prepare("DELETE FROM quit_events WHERE user_id=1"),
    db.prepare("DELETE FROM quit_profiles WHERE user_id=1"),
    ...resetQuitCoachMemory(db, now.getTime()),
  ]);
  return loadQuitState(db, now);
}

export async function saveQuitProfile(db: DB, request: Request, now: Date) {
  const stamp = now.toISOString();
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
  return loadQuitState(db, now);
}

export async function createQuitEvent(db: DB, request: Request, now: Date) {
  const stamp = now.toISOString();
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
  const streakSeconds = Math.max(
    0,
    Math.floor((occurredMs - startedMs) / 1000),
  );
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
  return loadQuitState(db, now);
}

export async function deleteQuitEvent(db: DB, id: string, now: Date) {
  const result = await db
    .prepare("DELETE FROM quit_events WHERE id=? AND user_id=1")
    .bind(id)
    .run();
  if (!result.meta.changes) {
    throw new HttpError(404, "这条记录已被移除", "not_found");
  }
  return loadQuitState(db, now);
}
