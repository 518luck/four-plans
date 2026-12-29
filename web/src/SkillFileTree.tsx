import { useEffect, useId, useState, type ReactNode } from "react";
import {
  BookOpen,
  ChevronRight,
  CodeXml,
  File,
  FileCode2,
  FilePlus2,
  FileSliders,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Image,
  Upload,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import Modal from "./Modal";
import { groupSkillFiles, isScript, MAIN, type SkillFiles } from "./skillFiles";

export type PathAction = "新建文件" | "新建文件夹" | "重命名";

export function SkillPathDialog({
  action,
  initialPath,
  onClose,
  onSubmit,
}: {
  action: PathAction;
  initialPath: string;
  onClose: () => void;
  onSubmit: (path: string) => void;
}) {
  const id = useId();
  const [value, setValue] = useState(initialPath);
  const [error, setError] = useState("");
  const folder = action === "新建文件夹";
  return (
    <Modal title={action} onClose={onClose}>
      <form
        className="editor-form"
        onSubmit={(event) => {
          event.preventDefault();
          try {
            onSubmit(value.trim());
          } catch (error) {
            setError((error as Error).message);
          }
        }}
      >
        <Field data-invalid={!!error}>
          <FieldLabel htmlFor={id}>相对路径</FieldLabel>
          <Input
            id={id}
            data-autofocus
            required
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={!!error}
            value={value}
            placeholder={folder ? "references" : "references/style.md"}
            onChange={(e) => {
              setValue(e.target.value);
              setError("");
            }}
          />
          <FieldDescription>
            {action === "重命名"
              ? "修改路径可移动文件或目录。移动或改名后，请同步更新 SKILL.md 中的引用。"
              : folder
                ? "可用 / 创建多级目录。保存时仅保留包含文件的目录。"
                : "用 / 分隔目录和文件名，例如 references/style.md。缺少的目录会自动创建。"}
          </FieldDescription>
          {error && <FieldError>{error}</FieldError>}
        </Field>
        <footer className="modal-footer">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            取消
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={!value.trim() || value.trim() === initialPath}
          >
            {action === "重命名" ? "确定" : "创建"}
          </Button>
        </footer>
      </form>
    </Modal>
  );
}

export function SkillFileIcon({
  path,
  binary,
}: {
  path: string;
  binary: boolean;
}) {
  if (path === MAIN) return <BookOpen className="text-primary" />;
  if (/\.(png|jpe?g|gif|webp|svg)$/i.test(path))
    return <Image className="text-violet-600 dark:text-violet-300" />;
  if (binary) return <File />;
  if (/\.(ya?ml|json|toml)$/i.test(path))
    return <FileSliders className="text-amber-700 dark:text-amber-300/85" />;
  if (/\.html?$/i.test(path))
    return <CodeXml className="text-orange-700 dark:text-orange-300" />;
  if (isScript(path))
    return <FileCode2 className="text-sky-700 dark:text-sky-300" />;
  return <FileText className="text-muted-foreground" />;
}

export default function SkillFileTree({
  files,
  count,
  selected,
  onSelect,
  onNew,
  onUpload,
  busy,
}: {
  files: SkillFiles;
  count: number;
  selected: string;
  onSelect: (path: string) => void;
  onNew?: (action: PathAction) => void;
  onUpload?: () => void;
  busy: boolean;
}) {
  const [collapsed, setCollapsed] = useState(new Set<string>());
  useEffect(() => {
    // New, moved or uploaded files may land inside a collapsed directory.
    setCollapsed((prev) => {
      const next = new Set(prev);
      for (const path of prev)
        if (selected.startsWith(path + "/")) next.delete(path);
      return next.size === prev.size ? prev : next;
    });
  }, [selected]);

  const groups = groupSkillFiles(files);
  function entries(directory: string, depth = 0): ReactNode {
    return groups.get(directory)?.map((path) => {
      const content = files.get(path);
      const folder = content === null;
      const children = groups.has(path + "/");
      const open = children && !collapsed.has(path);
      const active = selected === path;
      return (
        <li key={path}>
          <div
            data-active={active || undefined}
            className="flex items-center rounded-md text-secondary-foreground hover:bg-foreground/5 data-active:bg-primary/10 data-active:text-primary"
          >
            {children && (
              <Button
                variant="ghost"
                size="icon-xs"
                className="h-8 text-muted-foreground hover:bg-foreground/5 aria-expanded:bg-transparent"
                aria-label={(open ? "收起 " : "展开 ") + path}
                aria-expanded={open}
                onClick={() => {
                  const next = new Set(collapsed);
                  if (open) next.add(path);
                  else next.delete(path);
                  setCollapsed(next);
                }}
              >
                <ChevronRight
                  className={open ? "size-3.5 rotate-90" : "size-3.5"}
                />
              </Button>
            )}
            <Button
              ref={active ? scrollToFile : undefined}
              variant="ghost"
              size="sm"
              aria-current={active ? "true" : undefined}
              aria-label={path}
              title={path}
              className="min-w-0 flex-1 justify-start gap-2 pr-2 pl-6 text-[13px] font-normal hover:bg-transparent aria-[current=true]:font-medium not-first:pl-0 dark:hover:bg-transparent"
              onClick={() => onSelect(path)}
            >
              {folder ? (
                open ? (
                  <FolderOpen />
                ) : (
                  <Folder />
                )
              ) : (
                <SkillFileIcon
                  path={path}
                  binary={content instanceof Uint8Array}
                />
              )}
              <span className="truncate">{path.slice(directory.length)}</span>
            </Button>
          </div>
          {open && (
            <ul
              className={depth < 5 ? "ml-4 border-l border-border" : undefined}
            >
              {entries(path + "/", depth + 1)}
            </ul>
          )}
        </li>
      );
    });
  }

  return (
    <nav
      aria-label="技能文件"
      className="flex max-h-[clamp(8rem,26dvh,12rem)] min-h-0 flex-col border-b border-border bg-muted sm:max-h-none sm:border-r sm:border-b-0"
    >
      <div className="flex h-12 shrink-0 items-center border-b border-border pr-2 pl-4 text-muted-foreground">
        <span className="text-sm font-medium text-foreground">文件</span>
        <Badge
          variant="secondary"
          className="mr-auto ml-2 min-w-5 bg-foreground/5 px-1.5 text-muted-foreground tabular-nums"
          aria-label={count + " 个文件"}
        >
          {count}
        </Badge>
        {onNew && onUpload && (
          <>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="新建文件"
              title="新建文件"
              disabled={busy}
              onClick={() => onNew("新建文件")}
            >
              <FilePlus2 />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="新建文件夹"
              title="新建文件夹"
              disabled={busy}
              onClick={() => onNew("新建文件夹")}
            >
              <FolderPlus />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="上传文件"
              title="上传文件"
              disabled={busy}
              onClick={onUpload}
            >
              <Upload />
            </Button>
          </>
        )}
      </div>
      <ul className="min-h-0 overflow-y-auto overscroll-contain p-2">
        {entries("")}
      </ul>
    </nav>
  );
}

function scrollToFile(button: HTMLButtonElement | null) {
  button?.scrollIntoView({ block: "nearest" });
}
