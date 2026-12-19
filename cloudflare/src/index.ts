import { readAttachment, readImage } from "./chatAttachments";
import {
  maxAttachmentBytes,
  maxMediaLength,
} from "../../shared/chatAttachments.mjs";
import {
  loadSpeechBinding,
  saveSpeechBinding,
  synthesizeSpeech,
} from "./speech";
import {
  listBlogFolders,
  writeBlogFolder,
  deleteBlogFolder,
  moveBlogPost,
  listBlogPosts,
  listBlogRevisions,
  loadBlogRevision,
  loadBlogPost,
  writeBlogPost,
  deleteBlogPost,
} from "./blog";
import { listMascotDiary, loadMascotDiary } from "./mascotDiary";
import { runScheduledTasks } from "./scheduledTasks";
import { readAlmanac, syncAlmanac } from "./almanac";
import { holidaySchedule } from "./holidaySchedule";
import { scheduledChatRoute } from "./scheduledChatRoutes";
import {
  createPersonalDiary,
  diaryDate,
  listPersonalDiaryPage,
  listPersonalDiaryDates,
  loadPersonalDiary,
  saveMascotDiaryNote,
  savePersonalDiary,
} from "./diaryNotes";
import {
  saveFestival,
  deleteFestival,
  savePlace,
  deletePlace,
  deleteLifeMapFlag,
  loadLifeMap,
  saveLifeMapFlag,
} from "./lifeMap";
import {
  AI_CHAT_SKILL_FILE_MAX_BYTES,
  SKILL_PACKAGE_MAX_BYTES,
  SKILL_ARCHIVE_MAX_BYTES,
  type AiChatStreamEvent,
  type DailyQuote,
} from "../../shared/contracts";
import { beijingDate, inclusiveDays } from "../../shared/planDates.mjs";
import {
  HttpError,
  bad,
  text,
  integer,
  boolean,
  parseDate,
  statistics,
  dayDetail,
  type Row,
} from "./domain";
import { loadBoard } from "./board";
import {
  createTask,
  updateTask,
  trashTask,
  purgeTrashTask,
  restoreReviewTask,
  shelveTask,
  readTasks,
} from "./tasks";
import {
  loadReminderSettings,
  saveReminderSettings,
  sendTestReminder,
} from "./reminders";
import {
  randomToken,
  hash,
  equal,
  passwordHash,
  verifyPassword,
  credentials,
  validatePasswordInput,
  input,
  readBoundedJson,
  readBoundedBytes,
  cookieToken,
  sessionCookie,
} from "./auth";
import { loadAccountUser, saveAccountProfile } from "./accountProfile";
import { createTag, deleteTags, listTags, updateTag } from "./tags";
import {
  checkInRecurringPlan,
  createRecurringPlan,
  deleteRecurringPlan,
  generateRecurringTasks,
  getRecurringHistory,
  listRecurringPlans,
  loadRecurringSchedule,
  restoreRecurringPlan,
  setRecurringShelved,
  saveRecurringCutoffTime,
  updateRecurringPlan,
} from "./recurringTasks";
import { savingsRoute } from "./savings";
import { healthRoute, readSelfCare } from "./health";
import {
  healthNews,
  healthArticles,
  healthArticle,
  syncHealthNews,
} from "./healthNews";
import healthBooks from "#health-books";
import { exportQuitState, quitRoute } from "./quit";
import {
  deleteLlmProvider,
  fetchAiModels,
  loadLlmProviders,
  resolveLlmConnection,
  saveLlmProvider,
  testLlmProvider,
  toPublicLlmProvider,
} from "./llm";
import {
  loadAdviceSettings,
  requestAdviceWithBinding,
  saveAdviceSettings,
} from "./quitAdvice";
import { loadMascotSettings, saveMascotSettings } from "./assistant";
import { generateSmallTalk } from "./mascotSmallTalk";
import { decideProposal } from "./planProposal";
import { loadMascotConversation, mascotSessionId } from "./mascotConversation";
import { mcpConfigMaxBytes } from "../../shared/mcpConfig.mjs";
import { loadMcpConfig, readMcpConfig, saveMcpConfig } from "./mcpConfig";
import { discoverMcpTools } from "./mcpTools";
import {
  listAiChatRoles,
  saveAiChatRole,
  setAiChatRoleEnabled,
} from "./aiChatRoles";
import { listChatTools, updateChatTool } from "./chatTools";
import { downloadSkill, previewMarkdown, unpackSkill } from "./skillPackage";
import { discoverSkills, previewSkill } from "./skillMarket";
import {
  createAiChatSkill,
  importAiChatSkill,
  getSkillPackage,
  listAiChatSkills,
  setAiChatSkillEnabled,
} from "./aiChatSkills";
import {
  cancelAiChatSend,
  deleteAiChatSession,
  getAiChatSession,
  getChatTrajectory,
  listAiChatSessions,
  sendAiChatMessage,
  updateAiChatSession,
} from "./aiChat";
export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  BROWSER: BrowserRun;
  PUBLIC_ORIGIN: string;
  BOOTSTRAP_TOKEN?: string;
  TEST_NOW?: string;
  QUOTE_URL?: string;
}
type DB = Pick<D1Database, "prepare" | "batch">;
const defaultQuotes = [
  "每天向前一点，也是一种坚持。",
  "把今天能做的一步，认真做好。",
  "不必一次走很远，今天开始就很好。",
  "允许自己慢一点，也记得继续前行。",
  "每一次小小的完成，都在积累力量。",
];
function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}
function apiError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  console.error(
    "API failed",
    error instanceof Error ? error.message : "unknown",
  );
  return new HttpError(500, "暂时无法保存，请稍后重试", "internal");
}

function streamAiChatSend(
  db: DB,
  body: Record<string, unknown>,
  now: Date,
  sessionToken: string,
  requestSignal: AbortSignal,
  includeTrace: boolean,
  ctx: ExecutionContext,
): Promise<Response> {
  const disconnect = new AbortController();
  const signal = AbortSignal.any([requestSignal, disconnect.signal]);
  const encoder = new TextEncoder();
  return new Promise((resolve, reject) => {
    let output: ReadableStreamDefaultController<Uint8Array> | undefined;
    function emit(event: AiChatStreamEvent) {
      if (disconnect.signal.aborted) return;
      // Keep normal HTTP errors until the first event commits the response.
      if (!output) {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            output = controller;
          },
          cancel() {
            disconnect.abort();
          },
        });
        resolve(
          new Response(stream, {
            headers: { "Content-Type": "application/x-ndjson; charset=utf-8" },
          }),
        );
      }
      output!.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
    }

    const sending = sendAiChatMessage(
      db,
      body,
      now,
      { sessionToken },
      signal,
      (text) => emit({ type: "delta", text }),
      includeTrace ? emit : undefined,
    )
      .then((result) => emit({ type: "done", result }))
      .catch((cause) => {
        if (!output) return reject(cause);
        const { status, message: error, code } = apiError(cause);
        emit({ type: "error", status, error, code });
      })
      .finally(() => {
        if (!disconnect.signal.aborted) output?.close();
      });
    ctx.waitUntil(sending);
  });
}
async function currentUser(
  db: DB,
  request: Request,
  now: string,
): Promise<string | null> {
  const token = cookieToken(request);
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const row = await db
    .prepare(
      "SELECT u.username FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?",
    )
    .bind(await hash(token), now)
    .first<Row>();
  return row ? String(row.username) : null;
}
async function newSession(
  db: DB,
  request: Request,
  now: Date,
): Promise<string> {
  const token = randomToken();
  await db.batch([
    db
      .prepare(
        "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,1,?)",
      )
      .bind(
        await hash(token),
        new Date(now.getTime() + 2592000000).toISOString(),
      ),
    db
      .prepare("DELETE FROM sessions WHERE expires_at<=?")
      .bind(now.toISOString()),
    db
      .prepare("DELETE FROM login_attempts WHERE expires_at<=?")
      .bind(now.toISOString()),
  ]);
  return sessionCookie(token, request);
}
async function quote(
  db: DB,
  env: Env,
  now: Date,
  previous?: string,
): Promise<Response> {
  const date = beijingDate(now);
  if (previous === undefined) {
    const saved = await db
      .prepare("SELECT * FROM daily_quotes WHERE date=?")
      .bind(date)
      .first<Row>();
    if (saved) return json({ ...saved, fallback: !!saved.fallback });
  }
  const fallbackIndex =
    inclusiveDays(date.slice(0, 4) + "-01-01", date) % defaultQuotes.length;
  const previousFallbackIndex = defaultQuotes.findIndex(
    (text) => text === previous,
  );
  const q: DailyQuote = {
    date,
    text: defaultQuotes[
      previousFallbackIndex < 0
        ? fallbackIndex
        : (previousFallbackIndex + 1) % defaultQuotes.length
    ],
    author: "",
    source: "内置文案",
    fallback: true,
  };
  try {
    const response = await fetch(
      env.QUOTE_URL ||
        "https://api.vsaa.cn/api/quote/index.php?type=%E9%BC%93%E5%8A%B1",
      { signal: AbortSignal.timeout(3000) },
    );
    if (!response.ok) throw new Error("unavailable");
    const body = (await readBoundedJson(response)) as {
      text?: unknown[];
      author?: unknown[];
    };
    const value =
      typeof body.text?.[0] === "string"
        ? body.text[0].trim().replace(/\s+/g, " ")
        : "";
    if (value && value !== previous && [...value].length <= 160) {
      q.text = value;
      q.author =
        typeof body.author?.[0] === "string" && [...body.author[0]].length <= 80
          ? body.author[0].trim()
          : "";
      q.source = "万象语录";
      q.fallback = false;
    }
  } catch {
    /* A failed upstream never blocks using plans. */
  }
  const written = await db
    .prepare(
      `INSERT INTO daily_quotes(date,text,author,source,fallback) VALUES(?,?,?,?,?)
       ON CONFLICT(date) DO UPDATE SET text=excluded.text, author=excluded.author,
         source=excluded.source, fallback=excluded.fallback WHERE ?
       RETURNING *`,
    )
    .bind(
      date,
      q.text,
      q.author,
      q.source,
      Number(q.fallback),
      Number(previous !== undefined),
    )
    .first<Row>();
  const winner =
    written ??
    (await db
      .prepare("SELECT * FROM daily_quotes WHERE date=?")
      .bind(date)
      .first<Row>());
  return json(winner ? { ...winner, fallback: !!winner.fallback } : q);
}
async function api(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  const url = new URL(request.url),
    path = url.pathname,
    now = new Date(env.TEST_NOW || Date.now()),
    stamp = now.toISOString();
  const db: DB = env.DB.withSession("first-primary");
  if (!["GET", "HEAD"].includes(request.method)) {
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin)
      throw new HttpError(403, "请求来源无效，请刷新页面", "origin");
    if (request.headers.get("Sec-Fetch-Site") === "cross-site")
      throw new HttpError(403, "请求来源无效", "origin");
  }
  if (path === "/api/health" && request.method === "GET") {
    await db.prepare("SELECT 1").first();
    return json({ status: "ok" });
  }
  if (path === "/api/session" && request.method === "GET") {
    const owner = await db.prepare("SELECT id FROM users WHERE id=1").first(),
      username = await currentUser(db, request, stamp);
    return json({
      configured: !!owner,
      user: username ? await loadAccountUser(db, username) : null,
    });
  }
  if (path === "/api/setup" && request.method === "POST") {
    if (await db.prepare("SELECT id FROM users WHERE id=1").first())
      throw new HttpError(409, "账号已经设置，请直接登录", "configured");
    const body = await input(request, ["username", "password", "accessKey"]);
    if (!env.BOOTSTRAP_TOKEN)
      throw new HttpError(
        503,
        "首次账号初始化暂未开放，请联系部署者",
        "unavailable",
      );
    if (
      typeof body.accessKey !== "string" ||
      !equal(body.accessKey, env.BOOTSTRAP_TOKEN)
    )
      throw new HttpError(403, "初始化密钥不正确", "bootstrap");
    const { username, password } = credentials(body),
      encoded = await passwordHash(password);
    const result = await db
      .prepare(
        "INSERT OR IGNORE INTO users(id,username,password_hash,created_at) VALUES(1,?,?,?)",
      )
      .bind(username, encoded, stamp)
      .run();
    if (!result.meta.changes)
      throw new HttpError(409, "账号已经设置，请直接登录", "configured");
    const response = json(await loadAccountUser(db, username), 201);
    response.headers.set("Set-Cookie", await newSession(db, request, now));
    return response;
  }
  if (path === "/api/login" && request.method === "POST") {
    const ip = await hash(request.headers.get("CF-Connecting-IP") || "local"),
      attempt = await db
        .prepare(
          "SELECT failures FROM login_attempts WHERE ip_hash=? AND expires_at>?",
        )
        .bind(ip, stamp)
        .first<Row>();
    if (Number(attempt?.failures || 0) >= 10)
      throw new HttpError(429, "尝试次数过多，请 15 分钟后再试", "rate_limit");
    const body = await input(request, ["username", "password"]);
    const username = text(body.username).trim(),
      password = text(body.password);
    if (new TextEncoder().encode(password).length > 72)
      bad("密码最多 72 个字节");
    const owner = await db
      .prepare("SELECT username,password_hash FROM users WHERE id=1")
      .first<Row>();
    if (
      !owner ||
      !(await verifyPassword(password, String(owner.password_hash))) ||
      username !== owner.username
    ) {
      await db
        .prepare(
          "INSERT INTO login_attempts(ip_hash,failures,expires_at) VALUES(?,1,?) ON CONFLICT(ip_hash) DO UPDATE SET failures=CASE WHEN expires_at>? THEN failures+1 ELSE 1 END,expires_at=CASE WHEN expires_at>? THEN expires_at ELSE excluded.expires_at END",
        )
        .bind(ip, new Date(now.getTime() + 900000).toISOString(), stamp, stamp)
        .run();
      throw new HttpError(401, "登录账号或密码不正确", "credentials");
    }
    await db
      .prepare("DELETE FROM login_attempts WHERE ip_hash=?")
      .bind(ip)
      .run();
    const response = json(await loadAccountUser(db, username));
    response.headers.set("Set-Cookie", await newSession(db, request, now));
    return response;
  }
  const username = await currentUser(db, request, stamp);
  if (!username) throw new HttpError(401, "请先登录", "unauthorized");
  if (path === "/api/account/profile" && request.method === "PUT")
    return json(await saveAccountProfile(db, username, request, stamp));
  if (path === "/api/logout" && request.method === "POST") {
    await db
      .prepare("DELETE FROM sessions WHERE token_hash=?")
      .bind(await hash(cookieToken(request)))
      .run();
    return new Response(null, {
      status: 204,
      headers: { "Set-Cookie": sessionCookie("", request, true) },
    });
  }
  if (path === "/api/account/password" && request.method === "PUT") {
    const body = await input(request, ["currentPassword", "newPassword"]);
    const currentPassword = text(body.currentPassword);
    const newPassword = validatePasswordInput(body.newPassword, "新密码");
    const owner = await db
      .prepare("SELECT password_hash FROM users WHERE id=1")
      .first<Row>();
    if (
      !owner ||
      !(await verifyPassword(currentPassword, String(owner.password_hash)))
    ) {
      throw new HttpError(401, "当前密码不正确", "credentials");
    }
    const nextHash = await passwordHash(newPassword);
    const currentTokenHash = await hash(cookieToken(request));
    await db.batch([
      db.prepare("UPDATE users SET password_hash=? WHERE id=1").bind(nextHash),
      db
        .prepare("DELETE FROM sessions WHERE user_id=1 AND token_hash<>?")
        .bind(currentTokenHash),
    ]);
    return json({ status: "ok" });
  }
  if (path === "/api/tasks" && request.method === "POST")
    return json(await createTask(db, request, stamp), 201);
  const taskMatch = path.match(/^\/api\/tasks\/([a-f0-9]{24})$/);
  if (taskMatch && request.method === "PATCH")
    return json(await updateTask(db, taskMatch[1], request, now));
  if (taskMatch && request.method === "DELETE") {
    await trashTask(db, taskMatch[1], request, stamp);
    return new Response(null, { status: 204 });
  }
  if (path === "/api/tags" && request.method === "POST")
    return json(await createTag(db, request, stamp), 201);
  if (path === "/api/tags" && request.method === "DELETE") {
    const { ids } = await input(request, ["ids"], 1024 * 1024);
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.some((id) => typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id))
    )
      return bad("请选择要删除的标签");
    await deleteTags(db, ids);
    return new Response(null, { status: 204 });
  }
  const tagMatch = path.match(/^\/api\/tags\/([a-f0-9]{24})$/);
  if (tagMatch && request.method === "PATCH")
    return json(await updateTag(db, tagMatch[1], request));
  if (tagMatch && request.method === "DELETE") {
    if (!(await deleteTags(db, [tagMatch[1]])))
      throw new HttpError(404, "标签不存在", "not_found");
    return new Response(null, { status: 204 });
  }
  const shelveMatch = path.match(
    /^\/api\/(tasks|recurring)\/([a-f0-9]{24})\/shelve$/,
  );
  if (
    shelveMatch &&
    (request.method === "POST" ||
      (shelveMatch[1] === "recurring" && request.method === "DELETE"))
  ) {
    const version = integer((await input(request, ["version"])).version);
    if (shelveMatch[1] === "tasks")
      await shelveTask(db, shelveMatch[2], version, stamp);
    else
      await setRecurringShelved(
        db,
        now,
        shelveMatch[2],
        version,
        request.method === "POST",
      );
    return new Response(null, { status: 204 });
  }
  const reviewMatch = path.match(
    /^\/api\/(trash|shelved)\/([a-f0-9]{24})(\/restore)?$/,
  );
  if (reviewMatch) {
    const [, source, taskId, restore] = reviewMatch;
    const box = source === "trash" ? "trash" : "shelved";
    if (!restore && request.method === "PATCH")
      return json(await updateTask(db, taskId, request, now, box));
    if (restore && request.method === "POST") {
      await restoreReviewTask(db, taskId, request, now, box);
    } else if (box === "trash" && !restore && request.method === "DELETE") {
      await purgeTrashTask(db, taskId, request, now);
    } else throw new HttpError(404, "接口不存在", "not_found");
    return new Response(null, { status: 204 });
  }
  const trashGoalMatch = path.match(
    /^\/api\/trash\/recurring\/([a-f0-9]{24})$/,
  );
  if (trashGoalMatch && request.method === "DELETE") {
    const body = await input(request, ["version"]);
    await deleteRecurringPlan(
      db,
      trashGoalMatch[1],
      integer(body.version),
      now,
    );
    return new Response(null, { status: 204 });
  }
  if (path === "/api/recurring" && request.method === "POST") {
    const body = await input(request, ["title", "notes", "start", "end"]);
    return json(await createRecurringPlan(db, now, body), 201);
  }
  const goalMatch = path.match(/^\/api\/recurring\/([a-f0-9]{24})$/);
  if (goalMatch && request.method === "PATCH") {
    const body = await input(request, ["version", "title", "notes", "end"]);
    return json(await updateRecurringPlan(db, now, goalMatch[1], body));
  }
  if (goalMatch && request.method === "DELETE") {
    const body = await input(request, ["version"]);
    await deleteRecurringPlan(db, goalMatch[1], integer(body.version));
    return new Response(null, { status: 204 });
  }
  const restoreGoalMatch = path.match(
    /^\/api\/recurring\/([a-f0-9]{24})\/restore$/,
  );
  if (restoreGoalMatch && request.method === "POST") {
    const body = await input(request, ["version", "start", "end"]);
    await restoreRecurringPlan(db, now, restoreGoalMatch[1], body);
    return new Response(null, { status: 204 });
  }
  const recordsMatch = path.match(
    /^\/api\/recurring\/([a-f0-9]{24})\/records$/,
  );
  if (recordsMatch && request.method === "GET") {
    await generateRecurringTasks(db, now);
    return json(await getRecurringHistory(db, recordsMatch[1], now));
  }
  const checkinMatch = path.match(
    /^\/api\/recurring\/([a-f0-9]{24})\/checkin$/,
  );
  if (checkinMatch && request.method === "POST") {
    const body = await input(request, ["date", "done"]);
    return json(await checkInRecurringPlan(db, now, checkinMatch[1], body));
  }
  if (path === "/api/quote") {
    if (request.method === "GET") return quote(db, env, now);
    if (request.method === "POST") {
      const body = await input(request, ["text"], 2048);
      const previous = text(body.text);
      if (!previous || [...previous].length > 160) bad("当前语录无效");
      return quote(db, env, now, previous);
    }
  }
  if (path === "/api/resources" && request.method === "GET") {
    const result = await db
      .prepare("SELECT COUNT(*) AS count FROM sqlite_schema")
      .run();
    return json({
      memory: {
        usedBytes: null,
        source: "worker_unavailable",
        limitBytes: 134217728,
      },
      storage: {
        usedBytes: Number.isFinite(result.meta.size_after)
          ? result.meta.size_after
          : null,
        source: "d1",
      },
      cloudflareConnected: true,
      updatedAt: stamp,
    });
  }
  if (path === "/api/board" && request.method === "GET")
    return json(await loadBoard(db, now, url.searchParams));
  if (path === "/api/settings/recurring-cutoff" && request.method === "PUT") {
    const body = await input(request, ["cutoffTime"]);
    return json(await saveRecurringCutoffTime(db, body.cutoffTime, stamp));
  }
  if (path === "/api/settings/reminder") {
    if (request.method === "GET") {
      return json(await loadReminderSettings(db));
    }
    if (request.method === "PUT") {
      const body = await input(request, [
        "enabled",
        "webhookUrl",
        "webhookSecret",
        "defaultAdvance",
        "quitFollowupEnabled",
      ]);
      return json(await saveReminderSettings(db, body, stamp));
    }
  }
  if (path === "/api/settings/reminder/test" && request.method === "POST") {
    const body = await input(request, ["webhookUrl", "webhookSecret"]);
    await sendTestReminder(db, body, now);
    return json({
      status: "ok",
      message: "测试提醒已发送，请检查飞书群聊或单聊消息",
    });
  }
  if (path === "/api/statistics" && request.method === "GET") {
    const value = url.searchParams.get("year");
    let year = 0;
    if (value !== null) {
      year = Number(value);
      if (
        !/^\d{1,4}$/.test(value) ||
        year < 1 ||
        year > Number(beijingDate(now).slice(0, 4))
      )
        bad("请选择有效年份");
    }
    await generateRecurringTasks(db, now);
    return json(statistics(await readTasks(db), now, year));
  }
  if (path === "/api/statistics/day" && request.method === "GET") {
    const calendarDate = beijingDate(now);
    const date = url.searchParams.get("date") || calendarDate;
    parseDate(date);
    await generateRecurringTasks(db, now);
    const tasks = await readTasks(db);
    const recurringDate =
      date === calendarDate
        ? (await loadRecurringSchedule(db, now)).date
        : date;
    return json(dayDetail(tasks, date, recurringDate));
  }
  if (path === "/api/assistant/speech/settings") {
    if (request.method === "GET") return json(await loadSpeechBinding(db));
    if (request.method === "PUT") {
      const body = await input(request, ["providerId", "model", "voice"]);
      return json(await saveSpeechBinding(db, body, stamp));
    }
  }
  if (path === "/api/assistant/speech" && request.method === "POST") {
    const body = await input(request, ["text", "preview"], 32 * 1024);
    return synthesizeSpeech(db, body, request.signal);
  }
  if (path === "/api/life-map" && request.method === "GET")
    return json(await loadLifeMap(db));
  if (path === "/api/life-map/almanac" && request.method === "GET")
    return json(await readAlmanac(db));
  if (path === "/api/life-map/holidays" && request.method === "GET") {
    const value = url.searchParams.get("year") ?? "";
    if (!/^\d{4}$/.test(value)) bad("请选择有效年份");
    const year = Number(value);
    if (year < 2008 || year > Number(beijingDate(now).slice(0, 4)) + 1)
      return json(null);
    try {
      const schedule = await holidaySchedule(year);
      const response = json(schedule);
      if (schedule)
        response.headers.set("Cache-Control", "private, max-age=21600");
      return response;
    } catch {
      throw new HttpError(502, "暂时无法核实放假调休安排", "unverified");
    }
  }
  if (path === "/api/life-map/festivals" && request.method === "POST")
    return json(await saveFestival(db, request), 201);
  const festival = /^\/api\/life-map\/festivals\/(\d+)$/.exec(path);
  if (festival) {
    const id = Number(festival[1]);
    if (!Number.isSafeInteger(id) || id < 1) bad("节日编号无效");
    if (request.method === "PUT")
      return json(await saveFestival(db, request, id));
    if (request.method === "DELETE") {
      const { version } = await input(request, ["version"]);
      await deleteFestival(db, id, integer(version));
      return new Response(null, { status: 204 });
    }
  }
  if (path === "/api/life-map/places" && request.method === "POST")
    return json(await savePlace(db, request), 201);
  const place = /^\/api\/life-map\/places\/(\d+)$/.exec(path);
  if (place) {
    const id = Number(place[1]);
    if (!Number.isSafeInteger(id) || id < 1) bad("地点编号无效");
    if (request.method === "PUT") return json(await savePlace(db, request, id));
    if (request.method === "DELETE") {
      const { version } = await input(request, ["version"]);
      await deletePlace(db, id, integer(version));
      return new Response(null, { status: 204 });
    }
  }
  if (path === "/api/life-map/flags" && request.method === "POST")
    return json(await saveLifeMapFlag(db, request, now), 201);
  const flag = /^\/api\/life-map\/flags\/(\d+)$/.exec(path);
  if (flag) {
    const id = Number(flag[1]);
    if (!Number.isSafeInteger(id) || id < 1) bad("小旗编号无效");
    if (request.method === "PATCH")
      return json(await saveLifeMapFlag(db, request, now, id));
    if (request.method === "DELETE") {
      const { version } = await input(request, ["version"]);
      await deleteLifeMapFlag(db, id, integer(version));
      return new Response(null, { status: 204 });
    }
  }
  if (path === "/api/blog") {
    if (request.method === "GET")
      return json(await listBlogPosts(db, url.searchParams.get("q") ?? ""));
    if (request.method === "POST")
      return json(await writeBlogPost(db, request, stamp), 201);
  }
  const folders = /^\/api\/blog\/folders(?:\/(\d+))?$/.exec(path);
  if (folders) {
    const id = folders[1] ? integer(Number(folders[1])) : undefined;
    if (!id && request.method === "GET") return json(await listBlogFolders(db));
    if (!id && request.method === "POST")
      return json(await writeBlogFolder(db, request), 201);
    if (id && request.method === "PATCH")
      return json(await writeBlogFolder(db, request, id));
    if (id && request.method === "DELETE") {
      await deleteBlogFolder(db, id);
      return new Response(null, { status: 204 });
    }
  }
  const revisions = /^\/api\/blog\/(\d+)\/revisions(?:\/(\d+))?$/.exec(path);
  if (revisions && request.method === "GET") {
    const id = integer(Number(revisions[1]));
    return json(
      revisions[2]
        ? await loadBlogRevision(db, id, integer(Number(revisions[2])))
        : await listBlogRevisions(db, id),
    );
  }
  const post = /^\/api\/blog\/(\d+)$/.exec(path);
  if (post) {
    const id = Number(post[1]);
    if (!Number.isSafeInteger(id) || id < 1) bad("文章编号无效");
    if (request.method === "PATCH") {
      await moveBlogPost(db, request, id);
      return new Response(null, { status: 204 });
    }
    if (request.method === "GET") return json(await loadBlogPost(db, id));
    if (request.method === "PUT")
      return json(await writeBlogPost(db, request, stamp, id));
    if (request.method === "DELETE") {
      await deleteBlogPost(db, request, id);
      return new Response(null, { status: 204 });
    }
  }
  if (path === "/api/diary/dates" && request.method === "GET") {
    return json(await listPersonalDiaryDates(db, now));
  }
  if (path === "/api/diary/entries" && request.method === "GET") {
    return json(await listPersonalDiaryPage(db, url.searchParams, now));
  }
  if (path === "/api/diary" && request.method === "POST") {
    const body = await input(
      request,
      ["content", "date", "requestId"],
      128 * 1024,
    );
    const date = diaryDate(text(body.date), now);
    return json(await createPersonalDiary(db, date, body), 201);
  }
  const entry = /^\/api\/diary\/(\d+)$/.exec(path);
  if (entry) {
    const id = Number(entry[1]);
    if (!Number.isSafeInteger(id) || id < 1) bad("日记编号无效");
    if (request.method === "GET") return json(await loadPersonalDiary(db, id));
    if (request.method === "PUT") {
      const body = await input(
        request,
        ["content", "date", "version"],
        128 * 1024,
      );
      const date = diaryDate(text(body.date), now);
      return json(await savePersonalDiary(db, id, date, body));
    }
  }
  if (
    path === "/api/scheduled-tasks" ||
    path.startsWith("/api/scheduled-tasks/")
  )
    return scheduledChatRoute(request, db, now, url);
  if (path === "/api/assistant/diary") {
    const month = url.searchParams.get("month");
    if (request.method === "GET" && month !== null)
      return json(await listMascotDiary(db, month, now));
    const date = diaryDate(url.searchParams.get("date"), now);
    if (request.method === "GET") return json(await loadMascotDiary(db, date));
    if (request.method === "PUT") {
      const body = await input(request, ["content", "version"], 128 * 1024);
      return json(await saveMascotDiaryNote(db, date, body));
    }
  }
  if (path === "/api/assistant/settings") {
    if (request.method === "GET") return json(await loadMascotSettings(db));
    if (request.method === "PUT") {
      const body = await input(
        request,
        [
          "providerId",
          "model",
          "persona",
          "mascotPersona",
          "personality",
          "personalityOverrides",
          "personalDiaryAccess",
          "mascotMemory",
          "careEnabled",
          "careDiary",
          "carePlans",
          "careRecurring",
          "carePersonalDiary",
          "careIntervalDays",
          "careTopics",
        ],
        256 * 1024,
      );
      return json(await saveMascotSettings(db, body, stamp));
    }
  }
  const proposal = path.match(
    /^\/api\/assistant\/proposals\/([a-f0-9]{24}|[a-f0-9]{32})$/,
  );
  if (proposal && request.method === "POST") {
    const { decision } = await input(request, ["decision"]);
    return json(await decideProposal(db, proposal[1], decision, now));
  }
  if (path === "/api/assistant/conversation" && request.method === "GET")
    return json(await loadMascotConversation(db, now));
  if (path === "/api/assistant/small-talk" && request.method === "POST") {
    const body = await input(
      request,
      ["scene", "recent", "preview"],
      64 * 1024,
    );
    return json(
      await generateSmallTalk(
        db,
        body,
        cookieToken(request),
        now,
        request.signal,
      ),
    );
  }
  if (path === "/api/settings/mcp" && request.method === "GET")
    return json(await loadMcpConfig(db));
  if (
    (path === "/api/settings/mcp" && request.method === "PUT") ||
    (path === "/api/settings/mcp/discover" && request.method === "POST")
  ) {
    const config = readMcpConfig(
      await input(request, ["mcpServers", "$schema"], mcpConfigMaxBytes),
    );
    return json(
      request.method === "POST"
        ? await discoverMcpTools(config, request.signal)
        : await saveMcpConfig(db, config, stamp),
    );
  }
  if (path === "/api/chat/tools") {
    if (request.method === "GET")
      return json({ tools: await listChatTools(db) });
    if (request.method === "PATCH") {
      const body = await input(request, [
        "name",
        "prompt",
        "mode",
        "providerId",
        "model",
      ]);
      return json({ tools: await updateChatTool(db, body, stamp) });
    }
  }
  if (path === "/api/chat/roles") {
    if (request.method === "GET") return json(await listAiChatRoles(db));
    if (request.method === "POST") {
      const body = await input(
        request,
        ["name", "description", "instructions"],
        32 * 1024,
      );
      return json(await saveAiChatRole(db, body), 201);
    }
  }
  const chatRole = path.match(/^\/api\/chat\/roles\/([a-z0-9_]+)$/);
  if (chatRole && request.method === "PATCH") {
    const { enabled } = await input(request, ["enabled"]);
    return json(await setAiChatRoleEnabled(db, chatRole[1], enabled));
  }
  if (chatRole && request.method === "PUT") {
    const body = await input(
      request,
      ["name", "description", "instructions"],
      32 * 1024,
    );
    return json(await saveAiChatRole(db, body, chatRole[1]));
  }
  if (path === "/api/chat/skills/discover" && request.method === "GET") {
    const result = await discoverSkills(url.searchParams, request.signal);
    return Response.json(result, {
      headers: { "Cache-Control": "private, max-age=60" },
    });
  }
  if (path === "/api/chat/skills/preview" && request.method === "GET")
    return json(await previewSkill(url.searchParams, request.signal));
  if (path === "/api/chat/skills/preview" && request.method === "POST") {
    const zip = request.headers.get("Content-Type") === "application/zip";
    const bytes = await readBoundedBytes(
      request,
      zip ? SKILL_ARCHIVE_MAX_BYTES : AI_CHAT_SKILL_FILE_MAX_BYTES,
    );
    return json(zip ? unpackSkill(bytes) : previewMarkdown(bytes));
  }
  if (path === "/api/chat/skills/package" && request.method === "GET") {
    const skill = await getSkillPackage(db, url.searchParams.get("name") ?? "");
    return url.searchParams.has("download")
      ? downloadSkill(skill)
      : json(skill);
  }
  if (path === "/api/chat/skills") {
    if (request.method === "GET")
      return json({ skills: await listAiChatSkills(db) });
    if (request.method === "PATCH") {
      const body = await input(request, ["name", "enabled"]);
      return json(await setAiChatSkillEnabled(db, body));
    }
    const maxBytes = 6 * AI_CHAT_SKILL_FILE_MAX_BYTES + 128;
    if (request.method === "POST") {
      const body = await input(
        request,
        ["name", "description", "instructions"],
        maxBytes,
      );
      return json(await createAiChatSkill(db, body), 201);
    }
    if (request.method === "PUT") {
      const body = await input(
        request,
        ["markdown", "files"],
        maxBytes + 2 * SKILL_PACKAGE_MAX_BYTES,
      );
      return json(await importAiChatSkill(db, body));
    }
  }
  if (path === "/api/chat/sessions" && request.method === "GET")
    return json(
      await listAiChatSessions(
        db,
        url.searchParams.get("space"),
        url.searchParams.get("cursor"),
      ),
    );
  const attachment = path.match(
    /^\/api\/chat\/sessions\/(mascot|[a-f0-9]{24})\/attachments\/([a-f0-9]{16})(?:\/pages\/([1-9]\d?))?$/,
  );
  if (attachment && request.method === "GET") {
    const [, id, path, page] = attachment;
    const sessionId =
      id === "mascot" ? await mascotSessionId(beijingDate(now)) : id;
    if (!page) return json(await readAttachment(db, sessionId, path));
    const image = await readImage(db, sessionId, path, Number(page));
    return new Response(Uint8Array.fromBase64(image.data), {
      headers: {
        "Content-Type": image.mimeType,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  const trace = path.match(
    /^\/api\/chat\/sessions\/([a-f0-9]{24})\/trajectory$/,
  );
  if (trace && request.method === "GET")
    return json(
      await getChatTrajectory(db, trace[1], url.searchParams.get("before")),
    );
  const chatSession = path.match(/^\/api\/chat\/sessions\/([a-f0-9]{24})$/);
  if (chatSession) {
    const id = chatSession[1];
    if (request.method === "GET") return json(await getAiChatSession(db, id));
    if (request.method === "PATCH") {
      const body = await input(request, [
        "title",
        "pinned",
        "persona",
        "providerId",
        "model",
        "includeContext",
      ]);
      return json(await updateAiChatSession(db, id, body, stamp));
    }
    if (request.method === "DELETE") {
      await deleteAiChatSession(db, id);
      return new Response(null, { status: 204 });
    }
  }
  if (path === "/api/chat/send" && request.method === "POST") {
    const body = await input(
      request,
      [
        "sessionId",
        "requestId",
        "attachments",
        "content",
        "persona",
        "providerId",
        "model",
        "includeContext",
        "reasoningEffort",
        "opening",
        "space",
      ],
      64 * 1024 + 6 * maxAttachmentBytes + maxMediaLength,
    );
    if (request.headers.get("Accept")?.includes("application/x-ndjson"))
      return streamAiChatSend(
        db,
        body,
        now,
        cookieToken(request),
        request.signal,
        request.headers.get("Accept")!.includes("trajectory=1"),
        ctx,
      );
    return json(
      await sendAiChatMessage(
        db,
        body,
        now,
        { sessionToken: cookieToken(request) },
        request.signal,
      ),
    );
  }
  const chatSend = path.match(/^\/api\/chat\/send\/([a-f0-9]{32})$/);
  if (chatSend && request.method === "DELETE") {
    await cancelAiChatSend(db, chatSend[1], now);
    return new Response(null, { status: 204 });
  }
  if (path === "/api/settings/llm-providers") {
    if (request.method === "GET") {
      return json({
        providers: (await loadLlmProviders(db)).map(toPublicLlmProvider),
      });
    }
    if (request.method === "PUT") {
      const body = await input(
        request,
        [
          "id",
          "name",
          "protocol",
          "baseUrl",
          "defaultModel",
          "models",
          "apiKey",
          "clearApiKey",
        ],
        128 * 1024,
      );
      return json(await saveLlmProvider(db, body, stamp));
    }
  }
  const providerMatch = path.match(
    /^\/api\/settings\/llm-providers\/([a-zA-Z0-9_-]+)$/,
  );
  if (providerMatch && request.method === "DELETE") {
    const providers = await deleteLlmProvider(db, providerMatch[1]);
    return json({ providers: providers.map(toPublicLlmProvider) });
  }
  if (
    path === "/api/settings/llm-providers/models" &&
    request.method === "POST"
  ) {
    const body = await input(request, [
      "providerId",
      "protocol",
      "baseUrl",
      "apiKey",
    ]);
    return json(await fetchAiModels(db, body));
  }
  if (
    path === "/api/settings/llm-providers/test" &&
    request.method === "POST"
  ) {
    const body = await input(request, [
      "providerId",
      "protocol",
      "baseUrl",
      "model",
      "apiKey",
    ]);
    const reply = await testLlmProvider(await resolveLlmConnection(db, body));
    return json({ status: "ok", reply });
  }
  if (path === "/api/settings/advice") {
    if (request.method === "GET") return json(await loadAdviceSettings(db));
    if (request.method === "PUT") {
      const body = await input(request, ["enabled", "providerId", "model"]);
      return json(
        await saveAdviceSettings(
          db,
          {
            enabled: boolean(body.enabled),
            providerId: text(body.providerId, "").trim(),
            model: text(body.model, "").trim(),
          },
          stamp,
        ),
      );
    }
  }
  if (path === "/api/settings/advice/test" && request.method === "POST") {
    const body = await input(request, ["providerId", "model"]);
    const current = await loadAdviceSettings(db);
    const providerId = text(body.providerId, current.providerId).trim();
    const model = text(
      body.model,
      providerId === current.providerId ? current.model : "",
    ).trim();
    const advice = await requestAdviceWithBinding(db, now, {
      providerId,
      model,
    });
    return json({ status: "ok", advice });
  }
  if (request.method === "GET" && path === "/api/health-reading/latest")
    return json(await healthNews(db, now, ctx));
  if (request.method === "GET" && path === "/api/health-reading/articles") {
    const group = url.searchParams.get("category");
    const page = Number(url.searchParams.get("page") ?? 0);
    if (!group || !Number.isSafeInteger(page) || page < 0)
      throw new HttpError(400, "请选择分类和页码", "validation");
    return json(await healthArticles(db, group, page));
  }
  const articlePath = /^\/api\/health-reading\/articles\/(\d+)$/.exec(path);
  if (request.method === "GET" && articlePath) {
    const content = await healthArticle(db, Number(articlePath[1]));
    if (!content) throw new HttpError(404, "文章不存在", "not_found");
    return json(content);
  }
  if (request.method === "GET" && path === "/api/health-reading/library")
    return json(healthBooks);
  if (request.method === "GET" && path === "/api/health-reading/self-care")
    return readSelfCare(request.signal);
  if (
    path === "/api/health-records" ||
    path.startsWith("/api/health-records/")
  ) {
    return healthRoute(request, db, now, url);
  }
  if (path === "/api/savings" || path.startsWith("/api/savings/")) {
    return savingsRoute(request, db, now, url);
  }
  if (path === "/api/quit" || path.startsWith("/api/quit/")) {
    return quitRoute(request, db, now, path.slice("/api/quit".length));
  }
  if (path === "/api/export" && request.method === "GET") {
    await generateRecurringTasks(db, now);
    const schedule = await loadRecurringSchedule(db, now);
    const response = json({
      formatVersion: 2,
      exportedAt: stamp,
      tasks: (await readTasks(db)).filter((t) => !t.deletedAt),
      taskTags: await listTags(db, "plan"),
      lifeMap: await loadLifeMap(db),
      recurringPlans: await listRecurringPlans(db, schedule.date),
      quit: await exportQuitState(db, now),
    });
    response.headers.set(
      "Content-Disposition",
      'attachment; filename="four-plans.json"',
    );
    return response;
  }
  throw new HttpError(404, "接口不存在", "not_found");
}
export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    if (!new URL(request.url).pathname.startsWith("/api"))
      return env.ASSETS.fetch(request);
    let response: Response;
    try {
      response = await api(request, env, ctx);
    } catch (error) {
      const failure = apiError(error);
      response = json(
        { error: failure.message, code: failure.code },
        failure.status,
      );
    }
    if (!response.headers.has("Cache-Control")) {
      response.headers.set("Cache-Control", "no-store");
    }
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("X-Frame-Options", "DENY");
    response.headers.set("Referrer-Policy", "same-origin");
    return response;
  },
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    if (controller.cron === "17 20 * * *") return syncAlmanac(env);
    const now = new Date(env.TEST_NOW || Date.now());
    if (controller.cron === "5 10,16 * * *") {
      await syncHealthNews(env.DB, now);
      return;
    }
    await runScheduledTasks(env.DB, now);
  },
} satisfies ExportedHandler<Env>;
