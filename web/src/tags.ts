import type { BlogTagRelation, TaskTagRelation } from "../../shared/contracts";

export const tagScopeLabels = { plan: "计划", blog: "博客" };

export function tagsChanged(initial: string[], current: string[]) {
  return (
    current.length !== initial.length ||
    current.some((id) => !initial.includes(id))
  );
}

export function groupTagRelations(
  tasks: TaskTagRelation[],
  posts: BlogTagRelation[],
) {
  const groups = new Map<string, (TaskTagRelation | BlogTagRelation)[]>();
  const plans = [...tasks].sort((a, b) => b.date.localeCompare(a.date));
  for (const item of [...plans, ...posts]) {
    for (const id of item.tagIds) {
      const items = groups.get(id);
      if (items) items.push(item);
      else groups.set(id, [item]);
    }
  }
  return groups;
}
