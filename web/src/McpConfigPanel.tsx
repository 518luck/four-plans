import PageLoading from "./PageLoading";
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
import type { McpCatalog } from "./useChatCatalog";
import { searchMcpServers, type McpCatalogEntry } from "./chatCatalog";
import { ChatCatalogNoResults } from "./ChatCatalogCard";
import { pendingMcpConnections } from "./mcpConnections";
import McpJsonEditor from "./McpJsonEditor";
import McpServerCard from "./McpServerCard";
import McpServerEditor from "./McpServerEditor";

type Editor =
  { kind: "json" } | { kind: "server"; name?: string; search: string };

export function useMcpServers(
  mcpCatalog: McpCatalog,
  visible: boolean,
  search: string,
  onUnauthorized: () => void,
  scopeIds?: string[],
) {
  const { items: config, saving, saveError, setSaveError } = mcpCatalog;
  const [reload, setReload] = useState(0);
  const [editor, setEditor] = useState<Editor>();
  const [catalog, setCatalog] = useState<McpDiscovery>({});
  // 感知行只发现已展开的服务，保存时仍使用完整配置。
  const names = scopeIds
    ?.filter((id) => id.startsWith("mcp:"))
    .map((id) => id.slice(4))
    .join("\n");
  const pending = useMemo(() => {
    if (!visible || !config || names === "") return;
    if (names === undefined) return pendingMcpConnections(config, catalog);
    const selected = new Set(names.split("\n"));
    const mcpServers = Object.fromEntries(
      Object.entries(config.mcpServers).filter(([name]) => selected.has(name)),
    );
    return pendingMcpConnections({ mcpServers }, catalog);
  }, [visible, config, catalog, names]);

  useEffect(() => {
    if (!visible) setCatalog({});
    if (!pending) return;
    const controller = new AbortController();
    void request<McpDiscovery>("/api/settings/mcp/discover", {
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

  const servers =
    visible && config && names !== ""
      ? searchMcpServers(config, search, catalog)
      : [];
  // 刷新后原搜索词可能不再匹配，详情仍应保持打开。
  const detail =
    editor?.kind === "server" && editor.name && config
      ? searchMcpServers(config, "", catalog).find(
          ({ name }) => name === editor.name,
        )
      : undefined;

  function refreshServer(name: string) {
    setCatalog((current) => {
      const next = { ...current };
      delete next[name];
      return next;
    });
  }

  function changeEditor(next?: Editor) {
    if (saving) return;
    setSaveError("");
    setEditor(next);
  }

  async function save(next: McpConfig, changedName?: string) {
    const saved = await mcpCatalog.save(next);
    if (!saved) return;
    if (editor?.kind !== "server") setCatalog({});
    else if (changedName) refreshServer(changedName);
    if (changedName && isActiveMcpServer(saved.mcpServers[changedName])) {
      setReload((value) => value + 1);
      setEditor({ kind: "server", name: changedName, search: "" });
    } else setEditor(undefined);
  }

  function toggleServer(name: string, enabled: boolean) {
    const server = config?.mcpServers[name];
    if (!config || !server || !("url" in server)) return;
    void save({
      ...config,
      mcpServers: { ...config.mcpServers, [name]: { ...server, enabled } },
    });
  }

  function renderCard(entry: McpCatalogEntry) {
    return (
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
    );
  }

  const dialogs = (
    <>
      {config && editor?.kind === "json" && (
        <McpJsonEditor
          config={config}
          saving={saving}
          saveError={saveError}
          onClose={() => changeEditor()}
          onApply={save}
        />
      )}
      {config && editor?.kind === "server" && (
        <McpServerEditor
          key={reload}
          config={config}
          entry={detail}
          initialSearch={editor.search}
          saving={saving}
          saveError={saveError}
          onClose={() => changeEditor()}
          onRefresh={refreshServer}
          onSave={save}
        />
      )}
    </>
  );
  return {
    servers,
    pending,
    changeEditor,
    renderCard,
    dialogs,
    error: editor ? "" : saveError,
  };
}

export default function McpConfigPanel({
  visible,
  mcpCatalog,
  search,
  onUnauthorized,
}: {
  visible: boolean;
  mcpCatalog: McpCatalog;
  search: string;
  onUnauthorized: () => void;
}) {
  const { items: config, saving, loadError, retry } = mcpCatalog;
  const {
    servers,
    pending,
    changeEditor,
    renderCard,
    dialogs,
    error: saveError,
  } = useMcpServers(mcpCatalog, visible, search, onUnauthorized);
  if (!visible) return null;
  const error = loadError || saveError;
  return (
    <section id="ai-chat-mcp" aria-labelledby="mcp-config-title">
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
      {error && (
        <Alert variant="destructive">
          <AlertDescription>
            {error}
            {!config && (
              <Button variant="outline" size="sm" type="button" onClick={retry}>
                重试
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {!config && !error && <PageLoading>正在读取配置…</PageLoading>}
      {servers.length ? (
        <ul className="ai-chat-catalog is-grid" aria-label="MCP 服务列表">
          {servers.map(renderCard)}
        </ul>
      ) : config && Object.keys(config.mcpServers).length ? (
        pending ? (
          <PageLoading>正在读取工具…</PageLoading>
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
      {dialogs}
    </section>
  );
}
