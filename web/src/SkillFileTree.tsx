import { useEffect, useId, useRef, useState } from "react";
import {
  File,
  FilePlus2,
  FileText,
  FolderOpen,
  FolderPlus,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import Modal from "./Modal";
import { MAIN, type SkillFiles } from "./skillFiles";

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
            {folder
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

export default function SkillFileTree({
  files,
  selected,
  onSelect,
  onNew,
  onUpload,
  busy,
}: {
  files: SkillFiles;
  selected: string;
  onSelect: (path: string) => void;
  onNew: (action: PathAction) => void;
  onUpload: () => void;
  busy: boolean;
}) {
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    current.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  // Sort folders with a trailing slash to keep their children adjacent.
  const paths = [...files]
    .map(([path, content]) => ({
      path,
      key: path === MAIN ? "" : path + (content === null ? "/" : ""),
      folder: content === null,
      binary: content instanceof Uint8Array,
    }))
    .sort((a, b) => (a.key < b.key ? -1 : 1));
  return (
    <nav
      aria-label="技能文件"
      className="flex max-h-[clamp(8rem,26dvh,11rem)] min-h-0 flex-col gap-2 border-b border-border bg-muted/30 p-3 sm:max-h-none sm:border-r sm:border-b-0 sm:p-4"
    >
      <div className="flex items-center gap-1">
        <span className="mr-auto pl-2 text-sm font-medium">文件</span>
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
      </div>
      <div className="flex min-h-0 flex-col gap-0.5 overflow-y-auto overscroll-contain">
        {paths.map(({ path, folder, binary }) => {
          const parts = path.split("/");
          const Icon = folder ? FolderOpen : binary ? File : FileText;
          return (
            <Button
              key={path}
              ref={selected === path ? current : undefined}
              variant="ghost"
              size="sm"
              aria-current={selected === path ? "true" : undefined}
              aria-label={path}
              title={path}
              className="w-full justify-start gap-2 font-normal text-muted-foreground aria-[current=true]:bg-primary/10 aria-[current=true]:font-medium aria-[current=true]:text-primary"
              style={{ paddingLeft: 8 + Math.min(parts.length - 1, 5) * 14 }}
              onClick={() => onSelect(path)}
            >
              <Icon data-icon="inline-start" />
              <span className="truncate">{parts.at(-1)}</span>
            </Button>
          );
        })}
      </div>
    </nav>
  );
}
