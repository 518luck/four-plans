import { useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { isActiveMcpServer } from "../../shared/mcpConfig.mts";
import { filterMcpTools, type McpCatalogEntry } from "./chatCatalog";

export default function McpToolPicker({
  entry,
  initialSearch,
  saving,
  changedServer,
  selection,
  setSelection,
  onRefresh,
}: {
  entry?: McpCatalogEntry;
  initialSearch: string;
  saving: boolean;
  changedServer?: McpCatalogEntry["server"];
  selection: Set<string>;
  setSelection: (selection: Set<string>) => void;
  onRefresh: (name: string) => void;
}) {
  const name = entry?.name;
  const server = changedServer ?? entry?.server;
  const [previous, setPrevious] = useState<McpCatalogEntry["catalog"]>();
  const [search, setSearch] = useState(initialSearch);
  const active = entry && !changedServer && isActiveMcpServer(entry.server);
  const loading = active && !entry.catalog;
  const catalog = entry?.catalog ?? previous;
  const tools = catalog?.tools ?? [];
  const filtered = search.trim() ? filterMcpTools(tools, search) : tools;
  const selected = new Set(
    tools
      .filter((tool) => selection.has(tool.name) && tool.readOnlyHint !== false)
      .map((tool) => tool.name),
  );
  const unavailable = [...selection].filter((item) => !selected.has(item));

  function toggle(tool: string, checked: boolean) {
    const next = new Set(selection);
    if (checked) next.add(tool);
    else next.delete(tool);
    setSelection(next);
  }

  function renderTools() {
    if (server && (!("url" in server) || server.type === "sse"))
      return <p>仅保存配置，聊天时不会连接此服务。</p>;
    if (!entry || !server)
      return (
        <p className="mcp-config-hint">
          保存连接后，在这里勾选允许调用的工具。
        </p>
      );
    if (changedServer)
      return (
        <p className="mcp-config-hint">连接已修改，保存后需重新选择工具。</p>
      );
    if (server.enabled === false)
      return <p>服务已停用，已保留工具选择。启用后可查看工具。</p>;
    if (!catalog) return null;
    if (catalog.error)
      return (
        <p role="alert" className="ai-chat-catalog-error">
          {catalog.error}
        </p>
      );
    if (!tools.length && !selection.size)
      return <p role="status">此服务没有提供工具。</p>;
    return (
      <>
        <InputGroup>
          <InputGroupInput
            type="search"
            aria-label="搜索工具"
            placeholder="搜索工具名称或说明…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
        </InputGroup>
        <ul aria-label={`${name} 的工具`}>
          {filtered.map((tool) => {
            const writable = tool.readOnlyHint === false;
            const title =
              tool.title && tool.title !== tool.name ? tool.title : "";
            return (
              <li key={tool.name}>
                <Label>
                  <Checkbox
                    aria-label={`允许调用 ${name} 的 ${tool.name}`}
                    disabled={writable || saving}
                    checked={!writable && selection.has(tool.name)}
                    onCheckedChange={(checked) => toggle(tool.name, checked)}
                  />
                  <span className="mcp-tool-detail">
                    <span className="mcp-tool-title">
                      <code>{tool.name}</code>
                      {writable && (
                        <Badge variant="outline">可写 · 不可选</Badge>
                      )}
                      {tool.readOnlyHint === undefined && (
                        <Badge variant="outline">读写未标明</Badge>
                      )}
                    </span>
                    {(title || tool.description) && (
                      <span className="mcp-tool-description">
                        {[title, tool.description].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </span>
                </Label>
              </li>
            );
          })}
        </ul>
        {!filtered.length && search.trim() && (
          <p role="status" className="mcp-config-hint">
            没有匹配的工具。
          </p>
        )}
        {unavailable.length > 0 && (
          <div className="mcp-unavailable">
            <p className="mcp-config-hint">
              已授权但当前不可用的工具有 {unavailable.join("、")}。
            </p>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={saving}
              onClick={() => setSelection(selected)}
            >
              移除这些授权
            </Button>
          </div>
        )}
      </>
    );
  }

  return (
    <section className="mcp-tool-picker" aria-label="工具列表">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-medium">工具列表</h3>
          {active && catalog && !catalog.error && (
            <span role="status" className="mcp-config-hint">
              {search.trim() && `匹配 ${filtered.length} 个 · `}
              已选 {selected.size} / {tools.length}
            </span>
          )}
        </div>
        {active && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saving || loading}
            onClick={() => {
              setPrevious(entry.catalog);
              onRefresh(entry.name);
            }}
          >
            {loading ? (
              <Spinner data-icon="inline-start" aria-hidden="true" />
            ) : (
              <RefreshCw data-icon="inline-start" aria-hidden="true" />
            )}
            {loading ? "正在抓取…" : catalog?.error ? "重试" : "抓取工具"}
          </Button>
        )}
      </div>
      {renderTools()}
    </section>
  );
}
