import PageLoading from "./PageLoading";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { useId, useRef, useState } from "react";
import {
  Compass,
  ListChecks,
  PenLine,
  Plus,
  Sparkles,
  Upload,
} from "lucide-react";
import {
  SKILL_PACKAGE_MAX_BYTES,
  SKILL_PACKAGE_MAX_FILES,
  SKILL_ARCHIVE_MAX_BYTES,
  AI_CHAT_SKILL_FILE_MAX_BYTES,
  type AiChatSkillInput,
  type AiChatSkillSummary,
} from "../../shared/contracts";
import {
  ApiError,
  createAiChatSkill,
  type SkillPreviewTarget,
  listAiChatSkills,
  setAiChatSkillEnabled,
} from "./api";
import { matchesCatalog } from "./chatCatalog";
import { ChatCatalogCard, ChatCatalogNoResults } from "./ChatCatalogCard";
import Modal from "./Modal";
import SkillDiscovery from "./SkillDiscovery";
import SkillPreview from "./SkillPreview";
import { useChatCatalog } from "./useChatCatalog";

type SkillAction = "创建" | "导入" | "启用" | "停用";

export default function AiChatSkillsPanel({
  visible,
  search,
  marketOpen,
  setMarketOpen,
  onUnauthorized,
}: {
  visible: boolean;
  search: string;
  marketOpen: boolean;
  setMarketOpen: (open: boolean) => void;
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
  const [target, setTarget] = useState<SkillPreviewTarget | null>(null);
  const [draft, setDraft] = useState<AiChatSkillInput | null>(null);
  const [saving, setSaving] = useState<SkillAction | null>(null);
  if (!visible) return null;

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

  function chooseFiles(folder: boolean) {
    const input = fileInput.current;
    if (!input) return;
    input.webkitdirectory = folder;
    input.accept = folder ? "" : ".md,.zip,text/markdown,application/zip";
    input.click();
  }

  async function importFiles(files: File[], folder: boolean) {
    setStatus("");
    setError("");
    if (folder) {
      if (
        !files.some((file) =>
          /^[^/]+\/SKILL\.md$/.test(file.webkitRelativePath),
        )
      ) {
        setError("请选择直接包含 SKILL.md 的技能文件夹");
        return;
      }
      if (
        files.length > SKILL_PACKAGE_MAX_FILES ||
        files.reduce((size, file) => size + file.size, 0) >
          SKILL_PACKAGE_MAX_BYTES
      ) {
        setError("每个技能最多 256 个文件，合计不超过 6 MB");
        return;
      }
      setSaving("导入");
      try {
        const { zipSync } = await import("fflate");
        const entries: Record<string, Uint8Array> = {};
        for (const file of files)
          entries[file.webkitRelativePath] = new Uint8Array(
            await file.arrayBuffer(),
          );
        const zip = new File(
          [zipSync(entries, { level: 0 })],
          files[0].webkitRelativePath.split("/")[0] + ".zip",
        );
        setTarget({ source: "local", file: zip });
      } catch {
        setError("无法读取技能文件夹，请检查文件或选择 ZIP 包");
      } finally {
        setSaving(null);
      }
      return;
    }
    const file = files[0];
    const zip = /\.zip$/i.test(file.name);
    if (
      file.size > (zip ? SKILL_ARCHIVE_MAX_BYTES : AI_CHAT_SKILL_FILE_MAX_BYTES)
    ) {
      setError(zip ? "ZIP 文件不能超过 6.5 MB" : "SKILL.md 不能超过 1 MB");
      return;
    }
    setTarget({ source: "local", file });
  }

  function closeEditor() {
    if (saving) return;
    setDraft(null);
    setError("");
  }

  if (!skills)
    return loadError ? (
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
    ) : (
      <PageLoading>正在加载技能…</PageLoading>
    );

  if (marketOpen)
    return (
      <SkillDiscovery
        skills={skills}
        onClose={() => setMarketOpen(false)}
        onUnauthorized={onUnauthorized}
        onImported={(saved) => applySkill("导入", saved)}
      />
    );

  const empty = skills.length === 0;
  const matches = skills.filter(({ name, description }) =>
    matchesCatalog(search, name, description),
  );
  const actionSize = empty ? "default" : "sm";
  const actions = (
    <div className="ai-chat-catalog-actions skill-actions">
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={Boolean(saving)}
          render={<Button variant="outline" size={actionSize} type="button" />}
        >
          <Upload data-icon="inline-start" aria-hidden="true" />{" "}
          {saving === "导入" ? "正在读取…" : "导入技能"}
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-auto">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => chooseFiles(false)}>
              ZIP 或 SKILL.md
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => chooseFiles(true)}>
              技能文件夹
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant="outline"
        size={actionSize}
        type="button"
        onClick={() => {
          setError("");
          setDraft({ name: "", description: "", instructions: "" });
        }}
        disabled={Boolean(saving)}
      >
        <Plus data-icon="inline-start" aria-hidden="true" /> 创建技能
      </Button>
      <Button
        size={actionSize}
        type="button"
        onClick={() => {
          setError("");
          setStatus("");
          setMarketOpen(true);
        }}
        disabled={Boolean(saving)}
      >
        <Compass data-icon="inline-start" aria-hidden="true" /> 技能市场
      </Button>
    </div>
  );

  return (
    <section
      aria-labelledby={headingId}
      className={
        empty ? "flex min-h-5/6 flex-col justify-center text-center" : undefined
      }
    >
      <Input
        ref={fileInput}
        type="file"
        hidden
        onChange={({ currentTarget }) => {
          const files = Array.from(currentTarget.files ?? []);
          currentTarget.value = "";
          if (files.length && !saving)
            void importFiles(files, currentTarget.webkitdirectory);
        }}
      />
      {empty ? (
        <Empty className="skill-empty flex-none gap-6">
          <EmptyHeader>
            <EmptyMedia className="skill-empty-art" aria-hidden="true">
              <span>
                <PenLine />
              </span>
              <span>
                <ListChecks />
              </span>
              <span>
                <Sparkles className="size-7" />
              </span>
            </EmptyMedia>
            <EmptyTitle>
              <h1 id={headingId} className="text-xl font-semibold">
                添加你的第一个技能
              </h1>
            </EmptyTitle>
            <EmptyDescription>
              让助手按你的习惯写周报、整理会议纪要。
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{actions}</EmptyContent>
        </Empty>
      ) : (
        <header className="ai-chat-catalog-heading">
          <h1 id={headingId}>技能</h1>
          <p>
            导入技能文件夹、ZIP 或 SKILL.md。点击名称可查看文件并下载技能包。
          </p>
          {actions}
        </header>
      )}
      {target && (
        <SkillPreview
          target={target}
          skills={skills}
          sourceLabel={
            target.source === "local" ? (
              <p className="ai-chat-catalog-message">{target.file.name}</p>
            ) : undefined
          }
          onClose={() => setTarget(null)}
          onUnauthorized={onUnauthorized}
          onImported={(saved) => {
            applySkill("导入", saved);
            setTarget(null);
          }}
        />
      )}
      {draft && (
        <Modal title="创建技能" onClose={closeEditor}>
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
      {matches.length ? (
        <ul className="ai-chat-catalog is-grid" aria-label="技能列表">
          {matches.map(({ name, description, enabled }) => (
            <ChatCatalogCard
              kind="Skill"
              key={name}
              icon={<Sparkles size={19} aria-hidden="true" />}
              title={
                <Button
                  variant="link"
                  className="h-auto max-w-full p-0"
                  aria-label={`查看技能 ${name}`}
                  onClick={() => setTarget({ source: "installed", name })}
                >
                  <span className="whitespace-normal text-left wrap-anywhere">
                    {name}
                  </span>
                </Button>
              }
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
      ) : (
        !empty && <ChatCatalogNoResults />
      )}
      {status && (
        <p className="ai-chat-catalog-message" role="status">
          {status}
        </p>
      )}
    </section>
  );
}
