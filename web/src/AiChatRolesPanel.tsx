import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useId, useState, type FormEvent } from "react";
import { Plus, UserRound } from "lucide-react";
import {
  AI_CHAT_ROLE_LIMITS,
  type AiChatRole,
  type AiChatRoleInput,
} from "../../shared/contracts";
import { ApiError } from "./api";
import Modal from "./Modal";

export default function AiChatRolesPanel({
  visible,
  roles,
  loadError,
  onRetry,
  onSave,
  onToggle,
  onUse,
  canStartChat,
  onUnauthorized,
}: {
  visible: boolean;
  roles: AiChatRole[] | null;
  loadError: string;
  onRetry: () => void;
  onSave: (input: AiChatRoleInput, id?: string) => Promise<AiChatRole>;
  onToggle: (id: string, enabled: boolean) => Promise<AiChatRole>;
  onUse: (id: string) => void;
  canStartChat: boolean;
  onUnauthorized: () => void;
}) {
  const headingId = useId();
  const [draft, setDraft] = useState<
    | (Pick<AiChatRole, "name" | "description" | "instructions"> & {
        id?: string;
      })
    | null
  >(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const groups = [
    {
      name: "我的角色",
      items: roles?.filter(({ id }) => id.startsWith("custom_")),
    },
    {
      name: "系统角色",
      items: roles?.filter(({ id }) => !id.startsWith("custom_")),
    },
  ];

  function edit(role?: AiChatRole) {
    setError("");
    setStatus("");
    setDraft(role ?? { name: "", description: "", instructions: "" });
  }

  function closeEditor() {
    setDraft(null);
    setError("");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || saving) return;
    const { id, name, description, instructions } = draft;
    void save("保存", onSave({ name, description, instructions }, id));
  }

  async function save(
    action: "保存" | "启用" | "停用",
    request: Promise<AiChatRole>,
  ) {
    setSaving(true);
    setError("");
    setStatus("");
    try {
      const role = await request;
      closeEditor();
      setStatus(`已${action}「${role.name}」`);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby={headingId}>
      <header className="ai-chat-catalog-heading">
        <div>
          <h2 id={headingId}>角色</h2>
          <p>
            停用后，助手不再使用该角色的指令。聊天记录和工具、MCP、技能配置都会保留。
          </p>
        </div>
        <Button
          size="sm"
          type="button"
          onClick={() => edit()}
          disabled={!roles || saving}
        >
          <Plus data-icon="inline-start" aria-hidden="true" /> 创建角色
        </Button>
      </header>
      {visible && draft && (
        <Modal
          title={draft.id ? "编辑角色" : "创建角色"}
          onClose={() => {
            if (!saving) closeEditor();
          }}
          wide
        >
          <form className="editor-form" onSubmit={submit}>
            <Label>
              角色名称
              <Input
                data-autofocus
                required
                maxLength={AI_CHAT_ROLE_LIMITS.name}
                placeholder="例如「写作教练」"
                value={draft.name}
                disabled={saving}
                onChange={({ target }) =>
                  setDraft({ ...draft, name: target.value })
                }
              />
            </Label>
            <Label>
              角色说明（可选）
              <Textarea
                rows={2}
                maxLength={AI_CHAT_ROLE_LIMITS.description}
                placeholder="写一句简介，用于列表和角色提示词。"
                value={draft.description}
                disabled={saving}
                onChange={({ target }) =>
                  setDraft({ ...draft, description: target.value })
                }
              />
            </Label>
            <Label>
              角色指令
              <Textarea
                required
                rows={7}
                maxLength={AI_CHAT_ROLE_LIMITS.instructions}
                placeholder="写下角色要做什么，以及你希望它怎么回答。"
                value={draft.instructions}
                disabled={saving}
                onChange={({ target }) =>
                  setDraft({ ...draft, instructions: target.value })
                }
              />
            </Label>
            {error && (
              <p className="ai-chat-role-error" role="alert">
                {error}
              </p>
            )}
            <footer className="ai-chat-role-actions">
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={closeEditor}
                disabled={saving}
              >
                取消
              </Button>
              <Button
                size="sm"
                type="submit"
                disabled={
                  saving || !draft.name.trim() || !draft.instructions.trim()
                }
              >
                {saving ? "正在保存…" : "保存角色"}
              </Button>
            </footer>
          </form>
        </Modal>
      )}
      {!draft && error && (
        <p className="ai-chat-role-error" role="alert">
          {error}
        </p>
      )}
      {loadError ? (
        <p className="ai-chat-role-error" role="alert">
          {loadError}{" "}
          <Button
            variant="ghost"
            type="button"
            className="ai-chat-link"
            onClick={onRetry}
          >
            重试
          </Button>
        </p>
      ) : !roles ? (
        <p className="ai-chat-catalog-message" role="status">
          正在加载角色…
        </p>
      ) : roles.length ? (
        groups.map(({ name, items }) => {
          if (!items?.length) return null;
          return (
            <div key={name} className="ai-chat-role-group">
              <h3>{name}</h3>
              <ul className="ai-chat-catalog" aria-label={name}>
                {items.map((role) => (
                  <li key={role.id} className="ai-chat-catalog-row">
                    <span className="ai-chat-catalog-icon">
                      <UserRound size={16} aria-hidden="true" />
                    </span>
                    <div>
                      <h4>{role.name}</h4>
                      <p>{role.description || role.instructions}</p>
                    </div>
                    <div className="ai-chat-catalog-actions justify-self-start">
                      <Button
                        variant="outline"
                        size="sm"
                        type="button"
                        onClick={() => edit(role)}
                        disabled={saving}
                        aria-label={`编辑角色：${role.name}`}
                      >
                        编辑
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        type="button"
                        onClick={() => onUse(role.id)}
                        disabled={!role.enabled || !canStartChat || saving}
                        aria-label={`使用${role.name}开始聊天`}
                      >
                        开始聊天
                      </Button>
                      <Switch
                        className="ml-2"
                        checked={role.enabled}
                        disabled={saving}
                        aria-label={`启用角色：${role.name}`}
                        onCheckedChange={(enabled) =>
                          void save(
                            enabled ? "启用" : "停用",
                            onToggle(role.id, enabled),
                          )
                        }
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          );
        })
      ) : (
        <p className="ai-chat-catalog-message">还没有角色。</p>
      )}
      {status && (
        <p className="ai-chat-catalog-message" role="status">
          {status}
        </p>
      )}
    </section>
  );
}
