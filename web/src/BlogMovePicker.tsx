import { Command } from "cmdk";
import { FileText, Folder, Library, Search } from "lucide-react";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import {
  entryKey,
  entryLabel,
  type BlogEntry,
  type BlogTree,
} from "./blogTree";

export default function BlogMovePicker({
  tree,
  source,
  saving,
  onMove,
}: {
  tree: BlogTree;
  source: BlogEntry;
  saving: boolean;
  onMove: (target: BlogEntry | null) => void;
}) {
  const targets = [null, ...tree.entries].filter((entry) =>
    tree.canMove(source, entry),
  );
  if (!targets.length)
    return (
      <p className="text-sm text-muted-foreground">还没有其他可移入的位置。</p>
    );
  return (
    <Command
      label="搜索移动位置"
      className="min-w-0"
      loop
      filter={(_, query, keywords) =>
        keywords?.[0].toLowerCase().includes(query.trim().toLowerCase()) ? 1 : 0
      }
    >
      <InputGroup>
        <Command.Input
          className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none"
          data-slot="input-group-control"
          autoFocus
          placeholder={"name" in source ? "搜索文件夹…" : "搜索文章或文件夹…"}
        />
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
      </InputGroup>
      <Command.List className="mt-2 max-h-[45dvh] overflow-y-auto">
        <Command.Empty className="py-4 text-center text-sm text-muted-foreground">
          没有匹配的位置
        </Command.Empty>
        {targets.map((entry) => {
          const name = entry ? entryLabel(entry) : "顶层（无文件夹）";
          const path = entry
            ? tree.trail(tree.parent(entry)).map(entryLabel).join(" / ")
            : "";
          const label = path ? path + " / " + name : name;
          const Icon = !entry ? Library : "name" in entry ? Folder : FileText;
          return (
            <Command.Item
              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm data-[selected=true]:bg-muted data-[disabled=true]:opacity-50"
              key={entryKey(entry)}
              value={entryKey(entry)}
              keywords={[label]}
              title={label}
              aria-label={label}
              disabled={saving}
              onSelect={() => onMove(entry)}
            >
              <Icon size={16} className="shrink-0 text-muted-foreground" />
              <span className="min-w-0">
                <span className="block truncate">{name}</span>
                {path && (
                  <span className="block truncate text-xs text-muted-foreground">
                    {path}
                  </span>
                )}
              </span>
            </Command.Item>
          );
        })}
      </Command.List>
    </Command>
  );
}
