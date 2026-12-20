import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { once } from "node:events";
import { createServer } from "node:net";
import { test } from "node:test";
import {
  finishSandbox,
  removeSandboxMetadata,
  proxyCleanup,
  releaseProxy,
} from "../../scripts/sandbox.mjs";
import { checkPort, wranglerDevArgs } from "../../scripts/wrangler.mjs";

test("启动前识别已用端口，保留原监听", async (t) => {
  const host = "127.0.0.1";
  const server = createServer().listen(0, host);
  t.after(() => server.close());
  await once(server, "listening");
  const { port } = server.address();
  await assert.rejects(checkPort(host, String(port)), /复用/);
  assert.equal(server.listening, true);
  await checkPort(host, 0);
});

const worker = "four-plans-test";
const job = "workerd-" + worker + "-SkillSandbox-" + "a".repeat(64);
const id = "b".repeat(64);
const row = job + "-proxy " + id;

test("沙盒环境保留独立实例名，普通模式不启用容器", () => {
  const args = wranglerDevArgs("127.0.0.1", 8792, worker);
  const start = args.indexOf("--env");
  assert.deepEqual(args.slice(start, start + 4), [
    "--env",
    "sandbox",
    "--name",
    worker,
  ]);
  assert.ok(!wranglerDevArgs("127.0.0.1", 8792).includes("--env"));
});

function scenario({
  rows = row,
  changes = {},
  diff = "A /ca\nA /ca/ca.key\nA /ca/ca.crt",
} = {}) {
  const calls = [];
  const execution = "c".repeat(64);
  const run = async (...args) => {
    calls.push(args);
    const [command, target] = args;
    if (command === "ps") return rows;
    if (command === "inspect") {
      const isJob = target === execution;
      return JSON.stringify([
        {
          Name: "/" + job + (isJob ? "" : "-proxy"),
          State: { Status: "running" },
          Config: {
            Image: isJob
              ? "cloudflare-dev/skillsandbox-sandbox-84bfbb47f6a0:test"
              : "cloudflare/proxy-everything:3cb1195@sha256:abc",
          },
          Mounts: [],
          HostConfig: {
            AutoRemove: false,
            RestartPolicy: { Name: isJob ? "on-failure" : "no" },
            NetworkMode: isJob ? "container:" + id : "bridge",
          },
          ...changes,
        },
      ]);
    }
    if (command === "diff")
      return target === execution
        ? "C /tmp\nA /tmp/.workerd-exec-abc.pid"
        : diff;
    if (command === "rm")
      rows = rows
        .split("\n")
        .filter((line) => !line.endsWith(target))
        .join("\n");
    else assert.equal(command, "stop");
  };
  return { calls, run };
}

test("只删除任务独占的代理，重复检查无副作用", async () => {
  for (const status of ["running", "exited", "created"]) {
    const { calls, run } = scenario({ changes: { State: { Status: status } } });
    await releaseProxy(worker, job, run);
    await releaseProxy(worker, job, run);
    const actions = calls.filter(([cmd]) => cmd === "stop" || cmd === "rm");
    assert.deepEqual(
      actions,
      status === "running"
        ? [
            ["stop", "--timeout", "10", id],
            ["rm", id],
          ]
        : [["rm", id]],
    );
  }
});

test("其他会话、代理本身和不完整事件不触发 Docker 操作", async () => {
  const { calls, run } = scenario();
  for (const event of [
    job.replace(worker, "four-plans-other"),
    job + "-proxy",
    job.slice(0, -1),
  ])
    await releaseProxy(worker, event, run);
  assert.deepEqual(calls, []);
});

test("保留尚有执行容器、挂载数据、其他镜像和未确认文件的代理", async () => {
  for (const rows of ["", row + "\n" + job + " " + id, job + " " + id]) {
    const { calls, run } = scenario({ rows });
    await releaseProxy(worker, job, run);
    assert.equal(calls.length, 1);
  }
  for (const changes of [
    { Name: "/other" },
    { Mounts: [{}] },
    { Config: { Image: "other" } },
    { State: { Status: "paused" } },
    { HostConfig: { AutoRemove: true } },
    { HostConfig: { RestartPolicy: { Name: "always" } } },
  ]) {
    const { calls, run } = scenario({ changes });
    await assert.rejects(releaseProxy(worker, job, run), /保留/);
    assert.equal(calls.length, 2);
  }
  const { calls, run } = scenario({ diff: "A /workspace/report.pdf" });
  await assert.rejects(releaseProxy(worker, job, run), /未确认文件/);
  assert.ok(!calls.some(([cmd]) => cmd === "rm"));
});

test("退出时即使错过销毁事件也按顺序回收本实例执行容器和代理", async () => {
  const execution = "c".repeat(64);
  const { calls, run } = scenario({ rows: row + "\n" + job + " " + execution });
  await finishSandbox(worker, run);
  assert.deepEqual(
    calls.filter(([cmd]) => cmd === "rm"),
    [
      ["rm", execution],
      ["rm", id],
    ],
  );
  const other = scenario({ rows: row.replace(worker, "four-plans-other") });
  await finishSandbox(worker, other.run);
  assert.equal(other.calls.length, 1);
});

test("正常清理取消等待，重载后只复查仍未清理的本次任务", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const released = [];
  const onDestroy = proxyCleanup(worker, (name) => released.push(name));
  const normal = job.slice(0, -1) + "f";
  onDestroy(normal);
  onDestroy(job);
  onDestroy(job.replace(worker, "four-plans-other"));
  t.mock.timers.tick(10000);
  onDestroy(normal + "-proxy");
  t.mock.timers.tick(19999);
  assert.deepEqual(released, []);
  t.mock.timers.tick(1);
  assert.deepEqual(released, [job]);
});

test("仅清理本实例的临时沙盒元数据，未知文件与相邻目录保留", async (t) => {
  const root = await mkdtemp(tmpdir() + "/four-plans-do-");
  t.after(() => rm(root, { recursive: true, force: true }));
  const parent = pathToFileURL(root + "/");
  const name = "four-plans-01234567-1234-1234-1234-123456789abc";
  const directory = root + "/" + name + "-SkillSandbox";
  await mkdir(directory);
  await writeFile(root + "/other.sqlite", "keep");
  await writeFile(directory + "/metadata.sqlite", "");
  await writeFile(directory + "/note", "keep");
  await assert.rejects(removeSandboxMetadata(name, parent), /已保留/);
  assert.equal((await readdir(directory)).length, 2);
  await rm(directory + "/note");
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(directory + "/metadata.sqlite");
  db.exec("CREATE TABLE notes (body TEXT)");
  db.close();
  await assert.rejects(removeSandboxMetadata(name, parent), /未知数据表/);
  await writeFile(directory + "/metadata.sqlite", "");
  const clean = new DatabaseSync(directory + "/metadata.sqlite");
  clean.exec("PRAGMA journal_mode=WAL; CREATE TABLE _cf_ALARM (id INTEGER)");
  clean.close();
  await removeSandboxMetadata(name, parent);
  assert.deepEqual(await readdir(root), ["other.sqlite"]);
});
