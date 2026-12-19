import type { BlogFolder, BlogSummary } from "../../shared/contracts";

export type BlogEntry = BlogFolder | BlogSummary;
export type BlogDraft = {
  type: "write";
  folderId: number | null;
  parentId?: number;
};
export type BlogView =
  | { type: "list"; folderId: number | null }
  | BlogDraft
  | { type: "post"; id: number };

export function entryKey(entry: BlogEntry | null) {
  if (!entry) return "root";
  return ("name" in entry ? "folder-" : "post-") + entry.id;
}

export function entryLabel(entry: BlogEntry) {
  return "name" in entry ? entry.name : entry.title;
}

export function blogTree(folders: BlogFolder[], posts: BlogSummary[]) {
  const folderById = new Map(folders.map((f) => [f.id, f]));
  const postById = new Map(posts.map((p) => [p.id, p]));
  const entries = [...folders, ...posts];
  function parent(entry: BlogEntry): BlogEntry | null {
    if ("title" in entry && entry.parentId)
      return postById.get(entry.parentId) ?? null;
    const folderId = "name" in entry ? entry.parentId : entry.folderId;
    return folderId ? (folderById.get(folderId) ?? null) : null;
  }

  const children = new Map<string, BlogEntry[]>();
  for (const entry of entries) {
    const key = entryKey(parent(entry));
    const siblings = children.get(key);
    if (siblings) siblings.push(entry);
    else children.set(key, [entry]);
  }
  function childrenOf(entry: BlogEntry | null) {
    return children.get(entryKey(entry)) ?? [];
  }

  function trail(entry: BlogEntry | null) {
    const path: BlogEntry[] = [];
    while (entry) {
      path.unshift(entry);
      entry = parent(entry);
    }
    return path;
  }

  function filterPosts(
    results: BlogSummary[],
    folder: BlogFolder | undefined,
    tag: string,
  ) {
    if (!folder && tag === "all") return results;
    return results.filter((post) => {
      if (folder && !trail(post).includes(folder)) return false;
      if (tag === "none") return post.tagIds.length === 0;
      return tag === "all" || post.tagIds.includes(tag);
    });
  }

  function descendants(id: number) {
    const result: { post: BlogSummary; depth: number }[] = [];
    function visit(post: BlogSummary, depth: number) {
      for (const child of childrenOf(post)) {
        if ("title" in child) {
          result.push({ post: child, depth });
          visit(child, depth + 1);
        }
      }
    }
    const root = postById.get(id);
    if (root) visit(root, 1);
    return result;
  }

  function canMove(entry: BlogEntry, to: BlogEntry | null) {
    if ("name" in entry && to && "title" in to) return false;
    if (entryKey(parent(entry)) === entryKey(to)) return false;
    return !trail(to).some((node) => entryKey(node) === entryKey(entry));
  }

  return {
    entries,
    folderById,
    parent,
    childrenOf,
    trail,
    filterPosts,
    descendants,
    canMove,
  };
}

export type BlogTree = ReturnType<typeof blogTree>;
