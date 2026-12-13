import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { useEffect, useState } from "react";
import { Braces, Plug } from "lucide-react";
import type {
  McpConfig,
  McpDiscovery,
  RemoteMcpServer,
} from "../../shared/mcpConfig.mts";
import { ApiError, jsonBody, request } from "./api";
import { searchMcpServers } from "./chatCatalog";
import { ChatCatalogNoResults } from "./ChatCatalogCard";
import { mcpDiscoveryBody } from "./mcpConnections";
import McpJsonEditor from "./McpJsonEditor";
import McpServerCard from "./McpServerCard";
import McpToolPicker from "./McpToolPicker";

const endpoint = "/api/settings/mcp";

type Editor = { kind: "json" } | { kind: "tools"; name: string };

export default function McpConfigPanel({
  visible,
  search,
  onUnauthorized,
}: {
  visible: boolean;
  search: string;
  onUnauthorized: () => void;
}) {
  const [config, setConfig] = useState<McpConfig>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const [editor, setEditor] = useState<Editor>();
  const [catalog, setCatalog] = useState<McpDiscovery>();
  const [discoveryError, setDiscoveryError] = useState("");
  const discoveryBody = config && mcpDiscoveryBody(config);
  const discovering = discoveryBody && !catalog && !discoveryError;
  const servers =
    config && searchMcpServers(config, search, catalog, discoveryError);
  const detail =
    editor?.kind === "tools" &&
    servers?.find(({ name }) => name === editor.name);

  useEffect(() => {
    if (!visible || config) return;
    const controller = new AbortController();
    setError("");
    void request<McpConfig>(endpoint, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setConfig(result);
      })
      .catch((cause: Error) => {
        if (controller.signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setError(cause.message);
      });
    return () => controller.abort();
  }, [visible, config, reload, onUnauthorized]);

  useEffect(() => {
    if (!visible) return;
    setCatalog(undefined);
    setDiscoveryError("");
    if (!discoveryBody) return;
    const controller = new AbortController();
    void request<McpDiscovery>(`${endpoint}/discover`, {
      method: "POST",
      body: discoveryBody,
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) setCatalog(result);
      })
      .catch((cause: Error) => {
        if (controller.signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setDiscoveryError(cause.message);
      });
    return () => controller.abort();
  }, [visible, discoveryBody, reload, onUnauthorized]);

  function changeEditor(next?: Editor) {
    if (saving) return;
    setError("");
    setEditor(next);
  }

  async function save(next: McpConfig) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const saved = await request<McpConfig>(endpoint, {
        method: "PUT",
        body: jsonBody(next),
      });
      setConfig(saved);
      if (editor?.kind === "json") setReload((value) => value + 1);
      setEditor(undefined);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function updateServer(
    name: string,
    patch: Pick<RemoteMcpServer, "enabled" | "allowedTools">,
  ) {
    const server = config?.mcpServers[name];
    if (!config || !server || !("url" in server)) return;
    void save({
      ...config,
      mcpServers: { ...config.mcpServers, [name]: { ...server, ...patch } },
    });
  }

  return (
    <section
      id="ai-chat-mcp"
      aria-labelledby="mcp-config-title"
      hidden={!visible}
    >
      <header className="ai-chat-catalog-heading">
        <h1 id="mcp-config-title">MCP 服务</h1>
        <p>点击服务卡片查看和选择工具。</p>
        <Button
          type="button"
          size="sm"
          disabled={!config || saving}
          onClick={() => changeEditor({ kind: "json" })}
        >
          <Braces data-icon="inline-start" aria-hidden="true" />
          编辑 JSON
        </Button>
      </header>
      {error && !editor && (
        <Alert variant="destructive">
          <AlertDescription>
            {error}
            {!config && (
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => setReload((value) => value + 1)}
              >
                重试
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {!config && !error && (
        <p className="ai-chat-catalog-message" role="status">
          正在读取配置…
        </p>
      )}
      {servers?.length ? (
        <ul className="ai-chat-catalog" aria-label="MCP 服务列表">
          {servers.map((entry) => (
            <McpServerCard
              key={entry.name}
              entry={entry}
              saving={saving}
              onOpen={() => changeEditor({ kind: "tools", name: entry.name })}
              onToggle={(enabled) => updateServer(entry.name, { enabled })}
            />
          ))}
        </ul>
      ) : config && Object.keys(config.mcpServers).length ? (
        discovering ? (
          <p className="ai-chat-catalog-message" role="status">
            正在读取工具…
          </p>
        ) : (
          <ChatCatalogNoResults />
        )
      ) : (
        config && (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Plug />
              </EmptyMedia>
              <EmptyTitle>还没有 MCP 服务</EmptyTitle>
              <EmptyDescription>
                点击「编辑 JSON」粘贴服务配置，系统会自动读取工具列表。
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )
      )}
      {visible && editor?.kind === "json" && config && (
        <McpJsonEditor
          config={config}
          saving={saving}
          saveError={error}
          onClose={() => changeEditor()}
          onApply={save}
        />
      )}
      {visible && detail && (
        <McpToolPicker
          entry={detail}
          initialSearch={detail.matches ? search : ""}
          saving={saving}
          saveError={error}
          onClose={() => changeEditor()}
          onRetry={() => setReload((value) => value + 1)}
          onSave={(allowedTools) => updateServer(detail.name, { allowedTools })}
        />
      )}
    </section>
  );
}
