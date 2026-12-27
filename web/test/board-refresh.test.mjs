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

async function openDiaryTask(t, readState) {
  const render = await mount(t, "/src/ScheduledTasksPanel.tsx");
  const date = "2026-12-12";
  t.mock.timers.enable({ apis: ["setInterval"] });
  t.mock.method(globalThis, "fetch", async (url, { signal }) => {
    if (url.endsWith("/entries")) return Response.json([]);
    return Response.json({
      tasks: [],
      diary: {
        date,
        enabled: true,
        time: "22:00",
        rule: { repeat: "once", date },
        state: await readState(signal),
      },
    });
  });
  await render({
    visible: true,
    search: "",
    config: {},
    mascotName: "多云",
    navigation: { selectedId: "mascot-diary", revision: 0 },
  });
  return () => act(async () => t.mock.timers.tick(3000));
}

test("多云日记运行中显示进度并禁用任务操作，失败后恢复操作并标记失败", async (t) => {
  let state = "running";
  const poll = await openDiaryTask(t, () => state);
  const list = () =>
    document.querySelector('[aria-label="定时任务列表"]').textContent;
  const disabled = (label) =>
    document.querySelector(`[aria-label="${label}"]`).disabled;
  assert.match(list(), /运行中/);
  assert.doesNotMatch(document.body.textContent, /已结束/);
  assert.equal(disabled("更多任务操作"), true);
  assert.equal(disabled("编辑任务"), true);

  state = "failed";
  await poll();
  assert.match(list(), /上次失败/);
  assert.match(document.body.textContent, /日记生成失败/);
  assert.equal(disabled("更多任务操作"), false);
  assert.equal(disabled("编辑任务"), false);
});

test("多云日记轮询等待上一轮慢请求完成", async (t) => {
  const slow = Promise.withResolvers();
  const read = t.mock.fn(() => slow.promise);
  read.mock.mockImplementationOnce(() => "running");
  const poll = await openDiaryTask(t, read);
  await poll();
  const [signal] = read.mock.calls[1].arguments;
  await poll();
  assert.equal(signal.aborted, false);
  assert.equal(read.mock.callCount(), 2);
  await act(async () => slow.resolve("failed"));
  assert.match(document.body.textContent, /日记生成失败/);
});

test("定时聊天和多云日记只在提交时提醒缺少模型，保留表单且不写入", async (t) => {
  const render = await mount(t, "/src/ScheduledTaskEditor.tsx");
  const { toast } = await vite.ssrLoadModule("/src/components/ui/toast.tsx");
  const notify = t.mock.method(toast, "add", () => {});
  const request = t.mock.method(globalThis, "fetch", async (_, { body }) =>
    Response.json(JSON.parse(body)),
  );
  const config = { providers: [], available: [], settings: {} };
  const chat = { id: "daily", prompt: "列出今天的重点" };
  const diary = { enabled: false, time: "22:00", prompt: "记下今天的事" };
  const onSaved = t.mock.fn();
  const submit = () =>
    act(() =>
      document
        .querySelector("form")
        .dispatchEvent(new window.Event("submit", { bubbles: true })),
    );
  const button = () => document.querySelector('button[type="submit"]');

  for (const [index, task] of [undefined, chat, diary].entries()) {
    await render({ key: index, task, config, onSaved, mascotName: "多云" });
    assert.doesNotMatch(document.body.textContent, /模型分配|去分配模型/);
    assert.equal(notify.mock.callCount(), index);
    assert.equal(button().disabled, false);
    if (!task) assert.ok(button().hasAttribute("formNoValidate"));
    await submit();
    assert.equal(notify.mock.callCount(), index + 1);
    const [notice] = notify.mock.calls[index].arguments;
    assert.match(notice.title, task === diary ? /日记/ : /定时聊天/);
    assert.match(notice.description, /模型分配/);
    assert.equal(
      document.querySelector("textarea").defaultValue,
      task?.prompt ?? "",
    );
  }
  assert.equal(request.mock.callCount(), 0);
  assert.equal(onSaved.mock.callCount(), 0);

  const provider = { id: "demo", name: "示例", models: [{ id: "text" }] };
  await render({
    key: 2,
    task: diary,
    config: {
      providers: [provider],
      available: [provider],
      settings: { providerId: provider.id, model: "text" },
    },
    onSaved,
    mascotName: "多云",
  });
  await submit();
  assert.equal(notify.mock.callCount(), 3);
  assert.equal(request.mock.callCount(), 1);
  assert.equal(onSaved.mock.calls[0].arguments[0].prompt, diary.prompt);
});

test("缺少模型时打开主动关心会提示并回弹，已开启的仍可关闭", async (t) => {
  const render = await mount(t, "/src/MascotExtensions.tsx");
  const { toast } = await vite.ssrLoadModule("/src/components/ui/toast.tsx");
  const notify = t.mock.method(toast, "add", () => {});
  const save = t.mock.fn();
  const show = (careEnabled, smallTalkReady) =>
    render({
      matches: { memory: false, care: true },
      config: {
        settings: { personality: "easygoing", careEnabled },
        providers: [],
        smallTalkReady,
        save,
      },
    });
  window.PointerEvent = window.Event;
  const control = () => document.querySelector('[aria-label="允许主动关心"]');
  function toggle(next) {
    document.querySelector('input[type="checkbox"]').checked = next;
    return act(() => control().click());
  }
  await show(false, false);
  assert.doesNotMatch(document.body.textContent, /模型分配/);
  await act(() =>
    document.querySelector('[aria-label="扩展详情：主动关心"]').click(),
  );
  assert.doesNotMatch(
    document.querySelector('[role="dialog"]').textContent,
    /模型分配/,
  );
  await act(() => document.querySelector('[aria-label="关闭弹窗"]').click());
  assert.equal(notify.mock.callCount(), 0);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await toggle(true);
  const [notice] = notify.mock.calls[0].arguments;
  assert.match(notice.title, /没有.*模型/);
  assert.match(notice.description, /模型分配/);
  assert.equal(control().getAttribute("aria-checked"), "true");
  await act(async () => t.mock.timers.tick(500));
  assert.equal(control().getAttribute("aria-checked"), "false");
  assert.equal(save.mock.callCount(), 0);

  await show(true, false);
  await toggle(false);
  await show(false, true);
  await toggle(true);
  assert.equal(notify.mock.callCount(), 1);
  assert.deepEqual(
    save.mock.calls.map((call) => call.arguments),
    [
      [{ careEnabled: false }, "care"],
      [{ careEnabled: true }, "care"],
    ],
  );
});

test("关闭戒烟劝告时不显示引导正文，保留设置和收藏夹", async (t) => {
  const render = await mount(t, "/src/QuitAdviceCard.tsx");
  const onOpenSettings = t.mock.fn();
  await render({ aiEnabled: false, favorites: [], onOpenSettings });
  assert.match(document.body.textContent, /清醒提醒.*收藏夹/);
  assert.equal(document.querySelectorAll(".quit-advice-text").length, 0);
  await clickButton("劝告设置");
  assert.equal(onOpenSettings.mock.callCount(), 1);
});
