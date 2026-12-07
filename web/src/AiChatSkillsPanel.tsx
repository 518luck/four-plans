import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useEffect, useId, useRef, useState } from "react";
import { Plus, Sparkles, Upload } from "lucide-react";
import {
  AI_CHAT_SKILL_FILE_MAX_BYTES,
  type AiChatSkillInput,
  type AiChatSkillSummary,
} from "../../shared/contracts";
import {
  ApiError,
  createAiChatSkill,
  importAiChatSkill,
  listAiChatSkills,
} from "./api";
import Modal from "./Modal";

export default function AiChatSkillsPanel({
  visible,
  onUnauthorized,
}: {
  visible: boolean;
  onUnauthorized: () => void;
}) {
  const headingId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [skills, setSkills] = useState<AiChatSkillSummary[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [draft, setDraft] = useState<AiChatSkillInput | null>(null);
  const [saving, setSaving] = useState<"创建" | "导入" | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!visible || skills !== null) return;
    const controller = new AbortController();
    setLoadError("");
    void listAiChatSkills(controller.signal).then(
      ({ skills }) => {
        if (!controller.signal.aborted) setSkills(skills);
      },
      (error: Error) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setLoadError(error.message);
      },
    );
    return () => controller.abort();
  }, [visible, skills, attempt, onUnauthorized]);

  async function saveSkill(
    action: "创建" | "导入",
    save: () => Promise<AiChatSkillSummary>,
  ) {
    setStatus("");
    setError("");
    setSaving(action);
    try {
      const saved = await save();
      setSkills((skills) =>
        [
          ...(skills ?? []).filter(({ name }) => name !== saved.name),
          saved,
        ].sort((left, right) => left.name.localeCompare(right.name)),
      );
      setDraft(null);
      setStatus(`已${action}「${saved.name}」`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else setError((error as Error).message);
    } finally {
      setSaving(null);
    }
  }

  function importFile(file: File) {
    if (file.size > AI_CHAT_SKILL_FILE_MAX_BYTES) {
      setStatus("");
      setError("SKILL.md 超过 64 KB");
      return;
    }
    void saveSkill("导入", async () => importAiChatSkill(await file.text()));
  }

  function closeEditor() {
    if (saving) return;
    setDraft(null);
    setError("");
  }

  return (
    <section aria-labelledby={headingId}>
      <header className="ai-chat-catalog-heading">
        <div>
          <h2 id={headingId}>技能</h2>
          <p>聊天时按需读取技能指令。再次导入同名技能会更新它。</p>
        </div>
        <Input
          ref={fileInput}
          type="file"
          accept=".md,text/markdown"
          hidden
          onChange={({ currentTarget }) => {
            const file = currentTarget.files?.[0];
            currentTarget.value = "";
            if (file && !saving) importFile(file);
          }}
        />
        <div className="ai-chat-catalog-actions">
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={Boolean(saving) || skills === null}
          >
            <Upload size={14} aria-hidden="true" />
            {saving === "导入" ? "正在导入…" : "导入 SKILL.md"}
          </Button>
          <Button
            size="sm"
            type="button"
            onClick={() => {
              setError("");
              setDraft({ name: "", description: "", instructions: "" });
            }}
            disabled={Boolean(saving) || skills === null}
          >
            <Plus size={14} aria-hidden="true" /> 创建技能
          </Button>
        </div>
      </header>
      {visible && draft && (
        <Modal title="创建技能" onClose={closeEditor} wide>
          <form
            className="editor-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!saving)
                void saveSkill("创建", () => createAiChatSkill(draft));
            }}
          >
            <Label>
              技能名称
              <Input
                data-autofocus
                required
                autoCapitalize="none"
                spellCheck={false}
                placeholder="例如 weekly-review"
                value={draft.name}
                onChange={({ target }) =>
                  setDraft({ ...draft, name: target.value })
                }
                disabled={Boolean(saving)}
              />
            </Label>
            <Label>
              技能描述
              <Textarea
                required
                rows={2}
                placeholder="写明技能做什么、什么时候适合使用。"
                value={draft.description}
                onChange={({ target }) =>
                  setDraft({ ...draft, description: target.value })
                }
                disabled={Boolean(saving)}
              />
            </Label>
            <Label>
              技能指令（Markdown）
              <Textarea
                required
                rows={7}
                placeholder="写下执行步骤、输出要求或示例。"
                value={draft.instructions}
                onChange={({ target }) =>
                  setDraft({ ...draft, instructions: target.value })
                }
                disabled={Boolean(saving)}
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
                disabled={Boolean(saving)}
              >
                取消
              </Button>
              <Button
                size="sm"
                type="submit"
                disabled={
                  Boolean(saving) ||
                  !draft.name.trim() ||
                  !draft.description.trim() ||
                  !draft.instructions.trim()
                }
              >
                {saving === "创建" ? "正在保存…" : "保存技能"}
              </Button>
            </footer>
          </form>
        </Modal>
      )}
      {status && (
        <p className="ai-chat-catalog-message" role="status">
          {status}
        </p>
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
            onClick={() => setAttempt((count) => count + 1)}
          >
            重试
          </Button>
        </p>
      ) : !skills ? (
        <p className="ai-chat-catalog-message" role="status">
          正在加载技能…
        </p>
      ) : skills.length ? (
        <ul className="ai-chat-catalog" aria-label="技能列表">
          {skills.map(({ name, description }) => (
            <li className="ai-chat-catalog-row" key={name}>
              <span className="ai-chat-catalog-icon">
                <Sparkles size={16} aria-hidden="true" />
              </span>
              <div>
                <h3 title={name}>{name}</h3>
                <p title={description}>{description}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="ai-chat-catalog-message">还没有技能。</p>
      )}
    </section>
  );
}
