import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { applyMigration, fixture, origin } from "./fixture.mjs";

const coachPath = "/api/quit/coach";
const episodesPath = `${coachPath}/episodes`;
const reminderPath = "/api/settings/reminder";
const start = "2026-10-13T01:00:00.000Z";
const startMs = Date.parse(start);
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const at = (offset) => new Date(startMs + offset).toISOString();

async function send(f, method, path, body, status = 200) {
  const response = await f.send(method, path, body);
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}

async function setup(t, options = {}) {
  const baseUrl = "https://rescue-model.test";
  let modelCalls = 0;
  const f = await fixture(t, {
    ...options,
    outboundService: async (request) => {
      if (new URL(request.url).origin !== baseUrl) {
        assert.ok(
          options.outboundService,
          `Unexpected request to ${request.url}`,
        );
        return options.outboundService(request);
      }
      modelCalls++;
      const content = JSON.stringify({
        title: `收好烟盒，第${modelCalls}次练习`,
        text: `把手边的烟收进抽屉，慢慢喝三口水。这是第${modelCalls}次练习，可以按自己的节奏来。`,
      });
      return Response.json({
        choices: [{ message: { content } }],
      });
    },
  });
  await f.setup();
  await send(f, "PUT", "/api/settings/llm-providers", {
    id: "rescue-test",
    name: "救急测试模型",
    protocol: "openai",
    baseUrl,
    apiKey: "fixture-key",
    defaultModel: "test-rescue",
  });
  await send(f, "PUT", "/api/settings/advice", {
    enabled: true,
    providerId: "rescue-test",
    model: "test-rescue",
  });
  return f;
}

async function profile(f) {
  return send(f, "PUT", "/api/quit/profile", {
    startedAt: at(-day),
    cigarettesPerDay: 20,
    pricePerPack: 23,
  });
}

const coach = (f) => send(f, "GET", coachPath);
const rescue = (f, body = {}, status = 201) =>
  send(f, "POST", episodesPath, body, status);
const patch = (f, { episode, generation }, body, status = 200) =>
  send(
    f,
    "PATCH",
    `${episodesPath}/${episode.episodeId}`,
    { generation, ...body },
    status,
  );
const helped = { cravingEased: true, strategyFeedback: "helped" };
const rejected = { cravingEased: false, strategyFeedback: "did_not_help" };

test("deterministic triage prioritizes current emergencies and routes medication or persistent symptoms without an episode", async (t) => {
  const f = await setup(t);
  assert.equal(
    (await f.send("GET", coachPath, undefined, { Cookie: "" })).status,
    401,
  );

  for (const message of [
    "我现在胸痛，还冒冷汗，疼痛放射到左臂。戒烟药该吃多少？",
    "心绞痛发作了",
    "我没有胸痛，但现在喘不过气来",
    "我胸口有点痛，呼吸很困难",
    "以前有过胸痛，现在又胸口疼了",
    "以前胸口疼过，现在又开始疼了",
    "胸口疼，左手臂有放射痛",
    "我现在不想活了",
    "以前有过自伤想法，现在又想自杀",
    "No chest pain, but I can't breathe",
  ]) {
    const result = await rescue(f, { message }, 200);
    assert.equal(result.kind, "urgent", message);
    assert.ok(
      result.references.some(
        ({ url }) => new URL(url).hostname === "www.heart.org",
      ),
    );
    assert.equal(result.episode, undefined);
  }
  for (const message of [
    "戒烟药一次吃几毫克？",
    "尼古丁贴可以和安非他酮一起用吗",
    "我没有胸痛，只是咳嗽持续好几天了",
    "这几天心悸一直没好，怎么办？",
  ]) {
    const result = await rescue(f, { message }, 200);
    assert.equal(result.kind, "medication", message);
    assert.ok(
      result.references.some(
        ({ url }) => new URL(url).hostname === "www.who.int",
      ),
    );
    assert.equal(result.episode, undefined);
  }
  assert.equal((await coach(f)).recentEpisodes.length, 0);

  for (const [index, message] of [
    "没有胸痛和呼吸困难，也没有轻生念头，只是想抽",
    "我没有胸痛、呼吸困难，只是烟瘾上来了",
    "我没有感觉到胸痛，只是烟瘾",
    "胸痛、呼吸困难都没有",
    "以前胸痛过，现在好了",
    "胸口疼，现在好了",
    "曾有过轻生想法，现在已恢复正常了",
    "以前持续咳嗽，现在已经好了，今天就是想抽",
  ].entries()) {
    await f.now(at(index * 15 * minute));
    const result = await rescue(f, { message });
    assert.equal(result.kind, "action", message);
  }
});

test("parallel one-tap rescue works without a profile and returns one unmodified card for 15 minutes", async (t) => {
  const f = await setup(t);
  assert.equal((await send(f, "GET", "/api/quit")).profile, null);
  const responses = await Promise.all(
    Array.from({ length: 8 }, (_, index) =>
      f.send("POST", episodesPath, { triggerKey: `触发原因 ${index}` }),
    ),
  );
  assert.equal(responses.filter(({ status }) => status === 201).length, 1);
  assert.equal(responses.filter(({ status }) => status === 200).length, 7);
  const cards = await Promise.all(responses.map((response) => response.json()));
  const created = cards.find(({ reused }) => !reused);
  assert.equal(
    created.episode.followupDueAtMs - created.episode.startedAtMs,
    15 * minute,
  );
  for (const card of cards) {
    assert.equal(card.kind, "action");
    assert.deepEqual(card.episode, created.episode);
    assert.deepEqual(card.actionSteps, created.actionSteps);
  }
  await f.now(at(15 * minute - 1));
  assert.equal(
    (await rescue(f, {}, 200)).episode.episodeId,
    created.episode.episodeId,
  );
  const state = await coach(f);
  assert.equal(state.recentEpisodes.length, 1);
  assert.deepEqual(state.pendingFollowups, []);

  await f.now(at(15 * minute));
  const next = await rescue(f);
  assert.notEqual(next.episode.episodeId, created.episode.episodeId);
  const due = await coach(f);
  assert.equal(due.pendingFollowups[0].episodeId, created.episode.episodeId);
});

test("new rescues show five distinct actions without feedback, even after eight days away", async (t) => {
  const f = await setup(t);
  const seen = new Set();
  for (const offset of [
    0,
    8 * day,
    8 * day + 15 * minute,
    8 * day + 30 * minute,
    8 * day + 45 * minute,
  ]) {
    await f.now(at(offset));
    const card = await rescue(f, { triggerKey: "压力" });
    assert.ok(!seen.has(card.episode.strategyKey), card.episode.strategyTitle);
    seen.add(card.episode.strategyKey);
    assert.deepEqual((await rescue(f, {}, 200)).episode, card.episode);
  }
});

test("replacing a rescue action is idempotent and keeps its episode, deadline, and followup", async (t) => {
  const f = await setup(t);
  const first = await rescue(f, { triggerKey: "压力" });
  const replace = (card) => ({
    triggerKey: "压力",
    replaceEpisodeId: first.episode.episodeId,
    currentStrategyKey: card.episode.strategyKey,
  });
  let card = first;
  const seen = new Set([first.episode.strategyKey]);
  const comfortTexts = new Set([first.comfort.text]);
  await f.now(at(7 * minute));
  for (let i = 0; i < 4; i++) {
    const request = replace(card);
    card = await rescue(f, request, 200);
    assert.ok(!seen.has(card.episode.strategyKey), card.episode.strategyTitle);
    seen.add(card.episode.strategyKey);
    assert.equal(card.episode.episodeId, first.episode.episodeId);
    assert.equal(card.episode.startedAtMs, first.episode.startedAtMs);
    assert.equal(card.episode.followupDueAtMs, first.episode.followupDueAtMs);
    assert.equal(card.message, card.episode.strategyAction);
    comfortTexts.add(card.comfort.text);
    assert.deepEqual((await rescue(f, request, 200)).episode, card.episode);
  }
  assert.equal(comfortTexts.size, 5);
  assert.deepEqual((await rescue(f, {}, 200)).episode, card.episode);

  const request = replace(card);
  for (const [message, kind] of [
    ["现在胸口疼，呼吸困难", "urgent"],
    ["戒烟药一次吃几毫克？", "medication"],
  ]) {
    const result = await rescue(f, { ...request, message }, 200);
    assert.equal(result.kind, kind);
    assert.equal(result.episode, undefined);
  }
  assert.deepEqual((await coach(f)).recentEpisodes, [card.episode]);

  await f.now(at(15 * minute));
  await rescue(f, request, 409);
  const due = await coach(f);
  assert.deepEqual(due.pendingFollowups, [card.episode]);
  assert.deepEqual(due.recentEpisodes, [card.episode]);
  const saved = await patch(f, card, helped);
  assert.equal(saved.followupStats.answeredCount, 1);
  assert.deepEqual(
    saved.strategyStats.map(({ strategyKey, helpedCount }) => [
      strategyKey,
      helpedCount,
    ]),
    [[card.episode.strategyKey, 1]],
  );
});

test("attaching a trigger updates only the requested rescue and leaves its action and followup intact", async (t) => {
  const f = await setup(t);
  const earlier = await rescue(f, { triggerKey: "饭后" });
  await f.now(at(15 * minute));
  const card = await rescue(f);
  const expected = { ...card.episode, triggerKey: "压力" };
  const saved = await patch(f, card, { triggerKey: " 压力 " });
  assert.deepEqual(saved.recentEpisodes, [expected, earlier.episode]);
  assert.deepEqual(saved.pendingFollowups, [earlier.episode]);
  assert.equal(saved.generation, card.generation);
  assert.deepEqual(
    (await patch(f, card, { triggerKey: "压力" })).recentEpisodes,
    saved.recentEpisodes,
  );
  assert.deepEqual((await rescue(f, {}, 200)).episode, expected);
  assert.deepEqual(saved.recentTriggerStats, []);
  assert.deepEqual((await send(f, "GET", "/api/quit")).events, []);

  for (const triggerKey of [" ", null, false, "烟".repeat(33)]) {
    await patch(f, card, { triggerKey }, 400);
  }
  assert.equal(
    (
      await f.send(
        "PATCH",
        `${episodesPath}/${card.episode.episodeId}`,
        { generation: card.generation, triggerKey: "无聊" },
        { Cookie: "" },
      )
    ).status,
    401,
  );
  await send(
    f,
    "PATCH",
    `${episodesPath}/${"0".repeat(24)}`,
    { generation: card.generation, triggerKey: "无聊" },
    404,
  );
  assert.deepEqual((await coach(f)).recentEpisodes, saved.recentEpisodes);

  const followedUp = await patch(f, card, helped);
  assert.equal(followedUp.recentEpisodes[0].triggerKey, "压力");
  await send(f, "DELETE", `${coachPath}/memory`);
  await patch(f, card, { triggerKey: "无聊" }, 409);
  assert.deepEqual((await coach(f)).recentEpisodes, []);
});

test("generated actions retain their strategy ranking by matching feedback, global feedback, and recent rejections", async (t) => {
  const f = await setup(t);
  const cards = [];
  for (let index = 0; index < 5; index++) {
    const offset = index * 15 * minute;
    await f.now(at(offset));
    const card = await rescue(f, { triggerKey: "压力" });
    assert.equal(card.actionSteps.join(""), card.episode.strategyAction);
    assert.equal(card.comfort.text, card.episode.strategyAction);
    cards.push(card);
    if (index === 1) await patch(f, card, { triggerKey: "饭后" });
    await f.now(at(offset + 15 * minute));
    await patch(f, card, rejected);
  }
  const keys = cards.map(({ episode }) => episode.strategyKey);
  assert.equal(new Set(keys).size, 5);

  // Give the first card one local success and the second two global successes.
  await patch(f, cards[0], helped);
  await patch(f, cards[1], helped);
  const global = await rescue(f, { triggerKey: "饭后" });
  assert.equal(global.episode.strategyKey, keys[1]);
  await f.now(at(90 * minute));
  await patch(f, global, helped);
  const local = await rescue(f, { triggerKey: "压力" });
  assert.equal(local.episode.strategyKey, keys[0]);

  await f.now(at(105 * minute));
  await patch(f, local, rejected);
  assert.equal(
    (await rescue(f, { triggerKey: "压力" })).episode.strategyKey,
    keys[1],
  );

  await f.now(at(8 * day));
  assert.equal(
    (await rescue(f, { triggerKey: "饭后" })).episode.strategyKey,
    keys[2],
  );
});

test("grouped feedback and time-gated no-smoking reports update coverage at the exact deadlines", async (t) => {
  const f = await setup(t);
  const card = await rescue(f);
  let state = await coach(f);
  assert.equal(state.followupStats.coverageRate, null);
  assert.equal(state.outcome1h.maturedCount, 0);

  await f.now(at(15 * minute));
  state = await coach(f);
  assert.deepEqual(state.followupStats, {
    dueCount: 1,
    answeredCount: 0,
    easedCount: 0,
    coverageRate: 0,
  });
  await patch(f, card, { cravingEased: true }, 400);
  await patch(f, card, { strategyFeedback: "helped" }, 400);
  await patch(f, card, { ...helped, smoked1h: false }, 400);
  await patch(f, card, { smoked24h: false }, 400);
  state = await patch(f, card, helped);
  assert.deepEqual(state.pendingFollowups, []);
  assert.deepEqual(state.followupStats, {
    dueCount: 1,
    answeredCount: 1,
    easedCount: 1,
    coverageRate: 1,
  });

  await f.now(at(hour - 1));
  await patch(f, card, { smoked1h: false }, 400);
  await f.now(at(hour));
  state = await coach(f);
  assert.deepEqual(state.outcome1h, {
    maturedCount: 1,
    confirmedCount: 0,
    smokeFreeCount: 0,
    smokedCount: 0,
    unknownCount: 1,
    coverageRate: 0,
    smokeFreeRate: null,
  });
  state = await patch(f, card, { smoked1h: false });
  assert.equal(state.recentEpisodes[0].window1hClosed, true);
  assert.equal(state.recentEpisodes[0].effectiveSmoked1h, false);
  assert.equal(state.recentEpisodes[0].effectiveSmoked24h, null);
  assert.equal(state.outcome1h.coverageRate, 1);

  await f.now(at(day - 1));
  await patch(f, card, { smoked24h: false }, 400);
  await f.now(at(day));
  state = await patch(f, card, { smoked24h: false });
  assert.equal(state.recentEpisodes[0].window24hClosed, true);
  assert.equal(state.recentEpisodes[0].strategyFeedback, "helped");
  assert.deepEqual(state.outcome24h, {
    maturedCount: 1,
    confirmedCount: 1,
    smokeFreeCount: 1,
    smokedCount: 0,
    unknownCount: 0,
    coverageRate: 1,
    smokeFreeRate: 1,
  });
});

test("relapse evidence overrides self-reports only inside the half-open windows and reverts on deletion", async (t) => {
  const f = await setup(t);
  await profile(f);
  const card = await rescue(f);
  await f.now(at(day + minute));
  await patch(f, card, { ...helped, smoked1h: false, smoked24h: false });

  async function evidence(offset, effective1h, effective24h) {
    const state = await send(
      f,
      "POST",
      "/api/quit/events",
      {
        kind: "relapse",
        triggerTag: "饭后",
        occurredAt: at(offset),
      },
      201,
    );
    const inserted = state.events.find(
      (event) => event.occurredAt === at(offset),
    );
    const next = await coach(f);
    const [{ smoked1h, smoked24h, effectiveSmoked1h, effectiveSmoked24h }] =
      next.recentEpisodes;
    assert.equal(smoked1h, false, "preserves the user's 1h report");
    assert.equal(smoked24h, false, "preserves the user's 24h report");
    assert.equal(effectiveSmoked1h, effective1h);
    assert.equal(effectiveSmoked24h, effective24h);
    assert.equal(next.outcome24h.smokedCount, Number(effective24h));
    const exported = await send(f, "GET", "/api/export");
    assert.deepEqual(
      exported.quit.coach.recentEpisodes[0],
      next.recentEpisodes[0],
    );
    await send(f, "DELETE", `/api/quit/events/${inserted.id}`);
    const afterDeletion = await coach(f);
    assert.equal(afterDeletion.recentEpisodes[0].effectiveSmoked1h, false);
    assert.equal(afterDeletion.recentEpisodes[0].effectiveSmoked24h, false);
  }

  await evidence(-1, false, false);
  await evidence(0, true, true);
  await evidence(hour - 1, true, true);
  await evidence(hour, false, true);
  await evidence(day - 1, false, true);
  await evidence(day, false, false);
  const reported = await patch(f, card, { smoked1h: true });
  assert.equal(reported.recentEpisodes[0].smoked24h, false);
  assert.equal(reported.recentEpisodes[0].effectiveSmoked24h, true);
});

test("memory clear isolates old trigger history and both resets reject stale generations", async (t) => {
  const f = await setup(t);
  await profile(f);
  await send(
    f,
    "POST",
    "/api/quit/events",
    { kind: "craving", triggerTag: "咖啡" },
    201,
  );
  const previous = await rescue(f, { triggerKey: "咖啡" });
  const baseline = {
    motivation: "  家人  ",
    rewardGoal: " 一次短途旅行 ",
    dependencyNote: "饭后最容易想抽",
  };
  const put = (generation, status = 200) =>
    send(f, "PUT", `${coachPath}/baseline`, { generation, baseline }, status);
  const remembered = await put(previous.generation);
  assert.deepEqual(remembered.baseline, {
    motivation: "家人",
    rewardGoal: "一次短途旅行",
    dependencyNote: "饭后最容易想抽",
  });
  assert.equal(remembered.recentTriggerStats[0].tag, "咖啡");

  await f.now(at(15 * minute));
  await patch(f, previous, helped);
  const cleared = await send(f, "DELETE", `${coachPath}/memory`);
  assert.notEqual(cleared.generation, previous.generation);
  assert.equal(cleared.contextSinceMs, startMs + 15 * minute);
  assert.deepEqual(cleared.baseline, {});
  assert.deepEqual(cleared.recentEpisodes, []);
  assert.deepEqual(cleared.recentTriggerStats, []);
  assert.deepEqual(cleared.strategyStats, []);
  assert.equal((await send(f, "GET", "/api/quit")).events.length, 1);
  await put(previous.generation, 409);
  await patch(f, previous, helped, 409);

  // The lower bound includes events at the reset time.
  await send(
    f,
    "POST",
    "/api/quit/events",
    { kind: "craving", triggerTag: "饭后" },
    201,
  );
  assert.deepEqual(
    (await coach(f)).recentTriggerStats.map(({ tag }) => tag),
    ["饭后"],
  );

  const newCard = await rescue(f);
  await put(newCard.generation);
  await f.now(at(hour));
  const reset = await send(f, "DELETE", "/api/quit");
  assert.equal(reset.profile, null);
  assert.deepEqual(reset.events, []);
  const next = await coach(f);
  assert.notEqual(next.generation, cleared.generation);
  assert.equal(next.contextSinceMs, startMs + hour);
  assert.deepEqual(next.recentEpisodes, []);
  assert.deepEqual(next.baseline, {});
  await put(cleared.generation, 409);
  await patch(f, newCard, helped, 409);
});

test("scheduled followups are opt-in, generic, atomically claimed, and never retried after a failed delivery", async (t) => {
  const sent = [];
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const f = await setup(t, {
    unsafeTriggerHandlers: true,
    outboundService: async (request) => {
      sent.push(await request.json());
      if (sent.length === 1) {
        entered.resolve();
        await release.promise;
        return Response.json({ code: 0 });
      }
      return Response.json({ code: 1, msg: "mock failure" });
    },
  });
  const trigger = async () => {
    const response = await f.mf.dispatchFetch(
      origin + "/cdn-cgi/local/scheduled",
    );
    assert.equal(response.status, 200, await response.text());
  };
  const settings = {
    enabled: false,
    webhookUrl: "https://webhook.test/reminder",
    webhookSecret: "",
    defaultAdvance: 0,
  };
  assert.equal((await send(f, "GET", reminderPath)).quitFollowupEnabled, false);
  assert.equal(
    (await send(f, "PUT", reminderPath, settings)).quitFollowupEnabled,
    false,
  );
  const first = await rescue(f, {
    triggerKey: "不要发送场景",
    message: "不要发送说明",
  });
  const claim = (episodeId) =>
    f.db
      .prepare(
        "SELECT push_claimed_at_ms, push_sent_at_ms FROM quit_coach_episodes WHERE episode_id=?",
      )
      .bind(episodeId)
      .first();

  await f.now(at(15 * minute));
  await trigger();
  assert.equal(sent.length, 0);
  assert.equal((await claim(first.episode.episodeId)).push_claimed_at_ms, null);

  await send(
    f,
    "PUT",
    reminderPath,
    { ...settings, webhookUrl: " ", quitFollowupEnabled: true },
    400,
  );
  await send(f, "PUT", reminderPath, {
    ...settings,
    quitFollowupEnabled: true,
  });
  assert.equal(
    (await send(f, "PUT", reminderPath, settings)).quitFollowupEnabled,
    true,
  );
  const second = await rescue(f, { triggerKey: "另一个私密场景" });
  await patch(f, second, helped);
  const firstRun = trigger();
  try {
    await Promise.race([
      entered.promise,
      firstRun.then(() =>
        assert.fail("scheduled run finished without attempting delivery"),
      ),
    ]);
    assert.equal(
      (await claim(first.episode.episodeId)).push_claimed_at_ms,
      startMs + 15 * minute,
    );
    await trigger();
    assert.equal(sent.length, 1);
  } finally {
    release.resolve();
    await firstRun;
  }
  assert.deepEqual(sent[0].content.post.zh_cn, {
    title: "四格计划 · 提醒",
    content: [[{ tag: "text", text: "你有一条待确认的戒烟回访" }]],
  });
  assert.equal(
    (await claim(first.episode.episodeId)).push_sent_at_ms,
    startMs + 15 * minute,
  );

  const failed = await rescue(f);
  await f.now(at(30 * minute));
  await trigger();
  await trigger();
  assert.equal(sent.length, 2);
  assert.deepEqual(await claim(failed.episode.episodeId), {
    push_claimed_at_ms: startMs + 30 * minute,
    push_sent_at_ms: null,
  });
  assert.equal(
    (await claim(second.episode.episodeId)).push_claimed_at_ms,
    null,
  );
  assert.ok(
    (await coach(f)).pendingFollowups.some(
      (episode) => episode.episodeId === failed.episode.episodeId,
    ),
  );
});

test("migration preserves past actions, and an active pre-AI episode only gains a new suggestion after model success", async (t) => {
  const f = await setup(t);
  await coach(f);
  await f.db
    .prepare("ALTER TABLE quit_coach_episodes DROP COLUMN suggestions_json")
    .run();
  const insert = f.db.prepare(
    `INSERT INTO quit_coach_episodes(user_id, episode_id, started_at_ms, strategy_key, followup_due_at_ms)
     VALUES (1, ?, ?, ?, ?)`,
  );
  const pastId = "a".repeat(24);
  const activeId = "b".repeat(24);
  await f.db.batch([
    insert.bind(pastId, startMs - hour, "water_break", startMs - 45 * minute),
    insert.bind(activeId, startMs, "change_location", startMs + 15 * minute),
  ]);
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0012_quit_coach_suggestions.sql", import.meta.url),
      "utf8",
    ),
  );

  const state = await coach(f);
  const [active, past] = state.recentEpisodes;
  assert.equal(past.episodeId, pastId);
  assert.equal(past.strategyTitle, "倒杯水，给自己五分钟");
  assert.equal(
    past.strategyAction,
    "设五分钟计时，倒一杯水，到无烟的地方慢慢喝几口。等计时结束，再决定接下来要做什么。",
  );
  assert.deepEqual(state.pendingFollowups, [past]);
  assert.equal(active.episodeId, activeId);
  assert.equal(active.strategyTitle, "换个地方待五分钟");
  await send(f, "PUT", "/api/settings/advice", { enabled: false });
  assert.equal((await rescue(f, {}, 400)).code, "ai_not_configured");
  assert.deepEqual((await coach(f)).recentEpisodes, [active, past]);

  await send(f, "PUT", "/api/settings/advice", {
    enabled: true,
    providerId: "rescue-test",
    model: "test-rescue",
  });
  const refreshed = await rescue(f, {}, 200);
  assert.equal(refreshed.episode.episodeId, activeId);
  assert.equal(refreshed.episode.followupDueAtMs, active.followupDueAtMs);
  assert.notEqual(refreshed.episode.strategyAction, active.strategyAction);
  assert.deepEqual(refreshed.comfort, {
    source: "ai",
    text: refreshed.episode.strategyAction,
  });
  assert.deepEqual((await coach(f)).recentEpisodes, [refreshed.episode, past]);
});

test("export includes the complete quit event and coach episode histories beyond the 200-row screen limits", async (t) => {
  const f = await setup(t);
  await profile(f);
  const { episode, generation } = await rescue(f);
  const count = 205;
  const oldest = at(-8 * day);
  await f.db.batch([
    f.db
      .prepare(
        `WITH RECURSIVE nums(n) AS (VALUES (1) UNION ALL SELECT n+1 FROM nums WHERE n<?)
       INSERT INTO quit_events(id, user_id, kind, trigger_tag, occurred_at, created_at)
       SELECT printf('%024x', n), 1, 'craving', '旧触发', ?, ? FROM nums`,
      )
      .bind(count, oldest, oldest),
    f.db
      .prepare(
        `WITH RECURSIVE nums(n) AS (VALUES (1) UNION ALL SELECT n+1 FROM nums WHERE n<?)
       INSERT INTO quit_coach_episodes(user_id, episode_id, started_at_ms, strategy_key, followup_due_at_ms, craving_eased, strategy_feedback)
       SELECT 1, printf('%024x', n), ?-n, ?, ?-n, 1, 'helped' FROM nums`,
      )
      .bind(
        count,
        startMs - day,
        episode.strategyKey,
        startMs - day + 15 * minute,
      ),
  ]);
  assert.equal((await send(f, "GET", "/api/quit")).events.length, 200);
  const state = await coach(f);
  assert.equal(state.recentEpisodes.length, 200);
  assert.equal(state.recentTriggerStats.length, 0);
  assert.equal(state.outcome1h.maturedCount, count);
  const exported = await send(f, "GET", "/api/export");
  assert.ok(exported.quit.profile);
  assert.equal(exported.quit.coach.generation, generation);
  assert.equal(exported.quit.events.length, count);
  assert.equal(exported.quit.coach.recentEpisodes.length, count + 1);
  assert.equal(exported.quit.coach.followupStats.answeredCount, count);
  assert.ok(
    exported.quit.coach.recentEpisodes.some(
      (item) => item.episodeId === episode.episodeId,
    ),
  );
});
