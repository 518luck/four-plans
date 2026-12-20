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
  async run(pack: SkillPackage, job: SkillJob) {
    const container = this.ctx.container!;
    const files = new Files(container);
    const log: string[] = [];
    const output: Artifact[] = [];
    const signal = AbortSignal.timeout(30000);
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
      await files.writeFile("/workspace/SKILL.md", pack.markdown, { signal });
      const paths = new Set(["SKILL.md"]);
      const dirs = new Set<string>();
      for (const { path, base64 } of pack.files) {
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
      for (const { path, args } of job.scripts ?? []) {
        if (!paths.has(path) || !/^scripts\/.+\.(py|sh)$/.test(path))
          throw Error("未找到技能脚本：" + path);
        const result = await command([
          path.endsWith(".py") ? "python3" : "bash",
          path,
          ...args,
        ]);
        log.push(path + " " + result);
      }
      if (job.render) {
        const { name, template, replacements } = job.render;
        const original = pack.files.find((f) => f.path === template);
        if (!original || !template.endsWith(".html"))
          throw Error("请指定技能包内已有的 HTML 模板");
        if (paths.has(name)) throw Error("PNG 文件重名：" + name);
        let html = new TextDecoder().decode(
          Uint8Array.fromBase64(original.base64),
        );
        for (const { from, to } of replacements) {
          if (!html.includes(from))
            throw Error("模板没有匹配文本：" + from.slice(0, 100));
          let size = html.length;
          html = html.replaceAll(from, () => {
            size += to.length - from.length;
            if (size > AI_CHAT_SKILL_FILE_MAX_BYTES)
              throw Error("替换后的模板过大");
            return to;
          });
        }
        await files.writeFile("/workspace/" + template, html, { signal });
        await command([
          "chromium-headless-shell",
          "--no-sandbox",
          "--disable-gpu",
          "--disable-dev-shm-usage",
          "--no-zygote",
          "--window-size=1440,810",
          "--screenshot=/workspace/" + name,
          "file:///workspace/" +
            template.split("/").map(encodeURIComponent).join("/"),
        ]);
        log.push("已渲染 " + name);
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
        error: e instanceof Error ? e.message : "沙盒执行失败",
      };
    } finally {
      await container.destroy();
    }
  }
}
