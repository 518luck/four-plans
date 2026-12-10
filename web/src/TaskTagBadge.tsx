import { Badge } from "@/components/ui/badge";
import type { TaskTag } from "../../shared/contracts";
import "./task-tags.css";

export function TaskTagDot({ color }: { color: string }) {
  return (
    <span
      className="task-tag-dot"
      style={{ backgroundColor: color }}
      aria-hidden="true"
    />
  );
}

export function TaskTagBadge({
  tag,
}: {
  tag: Pick<TaskTag, "name" | "color">;
}) {
  return (
    <Badge
      variant="outline"
      className="task-tag-badge"
      style={{
        backgroundColor: `color-mix(in srgb, ${tag.color} 15%, transparent)`,
      }}
      title={tag.name}
    >
      <TaskTagDot color={tag.color} />
      <span className="min-w-0 truncate">{tag.name}</span>
    </Badge>
  );
}
