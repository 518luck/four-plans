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
  const label = server.displayName || name;
  return (
    <ChatCatalogCard
      kind="MCP"
      trigger={
        <Button
          variant="link"
          type="button"
          className="absolute inset-0 size-full rounded-[inherit] focus-visible:ring-inset"
          aria-label={`查看 ${label} 的工具详情`}
          aria-haspopup="dialog"
          disabled={saving}
          onClick={onOpen}
        />
      }
      icon={<Plug size={19} aria-hidden="true" />}
      title={
        <h2>
          {label}
          <Badge variant="outline">{protocol}</Badge>
        </h2>
      }
      toggle={
        "url" in server &&
        server.type !== "sse" && (
          <Switch
            checked={server.enabled !== false}
            aria-label={`启用${label}`}
            disabled={saving}
            onCheckedChange={onToggle}
          />
        )
      }
    >
      <div className="flex flex-col gap-2">
        {server.description && <p>{server.description}</p>}
        <div className="flex items-center justify-between">
          <span>{toolCount(entry)}</span>
          <ChevronRight size={16} aria-hidden="true" />
        </div>
      </div>
    </ChatCatalogCard>
  );
}
