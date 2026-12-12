import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { useEffect, useMemo, useState } from "react";
import { Plug, Plus } from "lucide-react";
import {
  mcpAllowedTools,
  parseMcpConfig,
  type McpConfig,
} from "../../shared/mcpConfig.mts";
import { ApiError, jsonBody, request } from "./api";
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
  onUnauthorized,
}: {
  visible: boolean;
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
  const servers = parsed && Object.entries(parsed.mcpServers);
  const unsupported = servers?.filter(
    ([, server]) => !("url" in server) || server.type === "sse",
  );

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
    if (saving || baseline === undefined || draft === baseline) return;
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
        text: `已保存 ${Object.keys(saved.mcpServers).length} 个服务器配置`,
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
      setFeedback({
        error: false,
        text: "已添加到草稿，点击「保存配置」提交。",
      });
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
    setFeedback({ error: false, text: "已修改草稿，点击「保存配置」提交。" });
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
        <div>
          <header className="ai-chat-catalog-heading">
            <div>
              <h2 id="mcp-config-title">MCP 服务</h2>
              <p>连接 AI 聊天可按需调用的外部工具。</p>
            </div>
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
                  setFeedback({ error: true, text: (error as Error).message });
                }
              }}
            >
              <Plus data-icon="inline-start" aria-hidden="true" /> 添加服务
            </Button>
          </header>
          {servers?.length ? (
            <ul className="ai-chat-catalog">
              {servers.map(([name, server]) => {
                const remote = "url" in server;
                const supported = remote && server.type !== "sse";
                const allowed = supported ? mcpAllowedTools(server) : [];
                const needsAuthorization = supported && !allowed.length;
                return (
                  <li key={name} className="ai-chat-catalog-row">
                    <span className="ai-chat-catalog-icon">
                      <Plug size={16} aria-hidden="true" />
                    </span>
                    <div>
                      <h3>{name}</h3>
                      <p>
                        {supported
                          ? "HTTP"
                          : remote
                            ? "SSE · 仅保存"
                            : "stdio · 仅保存"}
                        {remote ? ` · ${server.url}` : ""}
                      </p>
                      {needsAuthorization && <p>尚未授权工具</p>}
                      {allowed.length > 0 && (
                        <p title={allowed.join("、")}>
                          已授权 · {allowed.join("、")}
                        </p>
                      )}
                    </div>
                    <div className="ai-chat-catalog-actions">
                      {supported && !needsAuthorization && (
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
                      )}
                      <Button
                        variant="outline"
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
                        {needsAuthorization ? "配置授权工具" : "编辑"}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            servers && (
              <p className="ai-chat-catalog-message">
                还没有 MCP 服务。可以添加服务或粘贴 JSON 配置。
              </p>
            )
          )}
          <Collapsible open={showJson} onOpenChange={setShowJson}>
            <CollapsibleTrigger
              render={
                <Button
                  variant="outline"
                  size="sm"
                  className="mcp-config-json-toggle"
                />
              }
            >
              {showJson ? "收起 JSON" : "编辑完整 JSON"}
            </CollapsibleTrigger>
            <CollapsibleContent keepMounted id="mcp-config-json">
              <Label className="mcp-config-label">
                <span>MCP 配置 JSON</span>
                <Textarea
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
              </Label>
            </CollapsibleContent>
          </Collapsible>
          <p id="mcp-config-hint" className="mcp-config-hint">
            聊天支持 Streamable HTTP。请在 <code>allowedTools</code>{" "}
            中只列出你信任且允许自动调用的只读工具。未授权工具的自定义服务仅保存配置。
          </p>
          {Boolean(unsupported?.length) && (
            <p className="mcp-config-hint" role="status">
              {unsupported?.map(([name]) => `「${name}」`).join("、")}使用 SSE
              或 stdio，当前仅保存配置，聊天运行时不会连接。
            </p>
          )}
          <Collapsible className="mcp-config-example">
            <CollapsibleTrigger render={<Button variant="ghost" />}>
              查看格式示例
            </CollapsibleTrigger>
            <CollapsibleContent>
              <pre>{example}</pre>
            </CollapsibleContent>
          </Collapsible>
          <footer className="mcp-config-footer">
            <span
              className={
                feedback?.error ? "mcp-config-error" : "mcp-config-hint"
              }
              role={feedback?.error ? "alert" : "status"}
            >
              {feedback?.text ??
                (baseline === undefined ? "正在读取配置…" : "")}
            </span>
            {baseline === undefined && feedback?.error ? (
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => setReload((value) => value + 1)}
              >
                重试
              </Button>
            ) : (
              <Button
                size="sm"
                type="submit"
                disabled={
                  baseline === undefined || saving || draft === baseline
                }
              >
                {saving ? "正在保存…" : "保存配置"}
              </Button>
            )}
          </footer>
        </div>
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
              <p className="ai-chat-role-error" role="alert">
                {editError}
              </p>
            )}
            <footer className="ai-chat-role-actions">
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
              <p className="mcp-config-error" role="alert">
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
