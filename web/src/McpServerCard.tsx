import { ChevronRight, Plug } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { McpCatalogEntry } from "./chatCatalog";
import { ChatCatalogCard } from "./ChatCatalogCard";

function toolCount({ server, catalog }: McpCatalogEntry) {
  if (!("url" in server) || server.type === "sse") return "仅保存配置";
  if (server.enabled === false) return "已停用";
  if (!catalog) return "正在读取工具…";
  if (catalog.error) return "读取工具失败";
  return `${catalog.tools.length} 个工具`;
}

export default function McpServerCard({
  entry,
  saving,
  onOpen,
  onToggle,
}: {
  entry: McpCatalogEntry;
  saving: boolean;
  onOpen: () => void;
  onToggle: (enabled: boolean) => void;
}) {
  const { name, server, protocol } = entry;
  return (
    <ChatCatalogCard
      trigger={
        <Button
          variant="link"
          type="button"
          className="absolute inset-0 size-full rounded-[inherit] focus-visible:ring-inset"
          aria-label={`查看 ${name} 的工具详情`}
          aria-haspopup="dialog"
          disabled={saving}
          onClick={onOpen}
        />
      }
      icon={<Plug size={19} aria-hidden="true" />}
      title={
        <h2>
          {name}
          <Badge variant="outline">{protocol}</Badge>
        </h2>
      }
      toggle={
        "url" in server &&
        server.type !== "sse" && (
          <Switch
            checked={server.enabled !== false}
            aria-label={`启用${name}`}
            disabled={saving}
            onCheckedChange={onToggle}
          />
        )
      }
    >
      <div className="flex items-center justify-between">
        <span>{toolCount(entry)}</span>
        <ChevronRight size={16} aria-hidden="true" />
      </div>
    </ChatCatalogCard>
  );
}
