import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { useId, useRef, useState } from "react";
import { Compass, Plus, Sparkles, Upload } from "lucide-react";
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
  setAiChatSkillEnabled,
} from "./api";
import { matchesCatalog } from "./chatCatalog";
import { ChatCatalogCard, ChatCatalogNoResults } from "./ChatCatalogCard";
import Modal from "./Modal";
import SkillDiscovery from "./SkillDiscovery";
import { useChatCatalog } from "./useChatCatalog";

type SkillAction = "创建" | "导入" | "启用" | "停用";

export default function AiChatSkillsPanel({
  visible,
  search,
  onUnauthorized,
}: {
  visible: boolean;
  search: string;
  onUnauthorized: () => void;
}) {
  const headingId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const {
    items: skills,
    setItems: setSkills,
    loadError,
    retry,
  } = useChatCatalog(visible, listAiChatSkills, onUnauthorized);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [draft, setDraft] = useState<AiChatSkillInput | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [saving, setSaving] = useState<SkillAction | null>(null);
  const matches = skills?.filter(({ name, description }) =>
    matchesCatalog(search, name, description),
  );

  function applySkill(action: SkillAction, saved: AiChatSkillSummary) {
    setSkills((skills) => {
      if (skills?.some(({ name }) => name === saved.name))
        return skills.map((skill) =>
          skill.name === saved.name ? saved : skill,
        );
      return [...(skills ?? []), saved].sort((left, right) =>
        left.name.localeCompare(right.name),
      );
    });
    setStatus(`已${action}「${saved.name}」`);
  }

  async function saveSkill(
    action: SkillAction,
    save: () => Promise<AiChatSkillSummary>,
  ) {
    setStatus("");
    setError("");
    setSaving(action);
    try {
      applySkill(action, await save());
      setDraft(null);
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
        <h1 id={headingId}>技能</h1>
        <p>
          助手按需读取已启用的技能。导入同名技能会更新内容，保留原有开关状态。
        </p>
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
        <div className="ai-chat-catalog-actions skill-actions">
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={Boolean(saving) || skills === null}
          >
            <Upload data-icon="inline-start" aria-hidden="true" />
            {saving === "导入" ? "正在导入…" : "导入 SKILL.md"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={() => {
              setError("");
              setDraft({ name: "", description: "", instructions: "" });
            }}
            disabled={Boolean(saving) || skills === null}
          >
            <Plus data-icon="inline-start" aria-hidden="true" /> 创建技能
          </Button>
          <Button
            size="sm"
            type="button"
            onClick={() => {
              setError("");
              setStatus("");
              setDiscovering(true);
            }}
            disabled={Boolean(saving) || skills === null}
          >
            <Compass data-icon="inline-start" aria-hidden="true" /> 发现技能
          </Button>
        </div>
      </header>
      {visible && discovering && skills && (
        <SkillDiscovery
          skills={skills}
          onClose={() => setDiscovering(false)}
          onUnauthorized={onUnauthorized}
          onImported={(saved) => {
            applySkill("导入", saved);
            setDiscovering(false);
          }}
        />
      )}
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
                className="min-h-32"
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
              <p className="ai-chat-catalog-error" role="alert">
                {error}
              </p>
            )}
            <footer className="modal-footer">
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
      {!draft && error && (
        <p className="ai-chat-catalog-error" role="alert">
          {error}
        </p>
      )}
      {loadError ? (
        <p className="ai-chat-catalog-error" role="alert">
          {loadError}{" "}
          <Button
            variant="ghost"
            type="button"
            className="ai-chat-link"
            onClick={retry}
          >
            重试
          </Button>
        </p>
      ) : !skills ? (
        <p className="ai-chat-catalog-message" role="status">
          正在加载技能…
        </p>
      ) : matches?.length ? (
        <ul className="ai-chat-catalog" aria-label="技能列表">
          {matches.map(({ name, description, enabled }) => (
            <ChatCatalogCard
              key={name}
              icon={<Sparkles size={19} aria-hidden="true" />}
              title={<h2>{name}</h2>}
              toggle={
                <Switch
                  checked={enabled}
                  disabled={Boolean(saving)}
                  aria-label={`启用技能：${name}`}
                  onCheckedChange={(value) =>
                    void saveSkill(value ? "启用" : "停用", () =>
                      setAiChatSkillEnabled(name, value),
                    )
                  }
                />
              }
            >
              <p title={description}>{description}</p>
            </ChatCatalogCard>
          ))}
        </ul>
      ) : skills.length ? (
        <ChatCatalogNoResults />
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Sparkles />
            </EmptyMedia>
            <EmptyTitle>还没有技能</EmptyTitle>
            <EmptyDescription>
              点「发现技能」在线查找并导入，也可以上传 SKILL.md 或自己创建。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {status && (
        <p className="ai-chat-catalog-message" role="status">
          {status}
        </p>
      )}
    </section>
  );
}
