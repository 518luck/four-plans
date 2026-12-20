import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { promisify } from "node:util";

const execute = promisify(execFile);
export async function docker(...args) {
  return (await execute("docker", args, { timeout: 15000 })).stdout.trim();
}

const owner = "io.four-plans.temporary";
const keep = "io.four-plans.keep";
const tagLabel = "io.four-plans.build-tag";

async function removeImage(id, task, run) {
  const [image] = JSON.parse(await run("image", "inspect", id));
  const labels = image.Config.Labels;
  const tag = labels?.[tagLabel];
  if (
    image.Id !== id ||
    labels?.[owner] !== task ||
    labels[keep] !== undefined ||
    !tag ||
    image.RepoTags?.length !== 1 ||
    image.RepoTags[0] !== tag ||
    !(
      tag.startsWith(task + ":") ||
      /^cloudflare-dev\/skillsandbox-sandbox-[a-f0-9]+:[a-f0-9]{8}$/.test(tag)
    ) ||
    (await run("ps", "-aq", "--filter", "ancestor=" + id))
  )
    return "共享、交付或归属未确认";
  await run("image", "rm", "--no-prune", id);
}

async function removeVolume(name, task, run) {
  const [volume] = JSON.parse(await run("volume", "inspect", name));
  if (
    volume.Name !== name ||
    volume.Labels?.[owner] !== task ||
    Object.keys(volume.Labels).some(
      (key) => key !== owner && key !== "com.docker.volume.anonymous",
    ) ||
    volume.Driver !== "local" ||
    Object.keys(volume.Options ?? {}).length ||
    !(
      name.startsWith(task + "-") ||
      (Object.hasOwn(volume.Labels, "com.docker.volume.anonymous") &&
        /^[a-f0-9]{64}$/.test(name))
    ) ||
    (await run("ps", "-aq", "--filter", "volume=" + name))
  )
    return "有引用或归属未确认";
  // Docker has no volume 'is empty' operation. Never mount unowned volumes.
  const empty = await run(
    "run",
    "--rm",
    "--pull=never",
    "--network=none",
    "--read-only",
    "--mount",
    `type=volume,src=${name},dst=/check,readonly,volume-nocopy`,
    "--entrypoint",
    "python3",
    "python:3.12-slim-bookworm",
    "-IS",
    "-c",
    "import os; print('empty' if not os.listdir('/check') else 'nonempty')",
  );
  if (empty !== "empty") return "卷含数据或无法确认内容，须逐项核实";
  await run("volume", "rm", name);
}

export async function cleanupTask(task, run = docker) {
  if (!/^four-plans-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(task))
    throw Error("无效任务 ID");
  const kept = [];
  for (const [type, remove] of [
    ["volume", removeVolume],
    ["image", removeImage],
  ]) {
    const args = [type, "ls", "-q", "--filter", `label=${owner}=${task}`];
    if (type === "image") args.push("--no-trunc");
    const ids = await run(...args);
    for (const id of new Set(ids.split("\n").filter(Boolean))) {
      try {
        const reason = await remove(id, task, run);
        if (reason) kept.push({ type, id, reason });
        else console.log("已清理任务资源", type, id);
      } catch (error) {
        kept.push({ type, id, reason: error.message });
      }
    }
  }
  for (const item of kept)
    console.warn("已保留", item.type, item.id, item.reason);
  return kept;
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  if (!command) throw Error("需要指定任务命令");
  const task = "four-plans-" + randomUUID();
  console.log("Docker 临时资源任务", task);
  // The command can signal its parent before spawn() returns.
  process.on("SIGINT", () => interrupt("SIGINT"));
  process.on("SIGTERM", () => interrupt("SIGTERM"));
  const child = spawn(command, args, {
    stdio: "inherit",
    detached: process.platform !== "win32",
    env: {
      ...process.env,
      FOUR_PLANS_TASK: task,
      FOUR_PLANS_TEMP_LABEL: owner + "=" + task,
    },
  });
  function interrupt(signal) {
    if (child.exitCode !== null || child.signalCode !== null || !child.pid)
      return;
    if (process.platform === "win32") child.kill(signal);
    else process.kill(-child.pid, signal);
  }
  try {
    const [code, signal] = await once(child, "close");
    process.exitCode = code ?? (signal === "SIGINT" ? 130 : 143);
  } finally {
    await cleanupTask(task);
  }
}
