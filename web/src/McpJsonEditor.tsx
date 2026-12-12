import { useState } from "react";
import { ChevronDown, ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import type { McpConfig } from "../../shared/mcpConfig.mts";
import { applyMcpConnections, mcpConnections } from "./mcpConnections";
import Modal from "./Modal";

const example = JSON.stringify(
  {
    mcpServers: {
      notes: {
        type: "http",
        url: "https://notes.example.com/mcp",
        headers: { Authorization: "Bearer YOUR_TOKEN" },
      },
    },
  },
  null,
  2,
);

export default function McpJsonEditor({
  config,
  onApply,
  onClose,
}: {
  config: McpConfig;
  onApply: (config: McpConfig) => void;
  onClose: () => void;
}) {
  const [source, setSource] = useState(() =>
    JSON.stringify(mcpConnections(config), null, 2),
  );
  const [error, setError] = useState("");
  return (
    <Modal title="编辑 MCP 配置" onClose={onClose} wide>
      <form
        className="editor-form"
        onSubmit={(event) => {
          event.preventDefault();
          try {
            onApply(applyMcpConnections(source, config));
          } catch (cause) {
            setError((cause as Error).message);
          }
        }}
      >
        <Field className="mcp-config-label">
          <FieldLabel htmlFor="mcp-config-source">完整配置 JSON</FieldLabel>
          <p className="mcp-config-hint" id="mcp-config-description">
            在 mcpServers 中填写所有服务。读取工具后，勾选需要的工具再保存配置。
          </p>
          <Textarea
            id="mcp-config-source"
            data-autofocus
            value={source}
            onChange={({ target }) => {
              setSource(target.value);
              setError("");
            }}
            aria-invalid={!!error}
            aria-describedby={
              error ? "mcp-config-error" : "mcp-config-description"
            }
            placeholder={example}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
          />
          {error && (
            <p
              id="mcp-config-error"
              className="ai-chat-catalog-error"
              role="alert"
            >
              {error}
            </p>
          )}
        </Field>
        <Collapsible className="mcp-config-example">
          <CollapsibleTrigger
            render={<Button type="button" size="sm" variant="ghost" />}
          >
            查看格式示例
            <ChevronDown data-icon="inline-end" aria-hidden="true" />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre>{example}</pre>
            <p className="mcp-config-hint">无需认证的服务可省略 headers。</p>
          </CollapsibleContent>
        </Collapsible>
        <footer className="modal-footer">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            取消
          </Button>
          <Button type="submit" size="sm">
            <ListChecks data-icon="inline-start" aria-hidden="true" />
            应用并读取工具
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
