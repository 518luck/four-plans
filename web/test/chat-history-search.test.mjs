import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { createServer } from "vite";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

async function historyHook(t) {
  const vite = await createServer({
    root: resolve(import.meta.dirname, ".."),
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { useChatHistory } = await vite.ssrLoadModule("/src/useChatHistory.ts");
  const { window } = parseHTML("<html><body><main></main></body></html>");
  const globals = {
    window,
    document: window.document,
    HTMLElement: window.HTMLElement,
    Element: window.Element,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  Object.assign(globalThis, globals);
  const root = createRoot(window.document.querySelector("main"));
  const latest = { current: null };
  const onUnauthorized = () => {};
  function Harness() {
    latest.current = useChatHistory("chat", onUnauthorized);
    return null;
  }
  t.after(async () => {
    await act(() => root.unmount());
    for (const key of Object.keys(globals)) delete globalThis[key];
  });
  return {
    latest,
    render: () => act(() => root.render(createElement(Harness))),
    settle: () =>
      act(async () => {
        await new Promise((done) => setImmediate(done));
      }),
  };
}

const summary = (id, extra = {}) => ({
  id,
  title: id,
  pinned: false,
  persona: "",
  providerId: "",
  model: "",
  space: "chat",
  includeContext: true,
  createdAt: "2026-10-10T00:00:00.000Z",
  updatedAt: "2026-10-10T00:00:00.000Z",
  ...extra,
});

test("历史搜索防抖请求，忽略过期结果，清空后恢复最近会话", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { latest, render, settle } = await historyHook(t);
  const calls = [];
  const pending = [];
  t.mock.method(globalThis, "fetch", (path) => {
    const url = new URL(path, "https://example.test");
    assert.equal(url.pathname, "/api/chat/sessions");
    assert.equal(url.searchParams.get("space"), "chat");
    calls.push({
      q: url.searchParams.get("q"),
      cursor: url.searchParams.get("cursor"),
    });
    const wait = deferred();
    pending.push(wait);
    return wait.promise;
  });

  await render();
  assert.deepEqual(calls, [{ q: null, cursor: null }]);
  assert.equal(latest.current.loading, true);
  await act(async () => {
    pending[0].resolve(
      Response.json({
        sessions: [summary("recent", { title: "最近对话" })],
        nextCursor: "recent-next",
      }),
    );
    await pending[0].promise;
  });
  await settle();
  assert.equal(latest.current.loading, false);
  assert.deepEqual(
    latest.current.sessions.map(({ id }) => id),
    ["recent"],
  );
  assert.equal(latest.current.nextCursor, "recent-next");

  await act(() => latest.current.setQuery("戒"));
  await act(() => t.mock.timers.tick(100));
  assert.equal(calls.length, 1);
  assert.equal(latest.current.settledTerm, "");
  await act(() => latest.current.setQuery("戒烟"));
  await act(() => t.mock.timers.tick(179));
  assert.equal(calls.length, 1);
  await act(() => t.mock.timers.tick(1));
  await settle();
  assert.deepEqual(calls.at(-1), { q: "戒烟", cursor: null });
  assert.equal(latest.current.settledTerm, "戒烟");
  assert.equal(latest.current.loading, true);
  assert.deepEqual(latest.current.sessions, []);

  // A newer query starts before the older response returns.
  await act(() => latest.current.setQuery("读书"));
  await act(() => t.mock.timers.tick(180));
  await settle();
  assert.deepEqual(calls.at(-1), { q: "读书", cursor: null });
  assert.equal(pending.length, 3);
  await act(async () => {
    pending[2].resolve(
      Response.json({
        sessions: [
          summary("book", { title: "读书会", match: "…周末一起读书…" }),
        ],
        nextCursor: null,
      }),
    );
    await pending[2].promise;
  });
  await settle();
  assert.deepEqual(latest.current.sessions, [
    summary("book", { title: "读书会", match: "…周末一起读书…" }),
  ]);
  assert.equal(latest.current.loading, false);

  await act(async () => {
    pending[1].resolve(
      Response.json({
        sessions: [summary("quit", { title: "戒烟计划" })],
        nextCursor: null,
      }),
    );
    await pending[1].promise;
  });
  await settle();
  assert.deepEqual(
    latest.current.sessions.map(({ id }) => id),
    ["book"],
  );
  assert.equal(latest.current.settledTerm, "读书");

  await act(() => latest.current.setQuery(""));
  await act(() => t.mock.timers.tick(1));
  await settle();
  assert.deepEqual(calls.at(-1), { q: null, cursor: null });
  // A session saved while the recent list reloads stays after the page arrives.
  await act(() =>
    latest.current.save(
      summary("saved", {
        title: "加载期间保存",
        updatedAt: "2026-10-13T00:00:00.000Z",
      }),
    ),
  );
  await act(async () => {
    pending[3].resolve(
      Response.json({
        sessions: [
          summary("fresh", {
            title: "新的最近对话",
            updatedAt: "2026-10-12T00:00:00.000Z",
          }),
        ],
        nextCursor: null,
      }),
    );
    await pending[3].promise;
  });
  await settle();
  assert.deepEqual(
    latest.current.sessions.map(({ id }) => id),
    ["saved", "fresh"],
  );
  assert.equal(latest.current.settledTerm, "");
});

test("搜索结果分页去重，刷新按新匹配重建，保存只更新已显示匹配", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { latest, render, settle } = await historyHook(t);
  const calls = [];
  let handler = () => Response.json({ sessions: [], nextCursor: null });
  t.mock.method(globalThis, "fetch", (path) => {
    const url = new URL(path, "https://example.test");
    const q = url.searchParams.get("q");
    const cursor = url.searchParams.get("cursor");
    calls.push({ q, cursor });
    return handler(q, cursor);
  });
  handler = (q) =>
    q === null
      ? Response.json({
          sessions: [summary("recent")],
          nextCursor: "recent-next",
        })
      : Response.json({
          sessions: [
            summary("first", {
              title: "历史一",
              updatedAt: "2026-10-12T00:00:00.000Z",
              match: "…历史…",
            }),
            summary("second", {
              title: "历史二",
              pinned: true,
              match: "…历史二…",
            }),
          ],
          nextCursor: "search-next",
        });

  await render();
  await settle();
  assert.deepEqual(calls, [{ q: null, cursor: null }]);
  await act(() => latest.current.setQuery(" 历史 "));
  await act(() => t.mock.timers.tick(180));
  await settle();
  assert.deepEqual(calls.at(-1), { q: "历史", cursor: null });
  assert.deepEqual(
    latest.current.sessions.map(({ id }) => id),
    ["second", "first"],
  );

  handler = (q, cursor) => {
    assert.equal(q, "历史");
    assert.equal(cursor, "search-next");
    return Response.json({
      sessions: [
        summary("second", { title: "历史二", pinned: true, match: "…历史二…" }),
        summary("third", {
          title: "历史三",
          updatedAt: "2026-10-11T00:00:00.000Z",
          match: "…历史…",
        }),
      ],
      nextCursor: null,
    });
  };
  await act(() => latest.current.loadMore());
  await settle();
  assert.deepEqual(calls.at(-1), { q: "历史", cursor: "search-next" });
  assert.deepEqual(
    latest.current.sessions.map(({ id }) => id),
    ["second", "first", "third"],
  );
  assert.equal(latest.current.nextCursor, null);

  await act(() =>
    latest.current.save(summary("elsewhere", { title: "不匹配" })),
  );
  assert.deepEqual(
    latest.current.sessions.map(({ id }) => id),
    ["second", "first", "third"],
  );
  await act(() =>
    latest.current.save(
      summary("third", {
        title: "历史三（改）",
        updatedAt: "2026-10-11T00:00:00.000Z",
      }),
    ),
  );
  assert.equal(
    latest.current.sessions.find(({ id }) => id === "third").title,
    "历史三（改）",
  );
  assert.equal(
    latest.current.sessions.find(({ id }) => id === "third").match,
    "…历史…",
  );
  await act(() => latest.current.remove("first"));
  assert.deepEqual(
    latest.current.sessions.map(({ id }) => id),
    ["second", "third"],
  );

  // Rebuilding a search replaces older pages and drops rows that no longer match.
  handler = (q) => {
    assert.equal(q, "历史");
    return Response.json({
      sessions: [summary("third", { title: "只剩这条", match: "…历史…" })],
      nextCursor: "rebuilt-next",
    });
  };
  await act(() => latest.current.refresh());
  await settle();
  assert.deepEqual(
    latest.current.sessions.map(({ id }) => id),
    ["third"],
  );
  assert.equal(latest.current.nextCursor, "rebuilt-next");

  handler = (q) =>
    q === "不存在"
      ? Response.json({ error: "搜索失败" }, { status: 503 })
      : Response.json({ sessions: [], nextCursor: null });
  await act(() => latest.current.setQuery("不存在"));
  await act(() => t.mock.timers.tick(180));
  await settle();
  assert.equal(latest.current.error, "搜索失败");
  assert.equal(latest.current.loading, false);
  handler = () =>
    Response.json({
      sessions: [summary("found", { title: "找到了" })],
      nextCursor: null,
    });
  await act(() => latest.current.retry());
  await settle();
  assert.equal(latest.current.error, "");
  assert.deepEqual(
    latest.current.sessions.map(({ id }) => id),
    ["found"],
  );
});
