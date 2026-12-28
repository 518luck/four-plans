import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import { cleanupTask } from "../../scripts/docker-task.mjs";

const task = "four-plans-01234567-1234-1234-1234-123456789abc";
const label = "io.four-plans.temporary";
const tag = task + ":test";
const image = "sha256:" + "a".repeat(64);
const anon = "b".repeat(64);
const named = task + "-scratch";

function fixture({
  tags = [tag],
  owner = task,
  kept = false,
  reference = "",
  contents = "empty",
  driver = "local",
} = {}) {
  const calls = [];
  const labels = {
    [label]: owner,
    ...(kept ? { "io.four-plans.keep": "true" } : {}),
  };
  const run = async (...args) => {
    calls.push(args);
    const [cmd, op, id] = args;
    if (op === "ls") {
      assert.ok(args.includes("label=" + label + "=" + task));
      return cmd === "volume" ? anon + "\n" + named : image;
    }
    if (op === "inspect") {
      if (cmd === "image")
        return JSON.stringify([
          {
            Id: image,
            RepoTags: tags,
            Config: { Labels: { ...labels, "io.four-plans.build-tag": tag } },
          },
        ]);
      return JSON.stringify([
        {
          Name: id,
          Driver: driver,
          Labels: {
            ...labels,
            ...(id === anon ? { "com.docker.volume.anonymous": "" } : {}),
          },
        },
      ]);
    }
    if (cmd === "ps") {
      assert.equal(op, "-aq");
      return reference;
    }
    if (cmd === "run") {
      assert.ok(
        args.includes("--rm") &&
          args.includes("--network=none") &&
          args.includes("--pull=never"),
      );
      assert.match(args[args.indexOf("--mount") + 1], /readonly,volume-nocopy/);
      return contents;
    }
    assert.equal(op, "rm");
  };
  return { run, calls };
}

test("按本次任务标签回收独占镜像和两种空卷，不强制删除", async () => {
  const { calls, run } = fixture();
  assert.deepEqual(await cleanupTask(task, run), []);
  assert.deepEqual(
    calls.filter((args) => args[1] === "rm"),
    [
      ["volume", "rm", anon],
      ["volume", "rm", named],
      ["image", "rm", "--no-prune", image],
    ],
  );
});

test("其他任务、交付物和有容器引用的资源不挂载也不删除", async () => {
  for (const options of [
    { owner: "someone-else" },
    { kept: true },
    { reference: "stopped-container" },
  ]) {
    const { calls, run } = fixture(options);
    assert.equal((await cleanupTask(task, run)).length, 3);
    assert.ok(!calls.some((args) => args[1] === "rm" || args[0] === "run"));
  }
});

test("保留多标签或被重新标记的镜像、非空和无法检查的卷", async () => {
  for (const options of [
    { tags: [tag, "shared:latest"], contents: "nonempty" },
    { tags: ["delivery:latest"], driver: "remote" },
    { tags: [], contents: "" },
  ]) {
    const { calls, run } = fixture(options);
    assert.equal((await cleanupTask(task, run)).length, 3);
    assert.ok(!calls.some((args) => args[1] === "rm"));
  }
});

test("拒绝没有完整运行标识的清理请求", async () => {
  const { run, calls } = fixture();
  await assert.rejects(cleanupTask("four-plans", run), /无效/);
  assert.equal(calls.length, 0);
});

test(
  "任务命令成功、失败或被中断后都用本次标识收尾，并保留退出码",
  { skip: process.platform === "win32" },
  async (t) => {
    const dir = await mkdtemp(path.join(tmpdir(), "four-plans-cli-"));
    t.onTestFinished(() => rm(dir, { recursive: true, force: true }));
    await writeFile(
      path.join(dir, "docker"),
      '#!/bin/sh\necho "$@" >> "$LOG"\n',
      { mode: 0o700 },
    );
    const entry = fileURLToPath(
      new URL("../../scripts/docker-task.mjs", import.meta.url),
    );
    for (const [action, status] of [
      ["exit 0", 0],
      ["exit 17", 17],
      ['kill -TERM "$PPID"; exec sleep 5', 143],
      ['kill -INT "$PPID"; exec sleep 5', 130],
    ]) {
      const log = path.join(dir, String(status));
      const result = spawnSync(
        process.execPath,
        [
          entry,
          "sh",
          "-c",
          'echo "$FOUR_PLANS_TEMP_LABEL" > "$LOG"; ' + action,
        ],
        {
          timeout: 8000,
          encoding: "utf8",
          env: { ...process.env, PATH: dir + ":" + process.env.PATH, LOG: log },
        },
      );
      assert.equal(result.status, status, result.stderr);
      const [marker, ...calls] = (await readFile(log, "utf8"))
        .trim()
        .split("\n");
      assert.match(
        marker,
        /^io\.four-plans\.temporary=four-plans-[a-f0-9-]{36}$/,
      );
      assert.deepEqual(calls, [
        "volume ls -q --filter label=" + marker,
        "image ls -q --filter label=" + marker + " --no-trunc",
      ]);
    }
  },
);
