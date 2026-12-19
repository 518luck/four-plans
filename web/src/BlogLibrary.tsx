import { Fragment, useState, type DragEvent } from "react";
import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import { createPortal } from "react-dom";
import {
  ChevronRight,
  CornerDownRight,
  EllipsisVertical,
  Plus,
  FilePlus,
  FileText,
  Layers,
  Tags,
  SearchX,
  FolderOutput,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderInput,
  Pencil,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { BlogFolder, BlogSummary, Tag } from "../../shared/contracts";
import { ApiError, jsonBody, request } from "./api";
import SidebarActivePill from "./SidebarActivePill";
import SidebarTopAction from "./SidebarTopAction";
import ConfirmDialog from "./ConfirmDialog";
import BlogMovePicker from "./BlogMovePicker";
import SelectField from "./SelectField";
import { BlogTagBadges } from "./TagBadge";
import {
  entryKey,
  entryLabel,
  type BlogEntry,
  type BlogTree,
  type BlogView,
} from "./blogTree";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { beijingDate } from "../../shared/planDates.mts";
import { timeLabel } from "./dateLabels";
import { taskMarkdownText } from "./taskMarkdown";

type Panel = "create" | "rename" | "delete" | "browse" | BlogEntry;
const path = "/api/blog/folders";

const titleOrder = new Intl.Collator("zh-CN", { numeric: true });

function UpdatedAt({ value, today }: { value: string; today: string }) {
  const date = beijingDate(new Date(value));
  const time = timeLabel(value);
  return (
    <time dateTime={value} title={date + " " + time}>
      {date === today
        ? time
        : date.slice(0, 4) === today.slice(0, 4)
          ? date.slice(5)
          : date}
    </time>
  );
}

export default function BlogLibrary({
  tree,
  tags,
  posts,
  selected,
  current,
  draftParentId,
  draftTitle,
  navigation,
  busy,
  searching,
  showList,
  onNavigate,
  onDelete,
  onRefresh,
  onUnauthorized,
}: {
  tree: BlogTree;
  tags?: Tag[];
  posts: BlogSummary[];
  selected: number | null;
  current?: number;
  draftParentId?: number;
  draftTitle: string;
  navigation: HTMLElement | null;
  busy: boolean;
  searching: boolean;
  showList: boolean;
  onNavigate: (view: BlogView) => void;
  onDelete: (item: BlogSummary) => void;
  onRefresh: () => void;
  onUnauthorized: () => void;
}) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [context, setContext] = useState<BlogFolder>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [order, setOrder] = useState("latest");
  const [tagFilter, setTagFilter] = useState("all");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [drag, setDrag] = useState<BlogEntry | null>(null);
  const [over, setOver] = useState<string>();
  const mobile = useMediaQuery("(width <= 900px)", { noSsr: true });
  const narrowColumns = useMediaQuery("(900px < width <= 1180px)", {
    noSsr: true,
  });
  const active = selected ? tree.folderById.get(selected) : undefined;
  const today = beijingDate();
  const filter =
    tags?.length &&
    (tagFilter === "none" || tags.some((tag) => tag.id === tagFilter))
      ? tagFilter
      : "all";
  const filtered = searching || filter !== "all";
  const visible = tree.filterPosts(posts, active, filter);
  const items =
    order === "title"
      ? [...visible].sort((a, b) => titleOrder.compare(a.title, b.title))
      : order === "oldest"
        ? [...visible].reverse()
        : visible;
  function expand(entry: BlogEntry | null) {
    const open = tree.trail(entry).map(entryKey);
    setCollapsed((ids) => ids.filter((x) => !open.includes(x)));
  }
  function navigate(view: BlogView, entry: BlogEntry | null) {
    setError("");
    setPanel(null);
    expand(entry);
    onNavigate(view);
  }
  function select(folder: BlogFolder | null) {
    navigate({ type: "list", folderId: folder?.id ?? null }, folder);
  }
  function writeIn(container: BlogEntry | null) {
    let folder = container;
    while (folder && "title" in folder) folder = tree.parent(folder);
    navigate(
      {
        type: "write",
        folderId: folder?.id ?? null,
        parentId: container && "title" in container ? container.id : undefined,
      },
      container,
    );
  }
  function openItem(item: BlogSummary) {
    navigate({ type: "post", id: item.id }, tree.parent(item));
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
        expand(context ?? null);
        if (showList) onNavigate({ type: "list", folderId: result.id });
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
  function move(item: BlogEntry, to: BlogEntry | null) {
    if (saving || busy || !tree.canMove(item, to)) return;
    expand(to);
    if ("name" in item)
      void change(path + "/" + item.id, "PATCH", { parentId: to?.id ?? null });
    else
      void change(
        "/api/blog/" + item.id,
        "PATCH",
        to && "title" in to
          ? { parentId: to.id }
          : { folderId: to?.id ?? null },
      );
  }
  function source(target: BlogEntry) {
    return {
      draggable: !saving && !busy,
      onDragStart: (e: DragEvent) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", entryKey(target));
        setDrag(target);
      },
      onDragEnd: () => {
        setDrag(null);
        setOver(undefined);
      },
    };
  }
  function destination(to: BlogEntry | null) {
    const id = entryKey(to);
    return {
      "data-drop": over === id || undefined,
      onDragOver: (e: DragEvent) => {
        if (!drag || !tree.canMove(drag, to)) return;
        e.preventDefault();
        setOver(id);
      },
      onDragLeave: () => setOver(undefined),
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        if (drag && tree.canMove(drag, to)) move(drag, to);
        setOver(undefined);
        setDrag(null);
      },
    };
  }
  function addMenu(folder?: BlogFolder) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={"在" + (folder?.name ?? "顶层") + "新建"}
          disabled={busy || saving}
          render={
            <Button variant="ghost" size={folder ? "icon-xs" : "icon-sm"} />
          }
        >
          <Plus />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-max">
          <DropdownMenuItem onClick={() => writeIn(folder ?? null)}>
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
  function moreMenu(item: BlogEntry) {
    const container = tree.parent(item);
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={entryLabel(item) + "的更多操作"}
          disabled={busy || saving}
          render={
            <Button variant="ghost" size={mobile ? "icon-sm" : "icon-xs"} />
          }
        >
          <EllipsisVertical />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-max">
          {"name" in item ? (
            <DropdownMenuItem onClick={() => editFolder("rename", item)}>
              <Pencil />
              重命名
            </DropdownMenuItem>
          ) : (
            <>
              <DropdownMenuItem onClick={() => writeIn(container)}>
                <FilePlus />
                新建同级文章
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => writeIn(item)}>
                <CornerDownRight />
                添加子文章
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem
            onClick={() => {
              setError("");
              setPanel(item);
            }}
          >
            <FolderInput />
            移动…
          </DropdownMenuItem>
          {container && (
            <DropdownMenuItem onClick={() => move(item, null)}>
              <FolderOutput />
              移至顶层
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() =>
              "name" in item ? editFolder("delete", item) : onDelete(item)
            }
          >
            <Trash2 />
            删除
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }
  function hasDraft(entry: BlogEntry) {
    return "title" in entry && entry.id === draftParentId;
  }
  function hasChildren(entry: BlogEntry) {
    return hasDraft(entry) || tree.childrenOf(entry).length > 0;
  }
  function rows(parent: BlogEntry | null, depth = 0): React.ReactNode {
    const entries = tree.childrenOf(parent);
    const hasBranch = entries.some(hasChildren);
    return entries.map((entry) => {
      const key = entryKey(entry);
      const label = entryLabel(entry);
      const expanded = !collapsed.includes(key);
      const isActive =
        "name" in entry
          ? entry.id === selected && !current && !draftParentId
          : entry.id === current;
      const Icon = "name" in entry ? Folder : FileText;
      return (
        <Fragment key={key}>
          <div
            className="blog-tree-row"
            data-active={isActive || undefined}
            style={{ paddingLeft: `min(${depth * 14}px, 22%)` }}
            {...destination(entry)}
          >
            {!mobile && isActive && <SidebarActivePill />}
            {hasChildren(entry) ? (
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={(expanded ? "折叠" : "展开") + label}
                aria-expanded={expanded}
                className="w-5 aria-expanded:bg-transparent aria-expanded:hover:bg-muted"
                onClick={() =>
                  setCollapsed(
                    expanded
                      ? [...collapsed, key]
                      : collapsed.filter((id) => id !== key),
                  )
                }
              >
                <ChevronRight
                  className={expanded ? "size-3.5 rotate-90" : "size-3.5"}
                />
              </Button>
            ) : (
              <span
                className={
                  hasBranch || depth ? "w-5 shrink-0" : "w-2.5 shrink-0"
                }
              />
            )}
            <button
              type="button"
              className="blog-tree-label"
              disabled={busy || saving}
              onClick={() =>
                "name" in entry ? select(entry) : openItem(entry)
              }
              aria-current={isActive ? "page" : undefined}
              title={label}
              {...source(entry)}
            >
              <Icon size={16} />
              <span className="truncate">{label}</span>
            </button>
            {!mobile && (
              <div className="blog-tree-actions">
                {moreMenu(entry)}
                {"name" in entry ? (
                  addMenu(entry)
                ) : (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={"在「" + label + "」下添加子文章"}
                    title="添加子文章"
                    disabled={busy || saving}
                    onClick={() => writeIn(entry)}
                  >
                    <Plus className="size-3.5" />
                  </Button>
                )}
              </div>
            )}
          </div>
          {expanded && hasDraft(entry) && (
            <div
              className="blog-tree-row"
              data-active
              style={{ paddingLeft: `min(${(depth + 1) * 14}px, 22%)` }}
            >
              {!mobile && <SidebarActivePill />}
              <span className="w-5 shrink-0" />
              <label
                className="blog-tree-label"
                htmlFor="blog-title"
                aria-current="page"
              >
                <FileText size={16} />
                <span className="truncate">
                  {draftTitle.trim() || "未命名"}
                </span>
              </label>
            </div>
          )}
          {expanded && rows(entry, depth + 1)}
        </Fragment>
      );
    });
  }
  const allSelected = !active && !current && !draftParentId;
  const message = error && (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  );
  return (
    <>
      {!mobile &&
        navigation &&
        createPortal(
          <>
            <SidebarTopAction
              icon={Layers}
              current={allSelected}
              disabled={busy || saving}
              onClick={() => select(null)}
              trailing={addMenu()}
              {...destination(null)}
            >
              全部文章
            </SidebarTopAction>
            <div className="blog-tree-scroll">{rows(null)}</div>
          </>,
          navigation,
        )}
      {!panel && message}
      {showList && (
        <>
          <div className="blog-list-header">
            <ToggleGroup
              className="blog-sort"
              aria-label="文章排序"
              value={[order]}
              onValueChange={([value]) => {
                if (value) setOrder(value);
              }}
            >
              <ToggleGroupItem value="latest" title="按更新时间从新到旧">
                最新
              </ToggleGroupItem>
              <ToggleGroupItem value="oldest" title="按更新时间从旧到新">
                最早
              </ToggleGroupItem>
              <ToggleGroupItem value="title">按标题</ToggleGroupItem>
            </ToggleGroup>
            {tags?.length ? (
              <div className="blog-tag-filter">
                <SelectField
                  aria-label="按标签筛选文章"
                  size="sm"
                  className="w-fit max-w-full"
                  items={[
                    { value: "all", label: "全部标签", Icon: Tags },
                    { value: "none", label: "未打标签" },
                    ...tags.map((tag) => ({ value: tag.id, label: tag.name })),
                  ]}
                  value={filter}
                  onValueChange={setTagFilter}
                />
              </div>
            ) : (
              <span>标签</span>
            )}
            <span>所在位置</span>
            <span className="text-right">更新时间</span>
            <div className="blog-folder-actions">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="选择文件夹或文章"
                onClick={() => setPanel("browse")}
              >
                <FolderOpen />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={active ? "新建子文件夹" : "新建文件夹"}
                onClick={() => editFolder("create", active)}
              >
                <FolderPlus />
              </Button>
              {active && moreMenu(active)}
            </div>
          </div>
          <ul className="blog-list">
            {items.map((item) => {
              const folder = tree
                .trail(tree.parent(item))
                .map(entryLabel)
                .join(" / ");
              const LocationIcon = item.parentId ? FileText : Folder;
              return (
                <li key={item.id} {...source(item)}>
                  <button
                    type="button"
                    className="blog-read"
                    aria-label={item.title}
                    onClick={() => openItem(item)}
                  >
                    <span
                      className="blog-post-title line-clamp-2"
                      title={item.title}
                    >
                      {item.title}
                    </span>
                    <span className="blog-excerpt truncate">
                      {taskMarkdownText(
                        item.excerpt.trim().split(/\n\s*\n/)[0],
                      )}
                    </span>
                    <BlogTagBadges
                      limit={narrowColumns ? 1 : 2}
                      tags={
                        tags?.filter((tag) => item.tagIds.includes(tag.id)) ??
                        []
                      }
                    />
                    <span className="blog-folder" title={folder || undefined}>
                      <LocationIcon size={14} />
                      <span className="truncate">{folder || "未分类"}</span>
                    </span>
                    <UpdatedAt value={item.updatedAt} today={today} />
                  </button>
                  {mobile && moreMenu(item)}
                </li>
              );
            })}
          </ul>
          {!items.length && (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  {filtered ? <SearchX /> : <FileText />}
                </EmptyMedia>
                <EmptyTitle>
                  {filtered ? "没有找到匹配的文章" : "还没有文章"}
                </EmptyTitle>
                <EmptyDescription>
                  {filtered
                    ? "试试其他标签、关键词或文件夹。"
                    : "点击「写文章」记录第一篇。"}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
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
          <DialogContent className="max-h-[calc(100dvh-2rem)] grid-cols-1 overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {panel === "browse"
                  ? "文章目录"
                  : panel === "create"
                    ? context
                      ? "新建子文件夹"
                      : "新建文件夹"
                    : panel === "rename"
                      ? "重命名文件夹"
                      : "移动到"}
              </DialogTitle>
              {typeof panel === "object" && (
                <DialogDescription>
                  <span className="block truncate" title={entryLabel(panel)}>
                    {entryLabel(panel)}
                  </span>
                  {"title" in panel && (
                    <span className="mt-1 block">
                      {tree.childrenOf(panel).length > 0 &&
                        "子文章会一起移动。"}
                      选择文章可将它设为父文章。
                    </span>
                  )}
                </DialogDescription>
              )}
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
            ) : panel === "browse" ? (
              <div className="max-h-[60vh] overflow-auto">
                <div
                  className="blog-tree-row blog-tree-root"
                  data-active={allSelected || undefined}
                >
                  <button
                    type="button"
                    className="blog-tree-label"
                    disabled={busy || saving}
                    onClick={() => select(null)}
                  >
                    <Layers size={16} />
                    全部文章
                  </button>
                </div>
                {rows(null)}
              </div>
            ) : (
              <BlogMovePicker
                tree={tree}
                source={panel}
                saving={saving}
                onMove={(to) => move(panel, to)}
              />
            )}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
