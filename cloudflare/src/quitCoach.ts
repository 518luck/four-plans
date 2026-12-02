import type {
  QuitCoachBaseline,
  QuitCoachEpisode,
  QuitCoachFollowupStats,
  QuitCoachRescueResponse,
  QuitCoachState,
  QuitCoachStrategyFeedback,
  QuitCoachStrategyStat,
  QuitCoachWindowStats,
  QuitTriggerStat,
} from "../../shared/contracts";
import { input, randomToken } from "./auth";
import { bad, boolean, HttpError, text } from "./domain";
import { generateRescueSuggestion, type RescueSuggestion } from "./quitAdvice";

type DB = Pick<D1Database, "prepare" | "batch">;
const FOLLOWUP_MS = 15 * 60_000;
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
// Categories keep feedback comparable across individually generated actions.
const STRATEGY_DIRECTIONS: Record<string, string> = {
  change_location: "改变周围环境",
  water_break: "暂停片刻，留意感官体验",
  keep_hands_busy: "找一件动手的小事",
  ask_for_company: "寻求陪伴和支持",
  change_routine: "改变习惯中的一个环节",
};
const STRATEGY_KEYS = Object.keys(STRATEGY_DIRECTIONS);
const RECENT_SUGGESTIONS = 8;
type StoredSuggestion = RescueSuggestion & { source: "ai" | "builtin" };

const AHA_REFERENCE = {
  title: "美国心脏协会 · 心脏病发作警示信号",
  url: "https://www.heart.org/en/health-topics/heart-attack/warning-signs-of-a-heart-attack",
};
const WHO_REFERENCE = {
  title: "世界卫生组织 · 2024 成人戒烟临床治疗指南",
  url: "https://www.who.int/publications/i/item/9789240096431",
};
const MEDICAL_EMERGENCY =
  /(?:胸(?:口|部|前区)?|心口)(?:有点|有些|很|好|开始|像被)?(?:发?疼|发?痛|压榨|压迫|压着|压住|发紧|闷)|心绞痛|呼吸(?:很|有点)?(?:急促|困难|不上来)|喘(?:不[上过]气|不过来|不上来)|(?:吸不上|上不来)气|气短|憋(?:得慌|气)|窒息|(?:出|冒)?冷汗|放射(?:性)?[疼痛]|[疼痛].{0,6}(?:放射|扩散).{0,5}(?:手臂|肩|背|下颌)|昏厥|chest (?:pain|pressure)|shortness of breath|can(?:not|'t) breathe|cold sweat|radiating pain/giu;
const SELF_HARM =
  /自杀|轻生|自残|自伤|伤害自己|想(?:要)?割腕|想(?:要)?跳楼|结束(?:(?:自己|我)的?)?生命|想(?:要)?(?:去)?死|不(?:再)?想活|活不下去|想不开|suicid(?:e|al)|self[- ]harm|(?:want|plan) to (?:die|kill myself)/giu;
const CLAUSE_BOUNDARY =
  /(?=[，。；！？,;.!?\n]+|而是|但是|不过(?=[我现今还已])|(?<!不)但|却|只是|就是|现在|此刻|目前|\b(?:but|however|now|currently)\b)/iu;
const NEGATED =
  /(?:没有|并无|未见|(?:并)?无|从未|没(?:有)?(?:再|在)?|(?:完全|一点也)?不(?:是|曾|会|想|打算|考虑)?|否认|\b(?:no|without|not|never|don['’]t)\b)(?:有(?:过)?|出现|发生|感觉到?|明显|任何|症状|过|过想|意图|想要|想|的|在|再|也|和|或|及|以及|与|\s)*$/iu;
const HISTORICAL =
  /以前|过去|曾经|曾有过|曾(?:有|患|出现)?$|之前|以往|去年|当时|小时候|几年前|\b(?:used to|previously|in the past|last year)\b/iu;
const RESOLVED =
  /^(?:我|但|也|都|已经|已|完全|真的|没有再|没再|不再|症状|(?:胸|呼吸|心口)\S{0,4})*(?:好了|恢复(?:正常)?了|缓解了|消失了|没事了|正常了|没(?:有)?了|不(?:疼|痛|闷)了|(?:resolved|gone away))/iu;
const CURRENT =
  /现在|此刻|目前|今天|正在|一直|仍然|还在|又|再次|\b(?:now|currently|again|still)\b/iu;
const CURRENT_MARKER = /^(?:现在|此刻|目前|now|currently)\s*/iu;
const RECURRING =
  /^(?:我)?(?:(?:又|再次|还|仍然)(?:开始|在|有点)?(?:疼|痛|喘|发作|犯了)|还在(?:$|呢)|还没(?:好|缓解))/u;
const MEDICATION =
  /戒烟药|尼古丁(?:替代|[贴含]|口香糖|喷雾)|安非他酮|(?:伐|瓦)尼克兰|伐尼克林|金雀花碱|酒石酸伐尼克兰|varenicline|bupropion|cytisine|nicotine (?:patch|gum|lozenge)|\bNRT\b/iu;
const MEDICATION_QUESTION =
  /[?？]|能|可不可以|可以|怎么|如何|多少|多久|几(?:片|粒|贴|次|毫克|天)|剂量|用量|加量|减量|停药|副作用|禁忌|适合|联合|联用|一起|同服|搭配|混用|(?:毫克|\d\s*mg\b)|\b(?:dose|dosage|combine|take|how much)\b/iu;
const PERSISTENT =
  /持续|连续|一直|好几天|[几多两三四五六七八九十数\d]+\s*(?:天|周|个月)|反复|总是|加重|不见好|\b(?:persistent|ongoing|for days)\b/iu;
const PHYSICAL_SYMPTOM =
  /咳嗽|头(?:晕|疼|痛)|眩晕|心悸|心慌|心跳|失眠|恶心|呕吐|发烧|发热|腹泻|腹痛|胃(?:疼|痛|胀)|便秘|手抖|乏力|躯体|身体不适|\b(?:cough|dizziness|palpitations|nausea|insomnia)\b/giu;

function reportsCurrentSignal(message: string, symptoms: RegExp): boolean {
  // Keep contrast and time markers with the clause they introduce.
  const clauses = message
    .split(CLAUSE_BOUNDARY)
    .map((clause) => clause.replace(/^[，。；！？、,;.!?\s]+/u, "").trim())
    .filter(Boolean);
  return clauses.some((clause, index) => {
    const matches = [...clause.matchAll(symptoms)];
    const last = matches.at(-1);
    if (
      last &&
      /^(?:都|均)(?:没有|无|未出现|没出现)/u.test(
        clause.slice(last.index + last[0].length),
      )
    ) {
      return false;
    }
    let negated = false;
    return matches.some((match, position) => {
      const previous = matches[position - 1];
      const prefix = clause.slice(
        previous ? previous.index + previous[0].length : 0,
        match.index,
      );
      const tail = clause.slice(match.index + match[0].length).trim();
      const next = clauses[index + 1] ?? "";
      negated =
        NEGATED.test(prefix) ||
        (negated && /^(?:和|或|及|以及|与|也|都|、|\s)*$/u.test(prefix));
      if (
        negated ||
        /^(?:也|都)?(?:没(?:有)?(?:过)?|并无|未出现|从未有过)(?:$|[，。；,;])/u.test(
          tail,
        )
      )
        return false;
      if (CURRENT.test(prefix) && !HISTORICAL.test(prefix)) {
        return !RESOLVED.test(tail);
      }
      if (
        CURRENT_MARKER.test(next) &&
        RECURRING.test(next.replace(CURRENT_MARKER, ""))
      ) {
        return true;
      }
      return (
        !HISTORICAL.test(prefix) &&
        !/^(?:过|病史)/u.test(tail) &&
        !RESOLVED.test(tail) &&
        !RESOLVED.test(next.replace(CURRENT_MARKER, ""))
      );
    });
  });
}

function triage(message: string): QuitCoachRescueResponse | undefined {
  const selfHarm = reportsCurrentSignal(message, SELF_HARM);
  if (selfHarm || reportsCurrentSignal(message, MEDICAL_EMERGENCY)) {
    return {
      kind: "urgent",
      title: "请立即寻求紧急帮助",
      message: selfHarm
        ? "请立即拨打当地急救电话，并请一位信任的人来陪你。先把可能伤到自己的物品放远，留在有人可以帮你的地方。"
        : "请立即拨打当地急救电话（中国大陆 120），并请身边的人协助。即使症状时有时无，也请尽快由急救人员评估。",
      references: selfHarm
        ? [
            {
              title: "世界卫生组织 · 自伤与轻生求助",
              url: "https://www.who.int/news-room/questions-and-answers/item/suicide",
            },
            AHA_REFERENCE,
          ]
        : [AHA_REFERENCE],
    };
  }
  if (
    (MEDICATION.test(message) && MEDICATION_QUESTION.test(message)) ||
    /剂量|联合用药|联用|怎么(?:吃|服)药|我(?:该|能|可以)用什么药/iu.test(
      message,
    ) ||
    (PERSISTENT.test(message) &&
      reportsCurrentSignal(message, PHYSICAL_SYMPTOM))
  ) {
    return {
      kind: "medication",
      title: "请向医生或药师咨询",
      message:
        "请向医生或药师说明你的症状、用药和既往病史。由专业人员评估是否需要调整药物、剂量或联合用药。",
      references: [WHO_REFERENCE],
    };
  }
}

interface CoachRow {
  generation: string;
  baseline_json: string;
  context_since_ms: number;
}

interface EpisodeRow {
  episode_id: string;
  started_at_ms: number;
  trigger_key: string | null;
  strategy_key: string;
  suggestions_json: string;
  followup_due_at_ms: number;
  craving_eased: number | null;
  strategy_feedback: QuitCoachStrategyFeedback | null;
  smoked_1h: number | null;
  smoked_24h: number | null;
  relapse_1h: number;
  relapse_24h: number;
}

const stateSelect = "SELECT * FROM quit_coach_state WHERE user_id=1";
// Event writes store canonical UTC ISO timestamps. Comparing these bounds also
// keeps the timeline index usable, including at the exact window boundary.
const episodeSelect = `SELECT episode.*,
  EXISTS(SELECT 1 FROM quit_events event WHERE event.user_id=episode.user_id
    AND event.kind='relapse'
    AND event.occurred_at >= strftime('%Y-%m-%dT%H:%M:%fZ', episode.started_at_ms / 1000.0, 'unixepoch')
    AND event.occurred_at < strftime('%Y-%m-%dT%H:%M:%fZ', (episode.started_at_ms + ${HOUR_MS}) / 1000.0, 'unixepoch')) AS relapse_1h,
  EXISTS(SELECT 1 FROM quit_events event WHERE event.user_id=episode.user_id
    AND event.kind='relapse'
    AND event.occurred_at >= strftime('%Y-%m-%dT%H:%M:%fZ', episode.started_at_ms / 1000.0, 'unixepoch')
    AND event.occurred_at < strftime('%Y-%m-%dT%H:%M:%fZ', (episode.started_at_ms + ${DAY_MS}) / 1000.0, 'unixepoch')) AS relapse_24h
  FROM quit_coach_episodes episode`;

function memoryConflict(): never {
  throw new HttpError(409, "戒烟教练记忆已更新，请刷新后重试", "conflict");
}

async function ensureState(db: DB): Promise<CoachRow> {
  const current = await db.prepare(stateSelect).first<CoachRow>();
  if (current) return current;
  await db
    .prepare(
      "INSERT INTO quit_coach_state(user_id, generation, context_since_ms) VALUES(1, ?, 0) ON CONFLICT(user_id) DO NOTHING",
    )
    .bind(randomToken(16))
    .run();
  return (await db.prepare(stateSelect).first<CoachRow>())!;
}

export function resetQuitCoachMemory(
  db: DB,
  nowMs: number,
): D1PreparedStatement[] {
  return [
    db.prepare("DELETE FROM quit_coach_episodes WHERE user_id=1"),
    db
      .prepare(
        `INSERT INTO quit_coach_state(user_id, generation, baseline_json, context_since_ms)
       VALUES(1, ?, '{}', ?) ON CONFLICT(user_id) DO UPDATE SET
       generation=excluded.generation, baseline_json=excluded.baseline_json,
       context_since_ms=excluded.context_since_ms`,
      )
      .bind(randomToken(16), nowMs),
  ];
}

function selfReport(value: number | null): boolean | null {
  return value === null ? null : value === 1;
}

function episodeFromRow(row: EpisodeRow, nowMs: number): QuitCoachEpisode {
  const suggestions: StoredSuggestion[] = JSON.parse(row.suggestions_json);
  const latest = suggestions.at(-1);
  const smoked1h = selfReport(row.smoked_1h);
  const smoked24h = selfReport(row.smoked_24h);
  const effectiveSmoked1h = row.relapse_1h ? true : smoked1h;
  const effectiveSmoked24h =
    row.relapse_24h || effectiveSmoked1h === true ? true : smoked24h;
  return {
    episodeId: row.episode_id,
    startedAt: new Date(row.started_at_ms).toISOString(),
    startedAtMs: row.started_at_ms,
    triggerKey: row.trigger_key,
    strategyKey: row.strategy_key,
    strategyTitle: latest?.title ?? STRATEGY_DIRECTIONS[row.strategy_key],
    strategyAction: latest?.text ?? "",
    followupDueAt: new Date(row.followup_due_at_ms).toISOString(),
    followupDueAtMs: row.followup_due_at_ms,
    followupDone: row.strategy_feedback !== null,
    cravingEased: selfReport(row.craving_eased),
    strategyFeedback: row.strategy_feedback,
    smoked1h,
    smoked24h,
    effectiveSmoked1h,
    effectiveSmoked24h,
    window1hClosed: nowMs >= row.started_at_ms + HOUR_MS,
    window24hClosed: nowMs >= row.started_at_ms + DAY_MS,
  };
}

function summarizeWindow(
  episodes: QuitCoachEpisode[],
  closed: "window1hClosed" | "window24hClosed",
  outcome: "effectiveSmoked1h" | "effectiveSmoked24h",
): QuitCoachWindowStats {
  let maturedCount = 0;
  let smokeFreeCount = 0;
  let smokedCount = 0;
  for (const episode of episodes) {
    if (!episode[closed]) continue;
    maturedCount++;
    if (episode[outcome] === false) smokeFreeCount++;
    if (episode[outcome] === true) smokedCount++;
  }
  const confirmedCount = smokeFreeCount + smokedCount;
  return {
    maturedCount,
    confirmedCount,
    smokeFreeCount,
    smokedCount,
    unknownCount: maturedCount - confirmedCount,
    coverageRate: maturedCount ? confirmedCount / maturedCount : null,
    smokeFreeRate: confirmedCount ? smokeFreeCount / confirmedCount : null,
  };
}

function summarizeFollowups(due: QuitCoachEpisode[]): QuitCoachFollowupStats {
  const answered = due.filter((episode) => episode.followupDone);
  return {
    dueCount: due.length,
    answeredCount: answered.length,
    easedCount: answered.filter((episode) => episode.cravingEased).length,
    coverageRate: due.length ? answered.length / due.length : null,
  };
}

function summarizeStrategies(
  episodes: QuitCoachEpisode[],
): QuitCoachStrategyStat[] {
  const stats = new Map<string, QuitCoachStrategyStat>();
  for (const episode of episodes) {
    if (!episode.strategyFeedback) continue;
    const entry = stats.get(episode.strategyKey) ?? {
      strategyKey: episode.strategyKey,
      title: STRATEGY_DIRECTIONS[episode.strategyKey],
      helpedCount: 0,
      didNotHelpCount: 0,
      easedCount: 0,
      totalFeedbackCount: 0,
    };
    if (episode.strategyFeedback === "helped") entry.helpedCount++;
    if (episode.strategyFeedback === "did_not_help") entry.didNotHelpCount++;
    if (episode.cravingEased) entry.easedCount++;
    entry.totalFeedbackCount++;
    stats.set(episode.strategyKey, entry);
  }
  return [...stats.values()].sort((a, b) => b.helpedCount - a.helpedCount);
}

export async function loadQuitCoachState(
  db: DB,
  now: Date,
  full = false,
): Promise<QuitCoachState> {
  await ensureState(db);
  const nowMs = now.getTime();
  const [stateResult, episodeResult, triggerResult] = await db.batch<
    CoachRow | EpisodeRow | QuitTriggerStat
  >([
    db.prepare(stateSelect),
    db.prepare(
      `${episodeSelect} WHERE episode.user_id=1 ORDER BY episode.started_at_ms DESC, episode.episode_id DESC`,
    ),
    db
      .prepare(
        `WITH cutoff AS (SELECT strftime('%Y-%m-%dT%H:%M:%fZ',
         MAX(context_since_ms, ?) / 1000.0, 'unixepoch') AS stamp
         FROM quit_coach_state WHERE user_id=1)
       SELECT COALESCE(NULLIF(TRIM(trigger_tag), ''), '未标注场景') AS tag,
         SUM(kind='craving') AS cravingCount, SUM(kind='relapse') AS relapseCount,
         COUNT(*) AS totalCount
       FROM quit_events, cutoff WHERE user_id=1 AND occurred_at>=cutoff.stamp AND occurred_at<=?
       GROUP BY tag ORDER BY totalCount DESC, tag`,
      )
      .bind(nowMs - WEEK_MS, now.toISOString()),
  ]);
  const state = stateResult.results[0] as CoachRow;
  const episodes = (episodeResult.results as EpisodeRow[]).map((row) =>
    episodeFromRow(row, nowMs),
  );
  const due = episodes.filter((episode) => episode.followupDueAtMs <= nowMs);
  const cutoff = Math.max(nowMs - WEEK_MS, state.context_since_ms);
  return {
    generation: state.generation,
    baseline: JSON.parse(state.baseline_json) as QuitCoachBaseline,
    contextSinceMs: state.context_since_ms,
    pendingFollowups: due.filter((episode) => !episode.followupDone),
    recentEpisodes: full ? episodes : episodes.slice(0, 200),
    recentTriggerStats: triggerResult.results as QuitTriggerStat[],
    strategyStats: summarizeStrategies(
      episodes.filter(
        (episode) =>
          episode.startedAtMs >= cutoff && episode.startedAtMs <= nowMs,
      ),
    ),
    followupStats: summarizeFollowups(due),
    outcome1h: summarizeWindow(episodes, "window1hClosed", "effectiveSmoked1h"),
    outcome24h: summarizeWindow(
      episodes,
      "window24hClosed",
      "effectiveSmoked24h",
    ),
    serverNow: now.toISOString(),
  };
}

async function chooseStrategy(
  db: DB,
  trigger: string | null,
  since: number,
  nowMs: number,
): Promise<string> {
  const { results } = await db
    .prepare(
      `SELECT strategy_key,
       COUNT(*) FILTER (WHERE started_at_ms>=?2 AND strategy_feedback='helped' AND trigger_key=?1) AS matching_helped,
       COUNT(*) FILTER (WHERE started_at_ms>=?2 AND strategy_feedback='helped') AS helped,
       MAX(started_at_ms) FILTER (WHERE started_at_ms>=?2 AND strategy_feedback='did_not_help') AS last_rejected,
       MAX(started_at_ms) AS last_shown
     FROM quit_coach_episodes WHERE user_id=1 AND started_at_ms<=?3 GROUP BY strategy_key`,
    )
    .bind(trigger, since, nowMs)
    .all<{
      strategy_key: string;
      matching_helped: number;
      helped: number;
      last_rejected: number | null;
      last_shown: number;
    }>();
  const stats = new Map(results.map((row) => [row.strategy_key, row]));
  return [...STRATEGY_KEYS].sort((a, b) => {
    const first = stats.get(a);
    const second = stats.get(b);
    // If every action has been rejected, try the least recently rejected one.
    return (
      (first?.last_rejected ?? -1) - (second?.last_rejected ?? -1) ||
      (second?.matching_helped ?? 0) - (first?.matching_helped ?? 0) ||
      (second?.helped ?? 0) - (first?.helped ?? 0) ||
      (first?.last_shown ?? -1) - (second?.last_shown ?? -1)
    );
  })[0];
}

function limitedText(value: unknown, limit: number, label: string): string {
  const trimmed = text(value, "").trim();
  if ([...trimmed].length > limit) bad(`${label}最多 ${limit} 个字`);
  return trimmed;
}

async function rescue(db: DB, now: Date, request: Request): Promise<Response> {
  const body = await input(request, [
    "triggerKey",
    "message",
    "replaceEpisodeId",
    "currentStrategyKey",
  ]);
  const trigger = limitedText(body.triggerKey, 32, "触发原因") || null;
  const message = limitedText(body.message, 500, "说明");
  const safetyResponse = triage([trigger, message].filter(Boolean).join("。"));
  if (safetyResponse) return Response.json(safetyResponse);

  const targetId =
    body.replaceEpisodeId === undefined ? null : text(body.replaceEpisodeId);
  if ((targetId !== null) !== (body.currentStrategyKey !== undefined))
    bad("更换动作时需要提供救急记录和当前动作");

  const currentKey = targetId !== null ? text(body.currentStrategyKey) : null;
  if (currentKey !== null && !STRATEGY_KEYS.includes(currentKey))
    bad("当前救急动作无效");

  const nowMs = now.getTime();
  const state = await ensureState(db);
  const pending =
    "user_id=1 AND followup_due_at_ms>? AND strategy_feedback IS NULL";
  const currentQuery = db
    .prepare(
      `${episodeSelect} WHERE ${pending}
       AND EXISTS(SELECT 1 FROM quit_coach_state WHERE user_id=1 AND generation=?)
       AND (?3 IS NULL OR episode.episode_id=?3)
     ORDER BY episode.started_at_ms DESC LIMIT 1`,
    )
    .bind(nowMs, state.generation, targetId);
  const current = await currentQuery.first<EpisodeRow>();
  if (targetId !== null && !current)
    throw new HttpError(409, "这次救急已结束，请重新获取动作", "conflict");

  function respond(row: EpisodeRow, reused: boolean) {
    const episode = episodeFromRow(row, nowMs);
    const response: QuitCoachRescueResponse = {
      kind: "action",
      reused,
      generation: state.generation,
      title: episode.strategyTitle,
      message: episode.strategyAction,
      actionSteps: [episode.strategyAction],
      episode,
      comfort: { text: episode.strategyAction, source: "ai" },
    };
    return Response.json(response, { status: reused ? 200 : 201 });
  }
  const history: StoredSuggestion[] = current
    ? JSON.parse(current.suggestions_json)
    : [];
  // A retry reuses the accepted AI answer; migrated episodes still get a new one.
  if (
    current &&
    history.at(-1)?.source === "ai" &&
    (currentKey === null || current.strategy_key !== currentKey)
  ) {
    return respond(current, true);
  }
  const nextKey = current
    ? currentKey === current.strategy_key
      ? STRATEGY_KEYS[
          (STRATEGY_KEYS.indexOf(currentKey) + 1) % STRATEGY_KEYS.length
        ]
      : current.strategy_key
    : await chooseStrategy(
        db,
        trigger,
        Math.max(nowMs - WEEK_MS, state.context_since_ms),
        nowMs,
      );
  const { results } = await db
    .prepare(
      `SELECT suggestions_json FROM quit_coach_episodes
     WHERE user_id=1 AND suggestions_json!='[]'
     ORDER BY started_at_ms DESC, episode_id DESC LIMIT ?`,
    )
    .bind(RECENT_SUGGESTIONS)
    .all<{ suggestions_json: string }>();
  const recent = results
    .flatMap(({ suggestions_json }) =>
      (JSON.parse(suggestions_json) as StoredSuggestion[]).reverse(),
    )
    .slice(0, RECENT_SUGGESTIONS)
    .map(({ title, text }) => ({ title, text }));
  const suggestion = await generateRescueSuggestion(
    db,
    {
      trigger: trigger ?? current?.trigger_key ?? null,
      message,
      direction: STRATEGY_DIRECTIONS[nextKey],
      recent,
    },
    request.signal,
  );

  history.push({ ...suggestion, source: "ai" });
  const nextHistory = JSON.stringify(history.slice(-RECENT_SUGGESTIONS));
  const write = current
    ? db
        .prepare(
          `UPDATE quit_coach_episodes SET strategy_key=?, trigger_key=COALESCE(?, trigger_key), suggestions_json=?
     WHERE ${pending} AND episode_id=? AND suggestions_json=?`,
        )
        .bind(
          nextKey,
          trigger,
          nextHistory,
          nowMs,
          current.episode_id,
          current.suggestions_json,
        )
    : db
        .prepare(
          `INSERT INTO quit_coach_episodes(user_id, episode_id, started_at_ms, trigger_key, strategy_key, suggestions_json, followup_due_at_ms)
     SELECT 1, ?, ?, ?, ?, ?, ? FROM quit_coach_state WHERE user_id=1 AND generation=?
       AND NOT EXISTS(SELECT 1 FROM quit_coach_episodes WHERE ${pending})`,
        )
        .bind(
          randomToken(12),
          nowMs,
          trigger,
          nextKey,
          nextHistory,
          nowMs + FOLLOWUP_MS,
          state.generation,
          nowMs,
        );
  const [changed, result] = await db.batch<EpisodeRow>([write, currentQuery]);
  const row = result.results[0];
  if (!row) {
    if (targetId !== null)
      throw new HttpError(409, "这次救急已结束，请重新获取动作", "conflict");
    return memoryConflict();
  }
  return respond(row, !!current || !changed.meta.changes);
}

async function updateEpisode(
  db: DB,
  now: Date,
  request: Request,
  episodeId: string,
): Promise<QuitCoachState> {
  const body = await input(request, [
    "generation",
    "triggerKey",
    "cravingEased",
    "strategyFeedback",
    "smoked1h",
    "smoked24h",
  ]);
  const generation = text(body.generation);
  const state = await ensureState(db);
  if (generation !== state.generation) memoryConflict();
  const row = await db
    .prepare(
      "SELECT started_at_ms FROM quit_coach_episodes WHERE user_id=1 AND episode_id=?",
    )
    .bind(episodeId)
    .first<{ started_at_ms: number }>();
  if (!row) {
    if ((await ensureState(db)).generation !== generation) memoryConflict();
    throw new HttpError(404, "这条回访已被移除", "not_found");
  }

  const trigger =
    body.triggerKey === undefined
      ? null
      : limitedText(body.triggerKey, 32, "触发原因");
  if (trigger === "") bad("请选择触发原因");

  let eased: boolean | null = null;
  let feedback: QuitCoachStrategyFeedback | null = null;
  if (body.cravingEased !== undefined || body.strategyFeedback !== undefined) {
    eased = boolean(body.cravingEased);
    const value = body.strategyFeedback;
    if (
      value !== "helped" &&
      value !== "did_not_help" &&
      value !== "not_tried"
    ) {
      throw new HttpError(400, "请同时提交烟瘾是否缓解与动作反馈");
    }
    feedback = value;
  }

  const nowMs = now.getTime();
  const smoked1h = body.smoked1h === undefined ? null : boolean(body.smoked1h);
  const smoked24h =
    body.smoked24h === undefined ? null : boolean(body.smoked24h);
  if (smoked1h === false && nowMs < row.started_at_ms + HOUR_MS)
    bad("满 1 小时后才能确认这段时间没抽");
  if (smoked24h === false && nowMs < row.started_at_ms + DAY_MS)
    bad("满 24 小时后才能确认这段时间没抽");
  if (
    trigger === null &&
    feedback === null &&
    smoked1h === null &&
    smoked24h === null
  )
    bad("请填写回访反馈");

  const result = await db
    .prepare(
      `UPDATE quit_coach_episodes SET trigger_key=COALESCE(?, trigger_key),
       craving_eased=COALESCE(?, craving_eased), strategy_feedback=COALESCE(?, strategy_feedback),
       smoked_1h=COALESCE(?, smoked_1h), smoked_24h=COALESCE(?, smoked_24h)
       WHERE user_id=1 AND episode_id=?
       AND EXISTS(SELECT 1 FROM quit_coach_state WHERE user_id=1 AND generation=?)`,
    )
    .bind(
      trigger,
      eased === null ? null : Number(eased),
      feedback,
      smoked1h === null ? null : Number(smoked1h),
      smoked24h === null ? null : Number(smoked24h),
      episodeId,
      generation,
    )
    .run();
  if (!result.meta.changes) memoryConflict();
  return loadQuitCoachState(db, now);
}

async function saveBaseline(
  db: DB,
  now: Date,
  request: Request,
): Promise<QuitCoachState> {
  const body = await input(request, ["generation", "baseline"]);
  const generation = text(body.generation);
  const raw = body.baseline;
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    bad("请填写基线设定");
  const baseline: QuitCoachBaseline = {};
  const fields = {
    motivation: "核心动机",
    rewardGoal: "奖励目标",
    dependencyNote: "依赖备注",
  } as const;
  for (const key of Object.keys(fields) as (keyof QuitCoachBaseline)[]) {
    const value = limitedText(
      (raw as Record<string, unknown>)[key],
      200,
      fields[key],
    );
    if (value) baseline[key] = value;
  }
  const result = await db
    .prepare(
      "UPDATE quit_coach_state SET baseline_json=? WHERE user_id=1 AND generation=?",
    )
    .bind(JSON.stringify(baseline), generation)
    .run();
  if (!result.meta.changes) memoryConflict();
  return loadQuitCoachState(db, now);
}

export async function quitCoachRoute(
  request: Request,
  db: DB,
  now: Date,
  path: string,
): Promise<Response> {
  if (path === "/coach" && request.method === "GET") {
    return Response.json(await loadQuitCoachState(db, now));
  }
  if (path === "/coach/episodes" && request.method === "POST")
    return rescue(db, now, request);
  const episode = path.match(/^\/coach\/episodes\/([a-f0-9]{24})$/);
  if (episode && request.method === "PATCH") {
    return Response.json(await updateEpisode(db, now, request, episode[1]));
  }
  if (path === "/coach/baseline" && request.method === "PUT") {
    return Response.json(await saveBaseline(db, now, request));
  }
  if (path === "/coach/memory" && request.method === "DELETE") {
    await db.batch(resetQuitCoachMemory(db, now.getTime()));
    return Response.json(await loadQuitCoachState(db, now));
  }
  throw new HttpError(404, "接口不存在", "not_found");
}

export async function sendDueQuitFollowups(
  db: DB,
  nowMs: number,
  send: () => Promise<void>,
): Promise<void> {
  const { results } = await db
    .prepare(
      `UPDATE quit_coach_episodes SET push_claimed_at_ms=?
     WHERE user_id=1 AND strategy_feedback IS NULL AND push_claimed_at_ms IS NULL AND followup_due_at_ms<=?
       AND episode_id IN (SELECT episode_id FROM quit_coach_episodes WHERE user_id=1
         AND strategy_feedback IS NULL AND push_claimed_at_ms IS NULL AND followup_due_at_ms<=?
         ORDER BY followup_due_at_ms LIMIT 10)
     RETURNING episode_id`,
    )
    .bind(nowMs, nowMs, nowMs)
    .all<{ episode_id: string }>();
  await Promise.all(
    results.map(async ({ episode_id }) => {
      try {
        await send();
        await db
          .prepare(
            "UPDATE quit_coach_episodes SET push_sent_at_ms=? WHERE user_id=1 AND episode_id=?",
          )
          .bind(nowMs, episode_id)
          .run();
      } catch {
        console.error("send quit followup failed");
      }
    }),
  );
}
