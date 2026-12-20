import type { AgentTool } from "@earendil-works/pi-agent-core";
import { arr, obj, opt, str, type Static } from "@earendil-works/pi-schema";
import {
  SKILL_PACKAGE_MAX_BYTES,
  type SkillPackage,
} from "../../shared/contracts";
import type { Artifact } from "./chatArtifacts";
import type { SkillSandbox } from "./sandboxWorker";

export type SkillExecution = {
  sandbox: DurableObjectNamespace<SkillSandbox>;
  artifacts: Artifact[];
};

const stem = "^[\\p{L}\\p{N}_-][\\p{L}\\p{N}_.-]{0,99}";
const filename = str({
  pattern: stem + "$",
  description: "工作目录下的文件名，不能含路径",
});
const runParameters = obj({
  name: str({ description: "已读取的技能名" }),
  files: opt(
    arr(
      obj({ name: filename, content: str({ description: "写入的完整文本" }) }),
      { maxItems: 8 },
    ),
  ),
  scripts: opt(
    arr(
      obj({
        path: str({ description: "技能包内 scripts/ 下的 .py 或 .sh 文件" }),
        args: arr(str(), { maxItems: 32 }),
      }),
      { maxItems: 6 },
    ),
  ),
  render: opt(
    obj({
      template: str({ description: "技能包内 HTML 模板相对路径" }),
      replacements: arr(obj({ from: str({ minLength: 1 }), to: str() }), {
        maxItems: 64,
      }),
      name: str({
        pattern: stem + "\\.png$",
        maxLength: 100,
        description:
          "新的 PNG 文件名，含 .png 后缀，如 cover.png。不要在 files 里创建此文件。",
      }),
    }),
  ),
  outputs: arr(filename, {
    minItems: 1,
    maxItems: 8,
    uniqueItems: true,
    description: "交付的文件名，包括写入的正文、渲染的 PNG 或脚本生成的文件",
  }),
});
export type SkillJob = Static<typeof runParameters>;

export function runSkillTool(
  execution: SkillExecution,
  getActivePackage: (name: string) => Promise<SkillPackage>,
): AgentTool<typeof runParameters> {
  return {
    name: "run_skill",
    label: "运行技能",
    description:
      "在全新离线 Linux 沙盒中完成一次交付。工作目录是技能根目录。files 写入文稿等文本，scripts 按顺序运行包内脚本，args 为独立命令行参数。render 按顺序替换模板原文，渲染 1440×810 PNG。outputs 列出要下载的文件名。失败请修正后重传，调用间不共享文件。" +
      "同一条回复中成功交付两个或更多不同名的文件时，系统自动附加「打包下载 ZIP」链接。打包时只需在 outputs 列出各原文件，无需压缩脚本。不要因技能包缺少脚本而声称无法打包，也不要编造链接。",
    parameters: runParameters,
    executionMode: "sequential",
    execute: async (_id, job, signal) => {
      const pack = await getActivePackage(job.name);
      signal?.throwIfAborted();
      const box = execution.sandbox.getByName(crypto.randomUUID());
      const result = await box.run(pack, job);
      signal?.throwIfAborted();
      if (result.error) throw Error([...result.log, result.error].join("\n"));
      const merged = new Map(execution.artifacts.map((f) => [f.name, f]));
      for (const file of result.output) merged.set(file.name, file);
      const all = [...merged.values()];
      if (
        all.length > 8 ||
        all.reduce((n, f) => n + f.data.length, 0) > SKILL_PACKAGE_MAX_BYTES
      )
        throw Error("每条回复最多交付 8 个文件、合计 6 MB");
      execution.artifacts.splice(0, execution.artifacts.length, ...all);
      return {
        content: [
          {
            type: "text",
            text:
              result.log.join("\n") +
              "\n已生成，系统将附上下载链接：" +
              all.map((f) => f.name).join("、") +
              (all.length > 1
                ? "\n本条回复将自动附上「打包下载 ZIP」链接，用户可一键下载全部文件。"
                : ""),
          },
        ],
        details: undefined,
      };
    },
  };
}
