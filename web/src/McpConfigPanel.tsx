import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Switch } from "@/components/ui/switch";
import { useEffect, useState } from "react";
import { Braces, Plug, RefreshCw, ShieldCheck } from "lucide-react";
import {
  type McpConfig,
  type McpDiscovery,
  type RemoteMcpServer,
} from "../../shared/mcpConfig.mts";
import { ApiError, jsonBody, request } from "./api";
import { searchMcpServers } from "./chatCatalog";
import { ChatCatalogCard, ChatCatalogNoResults } from "./ChatCatalogCard";
import { mcpDiscoveryBody } from "./mcpConnections";
import McpJsonEditor from "./McpJsonEditor";
import McpToolPicker from "./McpToolPicker";

const endpoint = "/api/settings/mcp";

export default function McpConfigPanel({
  visible,
  search,
  onUnauthorized,
}: {
  visible: boolean;
  search: string;
  onUnauthorized: () => void;
}) {
  const [draft, setDraft] = useState<McpConfig>();
  const [baseline, setBaseline] = useState("");
  const [feedback, setFeedback] = useState<{ error: boolean; text: string }>();
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState(false);
  const [catalog, setCatalog] = useState<McpDiscovery>();
  const [discoveryError, setDiscoveryError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const discoveryBody = draft && mcpDiscoveryBody(draft);
  const discovering = discoveryBody && !catalog && !discoveryError;
  const servers = draft && searchMcpServers(draft, search, catalog);
  const dirty = draft && jsonBody(draft) !== baseline;

  useEffect(() => {
    if (!visible || baseline) return;
    const controller = new AbortController();
    setFeedback(undefined);
    void request<McpConfig>(endpoint, { signal: controller.signal })
      .then((config) => {
        if (controller.signal.aborted) return;
        setDraft(config);
        setBaseline(jsonBody(config));
      })
      .catch((error: Error) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setFeedback({ error: true, text: error.message });
      });
    return () => controller.abort();
  }, [visible, baseline, reload, onUnauthorized]);

  useEffect(() => {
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
      .catch((error: Error) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setDiscoveryError(error.message);
      });
    return () => controller.abort();
  }, [discoveryBody, refresh, onUnauthorized]);

  async function save() {
    if (saving || !dirty) return;
    setSaving(true);
    setFeedback(undefined);
    try {
      const saved = await request<McpConfig>(endpoint, {
        method: "PUT",
        body: jsonBody(draft),
      });
      setDraft(saved);
      setBaseline(jsonBody(saved));
      setFeedback({
        error: false,
        text: `已保存 ${Object.keys(saved.mcpServers).length} 个服务的配置`,
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else setFeedback({ error: true, text: (error as Error).message });
    } finally {
      setSaving(false);
    }
  }

  function updateServer(name: string, server: RemoteMcpServer) {
    if (!draft) return;
    setDraft({ ...draft, mcpServers: { ...draft.mcpServers, [name]: server } });
    setFeedback(undefined);
  }

  return (
    <>
      <form
        id="ai-chat-mcp"
        className="mcp-config"
        aria-labelledby="mcp-config-title"
        hidden={!visible}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="mcp-config-body">
          <header className="ai-chat-catalog-heading">
            <h1 id="mcp-config-title">MCP 服务</h1>
            <p>启用 Streamable HTTP 服务后，自动读取工具清单。</p>
            <Button
              type="button"
              size="sm"
              disabled={!draft || saving}
              onClick={() => setEditing(true)}
            >
              <Braces data-icon="inline-start" aria-hidden="true" />
              编辑 JSON
            </Button>
          </header>
          {servers?.length ? (
            <ul className="ai-chat-catalog" aria-label="MCP 服务列表">
              {servers.map(
                ({
                  name,
                  server,
                  protocol,
                  url,
                  allowed,
                  catalog,
                  matches,
                }) => {
                  const supported = "url" in server && server.type !== "sse";
                  return (
                    <ChatCatalogCard
                      key={name}
                      icon={<Plug size={19} aria-hidden="true" />}
                      title={
                        <h2>
                          {name}
                          <Badge variant="outline">{protocol}</Badge>
                        </h2>
                      }
                      toggle={
                        supported && (
                          <Switch
                            checked={server.enabled !== false}
                            aria-label={`启用${name}`}
                            disabled={saving}
                            onCheckedChange={(enabled) =>
                              updateServer(name, { ...server, enabled })
                            }
                          />
                        )
                      }
                      footer={
                        !supported ? (
                          <p>仅保存配置，聊天时不会连接此服务。</p>
                        ) : server.enabled === false ? (
                          <p>服务已停用，已保留工具选择。</p>
                        ) : (
                          <McpToolPicker
                            name={name}
                            catalog={
                              discoveryError
                                ? { tools: [], error: discoveryError }
                                : catalog
                            }
                            matches={matches}
                            allowed={allowed}
                            saving={saving}
                            onChange={(allowedTools) =>
                              updateServer(name, { ...server, allowedTools })
                            }
                          />
                        )
                      }
                    >
                      {url && <p title={url}>{url}</p>}
                    </ChatCatalogCard>
                  );
                },
              )}
            </ul>
          ) : draft && Object.keys(draft.mcpServers).length ? (
            discovering ? (
              <p className="ai-chat-catalog-message" role="status">
                正在读取工具…
              </p>
            ) : (
              <ChatCatalogNoResults />
            )
          ) : (
            draft && (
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
          {discoveryBody && (
            <div className="mcp-config-help">
              <p className="ai-chat-catalog-note">
                <ShieldCheck size={15} aria-hidden="true" />
                只勾选你信任的只读工具，保存后助手才能调用。
              </p>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                disabled={saving || !!discovering}
                onClick={() => setRefresh((value) => value + 1)}
              >
                <RefreshCw data-icon="inline-start" aria-hidden="true" />
                刷新工具
              </Button>
            </div>
          )}
        </div>
        {(dirty || feedback || !draft) && (
          <footer className="mcp-config-footer">
            <span
              className={
                feedback?.error ? "ai-chat-catalog-error" : "mcp-config-hint"
              }
              role={feedback?.error ? "alert" : "status"}
            >
              {feedback?.text ?? (!draft ? "正在读取配置…" : "有未保存的修改")}
            </span>
            {!draft && feedback?.error && (
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => setReload((value) => value + 1)}
              >
                重试
              </Button>
            )}
            {dirty && (
              <Button size="sm" type="submit" disabled={saving}>
                {saving ? "正在保存…" : "保存配置"}
              </Button>
            )}
          </footer>
        )}
      </form>
      {visible && editing && draft && (
        <McpJsonEditor
          config={draft}
          onClose={() => setEditing(false)}
          onApply={(config) => {
            setDraft(config);
            setEditing(false);
            setFeedback(undefined);
            setRefresh((value) => value + 1);
          }}
        />
      )}
    </>
  );
}
