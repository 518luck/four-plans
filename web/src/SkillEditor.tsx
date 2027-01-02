import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  ChevronRight,
  Download,
  Ellipsis,
  File,
  FolderOpen,
  Info,
  Package,
  Pencil,
  Trash2,
  Upload,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import type { AiChatSkillSummary } from "../../shared/contracts";
import { productSkillName } from "../../shared/systemSkills";
import {
  ApiError,
  importAiChatSkill,
  loadBuiltinSkillPackage,
  loadSkillPackage,
  skillPackageUrl,
} from "./api";
import ConfirmDialog from "./ConfirmDialog";
import Modal from "./Modal";
import ProductManual from "./ProductManualReader";
import SkillFileTree, {
  SkillFileIcon,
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

const SkillSourceEditor = lazy(() => import("./SkillSourceEditor"));

function fileHint(path: string, folder: boolean, name: string | null) {
  if (path === MAIN && !name)
    return "填写名称 name 和用途 description，在第二个 --- 下方写技能指令。";
  if (folder) return "空文件夹不会保存。选择 SKILL.md 可回到根目录。";
  if (isScript(path))
    return "启用沙盒后，助手可在普通聊天中离线运行 Python 和 Bash 脚本。请只启用可信技能。";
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

type SkillEditorProps = {
  onClose: () => void;
  onUnauthorized: () => void;
} & (
  | { name: string; builtinTitle: string; onSaved?: never }
  | {
      name: string | null;
      builtinTitle?: never;
      onSaved: (skill: AiChatSkillSummary) => void;
    }
);

export default function SkillEditor({
  name,
  builtinTitle,
  onClose,
  onSaved,
  onUnauthorized,
}: SkillEditorProps) {
  const readOnly = builtinTitle !== undefined;
  const [manual, setManual] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<SkillFiles | null>(() =>
    name ? null : new Map([[MAIN, TEMPLATE]]),
  );
  const [selected, setSelected] = useState(MAIN);
  const [replacement, setReplacement] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"读取" | "保存" | null>(null);
  const [error, setError] = useState("");
  const [action, setAction] = useState<PathAction | null>(null);
  const [confirm, setConfirm] = useState<"删除" | "放弃修改" | null>(null);

  useEffect(() => {
    if (!name || files) return;
    const controller = new AbortController();
    const { signal } = controller;
    const load = readOnly ? loadBuiltinSkillPackage : loadSkillPackage;
    void load(name, signal)
      .then((result) => {
        if (!signal.aborted) setFiles(openPackage(result));
      })
      .catch((error: Error) => {
        if (signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setError(error.message);
      });
    return () => controller.abort();
  }, [name, files, onUnauthorized, readOnly]);

  const content = files?.get(selected);
  const folder = content === null;
  const parent = parentFolder(selected);
  const directory = folder ? selected + "/" : parent;
  const hint = !readOnly && fileHint(selected, folder, name);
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
      // A new file at the same path needs its own line endings and undo history.
      if (replace) setReplacement((n) => n + 1);
      change(next, replace ? selected : directory + uploads[0].name);
    } catch (error) {
      toast.add({
        type: "error",
        title: (error as Error).message,
        timeout: 6500,
      });
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!onSaved || !files || !dirty || busy) return;
    setBusy("保存");
    setError("");
    try {
      onSaved(await importAiChatSkill(packFiles(files), name));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else
        toast.add({
          type: "error",
          title: (error as Error).message,
          timeout: 6500,
        });
      setBusy(null);
    }
  }

  return (
    <Modal
      title={builtinTitle ?? (name ? "编辑技能" : "创建技能")}
      size="lg"
      fixedHeight
      onClose={requestClose}
      headerAction={
        readOnly
          ? name === productSkillName &&
            files && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setManual(!manual)}
              >
                {manual ? "技能文件" : "使用手册"}
              </Button>
            )
          : name && (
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
      <div className="skill-editor flex min-h-0 min-w-0 flex-col">
        {files && manual ? (
          <ProductManual files={files} />
        ) : files ? (
          <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(15rem,1fr)] overflow-y-auto overscroll-contain sm:grid-cols-[minmax(12rem,27%)_minmax(0,1fr)] sm:grid-rows-[minmax(15rem,1fr)]">
            <SkillFileTree
              files={files}
              count={count}
              selected={selected}
              busy={!!busy}
              onSelect={setSelected}
              onNew={readOnly ? undefined : setAction}
              onUpload={readOnly ? undefined : () => pickFiles()}
            />
            {!readOnly && (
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
            )}
            <div className="flex min-h-0 min-w-0 flex-col">
              <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border pr-3 pl-4">
                <div
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] [&_svg]:size-4 [&_svg]:shrink-0"
                  title={selected}
                >
                  {parent && (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        title={parent}
                        aria-label={"打开上级目录 " + parent}
                        className="max-w-[40%] min-w-0 px-1 text-[13px] font-normal text-muted-foreground"
                        onClick={() => setSelected(parent.slice(0, -1))}
                      >
                        <span className="truncate">{parent.slice(0, -1)}</span>
                      </Button>
                      <ChevronRight className="text-muted-foreground" />
                    </>
                  )}
                  {folder ? (
                    <FolderOpen />
                  ) : (
                    <SkillFileIcon
                      path={selected}
                      binary={content instanceof Uint8Array}
                    />
                  )}
                  <span className="truncate font-medium">
                    {selected.slice(parent.length)}
                  </span>
                </div>
                {!readOnly && selected !== MAIN && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      aria-label={folder ? "文件夹操作" : "文件操作"}
                      title={folder ? "文件夹操作" : "文件操作"}
                      disabled={!!busy}
                      render={<Button variant="ghost" size="icon-sm" />}
                    >
                      <Ellipsis />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-auto">
                      <DropdownMenuGroup>
                        <DropdownMenuItem onClick={() => setAction("重命名")}>
                          <Pencil /> 重命名或移动
                        </DropdownMenuItem>
                        {typeof content === "string" && (
                          <DropdownMenuItem onClick={() => pickFiles(true)}>
                            <Upload /> 替换文件
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuGroup>
                      <DropdownMenuSeparator />
                      <DropdownMenuGroup>
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={() => setConfirm("删除")}
                        >
                          <Trash2 /> 删除
                        </DropdownMenuItem>
                      </DropdownMenuGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
              {typeof content === "string" ? (
                <div
                  className="flex min-h-0 flex-1 flex-col"
                  inert={!!busy}
                  onKeyDown={(event) => {
                    if ((event.metaKey || event.ctrlKey) && event.key === "s") {
                      event.preventDefault();
                      void save();
                    }
                  }}
                >
                  <Suspense fallback={<Spinner className="m-auto" />}>
                    <SkillSourceEditor
                      key={replacement + ":" + selected}
                      path={selected}
                      defaultValue={content}
                      onChange={
                        readOnly
                          ? undefined
                          : (text) =>
                              change(
                                new Map(files).set(selected, text),
                                selected,
                              )
                      }
                    />
                  </Suspense>
                </div>
              ) : (
                <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-auto p-4 text-sm text-muted-foreground">
                  {folder && readOnly ? (
                    <>
                      <FolderOpen aria-hidden="true" />
                      <p>从文件树中选择文件查看内容</p>
                    </>
                  ) : folder ? (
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
                      {!readOnly && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!!busy}
                          onClick={() => pickFiles(true)}
                        >
                          <Upload data-icon="inline-start" /> 替换文件
                        </Button>
                      )}
                    </>
                  )}
                </div>
              )}
              {hint && (
                <p className="flex items-start gap-2 border-t border-border px-4 py-2.5 text-xs leading-relaxed text-muted-foreground">
                  <Info
                    className="mt-0.5 size-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  {hint}
                </p>
              )}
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
            {readOnly ? (
              <span className="truncate">内置技能 · {name} · 只读</span>
            ) : (
              name && (
                <span className="hidden min-w-0 items-center gap-2 sm:flex">
                  <Package aria-hidden="true" className="size-4 shrink-0" />
                  <span className="truncate font-mono" title={name}>
                    {name}
                  </span>
                </span>
              )
            )}
            {dirty && (
              <span className="flex shrink-0 items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-primary" />
                未保存
              </span>
            )}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={!!busy}
            onClick={requestClose}
          >
            {readOnly ? "关闭" : "取消"}
          </Button>
          {!readOnly && (
            <Button
              size="sm"
              disabled={!!busy || !dirty}
              onClick={() => void save()}
            >
              {busy && <Spinner data-icon="inline-start" />}
              {busy ? "正在" + busy + "…" : "保存技能"}
            </Button>
          )}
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
