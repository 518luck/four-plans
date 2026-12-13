import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { useEffect, useMemo, useState } from "react";
import { Braces, Plug, Plus } from "lucide-react";
import {
  isActiveMcpServer,
  type McpConfig,
  type McpDiscovery,
} from "../../shared/mcpConfig.mts";
import { ApiError, jsonBody, request } from "./api";
import { searchMcpServers } from "./chatCatalog";
import { ChatCatalogNoResults } from "./ChatCatalogCard";
import { pendingMcpConnections } from "./mcpConnections";
import McpJsonEditor from "./McpJsonEditor";
import McpServerCard from "./McpServerCard";
import McpServerEditor from "./McpServerEditor";

const endpoint = "/api/settings/mcp";

type Editor =
  { kind: "json" } | { kind: "server"; name?: string; search: string };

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
  const [catalog, setCatalog] = useState<McpDiscovery>({});
  const pending = useMemo(
    () => visible && config && pendingMcpConnections(config, catalog),
    [visible, config, catalog],
  );
  const servers = config && searchMcpServers(config, search, catalog);
  // 刷新后原搜索词可能不再匹配，详情仍应保持打开。
  const detail =
    editor?.kind === "server" && editor.name && config
      ? searchMcpServers(config, "", catalog).find(
          ({ name }) => name === editor.name,
        )
      : undefined;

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
    if (!visible) setCatalog({});
    if (!pending) return;
    const controller = new AbortController();
    void request<McpDiscovery>(`${endpoint}/discover`, {
      method: "POST",
      body: jsonBody(pending),
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted)
          setCatalog((current) => ({ ...current, ...result }));
      })
      .catch((cause: Error) => {
        if (controller.signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401)
          return onUnauthorized();
        const failed = Object.fromEntries(
          Object.keys(pending.mcpServers).map((name) => [
            name,
            { tools: [], error: cause.message },
          ]),
        );
        setCatalog((current) => ({ ...current, ...failed }));
      });
    return () => controller.abort();
  }, [visible, pending, onUnauthorized]);

  function refreshServer(name: string) {
    setCatalog((current) => {
      const next = { ...current };
      delete next[name];
      return next;
    });
  }

  function changeEditor(next?: Editor) {
    if (saving) return;
    setError("");
    setEditor(next);
  }

  async function save(next: McpConfig, changedName?: string) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const saved = await request<McpConfig>(endpoint, {
        method: "PUT",
        body: jsonBody(next),
      });
      setConfig(saved);
      if (editor?.kind !== "server") setCatalog({});
      else if (changedName) refreshServer(changedName);
      if (changedName && isActiveMcpServer(saved.mcpServers[changedName])) {
        setReload((value) => value + 1);
        setEditor({ kind: "server", name: changedName, search: "" });
      } else setEditor(undefined);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function toggleServer(name: string, enabled: boolean) {
    const server = config?.mcpServers[name];
    if (!config || !server || !("url" in server)) return;
    void save({
      ...config,
      mcpServers: { ...config.mcpServers, [name]: { ...server, enabled } },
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
        <p>点击服务卡片编辑连接、抓取和选择工具。</p>
        <div className="ai-chat-catalog-actions">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!config || saving}
            onClick={() => changeEditor({ kind: "json" })}
          >
            <Braces data-icon="inline-start" aria-hidden="true" />
            批量编辑
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!config || saving}
            onClick={() => changeEditor({ kind: "server", search: "" })}
          >
            <Plus data-icon="inline-start" aria-hidden="true" />
            连接 MCP
          </Button>
        </div>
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
              onOpen={() =>
                changeEditor({
                  kind: "server",
                  name: entry.name,
                  search: entry.matches ? search : "",
                })
              }
              onToggle={(enabled) => toggleServer(entry.name, enabled)}
            />
          ))}
        </ul>
      ) : config && Object.keys(config.mcpServers).length ? (
        pending ? (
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
                点击「连接 MCP」粘贴单个服务的 JSON 配置。
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )
      )}
      {visible && config && editor?.kind === "json" && (
        <McpJsonEditor
          config={config}
          saving={saving}
          saveError={error}
          onClose={() => changeEditor()}
          onApply={save}
        />
      )}
      {visible && config && editor?.kind === "server" && (
        <McpServerEditor
          key={reload}
          config={config}
          entry={detail}
          initialSearch={editor.search}
          saving={saving}
          saveError={error}
          onClose={() => changeEditor()}
          onRefresh={refreshServer}
          onSave={save}
        />
      )}
    </section>
  );
}
