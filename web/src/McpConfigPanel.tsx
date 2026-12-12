import { Badge } from "@/components/ui/badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Field, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { useEffect, useMemo, useState } from "react";
import {
  Braces,
  ChevronDown,
  Info,
  Pencil,
  Plug,
  Plus,
  ShieldCheck,
} from "lucide-react";
import { parseMcpConfig, type McpConfig } from "../../shared/mcpConfig.mts";
import { ApiError, jsonBody, request } from "./api";
import { searchMcpServers } from "./chatCatalog";
import { ChatCatalogCard, ChatCatalogNoResults } from "./ChatCatalogCard";
import Modal from "./Modal";

const endpoint = "/api/settings/mcp";
const example = JSON.stringify(
  {
    mcpServers: {
      weather: { type: "http", url: "https://weather.example.com/mcp" },
      notes: {
        type: "http",
        url: "https://notes.example.com/mcp",
        allowedTools: ["search_notes"],
      },
    },
  },
  null,
  2,
);

interface NewServer {
  name: string;
  url: string;
  allowedTools: string;
}

export default function McpConfigPanel({
  visible,
  search,
  onUnauthorized,
}: {
  visible: boolean;
  search: string;
  onUnauthorized: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [baseline, setBaseline] = useState<string>();
  const [feedback, setFeedback] = useState<{ error: boolean; text: string }>();
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const [newServer, setNewServer] = useState<NewServer | null>(null);
  const [addError, setAddError] = useState("");
  const [editing, setEditing] = useState<{
    name: string;
    value: string;
    needsAuthorization: boolean;
  } | null>(null);
  const [editError, setEditError] = useState("");
  const [showJson, setShowJson] = useState(false);
  const parsed = useMemo(() => {
    if (!draft) return undefined;
    try {
      return parseMcpConfig(draft);
    } catch {
      return undefined;
    }
  }, [draft]);
  const servers = parsed && searchMcpServers(parsed, search);
  const dirty = baseline !== undefined && draft !== baseline;

  useEffect(() => {
    if (!visible || baseline !== undefined) return;
    const controller = new AbortController();
    setFeedback(undefined);
    void request<McpConfig>(endpoint, {
      signal: controller.signal,
    })
      .then((config) => {
        if (controller.signal.aborted) return;
        const text = JSON.stringify(config, null, 2);
        setDraft(text);
        setBaseline(text);
      })
      .catch((error: Error) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setFeedback({ error: true, text: error.message });
      });
    return () => controller.abort();
  }, [visible, baseline, reload, onUnauthorized]);

  async function save() {
    if (saving || !dirty) return;
    setSaving(true);
    setFeedback(undefined);
    try {
      const config = parseMcpConfig(draft);
      const saved = await request<McpConfig>(endpoint, {
        method: "PUT",
        body: jsonBody(config),
      });
      const text = JSON.stringify(saved, null, 2);
      setDraft(text);
      setBaseline(text);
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

  function addServer() {
    if (!newServer) return;
    try {
      const config = parseMcpConfig(draft);
      const name = newServer.name.trim();
      if (Object.hasOwn(config.mcpServers, name))
        throw new Error("这个服务名称已存在，请换一个名称。");
      const allowedTools = newServer.allowedTools
        .split(/[,，]/)
        .map((name) => name.trim())
        .filter(Boolean);
      const next = JSON.stringify(
        {
          ...config,
          mcpServers: {
            ...config.mcpServers,
            [name]: {
              type: "http",
              url: newServer.url.trim(),
              ...(allowedTools.length && { allowedTools }),
            },
          },
        },
        null,
        2,
      );
      parseMcpConfig(next);
      setDraft(next);
      setFeedback(undefined);
      setNewServer(null);
    } catch (error) {
      setAddError((error as Error).message);
    }
  }

  function updateServer(name: string, value: McpConfig["mcpServers"][string]) {
    if (!parsed) return;
    const next = JSON.stringify(
      {
        ...parsed,
        mcpServers: { ...parsed.mcpServers, [name]: value },
      },
      null,
      2,
    );
    parseMcpConfig(next);
    setDraft(next);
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
          <Collapsible open={showJson} onOpenChange={setShowJson}>
            <header className="ai-chat-catalog-heading">
              <h1 id="mcp-config-title">MCP 服务</h1>
              <p>通过 Streamable HTTP 连接外部服务，供助手按需调用。</p>
              <div className="ai-chat-catalog-actions">
                <CollapsibleTrigger
                  render={<Button type="button" variant="outline" size="sm" />}
                  disabled={baseline === undefined}
                >
                  <Braces data-icon="inline-start" aria-hidden="true" />
                  {showJson ? "收起 JSON" : "编辑 JSON"}
                </CollapsibleTrigger>
                <Button
                  size="sm"
                  type="button"
                  disabled={baseline === undefined || saving}
                  onClick={() => {
                    try {
                      parseMcpConfig(draft);
                      setAddError("");
                      setNewServer({ name: "", url: "", allowedTools: "" });
                    } catch (error) {
                      setFeedback({
                        error: true,
                        text: (error as Error).message,
                      });
                    }
                  }}
                >
                  <Plus data-icon="inline-start" aria-hidden="true" /> 添加服务
                </Button>
              </div>
            </header>
            <CollapsibleContent keepMounted id="mcp-config-json">
              <Field className="mcp-config-label">
                <FieldLabel htmlFor="mcp-config-source">
                  完整配置 JSON
                </FieldLabel>
                <Textarea
                  id="mcp-config-source"
                  value={draft}
                  onChange={({ target }) => {
                    setDraft(target.value);
                    setFeedback(undefined);
                  }}
                  placeholder={example}
                  disabled={baseline === undefined || saving}
                  aria-describedby="mcp-config-hint"
                  spellCheck={false}
                  autoComplete="off"
                  autoCapitalize="off"
                />
              </Field>
            </CollapsibleContent>
          </Collapsible>
          {servers?.length ? (
            <ul className="ai-chat-catalog" aria-label="MCP 服务列表">
              {servers.map(({ name, server, protocol, url, allowed }) => {
                const needsAuthorization =
                  protocol === "HTTP" && !allowed.length;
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
                      allowed.length > 0 &&
                      "url" in server && (
                        <Switch
                          checked={server.enabled !== false}
                          aria-label={`启用${name}`}
                          disabled={saving}
                          onCheckedChange={(enabled) => {
                            try {
                              updateServer(name, { ...server, enabled });
                            } catch (cause) {
                              setFeedback({
                                error: true,
                                text: (cause as Error).message,
                              });
                            }
                          }}
                        />
                      )
                    }
                    footer={
                      <>
                        {allowed.length > 0 && (
                          <p
                            className="mcp-config-tools"
                            title={allowed.join("、")}
                          >
                            <ShieldCheck size={14} aria-hidden="true" />
                            已授权 <code>{allowed.join("、")}</code>
                          </p>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          type="button"
                          aria-label={`${needsAuthorization ? "配置授权工具" : "编辑"}${name}`}
                          disabled={saving}
                          onClick={() => {
                            setEditError("");
                            setEditing({
                              name,
                              value: JSON.stringify(server, null, 2),
                              needsAuthorization,
                            });
                          }}
                        >
                          <Pencil data-icon="inline-start" aria-hidden="true" />
                          {needsAuthorization ? "配置授权工具" : "编辑"}
                        </Button>
                      </>
                    }
                  >
                    {url && <p title={url}>{url}</p>}
                    {protocol !== "HTTP" && (
                      <p>仅保存配置，聊天时不会连接此服务。</p>
                    )}
                    {needsAuthorization && <p>尚未授权工具，仅保存配置。</p>}
                  </ChatCatalogCard>
                );
              })}
            </ul>
          ) : parsed && Object.keys(parsed.mcpServers).length ? (
            <ChatCatalogNoResults />
          ) : (
            servers && (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Plug />
                  </EmptyMedia>
                  <EmptyTitle>还没有 MCP 服务</EmptyTitle>
                  <EmptyDescription>
                    添加远程服务，或粘贴已有的 JSON 配置。
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )
          )}
          <Collapsible className="mcp-config-example">
            <div className="mcp-config-help">
              <p id="mcp-config-hint" className="ai-chat-catalog-note">
                <Info size={15} aria-hidden="true" />
                <span>
                  <code>allowedTools</code> 只填写允许自动调用的可信只读工具。
                </span>
              </p>
              <CollapsibleTrigger
                render={<Button type="button" size="sm" variant="ghost" />}
              >
                查看格式示例
                <ChevronDown data-icon="inline-end" aria-hidden="true" />
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent>
              <pre>{example}</pre>
            </CollapsibleContent>
          </Collapsible>
        </div>
        {(dirty || feedback || baseline === undefined) && (
          <footer className="mcp-config-footer">
            <span
              className={
                feedback?.error ? "ai-chat-catalog-error" : "mcp-config-hint"
              }
              role={feedback?.error ? "alert" : "status"}
            >
              {feedback?.text ??
                (baseline === undefined ? "正在读取配置…" : "有未保存的修改")}
            </span>
            {baseline === undefined && feedback?.error && (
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
      {visible && editing && (
        <Modal title={`编辑 ${editing.name}`} onClose={() => setEditing(null)}>
          <form
            className="editor-form"
            onSubmit={(event) => {
              event.preventDefault();
              try {
                updateServer(editing.name, JSON.parse(editing.value));
                setEditing(null);
              } catch (cause) {
                setEditError(
                  cause instanceof SyntaxError
                    ? "JSON 格式有误，请检查括号、引号和逗号。"
                    : (cause as Error).message,
                );
              }
            }}
          >
            <Label>
              服务配置 JSON
              <Textarea
                className="mcp-server-json"
                data-autofocus
                rows={8}
                required
                spellCheck={false}
                value={editing.value}
                onChange={({ target }) =>
                  setEditing({ ...editing, value: target.value })
                }
              />
            </Label>
            {editing.needsAuthorization && (
              <p className="mcp-config-hint">
                在 <code>allowedTools</code> 数组中填写允许调用的只读工具名称。
              </p>
            )}
            {editError && (
              <p className="ai-chat-catalog-error" role="alert">
                {editError}
              </p>
            )}
            <footer className="modal-footer">
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => setEditing(null)}
              >
                取消
              </Button>
              <Button size="sm" type="submit">
                更新草稿
              </Button>
            </footer>
          </form>
        </Modal>
      )}
      {visible && newServer && (
        <Modal title="添加远程 MCP 服务" onClose={() => setNewServer(null)}>
          <form
            className="editor-form"
            onSubmit={(event) => {
              event.preventDefault();
              addServer();
            }}
          >
            <Label>
              服务名称
              <Input
                data-autofocus
                required
                maxLength={80}
                placeholder="例如 weather"
                value={newServer.name}
                onChange={({ target }) =>
                  setNewServer({ ...newServer, name: target.value })
                }
              />
            </Label>
            <Label>
              服务地址
              <Input
                type="url"
                required
                placeholder="https://example.com/mcp"
                value={newServer.url}
                onChange={({ target }) =>
                  setNewServer({ ...newServer, url: target.value })
                }
              />
            </Label>
            <Label>
              允许自动调用的工具（可选）
              <Input
                placeholder="多个工具用逗号分隔"
                value={newServer.allowedTools}
                onChange={({ target }) =>
                  setNewServer({ ...newServer, allowedTools: target.value })
                }
              />
            </Label>
            {addError && (
              <p className="ai-chat-catalog-error" role="alert">
                {addError}
              </p>
            )}
            <div className="modal-footer">
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => setNewServer(null)}
              >
                取消
              </Button>
              <Button size="sm" type="submit">
                添加到配置
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
