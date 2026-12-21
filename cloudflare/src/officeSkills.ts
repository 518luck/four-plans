import archives from "../office/vendor.json";
import { unpackSkill } from "./skillPackage";

// Keep only routing information in the prompt. No Office scripts are inflated
// until a matching tool call. The original SKILL.md and all resources travel together.
export const officeSkills = [
  { name: "office-docx", description: "Word 创建、修改、校验" },
  { name: "office-pptx", description: "PPT 创建、改版、检查" },
  { name: "office-xlsx", description: "Excel 创建、修改、公式重算" },
  { name: "office-pdf", description: "PDF 提取、生成、表单" },
];

export function officePackage(name: string) {
  const { markdown, files } = unpackSkill(
    Uint8Array.fromBase64(archives[name as keyof typeof archives]),
  );
  return { markdown, files };
}
