import { useEffect, useRef, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import {
  AI_CHAT_ROLE_LIMITS,
  type AiChatRole,
  type AiChatRoleInput,
} from "../../shared/contracts";
import { ApiError } from "./api";

export default function AiChatRolesPanel({
  visible,
  roles,
  loadError,
  onRetry,
  onSave,
  onUse,
  onUnauthorized,
}: {
  visible: boolean;
  roles: AiChatRole[] | null;
  loadError: string;
  onRetry: () => void;
  onSave: (input: AiChatRoleInput, id?: string) => Promise<AiChatRole>;
  onUse: (id: string) => void;
  onUnauthorized: () => void;
}) {
  const [draft, setDraft] = useState<
    (AiChatRoleInput & { id?: string }) | null
  >(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const editing = draft !== null;

  useEffect(() => {
    if (visible && !editing) heading.current?.focus({ preventScroll: true });
  }, [visible, editing]);

  function edit(role?: AiChatRole) {
    setError("");
    setStatus("");
    setDraft(role ?? { name: "", instructions: "" });
  }

  function closeEditor() {
    setDraft(null);
    setError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || saving) return;
    setSaving(true);
    setError("");
    try {
      const { id, name, instructions } = draft;
      const role = await onSave({ name, instructions }, id);
      closeEditor();
      setStatus(`已保存「${role.name}」`);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      id="ai-chat-roles"
      className="ai-chat-roles"
      aria-labelledby="ai-chat-roles-title"
      hidden={!visible}
    >
      <div className="ai-chat-roles-content">
        <header className="ai-chat-roles-heading">
          <h1 id="ai-chat-roles-title" ref={heading} tabIndex={-1}>
            角色管理
          </h1>
          <button
            type="button"
            className="button primary small"
            onClick={() => edit()}
            disabled={!roles || editing}
          >
            <Plus size={14} aria-hidden="true" /> 创建角色
          </button>
        </header>
        {draft && (
          <form
            className="ai-chat-role-form"
            onSubmit={(event) => void save(event)}
          >
            <h2>{draft.id ? "编辑角色" : "创建角色"}</h2>
            <label>
              角色名称
              <input
                autoFocus
                required
                maxLength={AI_CHAT_ROLE_LIMITS.name}
                placeholder="例如：写作教练"
                value={draft.name}
                disabled={saving}
                onChange={({ target }) =>
                  setDraft({ ...draft, name: target.value })
                }
              />
            </label>
            <label>
              角色指令
              <textarea
                required
                rows={5}
                maxLength={AI_CHAT_ROLE_LIMITS.instructions}
                placeholder="写下角色要做什么，以及你希望它怎么回答。"
                value={draft.instructions}
                disabled={saving}
                onChange={({ target }) =>
                  setDraft({ ...draft, instructions: target.value })
                }
              />
            </label>
            {error && (
              <p className="ai-chat-role-error" role="alert">
                {error}
              </p>
            )}
            <footer className="ai-chat-role-actions">
              <button
                type="button"
                className="button secondary small"
                onClick={closeEditor}
                disabled={saving}
              >
                取消
              </button>
              <button
                className="button primary small"
                disabled={
                  saving || !draft.name.trim() || !draft.instructions.trim()
                }
              >
                {saving ? "正在保存…" : "保存角色"}
              </button>
            </footer>
          </form>
        )}
        {status && (
          <p className="ai-chat-role-muted" role="status">
            {status}
          </p>
        )}
        {loadError ? (
          <p className="ai-chat-role-error" role="alert">
            {loadError}{" "}
            <button type="button" className="ai-chat-link" onClick={onRetry}>
              重试
            </button>
          </p>
        ) : !roles ? (
          <p className="ai-chat-role-muted" role="status">
            正在加载角色…
          </p>
        ) : roles.length ? (
          <ul className="ai-chat-role-list">
            {roles.map((role) => (
              <li key={role.id} className="ai-chat-role-item">
                <div>
                  <h2>{role.name}</h2>
                  <p>{role.instructions}</p>
                </div>
                <div className="ai-chat-role-actions">
                  <button
                    type="button"
                    className="button secondary small"
                    onClick={() => edit(role)}
                    disabled={Boolean(draft)}
                    aria-label={`编辑角色：${role.name}`}
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    className="button secondary small"
                    onClick={() => onUse(role.id)}
                    disabled={Boolean(draft)}
                    aria-label={`与${role.name}开始聊天`}
                  >
                    开始聊天
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          !draft && (
            <p className="ai-chat-role-muted">
              还没有角色。创建后可以在聊天输入框中切换。
            </p>
          )
        )}
      </div>
    </section>
  );
}
