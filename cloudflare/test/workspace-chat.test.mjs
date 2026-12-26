import assert from "node:assert/strict";
import { test } from "node:test";
import { fixture, origin } from "./fixture.mjs";

const path = "/api/settings/workspace-chat";

async function checkState(response, collapsed) {
  assert.equal(response.status, 200, await response.clone().text());
  assert.deepEqual(await response.json(), { collapsed });
}

test("工作区输入框只允许登录后读写收起状态，非法设置不覆盖原选择", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.send("GET", path)).status, 401);
  assert.equal((await f.send("PUT", path, { collapsed: true })).status, 401);
  await f.setup();
  await checkState(await f.send("GET", path), null);
  await checkState(await f.send("PUT", path, { collapsed: true }), true);
  for (const body of [
    {},
    { collapsed: null },
    { collapsed: "false" },
    { collapsed: 0 },
    { collapsed: false, draft: "草稿" },
  ]) {
    assert.equal((await f.send("PUT", path, body)).status, 400);
  }
  await checkState(await f.send("GET", path), true);
});

test("电脑收起后手机同步为气泡，手机展开后电脑也读到展开状态", async (t) => {
  const f = await fixture(t);
  await f.setup();
  await checkState(await f.send("PUT", path, { collapsed: true }), true);

  // 独立登录，不替换 fixture 持有的电脑会话。
  const login = await f.mf.dispatchFetch(origin + "/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({
      username: "测试空间",
      password: "test-password-42",
    }),
  });
  assert.equal(login.status, 200, await login.text());
  const phone = { Cookie: login.headers.get("Set-Cookie").split(";")[0] };
  await checkState(await f.send("GET", path, undefined, phone), true);
  await checkState(
    await f.send("PUT", path, { collapsed: false }, phone),
    false,
  );
  await checkState(await f.send("GET", path), false);
  const stored = await f.db
    .prepare("SELECT value FROM settings WHERE key='workspace_chat_collapsed'")
    .first("value");
  assert.equal(stored, "false");
});
