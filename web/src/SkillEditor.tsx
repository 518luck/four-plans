import { useEffect, useRef, useState } from "react";
import {
  Download,
  File,
  FolderOpen,
  Pencil,
  Trash2,
  Upload,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import type { AiChatSkillSummary } from "../../shared/contracts";
import {
  ApiError,
  importAiChatSkill,
  loadSkillPackage,
  skillPackageUrl,
} from "./api";
import ConfirmDialog from "./ConfirmDialog";
import Modal from "./Modal";
import SkillFileTree, {
  SkillPathDialog,
  type PathAction,
} from "./SkillFileTree";
import {
  MAIN,
  TEMPLATE,
  addEntry,
  checkPackageSize,
  moveEntry,
  openPackage,
  packFiles,
  parentFolder,
  imageSource,
  isScript,
  uploadEntries,
  removeEntry,
  type SkillFiles,
} from "./skillFiles";

function fileHint(path: string, folder: boolean, name: string | null) {
  if (path === MAIN)
    return name
      ? "保留原有 name。可修改描述、指令和其他字段，用相对路径引用文件。"
      : "在 name 里填名称（如 weekly-review），在 description 里写用途。第二个 --- 下方填写技能指令。";
  if (folder) return "空文件夹不会保存。选择 SKILL.md 可回到根目录。";
  if (isScript(path)) return "脚本可编辑和下载，助手不会执行脚本。";
  return "在 SKILL.md 中用相对路径引用文件。移动或重命名后，请同步修改引用。";
}

function AttachmentPreview({
  path,
  bytes,
}: {
  path: string;
  bytes: Uint8Array;
}) {
  const src = imageSource(path, bytes);
  return (
    <>
      {src ? (
        <img
          className="min-h-0 max-w-full object-contain"
          src={src}
          alt={path}
        />
      ) : (
        <File aria-hidden="true" />
      )}
      <p>二进制文件 · {bytes.length.toLocaleString("zh-CN")} 字节</p>
    </>
  );
}

export default function SkillEditor({
  name,
  onClose,
  onSaved,
  onUnauthorized,
}: {
  name: string | null;
  onClose: () => void;
  onSaved: (skill: AiChatSkillSummary) => void;
  onUnauthorized: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<SkillFiles | null>(() =>
    name ? null : new Map([[MAIN, TEMPLATE]]),
  );
  const [selected, setSelected] = useState(MAIN);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"读取" | "保存" | null>(null);
  const [error, setError] = useState("");
  const [action, setAction] = useState<PathAction | null>(null);
  const [confirm, setConfirm] = useState<"删除" | "放弃修改" | null>(null);

  useEffect(() => {
    if (!name || files) return;
    const controller = new AbortController();
    const { signal } = controller;
    void loadSkillPackage(name, signal)
      .then((result) => {
        if (!signal.aborted) setFiles(openPackage(result));
      })
      .catch((error: Error) => {
        if (signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setError(error.message);
      });
    return () => controller.abort();
  }, [name, files, onUnauthorized]);

  const content = files?.get(selected);
  const folder = content === null;
  const directory = folder ? selected + "/" : parentFolder(selected);
  const count = files
    ? [...files.values()].filter((v) => v !== null).length
    : 0;

  function change(next: SkillFiles, path: string) {
    setFiles(next);
    setSelected(path);
    setDirty(true);
    setError("");
  }

  function requestClose() {
    if (busy) return;
    if (dirty) setConfirm("放弃修改");
    else onClose();
  }

  function submitPath(path: string) {
    if (!files) return;
    if (action === "重命名") {
      change(moveEntry(files, selected, path), path);
    } else {
      const next = new Map(files);
      if (action === "新建文件") checkPackageSize(count + 1, 0);
      addEntry(next, path, action === "新建文件夹" ? null : "");
      change(next, path);
    }
    setAction(null);
  }

  function pickFiles(replace = false) {
    if (!input.current) return;
    input.current.multiple = !replace;
    input.current.click();
  }

  async function upload(uploads: File[], replace: boolean) {
    if (!files || !uploads.length || busy) return;
    setBusy("读取");
    try {
      const next = await uploadEntries(
        files,
        uploads,
        directory,
        replace ? selected : undefined,
      );
      change(next, replace ? selected : directory + uploads[0].name);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!files || !dirty || busy) return;
    setBusy("保存");
    setError("");
    try {
      onSaved(await importAiChatSkill(packFiles(files), name));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else setError((error as Error).message);
      setBusy(null);
    }
  }

  return (
    <Modal
      title={name ? "编辑技能" : "创建技能"}
      size="lg"
      fixedHeight
      onClose={requestClose}
      headerAction={
        name && (
          <a
            className={buttonVariants({ variant: "outline", size: "sm" })}
            href={skillPackageUrl(name) + "&download=1"}
            download
            title="下载已保存的技能包"
          >
            <Download data-icon="inline-start" />
            {dirty ? "下载已保存版本" : "下载 ZIP"}
          </a>
        )
      }
    >
      <div className="flex min-h-0 min-w-0 flex-col">
        {files ? (
          <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(15rem,1fr)] overflow-y-auto overscroll-contain sm:grid-cols-[minmax(12rem,27%)_minmax(0,1fr)] sm:grid-rows-[minmax(15rem,1fr)]">
            <SkillFileTree
              files={files}
              selected={selected}
              busy={!!busy}
              onSelect={setSelected}
              onNew={setAction}
              onUpload={() => pickFiles()}
            />
            <Input
              ref={input}
              type="file"
              hidden
              onChange={({ currentTarget }) => {
                const uploads = Array.from(currentTarget.files ?? []);
                currentTarget.value = "";
                void upload(uploads, !currentTarget.multiple);
              }}
            />
            <div className="flex min-h-0 min-w-0 flex-col gap-3 p-3 sm:p-5 sm:pt-4">
              <div className="flex min-h-8 items-center gap-1">
                <span
                  className="mr-auto truncate font-mono text-sm font-medium"
                  title={selected}
                >
                  {selected}
                </span>
                {selected !== MAIN && (
                  <>
                    {typeof content === "string" && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="替换文件"
                        title="替换文件并保留路径"
                        disabled={!!busy}
                        onClick={() => pickFiles(true)}
                      >
                        <Upload />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="重命名"
                      title="重命名或移动"
                      disabled={!!busy}
                      onClick={() => setAction("重命名")}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="删除"
                      title="删除"
                      disabled={!!busy}
                      onClick={() => setConfirm("删除")}
                    >
                      <Trash2 />
                    </Button>
                  </>
                )}
              </div>
              {typeof content === "string" ? (
                <Textarea
                  key={selected}
                  aria-label={selected + " 内容"}
                  autoCapitalize="none"
                  spellCheck={false}
                  className="min-h-0 flex-1 field-sizing-fixed resize-none overscroll-contain font-mono text-sm leading-relaxed"
                  placeholder={
                    selected === MAIN ? "填写技能说明和指令" : "输入文件内容…"
                  }
                  value={content}
                  readOnly={!!busy}
                  onChange={({ target }) =>
                    change(new Map(files).set(selected, target.value), selected)
                  }
                  onKeyDown={(event) => {
                    if ((event.metaKey || event.ctrlKey) && event.key === "s") {
                      event.preventDefault();
                      void save();
                    }
                  }}
                />
              ) : (
                <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-auto rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground">
                  {folder ? (
                    <>
                      <FolderOpen aria-hidden="true" />
                      <p>在此文件夹中添加文件</p>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!!busy}
                          onClick={() => setAction("新建文件")}
                        >
                          新建文件
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!!busy}
                          onClick={() => pickFiles()}
                        >
                          上传文件
                        </Button>
                      </div>
                    </>
                  ) : (
                    <>
                      {content && (
                        <AttachmentPreview path={selected} bytes={content} />
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!!busy}
                        onClick={() => pickFiles(true)}
                      >
                        <Upload data-icon="inline-start" /> 替换文件
                      </Button>
                    </>
                  )}
                </div>
              )}
              <p className="text-xs leading-relaxed text-muted-foreground">
                {fileHint(selected, folder, name)}
              </p>
            </div>
          </div>
        ) : (
          <div className="skill-loading flex-1">
            {!error && (
              <>
                <Spinner /> 正在读取技能包…
              </>
            )}
          </div>
        )}
        {error && (
          <p
            className="ai-chat-catalog-error px-5 pb-3 wrap-anywhere"
            role="alert"
          >
            {error}
          </p>
        )}
        <footer className="modal-footer items-center">
          <span
            className="mr-auto flex min-w-0 flex-1 items-center gap-2 text-xs text-muted-foreground"
            role="status"
          >
            {name && (
              <span className="hidden truncate font-mono sm:block" title={name}>
                {name}
              </span>
            )}
            <span className="shrink-0">
              {files && count + " 个文件" + (dirty ? " · 未保存" : "")}
            </span>
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={!!busy}
            onClick={requestClose}
          >
            取消
          </Button>
          <Button
            size="sm"
            disabled={!!busy || !dirty}
            onClick={() => void save()}
          >
            {busy && <Spinner data-icon="inline-start" />}
            {busy ? "正在" + busy + "…" : "保存技能"}
          </Button>
        </footer>
      </div>
      {action && (
        <SkillPathDialog
          action={action}
          initialPath={action === "重命名" ? selected : directory}
          onClose={() => setAction(null)}
          onSubmit={submitPath}
        />
      )}
      {confirm && files && (
        <ConfirmDialog
          action={confirm}
          busy={false}
          title={
            confirm === "删除"
              ? "删除「" + selected + "」？"
              : "放弃未保存的修改？"
          }
          description={
            confirm === "删除"
              ? folder
                ? "将一并移除该目录下的所有文件，保存技能后生效。"
                : "保存技能后，此文件将从技能包中移除。"
              : "所有文件中尚未保存的修改都会丢失。"
          }
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            if (confirm === "放弃修改") onClose();
            else {
              change(removeEntry(files, selected), MAIN);
              setConfirm(null);
            }
          }}
        />
      )}
    </Modal>
  );
}
