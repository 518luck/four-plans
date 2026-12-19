import type {
  BlogTagRelation,
  Tag,
  TaskTagRelation,
} from "../../shared/contracts";

export const tagScopeLabels = { plan: "计划", blog: "博客" };

export function changedTagIds(
  initial: string[],
  current: string[],
  tags?: Tag[],
) {
  if (!tags) return;
  // A tag can be deleted or moved to another category while a draft is open.
  const available = (id: string) => tags.some((tag) => tag.id === id);
  const before = initial.filter(available);
  const after = current.filter(available);
  if (
    after.length !== before.length ||
    after.some((id) => !before.includes(id))
  )
    return after;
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
