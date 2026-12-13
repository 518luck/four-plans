import { useState } from "react";
import { Braces, RefreshCw, Search } from "lucide-react";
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
import Modal from "./Modal";

export default function McpToolPicker({
  entry,
  hidden,
  initialSearch,
  saving,
  saveError,
  onClose,
  onRefresh,
  onEdit,
  onSave,
}: {
  entry: McpCatalogEntry;
  hidden: boolean;
  initialSearch: string;
  saving: boolean;
  saveError: string;
  onClose: () => void;
  onRefresh: () => void;
  onEdit: () => void;
  onSave: (names: string[]) => void;
}) {
  const { name, server, url, allowed } = entry;
  const [previous, setPrevious] = useState<McpCatalogEntry["catalog"]>();
  const [search, setSearch] = useState(initialSearch);
  const [selection, setSelection] = useState(() => new Set(allowed));
  if (hidden) return null;
  const active = isActiveMcpServer(server);
  const loading = active && !entry.catalog;
  const catalog = entry.catalog ?? previous;
  const tools = catalog?.tools ?? [];
  const filtered = search.trim() ? filterMcpTools(tools, search) : tools;
  const selected = new Set(
    tools
      .filter((tool) => selection.has(tool.name) && tool.readOnlyHint !== false)
      .map((tool) => tool.name),
  );
  const unavailable = [...selection].filter((item) => !selected.has(item));
  const dirty =
    selection.size !== allowed.length ||
    allowed.some((item) => !selection.has(item));

  function toggle(tool: string, checked: boolean) {
    const next = new Set(selection);
    if (checked) next.add(tool);
    else next.delete(tool);
    setSelection(next);
  }

  function renderTools() {
    if (!("url" in server) || server.type === "sse")
      return <p>仅保存配置，聊天时不会连接此服务。</p>;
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
        <div className="mcp-tool-heading">
          <span role="status">
            {search.trim()
              ? `匹配 ${filtered.length} 个工具`
              : previous && !loading
                ? `已抓取 ${tools.length} 个工具`
                : "工具列表"}
          </span>
          <span>
            已选 {selected.size} / {tools.length}
          </span>
        </div>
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

  const editable =
    active &&
    catalog &&
    !catalog.error &&
    (tools.length > 0 || allowed.length > 0 || selection.size > 0);
  return (
    <Modal title={`${name} · 工具详情`} onClose={onClose} wide>
      <div className="editor-form">
        <div className="mcp-tool-picker">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {url && <p className="mcp-config-hint min-w-0">{url}</p>}
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={onEdit}
              >
                <Braces data-icon="inline-start" aria-hidden="true" />
                编辑 JSON
              </Button>
              {active && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving || loading}
                  onClick={() => {
                    setPrevious(entry.catalog);
                    onRefresh();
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
          </div>
          {renderTools()}
          {saveError && (
            <p role="alert" className="ai-chat-catalog-error">
              {saveError}
            </p>
          )}
        </div>
        <footer className="modal-footer">
          <Button
            variant="outline"
            type="button"
            size="sm"
            disabled={saving}
            onClick={onClose}
          >
            {editable ? "取消" : "关闭"}
          </Button>
          {editable && (
            <Button
              type="button"
              size="sm"
              disabled={!dirty || saving || loading}
              onClick={() => onSave([...selection])}
            >
              {saving ? "正在保存…" : "保存选择"}
            </Button>
          )}
        </footer>
      </div>
    </Modal>
  );
}
