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

export default function McpJsonEditor({
  config,
  serverName,
  saving,
  saveError,
  onApply,
  onClose,
}: {
  config: McpConfig;
  serverName?: string;
  saving: boolean;
  saveError: string;
  onApply: (config: McpConfig) => void;
  onClose: () => void;
}) {
  const [source, setSource] = useState(() =>
    JSON.stringify(mcpConnections(config, serverName), null, 2),
  );
  const [error, setError] = useState("");
  const example = JSON.stringify(
    {
      mcpServers: {
        [serverName ?? "notes"]: {
          type: "http",
          url: "https://notes.example.com/mcp",
          headers: { Authorization: "Bearer YOUR_TOKEN" },
        },
      },
    },
    null,
    2,
  );
  return (
    <Modal
      title={serverName ? "编辑服务 JSON" : "编辑 MCP 配置"}
      onClose={onClose}
      wide
    >
      <form
        className="editor-form"
        onSubmit={(event) => {
          event.preventDefault();
          try {
            onApply(applyMcpConnections(source, config, serverName));
          } catch (cause) {
            setError((cause as Error).message);
          }
        }}
      >
        <Field className="mcp-config-label" data-invalid={!!error}>
          <FieldLabel htmlFor="mcp-config-source">
            {serverName ? "当前服务配置" : "完整配置 JSON"}
          </FieldLabel>
          <p className="mcp-config-hint" id="mcp-config-description">
            {serverName
              ? `只修改「${serverName}」的连接信息。更换地址、协议或认证信息后，需重新选择工具。`
              : "在 mcpServers 中填写所有服务。保存后，点击服务卡片选择允许调用的工具。"}
          </p>
          <Textarea
            id="mcp-config-source"
            data-autofocus
            value={source}
            readOnly={saving}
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
        {saveError && (
          <p className="ai-chat-catalog-error" role="alert">
            {saveError}
          </p>
        )}
        <footer className="modal-footer">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={saving}
          >
            取消
          </Button>
          <Button type="submit" size="sm" disabled={saving}>
            <ListChecks data-icon="inline-start" aria-hidden="true" />
            {saving ? "正在保存…" : "保存并读取工具"}
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
