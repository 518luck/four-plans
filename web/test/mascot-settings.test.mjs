import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { useMascotSettings } from "../src/useMascotSettings.ts";

test("多云未单独配置时使用通用助手，切换角色只保存多云的选择，重新打开后保留", async (t) => {
  const { window } = parseHTML("<html><body><main></main></body></html>");
  const { document } = window;
  Object.assign(globalThis, {
    window,
    document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const root = createRoot(document.querySelector("main"));
  t.after(async () => {
    await act(() => root.unmount());
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    delete globalThis.document;
    delete globalThis.window;
  });

  const settings = { personality: "quiet", persona: "quit_coach" };
  const roles = [
    { id: "general", name: "通用助手", enabled: true },
    { id: "custom_writer", name: "写作教练", enabled: true },
  ];
  const writes = [];
  t.mock.method(globalThis, "fetch", async (url, { method, body }) => {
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
  });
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
