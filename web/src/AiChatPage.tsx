import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowUp,
  BookOpen,
  Check,
  Copy,
  LoaderCircle,
  PanelLeft,
  Pencil,
  Plus,
  Plug,
  Square,
  Trash2,
  UsersRound,
  X,
} from "lucide-react";
import type {
  AiChatMessage,
  AiChatSessionDetail,
  AiChatSessionPatch,
  AiChatSessionSummary,
  AiChatSpace,
} from "../../shared/contracts";
import {
  ApiError,
  cancelAiChatSend,
  deleteAiChatSession,
  getAiChatSession,
  sendAiChatMessage,
  updateAiChatSession,
} from "./api";
import ChatMarkdown from "./ChatMarkdown";
import WorkspaceBreadcrumb from "./WorkspaceBreadcrumb";
import MascotDiary from "./MascotDiary";
import McpConfigPanel from "./McpConfigPanel";
import AiChatRolesPanel from "./AiChatRolesPanel";
import { ChatMessageInput } from "./ChatMessageInput";
import { getChatModels } from "./aiChatModels";
import { chatScenes } from "./aiChatScenes";
import type { BoopFaceUpdate } from "./interactions";
import { useChatHistory } from "./useChatHistory";
import type { MascotSettingsState } from "./useMascotSettings";
import "./ai-chat.css";

type HistoryAction =
  | { id: string; kind: "rename"; title: string }
  | { id: string; kind: "delete" };

export default function AiChatPage({
  config,
  mascotName,
  onOpenOverview,
  onOpenProviders,
  onMascotChange,
  onUnauthorized,
}: {
  config: MascotSettingsState;
  mascotName: string;
  onOpenOverview: () => void;
  onOpenProviders: () => void;
  onMascotChange: (update: BoopFaceUpdate) => void;
  onUnauthorized: () => void;
}) {
  const historyId = useId();
  const historyListId = useId();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [historySpace, setHistorySpace] = useState<AiChatSpace>("chat");
  const [section, setSection] = useState<"chat" | "diary" | "mcp" | "roles">(
    "chat",
  );
  const [diaryOpened, setDiaryOpened] = useState(false);
  const showDiary = section === "diary";
  const showMcp = section === "mcp";
  const showRoles = section === "roles";
  const { roles, roleLoadError } = config;
  const chatHistory = useChatHistory("chat", onUnauthorized);
  const mascotHistory = useChatHistory("mascot", onUnauthorized);
  const showingMascotHistory = historySpace === "mascot";
  const [detail, setDetail] = useState<AiChatSessionDetail | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [newOptions, setNewOptions] = useState<AiChatSessionPatch>({});
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState("");
  const [stopping, setStopping] = useState(false);
  const [sendError, setSendError] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [historyAction, setHistoryAction] = useState<HistoryAction | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState("");
  const sendRequest = useRef<{
    id: string;
    controller: AbortController;
  } | null>(null);
  const selection = useRef(0);
  const scroll = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const session = detail?.session;
  const options = session ?? newOptions;
  const persona = options.persona ?? config.settings?.persona;
  const includeContext = options.includeContext ?? true;
  const busy = Boolean(pending || loadingId || saving || stopping);
  const isEmpty = !detail && !pending && !loadingId;

  const explicitBinding =
    session || (newOptions.providerId ? newOptions : null);
  const {
    groups: modelGroups,
    options: modelOptions,
    selected,
  } = getChatModels(config.available, config.settings, explicitBinding);
  const selectedProvider = modelGroups.find(
    ({ id }) => id === selected?.providerId,
  );
  const selectedModel = selectedProvider?.models.find(
    ({ id }) => id === selected?.model,
  );
  const modelLoadError =
    config.providerLoadError || (!explicitBinding && config.settingsLoadError);
  const modelsLoading =
    !modelLoadError &&
    (config.providers === null || (!explicitBinding && !config.settings));
  const bindingValue = ({
    providerId,
    model,
  }: {
    providerId: string;
    model: string;
  }) => providerId + ":" + model;

  useEffect(
    () => () => {
      selection.current++;
      const request = sendRequest.current;
      sendRequest.current = null;
      request?.controller.abort();
      onMascotChange({ typing: false, waiting: false });
    },
    [onMascotChange],
  );

  useEffect(() => {
    onMascotChange({
      typing:
        section === "chat" && Boolean(draft.trim()) && !pending && !loadingId,
      waiting: Boolean(pending),
    });
  }, [draft, pending, loadingId, onMascotChange, section]);

  useEffect(() => {
    const viewport = scroll.current;
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }, [session?.id, detail?.messages.length, pending]);

  function report(cause: unknown, show = setError) {
    if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
    else show((cause as Error).message);
  }

  function applySession(saved: AiChatSessionSummary) {
    const history = saved.space === "mascot" ? mascotHistory : chatHistory;
    history.save(saved);
    setDetail((current) =>
      current?.session.id === saved.id
        ? { ...current, session: saved }
        : current,
    );
  }

  function clearComposer() {
    setDraft("");
    setNotice("");
    setSendError("");
    setError("");
    setCopied("");
    setHistoryAction(null);
  }

  function newChat(role?: string) {
    setSection("chat");
    setHistorySpace("chat");
    selection.current++;
    setLoadingId(null);
    setDetail(null);
    setNewOptions(role ? { persona: role } : {});
    clearComposer();
    setDrawerOpen(false);
  }

  async function openSession(id: string) {
    setSection("chat");
    setDrawerOpen(false);
    if (id === session?.id && !loadingId) return;
    const request = ++selection.current;
    setLoadingId(id);
    clearComposer();
    try {
      const loaded = await getAiChatSession(id);
      if (request === selection.current) setDetail(loaded);
    } catch (cause) {
      if (request === selection.current) report(cause);
    } finally {
      if (request === selection.current) setLoadingId(null);
    }
  }

  async function saveSession(id: string, patch: AiChatSessionPatch) {
    setSaving(true);
    setError("");
    try {
      applySession(await updateAiChatSession(id, patch));
      setHistoryAction(null);
    } catch (cause) {
      report(cause);
    } finally {
      setSaving(false);
    }
  }

  function changeOptions(patch: AiChatSessionPatch) {
    if (session) void saveSession(session.id, patch);
    else setNewOptions((value) => ({ ...value, ...patch }));
  }

  async function removeSession(
    id: string,
    history: ReturnType<typeof useChatHistory>,
  ) {
    setSaving(true);
    setError("");
    try {
      await deleteAiChatSession(id);
      history.remove(id);
      setHistoryAction(null);
      if (session?.id === id) newChat();
    } catch (cause) {
      report(cause);
    } finally {
      setSaving(false);
    }
  }

  async function send(value: string) {
    const content = value.trim();
    if (!content || !selected || sendRequest.current || busy) return;
    if ([...content].length > 4000) {
      setError("消息需为 1–4000 字");
      return;
    }
    const request = {
      id: Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join(""),
      controller: new AbortController(),
    };
    sendRequest.current = request;
    setError("");
    setSendError("");
    setNotice("");
    setDraft("");
    setPending(content);
    try {
      const result = await sendAiChatMessage(
        {
          sessionId: session?.id,
          requestId: request.id,
          content,
          persona,
          includeContext,
          ...selected,
        },
        request.controller.signal,
      );
      if (sendRequest.current !== request) return;
      applySession(result.session);
      setDetail({
        session: result.session,
        messages: [
          ...(detail?.messages ?? []),
          result.userMessage,
          result.assistantMessage,
        ],
      });
      onMascotChange({ waiting: false, action: "affirm" });
    } catch (cause) {
      if (sendRequest.current !== request) return;
      setDraft(content);
      if (cause instanceof ApiError && cause.status === 499) {
        setNotice("已停止生成");
      } else {
        report(cause, setSendError);
        onMascotChange({ waiting: false, action: "failure" });
      }
    } finally {
      if (sendRequest.current === request) {
        sendRequest.current = null;
        setPending("");
        setStopping(false);
      }
    }
  }

  async function stop() {
    const request = sendRequest.current;
    if (!request || stopping) return;
    setStopping(true);
    setError("");
    try {
      const outcome = await cancelAiChatSend(request.id);
      if (sendRequest.current !== request || outcome === "completed") return;
      sendRequest.current = null;
      request.controller.abort();
      setDraft(pending);
      setPending("");
      setStopping(false);
      setNotice("已停止生成");
    } catch (cause) {
      if (sendRequest.current !== request) return;
      setStopping(false);
      report(cause, (message) => setError("停止生成失败 · " + message));
    }
  }

  async function copy(message: AiChatMessage) {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(message.id);
    } catch {
      setError("复制失败，请选中文字手动复制");
    }
  }

  const roleSelect = (
    <select
      className="ai-chat-select ai-chat-role"
      aria-label="输入栏助手角色"
      value={persona ?? ""}
      disabled={busy || !roles}
      onChange={(event) => changeOptions({ persona: event.target.value })}
    >
      {!roles?.some(({ id }) => id === persona) && (
        <option value={persona ?? ""} disabled>
          {roleLoadError ? "角色读取失败" : "默认身份"}
        </option>
      )}
      {roles?.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  );

  const modelSelect = (
    <select
      className="ai-chat-select ai-chat-model"
      aria-label="输入栏模型"
      disabled={busy || modelsLoading || modelOptions.length === 0}
      value={selected ? bindingValue(selected) : ""}
      title={
        selectedModel && selectedProvider
          ? `${selectedProvider.name} · ${selectedModel.id}`
          : undefined
      }
      onChange={(event) => {
        const binding = modelOptions.find(
          (item) => bindingValue(item) === event.target.value,
        );
        if (binding) changeOptions(binding);
      }}
    >
      <button type="button">
        <span className="ai-chat-model-value">
          {selectedProvider && selectedModel
            ? `${selectedProvider.name} · ${selectedModel.label}`
            : modelsLoading
              ? "加载模型…"
              : "选择模型"}
        </span>
      </button>
      {!selected && (
        <option value="" disabled>
          {modelsLoading ? "加载模型…" : "选择模型"}
        </option>
      )}
      {modelGroups.map((provider) => (
        <optgroup key={provider.id} label={provider.name}>
          <legend>{provider.name}</legend>
          {provider.models.map(({ id, label }) => (
            <option
              key={id}
              value={bindingValue({ providerId: provider.id, model: id })}
              title={id}
            >
              {label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );

  function renderHistory(
    history: ReturnType<typeof useChatHistory>,
    emptyLabel: string,
  ) {
    return (
      <div
        id={historyListId}
        key={historySpace}
        className="ai-chat-history-list"
      >
        {!history.loading &&
          !history.error &&
          history.sessions.length === 0 && <p>{emptyLabel}</p>}
        {history.sessions.map(({ id, title }) => (
          <div key={id} className="ai-chat-history-item">
            {historyAction?.id === id && historyAction.kind === "rename" ? (
              <form
                className="ai-chat-rename"
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveSession(id, { title: historyAction.title });
                }}
              >
                <input
                  aria-label="会话标题"
                  autoFocus
                  required
                  maxLength={80}
                  value={historyAction.title}
                  onFocus={(event) => event.currentTarget.select()}
                  onChange={(event) =>
                    setHistoryAction({
                      id,
                      kind: "rename",
                      title: event.target.value,
                    })
                  }
                />
                <button
                  className="icon-button"
                  aria-label="保存标题"
                  disabled={saving || !historyAction.title.trim()}
                >
                  <Check size={15} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="取消重命名"
                  disabled={saving}
                  onClick={() => setHistoryAction(null)}
                >
                  <X size={15} />
                </button>
              </form>
            ) : historyAction?.id === id && historyAction.kind === "delete" ? (
              <div className="ai-chat-confirm">
                <span>删除这条对话？</span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void removeSession(id, history)}
                >
                  删除
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setHistoryAction(null)}
                >
                  取消
                </button>
              </div>
            ) : (
              <div
                className="ai-chat-history-row"
                data-current={
                  section === "chat" && (loadingId ?? session?.id) === id
                }
              >
                <button
                  type="button"
                  className="ai-chat-history-title"
                  title={title}
                  aria-current={
                    section === "chat" && (loadingId ?? session?.id) === id
                      ? "true"
                      : undefined
                  }
                  disabled={Boolean(pending) || saving}
                  onClick={() => void openSession(id)}
                >
                  {title}
                </button>
                <div className="ai-chat-history-actions">
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={"重命名：" + title}
                    title="重命名"
                    disabled={busy}
                    onClick={() => {
                      setError("");
                      setHistoryAction({ id, kind: "rename", title });
                    }}
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={"删除：" + title}
                    title="删除"
                    disabled={busy}
                    onClick={() => {
                      setError("");
                      setHistoryAction({ id, kind: "delete" });
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            )}
            {historyAction?.id === id && error && <p role="alert">{error}</p>}
          </div>
        ))}
        {history.loading ? (
          <p role="status">正在加载历史…</p>
        ) : history.error ? (
          <p role="alert">
            {history.error}{" "}
            <button
              type="button"
              className="ai-chat-link"
              onClick={history.retry}
            >
              重试
            </button>
          </p>
        ) : (
          history.nextCursor && (
            <button
              type="button"
              className="ai-chat-link ai-chat-history-more"
              onClick={history.loadMore}
            >
              加载更早的对话
            </button>
          )
        )}
      </div>
    );
  }

  return (
    <section className="ai-chat" aria-label="AI 聊天工作区">
      {drawerOpen && (
        <button
          type="button"
          className="ai-chat-scrim"
          aria-label="关闭聊天侧栏"
          onClick={() => setDrawerOpen(false)}
        />
      )}
      <header className="ai-chat-topbar workspace-header">
        <WorkspaceBreadcrumb
          page={
            showRoles
              ? "角色管理"
              : showMcp
                ? "MCP 配置"
                : showDiary
                  ? "日记"
                  : "AI 聊天"
          }
          onOpenOverview={onOpenOverview}
        />
        <button
          type="button"
          className="icon-button ai-chat-drawer-toggle"
          aria-controls={historyId}
          aria-expanded={drawerOpen}
          aria-label={drawerOpen ? "收起聊天侧栏" : "展开聊天侧栏"}
          title={drawerOpen ? "收起聊天侧栏" : "展开聊天侧栏"}
          onClick={() => setDrawerOpen((open) => !open)}
        >
          <PanelLeft size={19} />
        </button>
        {section !== "chat" ? (
          <button
            type="button"
            className="button secondary small"
            onClick={() => setSection("chat")}
          >
            返回聊天
          </button>
        ) : (
          session && (
            <span className="ai-chat-top-title" title={session.title}>
              {session.title}
            </span>
          )
        )}
      </header>

      <aside
        id={historyId}
        className="ai-chat-history"
        aria-label="聊天侧栏"
        data-drawer-open={drawerOpen}
      >
        <div className="ai-chat-sidebar-top">
          <button
            type="button"
            className="ai-chat-new"
            disabled={Boolean(pending) || saving}
            onClick={() => newChat()}
          >
            <Plus size={16} aria-hidden="true" /> 新聊天
          </button>
          <button
            type="button"
            className="ai-chat-sidebar-entry"
            aria-current={showDiary ? "page" : undefined}
            onClick={() => {
              setDiaryOpened(true);
              setSection("diary");
              setDrawerOpen(false);
            }}
          >
            <BookOpen size={15} aria-hidden="true" /> 日记
          </button>
        </div>
        <section className="ai-chat-history-section" aria-label="历史对话">
          <h2>历史对话</h2>
          <div
            className="ai-chat-history-filter"
            role="group"
            aria-label="聊天记录类型"
          >
            <button
              type="button"
              aria-pressed={!showingMascotHistory}
              aria-controls={historyListId}
              onClick={() => setHistorySpace("chat")}
            >
              AI 聊天
            </button>
            <button
              type="button"
              title={`${mascotName}聊天`}
              aria-pressed={showingMascotHistory}
              aria-controls={historyListId}
              onClick={() => setHistorySpace("mascot")}
            >
              {mascotName}聊天
            </button>
          </div>
          {renderHistory(
            showingMascotHistory ? mascotHistory : chatHistory,
            showingMascotHistory ? `暂无${mascotName}对话` : "暂无历史对话",
          )}
        </section>
        <nav className="ai-chat-sidebar-tools" aria-label="聊天配置">
          <button
            type="button"
            className="ai-chat-sidebar-entry"
            aria-controls="ai-chat-roles"
            aria-current={showRoles ? "page" : undefined}
            disabled={busy}
            onClick={() => {
              setSection("roles");
              setDrawerOpen(false);
            }}
          >
            <UsersRound size={15} aria-hidden="true" /> 角色管理
          </button>
          <button
            type="button"
            className="ai-chat-sidebar-entry"
            aria-controls="ai-chat-mcp"
            aria-current={showMcp ? "page" : undefined}
            onClick={() => {
              setSection("mcp");
              setDrawerOpen(false);
            }}
          >
            <Plug size={15} aria-hidden="true" /> MCP 配置
          </button>
        </nav>
      </aside>

      <div className="ai-chat-main">
        {diaryOpened && (
          <div className="mascot-diary-wrap" hidden={!showDiary}>
            <MascotDiary
              active={showDiary}
              mascotName={mascotName}
              onUnauthorized={onUnauthorized}
            />
          </div>
        )}
        <McpConfigPanel visible={showMcp} onUnauthorized={onUnauthorized} />
        <AiChatRolesPanel
          visible={showRoles}
          roles={roles}
          loadError={roleLoadError}
          onRetry={config.reload}
          onSave={config.saveRole}
          onUse={newChat}
          onUnauthorized={onUnauthorized}
        />
        <div
          hidden={section !== "chat"}
          className={isEmpty ? "ai-chat-stage is-empty" : "ai-chat-stage"}
        >
          {!isEmpty && (
            <div className="ai-chat-scroll" ref={scroll}>
              <div className="ai-chat-thread" aria-label="对话消息">
                {loadingId ? (
                  <p className="ai-chat-wait" role="status">
                    <LoaderCircle className="spin" size={16} /> 正在打开对话…
                  </p>
                ) : (
                  <>
                    {detail?.messages.map((message) =>
                      message.role === "user" ? (
                        <div className="ai-chat-user" key={message.id}>
                          {message.content}
                        </div>
                      ) : (
                        <article
                          className="ai-chat-assistant"
                          key={message.id}
                          aria-label="助手回复"
                        >
                          <ChatMarkdown text={message.content} />
                          <footer>
                            <button
                              type="button"
                              className="icon-button"
                              aria-label={
                                copied === message.id ? "已复制" : "复制回复"
                              }
                              title={
                                copied === message.id ? "已复制" : "复制回复"
                              }
                              onClick={() => void copy(message)}
                            >
                              {copied === message.id ? (
                                <Check size={15} />
                              ) : (
                                <Copy size={15} />
                              )}
                            </button>
                            <span>{message.model}</span>
                          </footer>
                        </article>
                      ),
                    )}
                    {pending && (
                      <>
                        <div className="ai-chat-user">{pending}</div>
                        <p className="ai-chat-wait" role="status">
                          <LoaderCircle className="spin" size={17} />{" "}
                          正在生成回复…
                        </p>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          <div className="ai-chat-compose-area">
            {isEmpty && <h1>我们今天要做什么？</h1>}
            {modelLoadError ? (
              <p className="ai-chat-notice" role="alert">
                {modelLoadError}{" "}
                <button
                  type="button"
                  className="ai-chat-link"
                  onClick={config.reload}
                >
                  重试
                </button>
              </p>
            ) : (
              !modelsLoading &&
              !selected && (
                <div className="ai-chat-notice">
                  <p>
                    {modelOptions.length
                      ? "原绑定的模型不可用，请重新选择聊天模型。"
                      : config.available.length === 0
                        ? "添加带 API Key 的模型供应商后，就可以开始聊天。"
                        : "为已有供应商添加可用模型后，就可以开始聊天。"}
                  </p>
                  {!modelOptions.length && (
                    <button
                      type="button"
                      className="ai-chat-link"
                      onClick={onOpenProviders}
                    >
                      去配置模型供应商
                    </button>
                  )}
                </div>
              )
            )}
            {error && !historyAction && (
              <p className="ai-chat-notice" role="alert">
                {error}
              </p>
            )}
            {sendError && (
              <p className="ai-chat-notice" role="alert">
                {sendError}{" "}
                <button
                  type="button"
                  className="ai-chat-link"
                  disabled={!draft.trim() || !selected || busy}
                  onClick={() => void send(draft)}
                >
                  重试
                </button>
              </p>
            )}
            {notice && (
              <p className="ai-chat-notice" role="status">
                {notice}
              </p>
            )}
            <form
              className="ai-chat-composer"
              onSubmit={(event) => {
                event.preventDefault();
                void send(draft);
              }}
            >
              <ChatMessageInput
                ref={textarea}
                value={draft}
                readOnly={Boolean(pending || loadingId)}
                aria-label="聊天消息"
                placeholder="问我任何问题，或者一起理清今天的计划"
                onChange={(event) => {
                  setDraft(event.target.value);
                  setNotice("");
                  setError("");
                }}
              />
              <div className="ai-chat-composer-bar">
                {roleSelect}
                <button
                  type="button"
                  className="ai-chat-context"
                  aria-pressed={includeContext}
                  disabled={busy}
                  onClick={() =>
                    changeOptions({ includeContext: !includeContext })
                  }
                >
                  <span className="ai-chat-context-dot" />{" "}
                  结合我的计划与戒烟情况
                </button>
                {modelSelect}
                {pending ? (
                  <button
                    type="button"
                    className="ai-chat-send"
                    aria-label="停止生成"
                    title="停止生成"
                    disabled={stopping}
                    onClick={(event) => {
                      event.preventDefault();
                      void stop();
                      textarea.current?.focus();
                    }}
                  >
                    <Square size={14} fill="currentColor" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="ai-chat-send"
                    aria-label="发送消息"
                    title="发送消息"
                    disabled={!draft.trim() || !selected || busy}
                  >
                    <ArrowUp size={19} />
                  </button>
                )}
              </div>
            </form>
            {isEmpty && (
              <div className="ai-chat-scenes" aria-label="快捷场景">
                {chatScenes.map(({ title, hint, prompt, Icon }) => (
                  <button
                    key={title}
                    type="button"
                    disabled={!selected || busy}
                    onClick={() => void send(prompt)}
                  >
                    <Icon size={17} />
                    <span>
                      <strong>{title}</strong>
                      <small>{hint}</small>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
