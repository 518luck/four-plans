import assert from "node:assert/strict";
import { test } from "vitest";
import { fixture } from "./fixture.mjs";

const path = "/api/chat/runtime-plugins";

test("运行时插件接口只读列出已挂载的 DSH 插件和版本", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.send("GET", path)).status, 401);
  await f.setup();

  const response = await f.send("GET", path);
  assert.equal(response.status, 200, await response.clone().text());
  const body = await response.json();
  assert.equal(body.cordis, "4.2.1");
  const names = body.plugins.map((plugin) => plugin.name);
  for (const name of [
    "AgentLoop",
    "llm-pi-ai",
    "SessionController",
    "TypertGatewayService",
    "WorkerSessionQuery",
  ])
    assert.ok(names.includes(name), name);
  for (const plugin of body.plugins) {
    assert.match(plugin.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
    assert.match(plugin.package, /^@deepseek-ai\/dsh-/);
  }
  assert.deepEqual(
    body.plugins.find((plugin) => plugin.name === "AgentLoop"),
    {
      name: "AgentLoop",
      package: "@deepseek-ai/dsh-agent-loop",
      version: "0.3.0-rc.4",
    },
  );
  // 只返回当前注册表中确实挂载的插件，而不是全部依赖。
  assert.equal(
    body.plugins.some(
      (plugin) => plugin.package === "@deepseek-ai/dsh-llm-retry",
    ),
    false,
  );
  assert.equal(
    body.plugins.some(
      (plugin) => plugin.package === "@deepseek-ai/dsh-agent-default-model",
    ),
    false,
  );

  // 接口只读，没有修改入口。
  assert.equal((await f.send("POST", path, {})).status, 404);
  assert.equal((await f.send("PATCH", path, {})).status, 404);
  assert.equal((await f.send("DELETE", path)).status, 404);
});
