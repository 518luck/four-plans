import {
  officeSkills,
  productSkillName,
  productSkillTitle,
  skillTitle,
} from "../../shared/systemSkills";
import { matchesCatalog } from "./chatCatalog";

export const builtinSkills = [
  {
    name: productSkillName,
    title: productSkillTitle,
    description: "了解产品用法、助手能力和配置方法。",
  },
  ...officeSkills.map((skill) => ({ ...skill, title: skillTitle(skill.name) })),
];

export type BuiltinSkill = (typeof builtinSkills)[number];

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
