import assert from "node:assert/strict";
import { expect, test, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { useMascotSettings } from "../src/useMascotSettings.ts";
import { toast } from "../src/components/ui/toast.tsx";

test("多云未单独配置时使用通用助手，切换角色只保存多云的选择，重新打开后保留", async (t) => {
  const main = document.createElement("main");
  document.body.append(main);
  const root = createRoot(main);
  t.onTestFinished(async () => {
    await act(() => root.unmount());
    main.remove();
  });

  const settings = { personality: "quiet", persona: "quit_coach" };
  const roles = [
    { id: "general", name: "通用助手", enabled: true },
    { id: "custom_writer", name: "写作教练", enabled: true },
  ];
  const writes = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (url, { method, body }) => {
      if (url === "/api/chat/roles") return Response.json({ roles });
      if (url === "/api/settings/llm-providers")
        return Response.json({ providers: [] });
      assert.equal(url, "/api/assistant/settings");
      if (method === "PUT") {
        const change = JSON.parse(body);
        writes.push(change);
        Object.assign(settings, change);
      }
      return Response.json(settings);
    },
  );
  const generation = { current: 1 };
  let config;
  function Settings() {
    config = useMascotSettings("test", assert.fail, generation);
    return null;
  }
  await act(() => root.render(createElement(Settings)));
  assert.equal(config.selectedMascotPersona, "general");
  assert.deepEqual(writes, []);
  await act(() => config.changeMascotPersona("custom_writer"));
  assert.deepEqual(writes, [{ mascotPersona: "custom_writer" }]);
  await act(() => root.render(createElement(Settings, { key: "reopen" })));
  assert.equal(config.selectedMascotPersona, "custom_writer");
});

test("保存助手设置失败时使用浮动提示并保留原设置", async (t) => {
  const main = document.createElement("main");
  document.body.append(main);
  const root = createRoot(main);
  t.onTestFinished(async () => {
    await act(() => root.unmount());
    main.remove();
  });
  const notify = vi.spyOn(toast, "add").mockImplementation(() => "toast-id");
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (url, options = {}) => {
      if (url === "/api/chat/roles") return Response.json({ roles: [] });
      if (url === "/api/settings/llm-providers")
        return Response.json({ providers: [] });
      if (url === "/api/assistant/settings") {
        if (options.method === "PUT")
          return Response.json({ error: "保存失败" }, { status: 500 });
        return Response.json({ personality: "quiet" });
      }
      throw new Error("unexpected request " + url);
    },
  );
  let config;
  function Settings() {
    config = useMascotSettings("test", assert.fail, { current: 1 });
    return null;
  }
  await act(() => root.render(createElement(Settings)));
  await act(async () => {
    await config.save({ mascotMemory: "新记忆" });
  });
  expect(notify).toHaveBeenCalledWith(
    expect.objectContaining({ type: "error", title: "保存失败" }),
  );
  expect(config.settings.personality).toBe("quiet");
  expect(config.settings.mascotMemory).toBeUndefined();
});
