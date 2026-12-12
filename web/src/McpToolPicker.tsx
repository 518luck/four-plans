import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import type { McpDiscovery, McpToolSummary } from "../../shared/mcpConfig.mts";

export default function McpToolPicker({
  name,
  catalog,
  matches,
  allowed,
  saving,
  onChange,
}: {
  name: string;
  catalog?: McpDiscovery[string];
  matches?: McpToolSummary[];
  allowed: readonly string[];
  saving: boolean;
  onChange: (names: string[]) => void;
}) {
  if (!catalog)
    return (
      <p role="status" className="mcp-tool-loading">
        <Spinner aria-hidden="true" />
        正在读取工具…
      </p>
    );
  if (catalog.error)
    return (
      <p role="alert" className="mcp-tool-error">
        {catalog.error}
      </p>
    );
  const { tools } = catalog;
  if (!tools.length && !allowed.length) return <p>此服务没有提供工具。</p>;
  const selected = tools
    .filter(
      (tool) => allowed.includes(tool.name) && tool.readOnlyHint !== false,
    )
    .map((tool) => tool.name);
  const unavailable = allowed.filter((name) => !selected.includes(name));
  return (
    <div className="mcp-tool-picker">
      <div className="mcp-tool-heading">
        <span>{matches ? `匹配 ${matches.length} 个工具` : "工具列表"}</span>
        <span>
          已选 {selected.length} / {tools.length}
        </span>
      </div>
      <ul aria-label={`${name} 的工具`}>
        {(matches ?? tools).map((tool) => {
          const writable = tool.readOnlyHint === false;
          const title =
            tool.title && tool.title !== tool.name ? tool.title : "";
          return (
            <li key={tool.name}>
              <Label>
                <Checkbox
                  aria-label={`允许调用 ${name} 的 ${tool.name}`}
                  disabled={writable || saving}
                  checked={!writable && allowed.includes(tool.name)}
                  onCheckedChange={(checked) =>
                    onChange(
                      checked
                        ? [...allowed, tool.name]
                        : allowed.filter((item) => item !== tool.name),
                    )
                  }
                />
                <span className="mcp-tool-detail">
                  <span className="mcp-tool-title">
                    <code>{tool.name}</code>
                    {writable && <Badge variant="outline">可写 · 不可选</Badge>}
                    {tool.readOnlyHint === undefined && (
                      <Badge variant="outline">读写未标明</Badge>
                    )}
                  </span>
                  {(title || tool.description) && (
                    <span
                      className="mcp-tool-description"
                      title={tool.description}
                    >
                      {[title, tool.description].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </span>
              </Label>
            </li>
          );
        })}
      </ul>
      {!matches && unavailable.length > 0 && (
        <div className="mcp-unavailable">
          <p>已授权但当前不可用的工具有 {unavailable.join("、")}。</p>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={saving}
            onClick={() => onChange(selected)}
          >
            移除这些授权
          </Button>
        </div>
      )}
    </div>
  );
}
