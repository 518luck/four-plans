import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import { test } from "vitest";
import { checkPort, wranglerDevArgs } from "../../scripts/wrangler.mjs";

test("启动前识别已用端口，保留原监听", async (t) => {
  const host = "127.0.0.1";
  const server = createServer().listen(0, host);
  t.onTestFinished(() => server.close());
  await once(server, "listening");
  const { port } = server.address();
  await assert.rejects(checkPort(host, String(port)), /复用/);
  assert.equal(server.listening, true);
  await checkPort(host, 0);
});

test("开发入口保持本地运行，并允许使用配置中的远程绑定", () => {
  const args = wranglerDevArgs("127.0.0.1", 8792);
  assert.ok(args.includes("dev"));
  assert.equal(args[args.indexOf("--ip") + 1], "127.0.0.1");
  assert.equal(args[args.indexOf("--port") + 1], "8792");
  assert.equal(args[args.indexOf("--define") + 1], "FOUR_PLANS_LOCAL_LOG:true");
  for (const option of ["--local", "--remote", "--env", "--name"])
    assert.ok(!args.includes(option));
});
