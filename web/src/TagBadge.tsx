import { Badge } from "@/components/ui/badge";
import type { Tag } from "../../shared/contracts";
import "./task-tags.css";

export function TagDot({ color }: { color: string }) {
  return (
    <span
      className="task-tag-dot"
      style={{ backgroundColor: color }}
      aria-hidden="true"
    />
  );
}

export function TagBadge({ tag }: { tag: Pick<Tag, "name" | "color"> }) {
  return (
    <Badge
      variant="outline"
      className="task-tag-badge"
      style={{
        backgroundColor: `color-mix(in srgb, ${tag.color} 15%, transparent)`,
      }}
      title={tag.name}
    >
      <TagDot color={tag.color} />
      <span className="min-w-0 truncate">{tag.name}</span>
    </Badge>
  );
}

export function BlogTagBadges({
  tags,
  limit = 2,
}: {
  tags: Tag[];
  limit?: number;
}) {
  if (!tags.length) return null;
  return (
    <span className="blog-tags" title={tags.map((tag) => tag.name).join("、")}>
      {tags.slice(0, limit).map((tag) => (
        <TagBadge key={tag.id} tag={tag} />
      ))}
      {tags.length > limit && (
        <span className="shrink-0">+{tags.length - limit}</span>
      )}
    </span>
  );
}
