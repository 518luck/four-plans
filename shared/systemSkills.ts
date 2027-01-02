export const productSkillName = "four-plans";
export const productSkillTitle = "四格计划";

// The browser only needs the catalog. The archives stay in the Worker.
export const officeSkills = [
  { name: "office-docx", description: "Word 创建、修改、校验" },
  { name: "office-pptx", description: "PPT 创建、改版、检查" },
  { name: "office-xlsx", description: "Excel 创建、修改、公式重算" },
  { name: "office-pdf", description: "PDF 提取、生成、表单" },
];

const skillTitles = new Map<string, string>([
  [productSkillName, productSkillTitle],
  ["office-docx", "Word 文档"],
  ["office-pptx", "PPT 演示文稿"],
  ["office-xlsx", "Excel 表格"],
  ["office-pdf", "PDF 文档"],
]);

// Built-in skills show their product title; user skills keep their own name.
export function skillTitle(name: string) {
  return skillTitles.get(name) ?? name;
}
