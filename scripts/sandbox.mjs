import { spawn } from "node:child_process";
import { readdir, rmdir, unlink } from "node:fs/promises";
import { createInterface } from "node:readline";
import { cleanupTask, docker } from "./docker-task.mjs";

function isJob(worker, name) {
  const prefix = `workerd-${worker}-SkillSandbox-`;
  return (
    name.startsWith(prefix) && /^[a-f0-9]{64}$/.test(name.slice(prefix.length))
  );
}

async function containers(prefix, run) {
  const output = await run(
    "ps",
    "-a",
    "--no-trunc",
    "--filter",
    `name=^/${prefix}`,
    "--format",
    "{{.Names}} {{.ID}}",
  );
  return new Map(
    output
      .split("\n")
      .filter(Boolean)
      .map((row) => row.split(" ")),
  );
}

// Do not discard unrecognised files from an interrupted execution.
async function removeTemporary(name, id, proxyId, run) {
  if (!/^[a-f0-9]{64}$/.test(id)) return;
  const [box] = JSON.parse(await run("inspect", id));
  const host = box.HostConfig;
  const proxy = name.endsWith("-proxy");
  if (
    box.Name !== "/" + name ||
    !["running", "exited", "created"].includes(box.State.Status) ||
    box.Mounts.length ||
    host.AutoRemove ||
    (proxy
      ? !box.Config.Image.startsWith("cloudflare/proxy-everything:") ||
        host.RestartPolicy.Name !== "no"
      : !box.Config.Image.startsWith("cloudflare-dev/skillsandbox-sandbox-") ||
        !proxyId ||
        host.NetworkMode !== "container:" + proxyId ||
        host.RestartPolicy.Name !== "on-failure")
  )
    throw Error(`保留状态或配置不符的容器 ${id}`);
  if (box.State.Status === "running") await run("stop", "--timeout", "10", id);
  const changes = await run("diff", id);
  const temporary = proxy
    ? /^A \/ca(?:\/ca\.(?:crt|key))?$/
    : /^(?:C \/tmp|A \/tmp\/\.workerd-exec-[a-f0-9-]+\.pid)$/;
  if (changes && !changes.split("\n").every((line) => temporary.test(line)))
    throw Error(`保留含未确认文件的容器 ${id}`);
  await run("rm", id);
  console.log("已删除本次沙盒临时容器", id);
}

export async function releaseProxy(worker, job, run = docker) {
  if (!isJob(worker, job)) return;
  const rows = await containers(job, run);
  const name = job + "-proxy";
  if (rows.size === 1 && rows.has(name))
    await removeTemporary(name, rows.get(name), null, run);
}

// The CLI can exit before Docker delivers the final destroy event.
export async function finishSandbox(worker, run = docker) {
  const rows = await containers(`workerd-${worker}-SkillSandbox-`, run);
  const jobs = new Set(
    [...rows.keys()].map((name) => name.replace(/-proxy$/, "")),
  );
  for (const job of jobs) {
    if (!isJob(worker, job)) continue;
    try {
      if (rows.has(job))
        await removeTemporary(
          job,
          rows.get(job),
          rows.get(job + "-proxy"),
          run,
        );
      await releaseProxy(worker, job, run);
    } catch (error) {
      console.warn("沙盒任务清理未完成", job, error.message);
    }
  }
}

// SkillSandbox uses random per-job objects and never writes application data
// to Durable Object storage. Never traverse the shared D1, KV or cache paths.
export async function removeSandboxMetadata(
  worker,
  parent = new URL("../cloudflare/.wrangler/state/v3/do/", import.meta.url),
) {
  if (!/^four-plans-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(worker))
    return;
  const directory = new URL(worker + "-SkillSandbox/", parent);
  const files = await readdir(directory, { withFileTypes: true }).catch(
    (error) => {
      if (error.code !== "ENOENT") throw error;
    },
  );
  if (!files) return;
  if (
    files.some(
      (file) =>
        !file.isFile() ||
        !/^(?:metadata|[a-f0-9]{64})\.sqlite(?:-wal|-shm)?$/.test(file.name),
    )
  )
    throw Error("沙盒状态目录有未知文件，已保留");
  const { DatabaseSync } = await import("node:sqlite");
  for (const file of files) {
    if (!file.name.endsWith(".sqlite")) continue;
    const db = new DatabaseSync(new URL(file.name, directory), {
      readOnly: true,
    });
    try {
      const table =
        file.name === "metadata.sqlite" ? "_cf_ALARM" : "__miniflare_do_name";
      if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name != ?").get(table))
        throw Error("沙盒状态含未知数据表，已保留");
    } finally {
      db.close();
    }
  }
  // Opening a WAL database read-only can create -wal and -shm files.
  const databases = new Set(
    files.map((f) => f.name).filter((name) => name.endsWith(".sqlite")),
  );
  const current = await readdir(directory, { withFileTypes: true });
  if (
    current.some(
      (f) => !f.isFile() || !databases.has(f.name.replace(/-(wal|shm)$/, "")),
    )
  )
    throw Error("沙盒状态目录有未核实的文件，已保留");
  for (const file of current) await unlink(new URL(file.name, directory));
  await rmdir(directory);
}

export function watchSandbox(worker, child) {
  const events = spawn(
    "docker",
    [
      "events",
      "--filter",
      "type=container",
      "--filter",
      "event=destroy",
      "--format",
      "{{.Actor.Attributes.name}}",
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  const warn = (error) =>
    console.warn("沙盒代理清理未完成，请检查本次实例", worker, error.message);
  events.on("error", warn);
  events.on("exit", () => {
    if (!events.killed) warn(new Error("Docker 事件监听已退出"));
  });
  async function finish() {
    await finishSandbox(worker);
    const remaining = await containers(
      `workerd-${worker}-SkillSandbox-`,
      docker,
    );
    await cleanupTask(worker);
    if (!remaining.size) await removeSandboxMetadata(worker);
    else warn(new Error("仍有容器未释放"));
  }
  child.once("close", () => {
    events.kill();
    onDestroy.close();
    setTimeout(() => finish().catch(warn), 2500);
  });
  const onDestroy = proxyCleanup(worker, (job) =>
    releaseProxy(worker, job).catch(warn),
  );
  createInterface({ input: events.stdout }).on("line", onDestroy);
}

export function proxyCleanup(worker, release) {
  const pending = new Map();
  function onDestroy(name) {
    if (!name.startsWith(`workerd-${worker}-SkillSandbox-`)) return;
    const job = name.replace(/-proxy$/, "");
    clearTimeout(pending.get(job));
    pending.delete(job);
    if (name === job) {
      pending.set(
        job,
        setTimeout(() => {
          pending.delete(job);
          release(job);
        }, 30_000),
      );
    }
  }
  onDestroy.close = () => {
    for (const timer of pending.values()) clearTimeout(timer);
    pending.clear();
  };
  return onDestroy;
}
