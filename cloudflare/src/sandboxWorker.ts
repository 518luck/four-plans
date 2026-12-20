import { DurableObject } from "cloudflare:workers";
import { Files } from "@cloudflare/sandbox";
import {
  AI_CHAT_SKILL_FILE_MAX_BYTES,
  type SkillPackage,
} from "../../shared/contracts";
import { readBoundedBytes } from "./auth";
import type { Artifact } from "./chatArtifacts";
import type { SkillJob } from "./skillSandbox";

export { default } from "./index";

export class SkillSandbox extends DurableObject {
  async run(pack: SkillPackage | undefined, job: SkillJob) {
    const container = this.ctx.container!;
    const files = new Files(container);
    const log: string[] = [];
    const output: Artifact[] = [];
    // A late abort makes local workerd try to kill processes in a destroyed container.
    const controller = new AbortController();
    const { signal } = controller;
    const timeout = setTimeout(() => controller.abort(), 90_000);
    const command = async (argv: string[]) => {
      const proc = await container.exec(argv, {
        cwd: "/workspace",
        signal,
        stderr: "combined",
      });
      const bytes = await readBoundedBytes(new Response(proc.stdout), 65536);
      const code = await proc.exitCode;
      const message = new TextDecoder().decode(bytes).trim().slice(0, 2000);
      if (code !== 0) throw Error(`退出码 ${code}，${message}`);
      return message;
    };
    try {
      container.start({
        image: container.images.sandbox,
        enableInternet: false,
      });
      if (pack)
        await files.writeFile("/workspace/SKILL.md", pack.markdown, { signal });
      const paths = new Set(["SKILL.md"]);
      const dirs = new Set<string>();
      for (const { path, base64 } of pack?.files ?? []) {
        const dir = path.slice(0, path.lastIndexOf("/") + 1);
        if (dir && !dirs.has(dir)) {
          await files.mkdir("/workspace/" + dir, { recursive: true, signal });
          dirs.add(dir);
        }
        await files.writeFile(
          "/workspace/" + path,
          Uint8Array.fromBase64(base64),
          { signal },
        );
        paths.add(path);
      }
      for (const file of job.files ?? []) {
        if (paths.has(file.name)) throw Error("文件重名：" + file.name);
        await files.writeFile("/workspace/" + file.name, file.content, {
          signal,
        });
        paths.add(file.name);
      }
      for (const argv of job.commands ?? []) {
        const result = await command(argv);
        log.push(argv[0] + (result ? "\n" + result : " 执行成功"));
      }
      for (const name of job.outputs) {
        const data = await readBoundedBytes(
          await files.readFile("/workspace/" + name, { signal }),
          AI_CHAT_SKILL_FILE_MAX_BYTES,
        );
        if (!data.length) throw Error("空文件：" + name);
        output.push({ name, data });
      }
      return { output, log };
    } catch (e) {
      return {
        output: [],
        log,
        error: signal.aborted
          ? "沙盒执行超过 90 秒，请精简命令或分批生成文件"
          : e instanceof Error
            ? e.message
            : "沙盒执行失败",
      };
    } finally {
      clearTimeout(timeout);
      await container.destroy();
    }
  }
}
