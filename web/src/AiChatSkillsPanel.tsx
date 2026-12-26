import { errorFields, logger } from "../../shared/logger.ts";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useId, useRef, useState } from "react";
import {
  BookOpen,
  ChevronRight,
  Compass,
  File as FileIcon,
  FileText,
  Plus,
  Presentation,
  Sheet,
  Sparkles,
  Upload,
} from "lucide-react";
import { productSkillName, officeSkills } from "../../shared/systemSkills";
import {
  SKILL_PACKAGE_MAX_BYTES,
  SKILL_PACKAGE_MAX_FILES,
  SKILL_ARCHIVE_MAX_BYTES,
  AI_CHAT_SKILL_FILE_MAX_BYTES,
  type AiChatSkillSummary,
} from "../../shared/contracts";
import {
  ApiError,
  type SkillPreviewTarget,
  listAiChatSkills,
  setAiChatSkillEnabled,
} from "./api";
import { matchesCatalog } from "./chatCatalog";
import { skillLabel } from "./trajectory/stream";
import { ChatCatalogCard, ChatCatalogNoResults } from "./ChatCatalogCard";
import SkillEditor from "./SkillEditor";
import SkillDiscovery from "./SkillDiscovery";
import SkillPreview from "./SkillPreview";
import { useChatCatalog } from "./useChatCatalog";
import Modal from "./Modal";
import ProductManual from "./ProductManualReader";

type SkillAction = "创建" | "保存" | "导入" | "启用" | "停用";

const productTitle = "四格计划产品知识库";
const productDescription = "查看功能入口、操作步骤和使用条件。";
const officeIcons = new Map([
  ["office-docx", FileText],
  ["office-pptx", Presentation],
  ["office-xlsx", Sheet],
  ["office-pdf", FileIcon],
]);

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
  const [editor, setEditor] = useState<{ name: string | null } | null>(null);
  const [saving, setSaving] = useState<SkillAction | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  if (!visible) return null;

  function applySkill(
    action: SkillAction,
    saved: AiChatSkillSummary,
    originalName?: string | null,
  ) {
    setSkills((current) => {
      const skills =
        originalName && originalName !== saved.name
          ? current?.filter(({ name }) => name !== originalName)
          : current;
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
      } catch (error) {
        logger.warn({
          event: "skill.folder_import_failed",
          ...errorFields(
            error,
            files.flatMap((file) => [file.webkitRelativePath, file.name]),
          ),
        });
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

  if (marketOpen && skills)
    return (
      <SkillDiscovery
        skills={skills}
        onClose={() => setMarketOpen(false)}
        onUnauthorized={onUnauthorized}
        onImported={(saved) => applySkill("导入", saved)}
      />
    );

  const matches =
    skills?.filter(({ name, description }) =>
      matchesCatalog(search, "用户技能", "用户 Skills", name, description),
    ) ?? [];
  const showBuiltins = matchesCatalog(search, "内置技能", "内置 Skills");
  const showProduct =
    showBuiltins ||
    matchesCatalog(
      search,
      "产品文档",
      "产品手册",
      productTitle,
      productSkillName,
      productDescription,
    );
  const offices = officeSkills.filter(
    ({ name, description }) =>
      showBuiltins ||
      matchesCatalog(
        search,
        "内置办公技能",
        name,
        skillLabel(name),
        description,
      ),
  );
  const showEmpty =
    skills?.length === 0 && matchesCatalog(search, "用户技能", "用户 Skills");
  const actions = (
    <div className="ai-chat-catalog-actions skill-actions">
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={!skills || Boolean(saving)}
          render={<Button variant="outline" size="sm" type="button" />}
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
        size="sm"
        type="button"
        onClick={() => {
          setError("");
          setStatus("");
          setEditor({ name: null });
        }}
        disabled={!skills || Boolean(saving)}
      >
        <Plus data-icon="inline-start" aria-hidden="true" /> 创建技能
      </Button>
      <Button
        size="sm"
        type="button"
        onClick={() => {
          setError("");
          setStatus("");
          setMarketOpen(true);
        }}
        disabled={!skills || Boolean(saving)}
      >
        <Compass data-icon="inline-start" aria-hidden="true" /> 技能市场
      </Button>
    </div>
  );

  return (
    <section aria-labelledby={headingId}>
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
      <header className="ai-chat-catalog-heading">
        <h1 id={headingId}>技能</h1>
        <p>点用户技能编辑或下载，点产品知识库查阅手册。</p>
        {actions}
      </header>
      {manualOpen && (
        <Modal
          title={productTitle}
          onClose={() => setManualOpen(false)}
          size="lg"
          fixedHeight
        >
          <div className="flex min-h-0 flex-col p-4 sm:p-6">
            <p className="text-sm text-muted-foreground">
              内置技能 · {productSkillName} · 只读
            </p>
            <ProductManual />
          </div>
        </Modal>
      )}
      {target && skills && (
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
      {editor && (
        <SkillEditor
          name={editor.name}
          onClose={() => setEditor(null)}
          onUnauthorized={onUnauthorized}
          onSaved={(saved) => {
            applySkill(editor.name ? "保存" : "创建", saved, editor.name);
            setEditor(null);
          }}
        />
      )}
      {error && (
        <p className="ai-chat-catalog-error" role="alert">
          {error}
        </p>
      )}
      {(!skills || matches.length > 0 || showEmpty) && (
        <div className="ai-chat-catalog-group">
          <h2>用户技能</h2>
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
              正在加载用户技能…
            </p>
          ) : showEmpty ? (
            <p className="ai-chat-catalog-message">
              还没有用户技能。可以导入、创建或从技能市场添加。
            </p>
          ) : (
            <ul className="ai-chat-catalog is-grid" aria-label="用户技能">
              {matches.map(({ name, description, enabled }) => (
                <ChatCatalogCard
                  kind="Skill"
                  key={name}
                  icon={<Sparkles size={19} aria-hidden="true" />}
                  title={<h3>{name}</h3>}
                  trigger={
                    <Button
                      variant="link"
                      type="button"
                      className="absolute inset-0 size-full rounded-[inherit] focus-visible:ring-inset"
                      aria-label={`编辑技能 ${name}`}
                      aria-haspopup="dialog"
                      disabled={Boolean(saving)}
                      onClick={() => {
                        setError("");
                        setStatus("");
                        setEditor({ name });
                      }}
                    />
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
          )}
        </div>
      )}
      {(showProduct || offices.length > 0) && (
        <div className="ai-chat-catalog-group">
          <h2>内置技能</h2>
          <ul className="ai-chat-catalog is-grid" aria-label="内置技能">
            {showProduct && (
              <ChatCatalogCard
                kind={productSkillName}
                icon={<BookOpen size={19} aria-hidden="true" />}
                title={<h3>{productTitle}</h3>}
                trigger={
                  <Button
                    variant="link"
                    type="button"
                    className="absolute inset-0 size-full rounded-[inherit] focus-visible:ring-inset"
                    aria-label={`查看${productTitle}`}
                    aria-haspopup="dialog"
                    onClick={() => setManualOpen(true)}
                  />
                }
                toggle={
                  <ChevronRight
                    className="size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                }
              >
                <p>{productDescription}</p>
              </ChatCatalogCard>
            )}
            {offices.map(({ name, description }) => {
              const Icon = officeIcons.get(name) ?? FileText;
              return (
                <ChatCatalogCard
                  key={name}
                  kind={name}
                  icon={<Icon aria-hidden="true" size={19} />}
                  title={<h3>{skillLabel(name)}</h3>}
                >
                  <p>{description}</p>
                  {skills?.some(
                    (skill) => skill.enabled && skill.name === name,
                  ) && <p>当前优先使用同名用户技能。</p>}
                </ChatCatalogCard>
              );
            })}
          </ul>
          {offices.length > 0 && (
            <p className="ai-chat-catalog-message">
              配置执行沙盒后，可在支持工具调用的普通聊天中使用内置办公技能。
            </p>
          )}
        </div>
      )}
      {skills &&
        !matches.length &&
        !showEmpty &&
        !showProduct &&
        !offices.length && <ChatCatalogNoResults />}
      {status && (
        <p className="ai-chat-catalog-message" role="status">
          {status}
        </p>
      )}
    </section>
  );
}
