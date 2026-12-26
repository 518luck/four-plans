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
        name: "inline-dialogs",
        enforce: "pre",
        load(id) {
          // linkedom 没有弹窗所需的焦点和布局，直接渲染弹窗内容。
          if (id.endsWith("/ConfirmDialog.tsx"))
            return "export default ({ title }) => title";
          if (id.endsWith("/Modal.tsx"))
            return `export default ({ children, onClose }) => (
              <div role="dialog">
                <button aria-label="关闭弹窗" onClick={onClose} />
                {children}
              </div>
            )`;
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

function clickButton(label) {
  return act(async () =>
    [...document.querySelectorAll("button")]
      .find((button) => button.textContent.includes(label))
      .click(),
  );
}

test("飞书提醒扩展读取失败后可以重新读取", async (t) => {
  const render = await mount(t, "/src/FeishuReminderExtension.tsx");
  const onRetry = t.mock.fn();
  await render({ loading: true, onRetry });
  assert.doesNotMatch(document.body.textContent, /重新读取/);
  await render({ loading: false, onRetry });
  await clickButton("重新读取");
  assert.equal(onRetry.mock.callCount(), 1);
});

test("飞书提醒扩展关闭时丢弃草稿，保存时合并看板刷新后的设置", async (t) => {
  const render = await mount(t, "/src/FeishuReminderExtension.tsx");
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
  const onSaved = t.mock.fn();
  const show = (settings) => render({ settings, loading: false, onSaved });
  const open = () =>
    act(() => document.querySelector('button[aria-haspopup="dialog"]').click());
  const dialog = () => document.querySelector('[role="dialog"]');
  const switches = () =>
    Array.from(dialog().querySelectorAll('[role="switch"]'), (element) =>
      element.getAttribute("aria-checked"),
    );
  window.PointerEvent = window.Event;
  function toggle(index, checked) {
    // linkedom 没有原生点击复选框时的自动切换。
    const input = dialog().querySelectorAll('input[type="checkbox"]')[index];
    input.checked = checked;
    const control = dialog().querySelectorAll('[role="switch"]')[index];
    return act(() => control.click());
  }
  await show(original);
  assert.equal(dialog(), null);
  await open();
  assert.deepEqual(switches(), ["false", "true"]);
  await toggle(1, false);
  assert.deepEqual(switches(), ["false", "false"]);
  assert.equal(dialog().querySelector('input[type="url"]'), null);
  await act(() => document.querySelector('[aria-label="关闭弹窗"]').click());
  assert.equal(dialog(), null);
  assert.deepEqual(saved, []);
  await open();
  assert.deepEqual(switches(), ["false", "true"]);
  await toggle(0, true);
  assert.deepEqual(switches(), ["true", "true"]);
  await clickButton("发送测试消息");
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
  assert.equal(dialog(), null);
  assert.equal(onSaved.mock.callCount(), 1);
  const [settings] = onSaved.mock.calls[0].arguments;
  assert.deepEqual(settings, saved[0]);
  await show(settings);
  await open();
  assert.deepEqual(switches(), ["true", "true"]);
  assert.equal(
    dialog().querySelector('input[type="password"]').value,
    updated.webhookSecret,
  );
});

test("长期记忆清空后可撤销，确认遗忘失败时保留草稿供重试", async (t) => {
  const render = await mount(t, "/src/MascotExtensions.tsx");
  const settings = { personality: "easygoing", mascotMemory: "喜欢徒步" };
  const save = t.mock.fn(async () => true);
  save.mock.mockImplementationOnce(async () => false);
  const onOpenDiary = t.mock.fn();
  const show = (saveError) =>
    render({
      matches: { memory: true, care: false },
      config: { settings, save, saveError },
      onOpenDiary,
    });
  await show();
  assert.doesNotMatch(document.body.textContent, /喜欢徒步/);
  await act(() =>
    document.querySelector('[aria-label="扩展详情：长期记忆"]').click(),
  );
  const draft = () => document.querySelector("#mascot-memory").value;
  await clickButton("清空");
  assert.equal(draft(), "");
  await clickButton("撤销");
  assert.equal(draft(), settings.mascotMemory);
  await clickButton("管理多云日记");
  assert.equal(onOpenDiary.mock.callCount(), 1);
  assert.equal(save.mock.callCount(), 0);

  await clickButton("清空");
  await clickButton("确认遗忘");
  await show({ field: "memory", message: "保存失败" });
  assert.match(
    document.querySelector('[role="alert"]').textContent,
    /保存失败/,
  );
  assert.equal(draft(), "");
  await clickButton("确认遗忘");
  assert.equal(document.querySelector('[role="dialog"]'), null);
  assert.equal(save.mock.callCount(), 2);
  for (const call of save.mock.calls)
    assert.deepEqual(call.arguments, [{ mascotMemory: "" }, "memory"]);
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
