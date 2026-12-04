import { useEffect, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { parseMcpConfig, type McpConfig } from "../../shared/mcpConfig.mts";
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
  const heading = useRef<HTMLHeadingElement>(null);
  const servers = useMemo(() => {
    if (!draft) return undefined;
    try {
      return Object.entries(parseMcpConfig(draft).mcpServers);
    } catch {
      return undefined;
    }
  }, [draft]);
  const unsupported = servers?.filter(
    ([, server]) => !("url" in server) || server.type === "sse",
  );

  useEffect(() => {
    if (visible) heading.current?.focus({ preventScroll: true });
  }, [visible]);

  useEffect(() => {
    if (!visible || baseline !== undefined) return;
    const controller = new AbortController();
    setFeedback(undefined);
    void request<McpConfig>(endpoint, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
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
        <div className="mcp-config-content">
          <header className="mcp-config-heading">
            <h1 id="mcp-config-title" ref={heading} tabIndex={-1}>
              MCP 配置
            </h1>
            {servers && <span>{servers.length} 个服务</span>}
            <button
              type="button"
              className="button secondary small"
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
              <Plus size={14} aria-hidden="true" /> 添加服务
            </button>
          </header>
          <label className="mcp-config-label">
            <span>MCP 配置 JSON</span>
            <textarea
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
          </label>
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
          <details className="mcp-config-example">
            <summary>查看格式示例</summary>
            <pre>{example}</pre>
          </details>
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
              <button
                className="button secondary small"
                type="button"
                onClick={() => setReload((value) => value + 1)}
              >
                重试
              </button>
            ) : (
              <button
                className="button primary small"
                type="submit"
                disabled={
                  baseline === undefined || saving || draft === baseline
                }
              >
                {saving ? "正在保存…" : "保存配置"}
              </button>
            )}
          </footer>
        </div>
      </form>
      {visible && newServer && (
        <Modal title="添加远程 MCP 服务" onClose={() => setNewServer(null)}>
          <form
            className="editor-form"
            onSubmit={(event) => {
              event.preventDefault();
              addServer();
            }}
          >
            <label>
              服务名称
              <input
                data-autofocus
                required
                maxLength={80}
                placeholder="例如 weather"
                value={newServer.name}
                onChange={({ target }) =>
                  setNewServer({ ...newServer, name: target.value })
                }
              />
            </label>
            <label>
              服务地址
              <input
                type="url"
                required
                placeholder="https://example.com/mcp"
                value={newServer.url}
                onChange={({ target }) =>
                  setNewServer({ ...newServer, url: target.value })
                }
              />
            </label>
            <label>
              允许自动调用的工具（可选）
              <input
                placeholder="多个工具用逗号分隔"
                value={newServer.allowedTools}
                onChange={({ target }) =>
                  setNewServer({ ...newServer, allowedTools: target.value })
                }
              />
            </label>
            {addError && (
              <p className="mcp-config-error" role="alert">
                {addError}
              </p>
            )}
            <div className="modal-footer">
              <button
                className="button secondary small"
                type="button"
                onClick={() => setNewServer(null)}
              >
                取消
              </button>
              <button className="button primary small" type="submit">
                添加到配置
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
