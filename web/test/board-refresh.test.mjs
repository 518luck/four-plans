import assert from "node:assert/strict";
import { resolve } from "node:path";
import { after, before, test } from "node:test";
import { parseHTML } from "linkedom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { createServer } from "vite";

let vite;
before(async () => {
  vite = await createServer({
    root: resolve(import.meta.dirname, ".."),
    plugins: [
      {
        name: "inline-confirm",
        enforce: "pre",
        load(id) {
          // linkedom 没有弹窗所需的焦点和布局，直接渲染确认文案。
          if (id.endsWith("/ConfirmDialog.tsx"))
            return "export default ({ title }) => title";
        },
      },
    ],
    server: { middlewareMode: true, ws: false, watch: null },
  });
});
after(() => vite.close());

test("刷新后按地址打开当前栏目，根地址和未知地址打开计划总览", async () => {
  const { navigation, viewHash, viewFromHash } = await vite.ssrLoadModule(
    "/src/SidebarQuickRail.tsx",
  );
  for (const [view, label] of navigation) {
    const hash = viewHash(view);
    assert.equal(hash, view === "board" ? "" : `#${view}`, label);
    assert.equal(viewFromHash(hash), view, label);
  }
  assert.equal(viewFromHash("#unknown"), "board");
});

async function mount(t, path) {
  const { default: Panel } = await vite.ssrLoadModule(path);
  const { window } = parseHTML("<html><body><main></main></body></html>");
  const { document, HTMLElement } = window;
  Object.assign(globalThis, {
    window,
    document,
    HTMLElement,
    Element: window.Element,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const root = createRoot(document.querySelector("main"));
  t.after(async () => {
    await act(() => root.unmount());
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.HTMLElement;
    delete globalThis.Element;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  return (props) => act(() => root.render(createElement(Panel, props)));
}

test("持久计划删除确认只对打开时的版本有效", async (t) => {
  const render = await mount(t, "/src/RecurringPanel.tsx");
  const plan = {
    id: "goal",
    title: "读书",
    notes: "",
    status: "active",
    version: 1,
    start: "2026-12-01",
    end: "2026-12-31",
    effectiveDate: "2026-12-01",
    completed: 0,
    generated: 2,
  };
  const show = (item) =>
    render({ plans: [item], recurringDate: "2026-12-02", busy: false });
  await show(plan);
  await act(() =>
    document.querySelector('[aria-label="删除持久计划：读书"]').click(),
  );
  const confirm = () => document.body.textContent.includes("删除「读书」？");
  assert.ok(confirm());
  await show({ ...plan, completed: 1 });
  assert.ok(confirm());
  await show({ ...plan, version: 2, end: "2027-06-30" });
  assert.equal(confirm(), false);
});

test("看板刷新后保留本地改动，保存飞书提醒沿用最新的其他设置", async (t) => {
  const render = await mount(t, "/src/ReminderSettingsPanel.tsx");
  const original = {
    enabled: false,
    quitFollowupEnabled: true,
    defaultAdvance: 5,
    webhookUrl: "https://example.org/old",
    webhookSecret: "old",
  };
  const updated = {
    ...original,
    defaultAdvance: 15,
    webhookUrl: "https://example.org/new",
    webhookSecret: "new",
  };
  const saved = [];
  t.mock.method(globalThis, "fetch", async (url, { body }) => {
    if (url.endsWith("/test")) return Response.json({ message: "测试通过" });
    saved.push(JSON.parse(body));
    return Response.json(saved.at(-1));
  });
  const show = (initialSettings) =>
    render({ initialSettings, onSaved() {}, onNotify() {} });
  await show(original);
  // linkedom 没有原生点击复选框时的自动切换。
  window.PointerEvent = window.Event;
  document.querySelector('input[type="checkbox"]').checked = true;
  await act(() => document.querySelector('[role="switch"]').click());
  assert.equal(
    document.querySelector('[role="switch"]').getAttribute("aria-checked"),
    "true",
  );
  await act(() =>
    [...document.querySelectorAll("button")]
      .find((button) => button.textContent.includes("发送测试消息"))
      .click(),
  );
  assert.match(document.body.textContent, /测试通过/);
  await show(updated);
  assert.equal(
    document.querySelector('input[type="url"]').value,
    updated.webhookUrl,
  );
  assert.doesNotMatch(document.body.textContent, /测试通过/);
  await act(() =>
    document
      .querySelector("form")
      .dispatchEvent(new window.Event("submit", { bubbles: true })),
  );
  assert.deepEqual(saved, [{ ...updated, enabled: true }]);
});

test("资源用量读取失败可重试，刷新时会话失效通知应用退出", async (t) => {
  const render = await mount(t, "/src/ResourcePanel.tsx");
  const onUnauthorized = t.mock.fn();
  let status = 503;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: "读取失败" }, { status }),
  );
  await render({ onUnauthorized });
  assert.match(document.body.textContent, /读取失败，可点击刷新/);
  assert.equal(onUnauthorized.mock.callCount(), 0);

  status = 401;
  await act(() =>
    document.querySelector('[aria-label="刷新资源用量"]').click(),
  );
  assert.equal(onUnauthorized.mock.callCount(), 1);
});
