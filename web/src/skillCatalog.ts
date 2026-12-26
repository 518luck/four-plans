import { officeSkills, productSkillName } from "../../shared/systemSkills";
import { matchesCatalog } from "./chatCatalog";
import { skillLabel } from "./trajectory/stream";

export const productTitle = "四格计划产品知识库";
export const productDescription = "查看功能入口、操作步骤和使用条件。";
export const builtinSkills = [
  {
    name: productSkillName,
    title: productTitle,
    description: productDescription,
  },
  ...officeSkills.map((skill) => ({ ...skill, title: skillLabel(skill.name) })),
];

export function filterBuiltinSkills(search: string) {
  if (
    matchesCatalog(
      search,
      "内置技能",
      "内置 Skills",
      "系统技能",
      "System Skills",
    )
  )
    return builtinSkills;
  return builtinSkills.filter(({ name, title, description }) =>
    matchesCatalog(
      search,
      name,
      title,
      description,
      ...(name === productSkillName
        ? ["产品文档", "产品手册", "项目手册"]
        : ["内置办公技能"]),
    ),
  );
}
