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

const filename = str({
  pattern: "^[\\p{L}\\p{N}_-][\\p{L}\\p{N}_.-]{0,99}$",
  description: "工作目录内的文件名，不带路径或空格",
});
const runParameters = obj({
  name: opt(
    str({
      description:
        "如需挂载已用 load_skill 读取的技能包，填写技能名。独立生成文件时省略或留空。",
    }),
  ),
  files: opt(
    arr(
      obj({
        name: filename,
        content: str({
          description: "写入的完整 UTF-8 文本，可包含临时 Python 或 Bash 脚本",
        }),
      }),
      { maxItems: 8 },
    ),
  ),
  commands: opt(
    arr(arr(str(), { minItems: 1, maxItems: 64 }), {
      maxItems: 8,
      description:
        '依次执行的命令，每条是程序名与参数的数组。例如 [["python3","build.py"],["libreoffice","--headless","--convert-to","pdf","report.docx"]]。',
    }),
  ),
  outputs: arr(filename, {
    maxItems: 8,
    uniqueItems: true,
    description:
      "仅列出需要交付的文件名。单个最多 1 MB，合计 6 MB。只做检查时传 []。",
  }),
});
export type SkillJob = Static<typeof runParameters>;

export function runSkillTool(
  execution: SkillExecution,
  getActivePackage: (name: string) => Promise<SkillPackage>,
): AgentTool<typeof runParameters> {
  return {
    name: "run_skill",
    label: "运行技能与生成文件",
    description:
      "在独立、断网的 Linux 沙盒执行脚本和生成可下载文件，无需安装技能。每次都是全新的 /workspace，可选技能包解压在此。先写 files，再运行 commands，最后读取 outputs。" +
      "用 Python 3 编写并执行生成脚本，已装 python-docx、python-pptx、openpyxl、XlsxWriter、Pillow 和中文字体 Noto Sans CJK SC。可用 Bash、LibreOffice 无界面转换和 chromium-headless-shell --no-sandbox --disable-dev-shm-usage 渲染 HTML。" +
      "按真实格式生成并核对结果。可用 pdfinfo 检查 PDF 页数、pdftotext 检查内容。失败后修正并重传所需内容。" +
      "同一条回复中成功交付两个或更多不同名的文件时，系统自动附加「打包下载 ZIP」链接。打包时只需在 outputs 列出各原文件，无需压缩脚本。不要因技能包缺少脚本而声称无法打包，也不要编造链接。",
    parameters: runParameters,
    executionMode: "sequential",
    execute: async (_id, job, signal) => {
      if (!job.commands?.length && !job.outputs.length)
        throw Error("请提供要执行的命令或要交付的文件");
      const pack = job.name ? await getActivePackage(job.name) : undefined;
      signal?.throwIfAborted();
      const box = execution.sandbox.getByName(crypto.randomUUID());
      const result = await box.run(pack, job);
      signal?.throwIfAborted();
      if ("error" in result)
        throw Error([...result.log, result.error].join("\n"));
      const merged = new Map(execution.artifacts.map((f) => [f.name, f]));
      for (const file of result.output) merged.set(file.name, file);
      const all = [...merged.values()];
      if (
        all.length > 8 ||
        all.reduce((n, f) => n + f.data.length, 0) > SKILL_PACKAGE_MAX_BYTES
      )
        throw Error("每条回复最多交付 8 个文件、合计 6 MB");
      execution.artifacts.splice(0, execution.artifacts.length, ...all);
      const log = [...result.log];
      if (result.output.length)
        log.push(
          "已生成，系统将附上下载链接：" +
            result.output.map((f) => f.name).join("、"),
        );
      if (all.length > 1)
        log.push(
          "本条回复将自动附上「打包下载 ZIP」链接，用户可一键下载全部文件。",
        );
      return {
        content: [{ type: "text", text: log.join("\n") || "执行成功" }],
        details: undefined,
      };
    },
  };
}
