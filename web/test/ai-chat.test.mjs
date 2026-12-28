// @vitest-environment node
import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { featureModel, defaultModelFeatures } from "../../shared/modelDefaults.mts";
import {
  adviceModelBinding,
  featureModelOptions,
  getChatModels,
} from "../src/aiChatModels.ts";
import { chatRoleOptions } from "../src/aiChatRoles.ts";
import { mergeChatSessions } from "../src/useChatHistory.ts";
import { isConfiguredProvider } from "../src/llmProviders.ts";
import { speechModels } from "../../shared/modelCatalog.mts";
import {
  ApiError,
  cancelAiChatSend,
  discoverSkills,
  importAiChatSkill,
  listAiChatSessions,
  previewSkill,
  request,
  sendAiChatMessage,
} from "../src/api.ts";

const provider = (id) => ({
  id,
  name: id,
  defaultModel: id + "-default",
  models: [{ id: id + "-default" }],
});
const available = [provider("first"), provider("preferred")];
const preferred = { providerId: "preferred", model: "manual-id" };
const missing = { providerId: "removed", model: "other" };

test("功能下拉按供应商区分同名模型，支持搜索名称、ID 和手填的文本模型", () => {
  const providers = [
    {
      ...provider("first"),
      name: "Acme",
      defaultModel: "shared",
      models: [
        { id: "shared", label: "Acme-轻量版" },
        { id: "voice", kind: "speech" },
        { id: "image", kind: "other" },
      ],
    },
    { ...provider("preferred"), models: [{ id: "shared" }] },
  ];
  const options = featureModelOptions(providers, [
    preferred,
    preferred,
    missing,
    { providerId: "first", model: "voice" },
    { providerId: "first", model: "gpt-4o-mini-tts" },
    undefined,
  ]);
  assert.deepEqual(
    options.map(({ providerId, model }) => [providerId, model]),
    [
      ["first", "shared"],
      ["preferred", "shared"],
      ["preferred", "preferred-default"],
      ["preferred", "manual-id"],
    ],
  );
  assert.equal(options[0].label, "Acme · 轻量版");
  for (const query of ["acme", "轻量版", "acme-轻量版", "shared"]) {
    assert.ok(options[0].search.includes(query));
  }
});

test("戒烟劝告单独指定供应商时，功能下拉和测试生成使用同一默认模型", () => {
  const advice = { enabled: true, providerId: "first", model: "" };
  const binding = adviceModelBinding(available, advice);
  assert.deepEqual(binding, { providerId: "first", model: "first-default" });
  assert.deepEqual(
    getChatModels(available, preferred, binding).selected,
    binding,
  );
  assert.deepEqual(adviceModelBinding(available, preferred), preferred);
  assert.equal(
    adviceModelBinding(available, { providerId: "", model: "" }),
    undefined,
  );
  const remaining = available.slice(1);
  assert.equal(
    getChatModels(remaining, preferred, adviceModelBinding(remaining, advice))
      .selected,
    undefined,
  );
});

test("分功能模型随默认值切换，手选模型优先，已删除的供应商不会被替换", () => {
  const fixed = { providerId: "first", model: "first-default" };
  const settings = { ...preferred, featureModels: { board: fixed } };
  for (const key of defaultModelFeatures) {
    assert.deepEqual(
      featureModel(settings, key),
      key === "board" ? fixed : preferred,
    );
  }
  const board = featureModel(settings, "board");
  assert.deepEqual(
    getChatModels(available, board, preferred).selected,
    preferred,
  );
  const changed = { ...settings, model: "new" };
  assert.equal(featureModel(changed, "mascot").model, "new");
  assert.deepEqual(featureModel(changed, "board"), fixed);
  assert.equal(
    getChatModels(available.slice(1), board, null).selected,
    undefined,
  );
  assert.equal(
    featureModel({ ...changed, featureModels: {} }, "board").model,
    "new",
  );
});

test("online skills use the selected publisher and import only the previewed file", async (t) => {
  const query = "复盘 & 周报";
  const files = [{ path: "references/week.md", base64: "aGk=" }];
  const result = {
    reference: { source: "clawhub", owner: "team", slug: "review" },
    displayName: "Review",
    summary: "周报",
  };
  const markdown =
    "---\nname: weekly-review\ndescription: 周报\n---\n总结本周。";
  const calls = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path, options) => {
    const url = new URL(path, "https://local.test");
    calls.push([
      options.method ?? "GET",
      url.pathname,
      Object.fromEntries(url.searchParams),
      options.body,
    ]);
    if (url.pathname.endsWith("/discover"))
      return Response.json({ skills: [result] });
    if (url.pathname.endsWith("/preview"))
      return Response.json({ name: "weekly-review", markdown, files });
    return Response.json({
      name: "weekly-review",
      description: "周报",
      enabled: true,
    });
  });
  const { signal } = new AbortController();
  const {
    skills: [skill],
  } = await discoverSkills({ source: "clawhub", q: query }, signal);
  const preview = await previewSkill(skill.reference, signal);
  assert.deepEqual(calls, [
    [
      "GET",
      "/api/chat/skills/discover",
      { source: "clawhub", q: query },
      undefined,
    ],
    ["GET", "/api/chat/skills/preview", result.reference, undefined],
  ]);
  await importAiChatSkill(preview);
  assert.deepEqual(calls[2], [
    "PUT",
    "/api/chat/skills",
    {},
    JSON.stringify({ markdown, files }),
  ]);
});

test("role menus only show disabled roles when identifying a saved selection", () => {
  const active = { id: "general", name: "通用助手", enabled: true };
  const off = { id: "custom_1", name: "旅行伙伴", enabled: false };
  assert.deepEqual(chatRoleOptions([active, off]), [
    { value: active.id, label: active.name, disabled: false },
  ]);
  assert.deepEqual(chatRoleOptions([off], off.id), [
    { value: off.id, label: "旅行伙伴（已停用）", disabled: true },
  ]);
  assert.deepEqual(chatRoleOptions([off]), []);
});

test("requests keep their deadline and caller cancellation, including the chat timeout", async (t) => {
  const deadlines = [];
  const signals = [];
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    deadlines.push({ ms, controller });
    return controller.signal;
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_path, { signal }) => {
    signals.push(signal);
    return new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
    });
  });

  const caller = new AbortController();
  const failure = { name: "Error", status: 0 };
  const diary = assert.rejects(
    request("/api/diary/entries", { signal: caller.signal }),
    failure,
  );
  const chat = assert.rejects(
    sendAiChatMessage({ content: "计划" }, caller.signal),
    failure,
  );
  const mascot = assert.rejects(
    sendAiChatMessage({ content: "计划", space: "mascot" }, caller.signal),
    failure,
  );

  assert.deepEqual(
    deadlines.map(({ ms }) => ms),
    [12_000, 490_000, 55_000],
  );
  deadlines[0].controller.abort();
  assert.equal(signals[0].aborted, true);
  assert.equal(caller.signal.aborted, false);
  assert.equal(signals[1].aborted, false);
  caller.abort();
  assert.equal(signals[1].aborted, true);
  assert.equal(signals[2].aborted, true);
  await Promise.all([diary, chat, mascot]);
});

test("model menus shorten matching provider prefixes while preserving full bindings", () => {
  const providers = [
    {
      ...provider("deepseek"),
      name: "DeepSeek",
      models: [
        { id: "deepseek-v4.1-flash", label: "DeepSeek-V4.1-Flash" },
        { id: "deepseek-v4-pro", label: "DeepSeek V4-Pro" },
        { id: "custom-1", label: "DeepSeeker Plus" },
        { id: "custom-2", label: "My DeepSeek V4" },
        { id: "DEEPSEEK-myModel" },
      ],
    },
    {
      ...provider("router"),
      name: "OpenRouter",
      models: [{ id: "deepseek/deepseek-v4-pro", label: "DeepSeek V4-Pro" }],
    },
  ];
  const binding = { providerId: "deepseek", model: "deepseek-v4.1-flash" };
  const result = getChatModels(providers, null, binding);
  assert.deepEqual(
    result.groups.map(({ models }) => models.map(({ label }) => label)),
    [
      ["V4.1-Flash", "V4-Pro", "DeepSeeker Plus", "My DeepSeek V4", "myModel"],
      ["DeepSeek V4-Pro"],
    ],
  );
  assert.deepEqual(result.selected, binding);
  assert.equal(result.providerName, "DeepSeek");
  assert.equal(result.selectedLabel, "V4.1-Flash");
  const switched = getChatModels(providers, binding, result.options.at(-1));
  assert.equal(switched.providerName, "OpenRouter");
  assert.equal(switched.selectedLabel, "DeepSeek V4-Pro");
  assert.deepEqual(result.options.at(-1), {
    providerId: "router",
    model: "deepseek/deepseek-v4-pro",
  });
});

test("chat only overrides reasoning effort for supported levels of the selected model", () => {
  const providers = [
    {
      ...provider("chat"),
      protocol: "openai",
      models: [{ id: "deepseek-flash" }, { id: "gpt-4o-mini" }],
    },
  ];
  const binding = { providerId: "chat", model: "deepseek-flash" };
  const initial = getChatModels(providers, binding, null);
  assert.equal(initial.reasoning.defaultLevel, "high");
  assert.equal(initial.effortLabel, "深度");
  assert.equal(initial.effortOverride, undefined);
  const highest = getChatModels(providers, binding, null, "max");
  assert.equal(highest.effortOverride, "max");
  assert.equal(highest.effortLabel, "最高");
  assert.equal(
    getChatModels(providers, binding, null, "medium").effortOverride,
    undefined,
  );
  const switched = getChatModels(
    providers,
    binding,
    { providerId: "chat", model: "gpt-4o-mini" },
    "max",
  );
  assert.equal(switched.reasoning, undefined);
  assert.equal(switched.effortLabel, "模型默认");
  assert.equal(switched.effortOverride, undefined);
});

test("new chats wait for preferences and respect manually entered model IDs", () => {
  assert.equal(getChatModels(available, null, null).selected, undefined);
  assert.deepEqual(
    getChatModels(available, preferred, null).selected,
    preferred,
  );
  const unbound = { providerId: "", model: "" };
  assert.deepEqual(getChatModels(available, unbound, null).selected, {
    providerId: "first",
    model: "first-default",
  });
});

test("the model menu can restore the new chat default after switching models", () => {
  const first = { providerId: "first", model: "first-default" };
  const switched = getChatModels(available, preferred, first);
  assert.deepEqual(switched.selected, first);
  assert.deepEqual(switched.defaultModel, preferred);
  const unbound = { providerId: "", model: "" };
  assert.deepEqual(
    getChatModels(available, unbound, preferred).defaultModel,
    first,
  );
  assert.equal(
    getChatModels(available, missing, first).defaultModel,
    undefined,
  );
  assert.equal(getChatModels(available, null, first).defaultModel, undefined);
});

test("a missing binding leaves models available for explicit selection only", () => {
  const history = getChatModels(available, preferred, missing);
  assert.equal(history.selected, undefined);
  assert.equal(history.selectedLabel, undefined);
  assert.equal(history.providerName, undefined);
  assert.ok(history.options.length > 0);
  assert.equal(getChatModels(available, missing, null).selected, undefined);
  const replacement = history.options[0];
  assert.deepEqual(
    getChatModels(available, missing, replacement).selected,
    replacement,
  );
});

test("migrated provider drafts stay out of model selection until configured", () => {
  const draft = { ...provider("draft"), hasApiKey: true, baseUrl: "" };
  const ready = {
    ...provider("ready"),
    hasApiKey: true,
    baseUrl: "https://example.test",
  };
  const models = getChatModels(
    [draft, ready].filter(isConfiguredProvider),
    { providerId: "", model: "" },
    null,
  );
  assert.deepEqual(models.options, [
    { providerId: ready.id, model: ready.defaultModel },
  ]);
});

test("history keeps pins above new replies and restores unpinned chats to their date across pages", () => {
  const pin = {
    id: "pin",
    pinned: true,
    updatedAt: "2026-10-01T08:00:00.000Z",
  };
  const chat = {
    id: "chat",
    pinned: false,
    updatedAt: "2026-10-03T08:00:00.000Z",
  };
  const reply = {
    ...chat,
    title: "新消息",
    updatedAt: "2026-10-04T08:00:00.000Z",
  };
  const saved = mergeChatSessions([reply], [pin, chat]);
  assert.deepEqual(saved, [pin, reply]);
  const unpinned = { ...pin, pinned: false };
  const current = mergeChatSessions([unpinned], saved);
  assert.deepEqual(current, [reply, unpinned]);
  const earlier = { ...chat, id: "earlier" };
  assert.deepEqual(mergeChatSessions(current, [earlier, pin]), [
    reply,
    earlier,
    unpinned,
  ]);
});

test("history requests preserve the opaque cursor, including on retry", async (t) => {
  const cursor = "a/+b==";
  const paths = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
    const url = new URL(path, "https://example.test");
    assert.equal(url.searchParams.get("space"), "mascot");
    paths.push(url.searchParams.get("cursor"));
    if (paths.length === 2)
      return Response.json({ error: "稍后重试" }, { status: 503 });
    return Response.json({
      sessions: [],
      nextCursor: paths.length === 1 ? cursor : null,
    });
  });
  const first = await listAiChatSessions("mascot");
  await assert.rejects(
    () => listAiChatSessions("mascot", first.nextCursor),
    ApiError,
  );
  assert.equal(
    (await listAiChatSessions("mascot", first.nextCursor)).nextCursor,
    null,
  );
  assert.deepEqual(paths, [null, cursor, cursor]);
});

test("history search trims the query and omits blank terms", async (t) => {
  const urls = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
    urls.push(
      Object.fromEntries(new URL(path, "https://example.test").searchParams),
    );
    return Response.json({ sessions: [], nextCursor: null });
  });
  await listAiChatSessions("chat", undefined, "  戒烟 计划 ");
  await listAiChatSessions("chat", "a/+b==", "   ");
  assert.deepEqual(urls, [
    { space: "chat", q: "戒烟 计划" },
    { space: "chat", cursor: "a/+b==" },
  ]);
});

test("native speech presets are built in only at the matching provider endpoint", () => {
  const model = { id: "speech-2.8-turbo", label: "我的音色模型" };
  const provider = { id: "minimax", protocol: "openai", models: [model] };
  const native = speechModels({
    ...provider,
    baseUrl: "https://api.minimax.cn/v1",
  });
  assert.deepEqual(native.find(({ id }) => id === model.id), {
    ...model,
    builtIn: true,
  });
  assert.deepEqual(
    speechModels({ ...provider, baseUrl: "https://proxy.example.test/v1" }),
    [{ ...model, builtIn: false }],
  );
});

test("stopping distinguishes a committed reply from a cancelled send and network errors", async (t) => {
  const statuses = [409, 204, 503];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_path, { method }) => {
    assert.equal(method, "DELETE");
    const status = statuses.shift();
    return status === 204
      ? new Response(null, { status })
      : Response.json({ error: "请求状态" }, { status });
  });
  assert.equal(await cancelAiChatSend("request"), "completed");
  assert.equal(await cancelAiChatSend("request"), "cancelled");
  await assert.rejects(
    () => cancelAiChatSend("request"),
    (error) => error instanceof ApiError && error.status === 503,
  );
});

test("chat emits text before completion across split UTF-8 bytes and event boundaries", async (t) => {
  const encoder = new TextEncoder();
  const received = Promise.withResolvers();
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_path, options) => {
    assert.equal(options.headers.Accept, "application/x-ndjson");
    return new Response(readable);
  });
  const deltas = [];
  const pending = sendAiChatMessage(
    { content: "提问" },
    new AbortController().signal,
    (text) => {
      deltas.push(text);
      received.resolve(text);
    },
  );
  const first = encoder.encode(
    JSON.stringify({ type: "delta", text: "你好" }) + "\n",
  );
  const split = first.indexOf(encoder.encode("你")[0]) + 1;
  await writer.write(first.slice(0, split));
  assert.deepEqual(deltas, []);
  await writer.write(first.slice(split));
  assert.equal(await received.promise, "你好");

  const result = {
    session: { id: "chat" },
    assistantMessage: { content: "你好！" },
  };
  await writer.write(
    encoder.encode(
      [
        JSON.stringify({ type: "delta", text: "！" }),
        JSON.stringify({ type: "done", result }),
      ].join("\n"),
    ),
  );
  await writer.close();
  assert.deepEqual(await pending, result);
  assert.deepEqual(deltas, ["你好", "！"]);
});

test("a stream error or unfinished reply rejects instead of completing the chat", async (t) => {
  const delta = JSON.stringify({ type: "delta", text: "部分回复" }) + "\n";
  const error = JSON.stringify({
    type: "error",
    error: "模型暂不可用",
    status: 503,
  });
  const bodies = [delta + error, delta];
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () => new Response(bodies.shift()),
  );
  for (const [status, message] of [
    [503, "模型暂不可用"],
    [502, "回复传输中断，请重试"],
  ]) {
    const deltas = [];
    await assert.rejects(
      sendAiChatMessage(
        { content: "提问" },
        new AbortController().signal,
        (text) => deltas.push(text),
      ),
      (cause) =>
        cause instanceof ApiError &&
        cause.status === status &&
        cause.message === message,
    );
    assert.deepEqual(deltas, ["部分回复"]);
  }
});

test("chat menus exclude speech and transcription, including stale preferences", () => {
  const mixed = {
    ...provider("openai"),
    protocol: "openai",
    models: [
      { id: "chat" },
      { id: "tts-1" },
      { id: "voice-alias", kind: "speech" },
      { id: "whisper-1" },
    ],
    defaultModel: "tts-1",
  };
  const unbound = { providerId: "", model: "" };
  const menu = getChatModels([mixed], unbound, null);
  assert.deepEqual(menu.options, [{ providerId: "openai", model: "chat" }]);
  assert.deepEqual(menu.selected, menu.options[0]);
  assert.equal(
    getChatModels([mixed], { providerId: "openai", model: "voice-alias" }, null)
      .selected,
    undefined,
  );
});
