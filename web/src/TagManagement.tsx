import PageLoading from "./PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import NumberFlow, { usePrefersReducedMotion } from "@number-flow/react";
import { cn } from "cn";
import {
  BookOpen,
  Pencil,
  Plus,
  Search,
  SearchX,
  Tag as TagIcon,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { motion } from "motion/react";
import { useMemo, useRef, useState, type CSSProperties } from "react";
import { groupTagRelations, tagScopeLabels } from "./tags";
import type {
  BlogTagRelation,
  Tag,
  TagScope,
  TaskTagRelation,
} from "../../shared/contracts";
import ConfirmDialog from "./ConfirmDialog";
import TagDialog, { type TagDialogDraft, type TagDraft } from "./TagDialog";
import "./task-tags.css";

const scopeFilters = { all: "全部标签", ...tagScopeLabels };
const scopeHints = {
  all: "用标签整理计划和文章，方便查找。",
  plan: "用「工作」「生活」等标签整理计划。",
  blog: "用「随笔」「读书」等标签整理文章。",
};
const countTiming = { duration: 260, easing: "ease-out" };
const planStatus = {
  pending: "未完成",
  done: "已完成",
  trash: "回收站",
  shelved: "搁置箱",
};
const creationTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  dateStyle: "medium",
  timeStyle: "short",
  hourCycle: "h23",
});

export default function TagManagement({
  tags,
  taskRelations,
  blogRelations,
  offline,
  busy,
  onRetry,
  onSave,
  onDelete,
}: {
  tags?: Tag[];
  taskRelations?: TaskTagRelation[];
  blogRelations?: BlogTagRelation[];
  offline: boolean;
  busy: boolean;
  onRetry: () => void;
  onSave: (draft: TagDraft) => Promise<Tag>;
  onDelete: (ids: string[]) => Promise<boolean>;
}) {
  const reduced = usePrefersReducedMotion();
  const [scope, setScope] = useState<TagScope | "all">("all");
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<TagDialogDraft | null>(null);
  const [deleting, setDeleting] = useState<Tag[]>([]);
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const [openTagId, setOpenTagId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const detailTrigger = useRef<HTMLButtonElement>(null);
  const query = search.trim().toLowerCase();
  const scoped =
    scope === "all" ? tags : tags?.filter((tag) => tag.scope === scope);
  const matches =
    scoped?.filter((tag) => tag.name.toLowerCase().includes(query)) ?? [];
  const selectedTags = scoped?.filter((tag) => selection?.has(tag.id)) ?? [];
  const selecting = selection !== null;
  const allMatchesSelected =
    matches.length > 0 && matches.every((tag) => selection?.has(tag.id));
  const openTag = tags?.find((tag) => tag.id === openTagId);
  const locked = busy || saving;
  const unavailable = !tags && offline;
  const relationsByTag = useMemo(
    () =>
      taskRelations && blogRelations
        ? groupTagRelations(taskRelations, blogRelations)
        : undefined,
    [taskRelations, blogRelations],
  );
  const linked = relationsByTag?.get(openTagId ?? "") ?? [];
  const relationLabel = openTag?.scope === "blog" ? "关联文章" : "关联计划";
  const relationsStatus = offline ? (
    <Button
      className="self-start"
      size="sm"
      variant="outline"
      onClick={onRetry}
    >
      重试加载关联内容
    </Button>
  ) : (
    <span className="text-sm text-muted-foreground" role="status">
      正在读取关联内容…
    </span>
  );

  function select(items: Tag[], checked: boolean) {
    setSelection((current) => {
      const next = new Set(current);
      for (const tag of items) {
        if (checked) next.add(tag.id);
        else next.delete(tag.id);
      }
      return next;
    });
  }

  async function save(input: TagDraft) {
    setSaving(true);
    try {
      await onSave(input);
      if (!input.id || input.scope !== draft?.scope) setSearch("");
      if (scope !== "all") setScope(input.scope);
      setDraft(null);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="plan-page">
      <section
        className="task-tag-collection"
        aria-labelledby="task-tag-list-heading"
      >
        <header className="task-tag-collection-toolbar">
          <div className="task-tag-collection-heading">
            <h1 id="task-tag-list-heading" className="sr-only">
              标签管理
            </h1>
            <ToggleGroup
              aria-label="按分类筛选标签"
              className="task-tag-scope"
              variant="outline"
              spacing={0}
              value={[scope]}
              disabled={locked}
              onValueChange={([next]) => {
                if (next === "all" || next === "plan" || next === "blog") {
                  setScope(next);
                  setSelection(null);
                }
              }}
            >
              {Object.entries(scopeFilters).map(([value, label]) => (
                <ToggleGroupItem key={value} value={value}>
                  {scope === value && (
                    <motion.span
                      aria-hidden="true"
                      className="task-tag-scope-highlight"
                      layoutId="tag-scope-highlight"
                      transition={{
                        duration: reduced ? 0 : 0.22,
                        ease: "easeOut",
                      }}
                    />
                  )}
                  <span className="task-tag-scope-label">{label}</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {scoped && (
              <Badge
                variant="outline"
                role="status"
                className={cn("tabular-nums", selecting && "min-w-24")}
              >
                <span aria-hidden="true">
                  {selecting
                    ? `已选 ${selectedTags.length} / `
                    : query
                      ? `${matches.length} / `
                      : null}
                  <NumberFlow
                    value={scoped.length}
                    transformTiming={countTiming}
                    opacityTiming={countTiming}
                  />
                </span>
                <span className="sr-only">
                  {selecting && `已选 ${selectedTags.length} 个，`}
                  {query && `找到 ${matches.length} 个，`}共 {scoped.length}{" "}
                  个标签
                </span>
              </Badge>
            )}
            {selecting && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-w-20"
                disabled={locked || matches.length === 0}
                onClick={() => select(matches, !allMatchesSelected)}
              >
                {allMatchesSelected ? "取消全选" : "全选"}
              </Button>
            )}
          </div>
          <div className="task-tag-collection-tools">
            <InputGroup className="task-tag-collection-search">
              <InputGroupInput
                ref={searchInput}
                type="search"
                aria-label="搜索标签"
                placeholder="搜索标签…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <InputGroupAddon>
                <Search aria-hidden="true" />
              </InputGroupAddon>
              {search && (
                <InputGroupAddon align="inline-end">
                  <InputGroupButton
                    size="icon-xs"
                    aria-label="清空搜索"
                    title="清空搜索"
                    onClick={() => {
                      setSearch("");
                      searchInput.current?.focus();
                    }}
                  >
                    <X aria-hidden="true" />
                  </InputGroupButton>
                </InputGroupAddon>
              )}
            </InputGroup>
            <Button
              type="button"
              variant="outline"
              className="min-w-20"
              disabled={locked || (!selecting && !scoped?.length)}
              onClick={() => setSelection(selecting ? null : new Set())}
            >
              {selecting ? "退出多选" : "多选"}
            </Button>
            {selecting ? (
              <Button
                type="button"
                variant="destructive"
                disabled={locked || selectedTags.length === 0}
                onClick={() => setDeleting(selectedTags)}
              >
                <Trash2 data-icon="inline-start" aria-hidden="true" />
                批量删除
              </Button>
            ) : (
              <Button
                type="button"
                disabled={locked}
                onClick={() =>
                  setDraft({
                    name: "",
                    scope: scope === "blog" ? "blog" : "plan",
                  })
                }
              >
                <Plus data-icon="inline-start" aria-hidden="true" />
                新建标签
              </Button>
            )}
          </div>
        </header>
        {!tags && !offline ? (
          <PageLoading>正在读取标签…</PageLoading>
        ) : !matches.length ? (
          <Empty className="p-2">
            <EmptyHeader role="status">
              {scoped?.length === 0 ? (
                <EmptyMedia className="task-tag-empty-art" aria-hidden="true">
                  <TagIcon />
                  <TagIcon />
                  <TagIcon />
                </EmptyMedia>
              ) : (
                <EmptyMedia variant="icon" aria-hidden="true">
                  {scoped ? <SearchX /> : <WifiOff />}
                </EmptyMedia>
              )}
              <EmptyTitle>
                {!scoped
                  ? "暂时无法读取标签"
                  : scoped.length
                    ? "没有匹配的标签"
                    : scope === "all"
                      ? "还没有标签"
                      : `还没有${tagScopeLabels[scope]}标签`}
              </EmptyTitle>
              {scoped && (
                <EmptyDescription>
                  {scoped.length
                    ? "换个关键词，或清空搜索。"
                    : scopeHints[scope]}
                </EmptyDescription>
              )}
            </EmptyHeader>
            {unavailable && (
              <EmptyContent>
                <Button variant="outline" onClick={onRetry}>
                  重新连接
                </Button>
              </EmptyContent>
            )}
          </Empty>
        ) : (
          <ul className="task-tag-grid" aria-label="标签列表">
            {matches.map((tag) => (
              <li
                key={tag.id}
                className="task-tag-card"
                data-selecting={selecting || undefined}
                data-selected={selection?.has(tag.id) || undefined}
                style={{ "--tag-color": tag.color } as CSSProperties}
              >
                {selecting && (
                  <span className="task-tag-glyph">
                    <Checkbox
                      aria-label={`选择${tagScopeLabels[tag.scope]}标签：${tag.name}`}
                      checked={selection.has(tag.id)}
                      disabled={locked}
                      onCheckedChange={(checked) => select([tag], checked)}
                    />
                  </span>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  className="h-auto min-w-0 cursor-pointer justify-start gap-2.5 px-0 text-start whitespace-normal"
                  aria-haspopup="dialog"
                  title="查看标签详情"
                  onClick={(event) => {
                    detailTrigger.current = event.currentTarget;
                    setOpenTagId(tag.id);
                  }}
                >
                  {!selecting && (
                    <span className="task-tag-glyph" aria-hidden="true">
                      {tag.scope === "blog" ? <BookOpen /> : <TagIcon />}
                    </span>
                  )}
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="sr-only">查看标签详情：</span>
                    <span className="task-tag-card-name">{tag.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {tagScopeLabels[tag.scope]}
                      {relationsByTag &&
                        ` · ${relationsByTag.get(tag.id)?.length ?? 0} ${tag.scope === "blog" ? "篇文章" : "项计划"}`}
                    </span>
                  </span>
                </Button>
                <div className="task-tag-card-actions" inert={selecting}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`编辑${tagScopeLabels[tag.scope]}标签：${tag.name}`}
                    title="编辑标签"
                    disabled={locked}
                    onClick={() => setDraft(tag)}
                  >
                    <Pencil aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`删除${tagScopeLabels[tag.scope]}标签：${tag.name}`}
                    title="删除标签"
                    disabled={locked}
                    onClick={() => setDeleting([tag])}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {matches.length > 0 && !relationsByTag && !openTag && relationsStatus}
      </section>
      {openTag && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setOpenTagId(null);
          }}
        >
          <DialogContent
            className="max-h-[calc(100dvh-2rem)] overflow-auto"
            finalFocus={detailTrigger}
          >
            <DialogHeader>
              <DialogTitle className="wrap-anywhere pr-8">
                「{openTag.name}」{tagScopeLabels[openTag.scope]}标签详情
              </DialogTitle>
            </DialogHeader>
            <dl className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <dt className="text-xs text-muted-foreground">创建时间</dt>
                <dd>
                  {openTag.createdAt ? (
                    <time dateTime={openTag.createdAt}>
                      {creationTime.format(new Date(openTag.createdAt))}
                    </time>
                  ) : (
                    "未记录"
                  )}
                </dd>
              </div>
              <div className="flex flex-col gap-1">
                <dt className="text-xs text-muted-foreground">描述</dt>
                <dd className="wrap-anywhere whitespace-pre-wrap">
                  {openTag.description || "暂无描述"}
                </dd>
              </div>
            </dl>
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-medium">{relationLabel}</h2>
              {!relationsByTag ? (
                relationsStatus
              ) : linked.length ? (
                <ul
                  className="divide-y divide-border"
                  aria-label={`${relationLabel}列表`}
                >
                  {linked.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2"
                    >
                      <span className="min-w-0 flex-1 wrap-anywhere">
                        {item.title}
                      </span>
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        {"status" in item ? (
                          <>
                            <time dateTime={item.date}>{item.date}</time>
                            <Badge variant="outline">
                              {planStatus[item.status]}
                            </Badge>
                          </>
                        ) : (
                          <time dateTime={item.updatedAt}>
                            {creationTime.format(new Date(item.updatedAt))}
                          </time>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  还没有{relationLabel}
                </p>
              )}
            </section>
          </DialogContent>
        </Dialog>
      )}
      {draft && (
        <TagDialog
          draft={draft}
          finalFocus={searchInput}
          allowRename
          linked={!!draft.id && relationsByTag?.has(draft.id)}
          saving={locked}
          onClose={() => setDraft(null)}
          onSave={save}
        />
      )}
      {deleting.length > 0 && (
        <ConfirmDialog
          title={
            deleting.length === 1
              ? `删除${tagScopeLabels[deleting[0].scope]}标签「${deleting[0].name}」？`
              : `删除选中的 ${deleting.length} 个标签？`
          }
          description={
            deleting.every((tag) => tag.scope === "plan")
              ? "关联计划会保留。"
              : deleting.every((tag) => tag.scope === "blog")
                ? "关联文章会保留。"
                : "关联计划和文章都会保留。"
          }
          action="删除标签"
          busy={locked}
          onCancel={() => setDeleting([])}
          onConfirm={async () => {
            if (await onDelete(deleting.map((tag) => tag.id))) {
              setDeleting([]);
              setSelection(null);
            }
          }}
        />
      )}
    </div>
  );
}
