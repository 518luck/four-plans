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
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";
import {
  Pencil,
  Plus,
  Search,
  Tag,
  Tags,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { useMemo, useRef, useState, type CSSProperties } from "react";
import type { TaskTag, TaskTagRelation } from "../../shared/contracts";
import ConfirmDialog from "./ConfirmDialog";
import TaskTagDialog, {
  type TaskTagDialogDraft,
  type TaskTagDraft,
} from "./TaskTagDialog";
import "./task-tags.css";

const planStatus = { pending: "未完成", done: "已完成", trash: "回收站" };
const creationTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  dateStyle: "medium",
  timeStyle: "short",
  hourCycle: "h23",
});

export default function TaskTagManagement({
  tags,
  relations,
  offline,
  busy,
  onRetry,
  onSave,
  onDelete,
}: {
  tags?: TaskTag[];
  relations?: TaskTagRelation[];
  offline: boolean;
  busy: boolean;
  onRetry: () => void;
  onSave: (draft: TaskTagDraft) => Promise<TaskTag>;
  onDelete: (ids: string[]) => Promise<boolean>;
}) {
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<TaskTagDialogDraft | null>(null);
  const [deleting, setDeleting] = useState<TaskTag[]>([]);
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const [openTagId, setOpenTagId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const detailTrigger = useRef<HTMLButtonElement>(null);
  const query = search.trim().toLowerCase();
  const matches =
    tags?.filter((tag) => tag.name.toLowerCase().includes(query)) ?? [];
  const selectedTags = tags?.filter((tag) => selection?.has(tag.id)) ?? [];
  const selecting = selection !== null;
  const allMatchesSelected =
    matches.length > 0 && matches.every((tag) => selection?.has(tag.id));
  const openTag = tags?.find((tag) => tag.id === openTagId);
  const locked = busy || saving;
  const unavailable = !tags && offline;
  const relationsByTag = useMemo(() => {
    const groups = new Map<string, TaskTagRelation[]>();
    for (const plan of relations ?? []) {
      for (const id of plan.tagIds) {
        const plans = groups.get(id);
        if (plans) plans.push(plan);
        else groups.set(id, [plan]);
      }
    }
    return groups;
  }, [relations]);
  const linkedPlans = useMemo(
    () =>
      [...(relationsByTag.get(openTagId ?? "") ?? [])].sort((a, b) =>
        b.date.localeCompare(a.date),
      ),
    [relationsByTag, openTagId],
  );
  const relationsStatus = offline ? (
    <Button
      className="self-start"
      size="sm"
      variant="outline"
      onClick={onRetry}
    >
      重试加载关联计划
    </Button>
  ) : (
    <span className="text-sm text-muted-foreground" role="status">
      正在读取关联计划…
    </span>
  );

  function select(items: TaskTag[], checked: boolean) {
    setSelection((current) => {
      const next = new Set(current);
      for (const tag of items) {
        if (checked) next.add(tag.id);
        else next.delete(tag.id);
      }
      return next;
    });
  }

  async function save(input: TaskTagDraft) {
    setSaving(true);
    try {
      await onSave(input);
      if (!input.id) setSearch("");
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
            <h1 id="task-tag-list-heading">全部标签</h1>
            {tags && (
              <Badge
                variant="outline"
                role="status"
                className={cn("tabular-nums", selecting && "min-w-24")}
              >
                <span aria-hidden="true">
                  {selecting
                    ? `已选 ${selectedTags.length} / ${tags.length}`
                    : query
                      ? `${matches.length} / ${tags.length}`
                      : tags.length}
                </span>
                <span className="sr-only">
                  {selecting && `已选 ${selectedTags.length} 个，`}
                  {query && `找到 ${matches.length} 个，`}共 {tags.length}{" "}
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
              disabled={locked || (!selecting && !tags?.length)}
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
                onClick={() => setDraft({ name: "" })}
              >
                <Plus data-icon="inline-start" aria-hidden="true" />
                新建标签
              </Button>
            )}
          </div>
        </header>
        {!matches.length ? (
          <Empty className="task-tag-collection-empty">
            <EmptyHeader role="status">
              <EmptyMedia variant="icon">
                {!tags ? (
                  unavailable ? (
                    <WifiOff aria-hidden="true" />
                  ) : (
                    <Spinner aria-hidden="true" />
                  )
                ) : tags.length ? (
                  <Search aria-hidden="true" />
                ) : (
                  <Tags aria-hidden="true" />
                )}
              </EmptyMedia>
              <EmptyTitle>
                {!tags
                  ? unavailable
                    ? "暂时无法读取标签"
                    : "正在读取标签…"
                  : tags.length
                    ? "没有匹配的标签"
                    : "还没有标签"}
              </EmptyTitle>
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
                      aria-label={`选择标签：${tag.name}`}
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
                      <Tag />
                    </span>
                  )}
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="sr-only">查看标签详情：</span>
                    <span className="task-tag-card-name">{tag.name}</span>
                    {relations && (
                      <span className="text-xs text-muted-foreground">
                        {relationsByTag.get(tag.id)?.length ?? 0} 项关联计划
                      </span>
                    )}
                  </span>
                </Button>
                <div className="task-tag-card-actions" inert={selecting}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`编辑标签：${tag.name}`}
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
                    aria-label={`删除标签：${tag.name}`}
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
        {matches.length > 0 && !relations && !openTag && relationsStatus}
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
                「{openTag.name}」详情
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
              <h2 className="text-sm font-medium">关联计划</h2>
              {!relations ? (
                relationsStatus
              ) : linkedPlans.length ? (
                <ul
                  className="divide-y divide-border"
                  aria-label="关联计划列表"
                >
                  {linkedPlans.map((plan) => (
                    <li
                      key={plan.id}
                      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2"
                    >
                      <span className="min-w-0 flex-1 wrap-anywhere">
                        {plan.title}
                      </span>
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        <time dateTime={plan.date}>{plan.date}</time>
                        <Badge variant="outline">
                          {planStatus[plan.status]}
                        </Badge>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">还没有关联计划</p>
              )}
            </section>
          </DialogContent>
        </Dialog>
      )}
      {draft && (
        <TaskTagDialog
          draft={draft}
          finalFocus={searchInput}
          allowRename
          saving={locked}
          onClose={() => setDraft(null)}
          onSave={save}
        />
      )}
      {deleting.length > 0 && (
        <ConfirmDialog
          title={
            deleting.length === 1
              ? `删除「${deleting[0].name}」？`
              : `删除选中的 ${deleting.length} 个标签？`
          }
          description="关联计划会保留。"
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
