import { Fragment, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import {
  ChevronRight,
  EllipsisVertical,
  Plus,
  FilePlus,
  FolderOutput,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderInput,
  Library,
  Pencil,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { BlogFolder, BlogSummary } from "../../shared/contracts";
import { ApiError, jsonBody, request } from "./api";
import ConfirmDialog from "./ConfirmDialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { taskMarkdownText } from "./taskMarkdown";

type Target = { kind: "post" | "folder"; id: number };
type Panel = "create" | "rename" | "delete" | "browse" | Target;
const path = "/api/blog/folders";

export default function BlogLibrary({
  folders,
  posts,
  selected,
  current,
  creating,
  navigation,
  busy,
  searching,
  showList,
  onOpen,
  onSelect,
  onRefresh,
  onUnauthorized,
  outline,
}: {
  folders: BlogFolder[];
  posts: BlogSummary[];
  selected: number | null;
  current?: number;
  creating: boolean;
  navigation: HTMLElement | null;
  busy: boolean;
  searching: boolean;
  showList: boolean;
  onOpen: (id: number) => void;
  onSelect: (id: number | null, write?: boolean) => void;
  onRefresh: () => void;
  onUnauthorized: () => void;
  outline: (node: HTMLDivElement | null) => void;
}) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [context, setContext] = useState<BlogFolder>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [collapsed, setCollapsed] = useState<number[]>([]);
  const [drag, setDrag] = useState<Target | null>(null);
  const [over, setOver] = useState<number | null | undefined>();
  const byId = new Map(folders.map((f) => [f.id, f]));
  const active = selected ? byId.get(selected) : undefined;
  function ancestors(id: number | null) {
    const chain: BlogFolder[] = [];
    let f = id ? byId.get(id) : undefined;
    while (f) {
      chain.unshift(f);
      f = f.parentId ? byId.get(f.parentId) : undefined;
    }
    return chain;
  }
  const items = active
    ? posts.filter(
        (p) =>
          p.id === current ||
          ancestors(p.folderId).some((f) => f.id === active.id),
      )
    : posts;
  function expand(id: number | null) {
    const open = ancestors(id).map((f) => f.id);
    setCollapsed((ids) => ids.filter((x) => !open.includes(x)));
  }
  function select(id: number | null, write = false) {
    setError("");
    setPanel(null);
    expand(id);
    onSelect(id, write);
  }
  function editFolder(
    action: "create" | "rename" | "delete",
    folder?: BlogFolder,
  ) {
    setContext(folder);
    setError("");
    setPanel(action);
  }
  async function change(url: string, method: string, data?: object) {
    setSaving(true);
    setError("");
    try {
      const result = await request<BlogFolder | undefined>(url, {
        method,
        body: jsonBody(data),
      });
      setPanel(null);
      if (method === "POST" && result) {
        expand(result.parentId);
        if (showList) onSelect(result.id);
      }
      if (method === "DELETE" && context?.id === selected && showList)
        select(null);
      onRefresh();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onUnauthorized();
      else {
        if (panel === "delete") setPanel(null);
        setError((e as Error).message);
      }
    } finally {
      setSaving(false);
    }
  }
  function allowed(target: Target, id: number | null) {
    return (
      target.kind === "post" || !ancestors(id).some((f) => f.id === target.id)
    );
  }
  function move(target: Target, id: number | null) {
    expand(id);
    if (target.kind === "post")
      void change("/api/blog/" + target.id, "PATCH", { folderId: id });
    else void change(path + "/" + target.id, "PATCH", { parentId: id });
  }
  function source(target: Target) {
    return {
      draggable: !saving && !busy,
      onDragStart: (e: DragEvent) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(target.id));
        setDrag(target);
      },
      onDragEnd: () => {
        setDrag(null);
        setOver(undefined);
      },
    };
  }
  function destination(id: number | null) {
    return {
      "data-drop": over === id || undefined,
      onDragOver: (e: DragEvent) => {
        if (!drag || !allowed(drag, id)) return;
        e.preventDefault();
        setOver(id);
      },
      onDragLeave: () => setOver(undefined),
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        if (drag && allowed(drag, id)) move(drag, id);
        setOver(undefined);
        setDrag(null);
      },
    };
  }
  function addMenu(folder?: BlogFolder) {
    const id = folder?.id ?? null;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={"在" + (folder?.name ?? "顶层") + "新建"}
          disabled={busy || saving}
          render={<Button variant="ghost" size="icon-xs" />}
        >
          <Plus />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-40">
          <DropdownMenuItem onClick={() => select(id, true)}>
            <FilePlus />
            写文章
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => editFolder("create", folder)}>
            <FolderPlus />
            {folder ? "新建子文件夹" : "新建文件夹"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }
  function moreMenu(item: BlogFolder | BlogSummary) {
    const folder = "name" in item ? item : undefined;
    const target: Target = { kind: folder ? "folder" : "post", id: item.id };
    const nested = "parentId" in item ? item.parentId : item.folderId;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={("name" in item ? item.name : item.title) + "的更多操作"}
          disabled={busy || saving}
          render={<Button variant="ghost" size="icon-xs" />}
        >
          <EllipsisVertical />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-40">
          {folder && (
            <DropdownMenuItem onClick={() => editFolder("rename", folder)}>
              <Pencil />
              重命名
            </DropdownMenuItem>
          )}
          {nested && (
            <DropdownMenuItem onClick={() => move(target, null)}>
              <FolderOutput />
              移出目录
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => setPanel(target)}>
            <FolderInput />
            移动…
          </DropdownMenuItem>
          {folder && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={() => editFolder("delete", folder)}
              >
                <Trash2 />
                删除
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }
  function openItem(item: BlogSummary) {
    expand(item.folderId);
    onOpen(item.id);
  }
  function tree(
    parent: number | null,
    depth = 0,
    mobile = false,
  ): React.ReactNode {
    const indent = Math.min(depth * 21, 84);
    return (
      <>
        {!mobile && creating && selected === parent && (
          <div ref={outline} style={{ marginLeft: indent }} />
        )}
        {folders
          .filter((f) => f.parentId === parent)
          .map((f) => {
            const expanded = !collapsed.includes(f.id);
            const hasChildren =
              folders.some((child) => child.parentId === f.id) ||
              (!mobile &&
                ((creating && selected === f.id) ||
                  posts.some((post) => post.folderId === f.id)));
            return (
              <Fragment key={f.id}>
                <div
                  className="blog-tree-row"
                  data-active={(f.id === selected && !current) || undefined}
                  style={{ paddingLeft: indent }}
                  {...destination(f.id)}
                >
                  {hasChildren ? (
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={(expanded ? "折叠" : "展开") + f.name}
                      aria-expanded={expanded}
                      onClick={() =>
                        setCollapsed(
                          expanded
                            ? [...collapsed, f.id]
                            : collapsed.filter((id) => id !== f.id),
                        )
                      }
                    >
                      <ChevronRight className={expanded ? "rotate-90" : ""} />
                    </Button>
                  ) : (
                    <span className="w-6 shrink-0" />
                  )}
                  <button
                    type="button"
                    className="blog-tree-label"
                    disabled={busy || saving}
                    onClick={() => select(f.id)}
                    title={f.name}
                    {...source({ kind: "folder", id: f.id })}
                  >
                    {f.name}
                  </button>
                  {!mobile && (
                    <div className="blog-tree-actions">
                      {moreMenu(f)}
                      {addMenu(f)}
                    </div>
                  )}
                </div>
                {expanded && tree(f.id, depth + 1, mobile)}
              </Fragment>
            );
          })}
        {!mobile &&
          posts
            .filter((item) => item.folderId === parent)
            .map((item) => (
              <Fragment key={item.id}>
                <div
                  className="blog-tree-row"
                  data-active={current === item.id || undefined}
                  style={{ paddingLeft: indent + 24 }}
                >
                  <button
                    type="button"
                    className="blog-tree-label"
                    disabled={busy}
                    aria-current={current === item.id ? "page" : undefined}
                    title={item.title}
                    onClick={() => openItem(item)}
                    {...source({ kind: "post", id: item.id })}
                  >
                    {item.title}
                  </button>
                  <div className="blog-tree-actions">{moreMenu(item)}</div>
                </div>
                {current === item.id && (
                  <div ref={outline} style={{ marginLeft: indent }} />
                )}
              </Fragment>
            ))}
      </>
    );
  }
  function directory(mobile = false) {
    return (
      <>
        <div
          className="blog-tree-row blog-tree-root"
          data-active={(!active && !current) || undefined}
          {...destination(null)}
        >
          <button
            type="button"
            className="blog-tree-label"
            disabled={busy || saving}
            onClick={() => select(null)}
          >
            全部文章
          </button>
          {!mobile && addMenu()}
        </div>
        {tree(null, 0, mobile)}
      </>
    );
  }
  const message = error && (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  );
  return (
    <>
      {navigation && createPortal(directory(), navigation)}
      {!panel && message}
      {showList && (
        <>
          <div className="flex items-center gap-1 border-b border-[var(--border)] pb-3 text-sm">
            <Button
              variant="ghost"
              size="icon-sm"
              className="min-[901px]:hidden"
              aria-label="选择文件夹"
              onClick={() => setPanel("browse")}
            >
              <FolderOpen />
            </Button>
            <h2 className="truncate font-medium">
              {active?.name ?? "全部文章"}
            </h2>
            <small
              aria-live="polite"
              className="mr-auto shrink-0 text-muted-foreground"
            >
              {searching ? "搜索结果 " : ""}
              {items.length} 篇
            </small>
            <div className="flex items-center gap-1 min-[901px]:hidden">
              <Button
                variant="ghost"
                size="sm"
                aria-label={active ? "新建子文件夹" : "新建文件夹"}
                onClick={() => editFolder("create", active)}
              >
                <FolderPlus />
                <span className="max-sm:hidden">
                  {active ? "新建子文件夹" : "新建文件夹"}
                </span>
              </Button>
              {active && (
                <>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="重命名文件夹"
                    onClick={() => editFolder("rename", active)}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="移动文件夹"
                    onClick={() => setPanel({ kind: "folder", id: active.id })}
                  >
                    <FolderInput />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="删除文件夹"
                    onClick={() => editFolder("delete", active)}
                  >
                    <Trash2 />
                  </Button>
                </>
              )}
            </div>
          </div>
          <ul className="blog-list">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex items-start gap-2"
                {...source({ kind: "post", id: item.id })}
              >
                <button
                  type="button"
                  className="blog-read min-w-0 flex-1"
                  aria-label={item.title}
                  onClick={() => openItem(item)}
                >
                  <span className="blog-post-title">{item.title}</span>
                  <span className="blog-excerpt">
                    {taskMarkdownText(item.excerpt.trim().split(/\n\s*\n/)[0])}
                  </span>
                  {item.folderId && (
                    <small className="flex items-center gap-1 text-muted-foreground">
                      <Folder size={14} />
                      {ancestors(item.folderId)
                        .map((f) => f.name)
                        .join(" / ")}
                    </small>
                  )}
                </button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="mt-6 text-muted-foreground"
                  title="移动到文件夹"
                  aria-label={"移动文章 " + item.title}
                  onClick={() => setPanel({ kind: "post", id: item.id })}
                >
                  <FolderInput />
                </Button>
              </li>
            ))}
          </ul>
          {!items.length && (
            <p className="py-14 text-center text-muted-foreground">
              {searching
                ? "没有找到匹配的文章"
                : "还没有文章，点顶栏的「＋」记录第一篇。"}
            </p>
          )}
        </>
      )}
      {panel === "delete" && context && (
        <ConfirmDialog
          title={"删除「" + context.name + "」？"}
          description="直属文章和子文件夹将移到顶层，文章内容和历史记录都会保留。"
          action="删除"
          busy={saving}
          onCancel={() => setPanel(null)}
          onConfirm={() => change(path + "/" + context.id, "DELETE")}
        />
      )}
      {panel && panel !== "delete" && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !saving) {
              setPanel(null);
              setError("");
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {panel === "browse"
                  ? "选择文件夹"
                  : panel === "create"
                    ? context
                      ? "新建子文件夹"
                      : "新建文件夹"
                    : panel === "rename"
                      ? "重命名文件夹"
                      : "移动到"}
              </DialogTitle>
            </DialogHeader>
            {message}
            {panel === "create" || panel === "rename" ? (
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = String(
                    new FormData(e.currentTarget).get("name"),
                  ).trim();
                  if (!name) return setError("请填写文件夹名称");
                  if (panel === "rename" && context)
                    void change(path + "/" + context.id, "PATCH", { name });
                  else
                    void change(path, "POST", {
                      name,
                      parentId: context?.id ?? null,
                    });
                }}
              >
                <Input
                  name="name"
                  aria-label="文件夹名称"
                  placeholder="文件夹名称"
                  required
                  maxLength={60}
                  autoFocus
                  defaultValue={panel === "rename" ? context?.name : ""}
                />
                <Button type="submit" disabled={saving}>
                  保存
                </Button>
              </form>
            ) : (
              <div className="max-h-[60vh] overflow-auto">
                {panel === "browse" ? (
                  directory(true)
                ) : (
                  <>
                    <Button
                      variant="ghost"
                      className="nav-item"
                      disabled={saving}
                      onClick={() => move(panel, null)}
                    >
                      <Library />
                      顶层（无文件夹）
                    </Button>
                    {folders
                      .filter((f) => allowed(panel, f.id))
                      .map((f) => (
                        <Button
                          variant="ghost"
                          className="nav-item"
                          key={f.id}
                          disabled={saving}
                          onClick={() => move(panel, f.id)}
                        >
                          <Folder />
                          <span className="truncate">
                            {ancestors(f.id)
                              .map((x) => x.name)
                              .join(" / ")}
                          </span>
                        </Button>
                      ))}
                  </>
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
