import { beijingDate } from "../../shared/planDates.mts";
import { timeLabel } from "./dateLabels";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import SelectField from "./SelectField";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import {
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type Board,
  type Bucket,
  type ReviewPlan,
  type RecurringPlan,
  type Task,
} from "./api";
import ConfirmDialog from "./ConfirmDialog";
import { BUCKET_ORDER, PLAN_BUCKETS } from "../../shared/contracts";

const pageSize = 10;
const planTypes = [
  { value: "all", label: "全部类型" },
  { value: "normal", label: "普通计划" },
  { value: "recurring", label: "持久计划" },
] as const;
type PlanType = (typeof planTypes)[number]["value"];

const origins = [
  { value: "all", label: "全部来源" },
  { value: "expired", label: "已过期" },
  { value: "deleted", label: "已删除" },
] as const;
type Origin = (typeof origins)[number]["value"];

type ReviewRow = (
  { source: "task"; plan: Task } | { source: "recurring"; plan: RecurringPlan }
) & {
  type: Exclude<PlanType, "all">;
  dateTime: string;
  origin: Exclude<Origin, "all">;
};

interface PendingDelete {
  rows: ReviewRow[];
  clearAll?: boolean;
}

function deletePrompt({ rows, clearAll }: PendingDelete, inTrash: boolean) {
  const target =
    rows.length === 1
      ? `「${rows[0].plan.title}」`
      : `选中的 ${rows.length} 项计划`;
  if (!inTrash) {
    return {
      title: `将${target}移入回收站？`,
      description: "之后可以从回收站恢复，或再次移入搁置箱。",
      action: "移入回收站",
    };
  }

  const warning = rows.some(({ source }) => source === "recurring")
    ? "持久计划的每日任务和打卡记录也会一并删除。删除后无法恢复。"
    : "删除后无法恢复。";
  return {
    title: clearAll
      ? `清空回收站中的全部 ${rows.length} 项计划？`
      : `永久删除${target}？`,
    description: clearAll
      ? "所有页面的计划都会永久删除，包括被筛选隐藏的计划。" + warning
      : warning,
    action: clearAll ? "确认清空" : "永久删除",
  };
}

function canShelve(item: ReviewRow) {
  return item.source === "recurring" || !item.plan.recurringId;
}

function rowKey({ source, plan }: ReviewRow) {
  return `${source}:${plan.id}`;
}

export interface PlanReviewListProps {
  board: Board;
  busy: boolean;
  onEdit: (task: Task) => void;
  onRestore: (task: Task, bucket?: Bucket) => void;
  inTrash: boolean;
  onMove: (items: ReviewPlan[], toShelf: boolean) => Promise<boolean>;
  onPurgeSelected: (items: ReviewPlan[]) => Promise<boolean>;
  onEditRecurring: (plan: RecurringPlan) => void;
  onRestoreRecurring: (plan: RecurringPlan) => void;
  toolbarLeading?: ReactNode;
  toolbarTrailing?: ReactNode;
}

export default function PlanReviewList({
  board,
  busy,
  onEdit,
  onRestore,
  inTrash,
  onMove,
  onPurgeSelected,
  onEditRecurring,
  onRestoreRecurring,
  toolbarLeading,
  toolbarTrailing,
}: PlanReviewListProps) {
  const label = inTrash ? "回收站" : "搁置箱";
  const tasks = inTrash ? board.trash : board.shelved;
  const goals = inTrash
    ? board.endedRecurringPlans
    : board.shelvedRecurringPlans;
  const [origin, setOrigin] = useState<Origin>("all");
  const [search, setSearch] = useState("");
  const [type, setType] = useState<PlanType>("all");
  const [newestFirst, setNewestFirst] = useState(true);
  const [requestedPage, setPage] = useState(1);
  const [selection, setSelection] = useState<Set<string>>(() => new Set());
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(
    null,
  );
  const scrollRegion = useRef<HTMLDivElement>(null);
  const query = search.trim().toLowerCase();
  const items = useMemo<ReviewRow[]>(
    () => [
      ...tasks.map((plan): ReviewRow => ({
        source: "task",
        plan,
        type: plan.recurringId ? "recurring" : "normal",
        dateTime: inTrash ? plan.trashedAt! : plan.shelvedAt!,
        origin: plan.deletedAt ? "deleted" : "expired",
      })),
      ...goals.map((plan): ReviewRow => ({
        source: "recurring",
        plan,
        type: "recurring",
        dateTime: inTrash ? plan.trashedAt! : plan.shelvedAt!,
        origin: plan.status === "active" ? "expired" : "deleted",
      })),
    ],
    [tasks, goals, inTrash],
  );
  const results = useMemo(
    () =>
      items
        .filter(
          (item) =>
            (origin === "all" || item.origin === origin) &&
            (type === "all" || item.type === type) &&
            (item.plan.title.toLowerCase().includes(query) ||
              item.plan.notes.toLowerCase().includes(query)),
        )
        .sort((a, b) =>
          newestFirst
            ? b.dateTime.localeCompare(a.dateTime)
            : a.dateTime.localeCompare(b.dateTime),
        ),
    [items, origin, type, query, newestFirst],
  );
  const pageCount = Math.max(1, Math.ceil(results.length / pageSize));
  const page = Math.min(requestedPage, pageCount);
  const firstRow = (page - 1) * pageSize;
  const rows = results.slice(firstRow, firstRow + pageSize);
  const selectedRows = rows.filter((row) => selection.has(rowKey(row)));
  const shelvable = selectedRows.filter(canShelve);
  const pageSelected = rows.length > 0 && selectedRows.length === rows.length;

  function changePage(next: number) {
    setPage(next);
    setSelection(new Set());
  }

  function selectRows(items: ReviewRow[], checked: boolean) {
    setSelection((current) => {
      const next = new Set(current);
      for (const item of items) {
        if (checked) next.add(rowKey(item));
        else next.delete(rowKey(item));
      }
      return next;
    });
  }

  useLayoutEffect(() => {
    scrollRegion.current?.scrollTo({ top: 0 });
  }, [page, query, type, origin, newestFirst]);

  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-3"
      aria-label={label + "计划"}
    >
      <div className="flex min-w-0 shrink-0 items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {toolbarLeading}
          <div className="flex flex-wrap items-center gap-2">
            <InputGroup
              className={
                inTrash
                  ? "basis-full sm:max-w-xs sm:flex-1 sm:basis-36"
                  : "max-w-xs flex-1 basis-36"
              }
            >
              <InputGroupAddon>
                <Search aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupInput
                type="search"
                aria-label="搜索计划标题或正文"
                placeholder="搜索计划…"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  changePage(1);
                }}
              />
            </InputGroup>
            <SelectField
              items={planTypes}
              value={type}
              aria-label="按计划类型筛选"
              className="w-fit min-w-26 max-sm:grow"
              contentClassName="min-w-0"
              onValueChange={(value) => {
                setType(value);
                changePage(1);
              }}
            />
            {inTrash && (
              <SelectField
                items={origins}
                value={origin}
                aria-label="按来源筛选"
                className="w-fit min-w-26 max-sm:grow"
                contentClassName="min-w-0"
                onValueChange={(value) => {
                  setOrigin(value);
                  changePage(1);
                }}
              />
            )}
            <div className="ml-auto flex flex-wrap items-center gap-2 empty:hidden">
              {inTrash && selectedRows.length === 0 && (
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy || items.length === 0}
                  onClick={() =>
                    setPendingDelete({ rows: items, clearAll: true })
                  }
                >
                  <Trash2 data-icon="inline-start" aria-hidden="true" />
                  清空回收站
                </Button>
              )}
              {selectedRows.length > 0 && (
                <>
                  {inTrash && shelvable.length > 0 && (
                    <Button
                      disabled={busy}
                      onClick={async () => {
                        if (await onMove(shelvable, true))
                          setSelection(new Set());
                      }}
                    >
                      <Archive data-icon="inline-start" />
                      移入搁置箱（{shelvable.length}）
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={busy}
                    onClick={() => setPendingDelete({ rows: selectedRows })}
                  >
                    <Trash2 data-icon="inline-start" aria-hidden="true" />
                    {inTrash ? "永久删除" : "移入回收站"}（{selectedRows.length}
                    ）
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
        {toolbarTrailing}
      </div>

      <div ref={scrollRegion} className="trash-table-region min-h-0 flex-1">
        <Table className="table-fixed" aria-label={label + "计划列表"}>
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="w-9 p-0 sm:w-11">
                <Checkbox
                  className="mx-auto"
                  aria-label="全选本页计划"
                  checked={pageSelected}
                  indeterminate={selectedRows.length > 0 && !pageSelected}
                  disabled={busy || rows.length === 0}
                  onCheckedChange={(checked) => selectRows(rows, checked)}
                />
              </TableHead>
              <TableHead scope="col" className="pl-3 sm:pl-4">
                计划
              </TableHead>
              <TableHead scope="col" className="hidden sm:table-cell sm:w-26">
                类型
              </TableHead>
              {inTrash && (
                <TableHead scope="col" className="hidden sm:table-cell sm:w-22">
                  来源
                </TableHead>
              )}
              <TableHead
                scope="col"
                className="w-24 px-0 sm:w-44"
                aria-sort={newestFirst ? "descending" : "ascending"}
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setNewestFirst(!newestFirst);
                    changePage(1);
                  }}
                >
                  {inTrash ? "移入时间" : "搁置时间"}
                  {newestFirst ? (
                    <ArrowDown data-icon="inline-end" aria-hidden="true" />
                  ) : (
                    <ArrowUp data-icon="inline-end" aria-hidden="true" />
                  )}
                </Button>
              </TableHead>
              <TableHead
                scope="col"
                className="w-10 text-right sm:w-16 sm:pr-4"
              >
                操作
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((item) => {
              const { plan } = item;
              const key = rowKey(item);
              const selected = selection.has(key);
              const open = () =>
                item.source === "task"
                  ? onEdit(item.plan)
                  : onEditRecurring(item.plan);
              return (
                <TableRow
                  key={key}
                  className="cursor-pointer"
                  data-state={selected ? "selected" : undefined}
                  onClick={open}
                >
                  <TableCell
                    className="cursor-default p-0"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <Checkbox
                      className="mx-auto"
                      aria-label={`选择「${plan.title}」`}
                      checked={selected}
                      disabled={busy}
                      onCheckedChange={(checked) => selectRows([item], checked)}
                    />
                  </TableCell>
                  <TableHead scope="row" className="py-1.5 pl-2 sm:pl-3">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="max-w-full justify-start px-1"
                      title={plan.title}
                      aria-haspopup="dialog"
                    >
                      <span className="truncate">{plan.title}</span>
                    </Button>
                    <div className="pl-1 text-xs text-muted-foreground sm:hidden">
                      {item.type === "recurring" ? "持久计划" : "普通计划"}
                      {inTrash &&
                        (item.origin === "expired" ? " · 已过期" : " · 已删除")}
                    </div>
                  </TableHead>
                  <TableCell className="hidden sm:table-cell">
                    {item.type === "recurring" ? (
                      <Badge>持久计划</Badge>
                    ) : (
                      <Badge variant="outline">普通计划</Badge>
                    )}
                  </TableCell>
                  {inTrash && (
                    <TableCell className="hidden sm:table-cell">
                      <Badge
                        variant={
                          item.origin === "expired" ? "secondary" : "outline"
                        }
                      >
                        {item.origin === "expired" ? "已过期" : "已删除"}
                      </Badge>
                    </TableCell>
                  )}
                  <TableCell className="text-muted-foreground tabular-nums">
                    <time dateTime={item.dateTime}>
                      {beijingDate(new Date(item.dateTime))}{" "}
                      <span className="max-sm:block">
                        {timeLabel(item.dateTime)}
                      </span>
                    </time>
                  </TableCell>
                  <TableCell
                    className="py-1.5 text-right sm:pr-4"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`${plan.title}的操作`}
                            disabled={busy}
                          />
                        }
                      >
                        <Ellipsis aria-hidden="true" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuGroup>
                          {inTrash && canShelve(item) && (
                            <DropdownMenuItem
                              onClick={() => void onMove([item], true)}
                            >
                              <Archive aria-hidden="true" />
                              移入搁置箱
                            </DropdownMenuItem>
                          )}
                          {item.source === "recurring" ? (
                            <DropdownMenuItem
                              onClick={() => onRestoreRecurring(item.plan)}
                            >
                              <RotateCcw aria-hidden="true" />
                              恢复
                            </DropdownMenuItem>
                          ) : item.plan.recurringId ? (
                            <DropdownMenuItem
                              onClick={() => onRestore(item.plan)}
                            >
                              <RotateCcw aria-hidden="true" />
                              恢复
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuSub>
                              <DropdownMenuSubTrigger>
                                <RotateCcw aria-hidden="true" />
                                恢复
                              </DropdownMenuSubTrigger>
                              <DropdownMenuSubContent>
                                <DropdownMenuGroup>
                                  {BUCKET_ORDER.map((bucket) => (
                                    <DropdownMenuItem
                                      key={bucket}
                                      onClick={() =>
                                        onRestore(item.plan, bucket)
                                      }
                                    >
                                      {PLAN_BUCKETS[bucket].name}
                                    </DropdownMenuItem>
                                  ))}
                                </DropdownMenuGroup>
                              </DropdownMenuSubContent>
                            </DropdownMenuSub>
                          )}
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() => setPendingDelete({ rows: [item] })}
                          >
                            <Trash2 aria-hidden="true" />
                            {inTrash ? "永久删除" : "移入回收站"}
                          </DropdownMenuItem>
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              );
            })}
            {!rows.length && (
              <TableRow>
                <TableCell
                  colSpan={inTrash ? 6 : 5}
                  className="whitespace-normal"
                >
                  <Empty>
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        {items.length ? (
                          <Search />
                        ) : inTrash ? (
                          <Trash2 />
                        ) : (
                          <Archive />
                        )}
                      </EmptyMedia>
                      <EmptyTitle>
                        {items.length
                          ? "没有符合筛选条件的计划"
                          : label + "是空的"}
                      </EmptyTitle>
                    </EmptyHeader>
                  </Empty>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span role="status">共 {results.length} 项</span>
        {items.length > 0 && (
          <nav aria-label={label + "分页"} className="flex items-center gap-2">
            <span className="tabular-nums">
              第 {page} / {pageCount} 页
            </span>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="上一页"
              disabled={page === 1}
              onClick={() => changePage(page - 1)}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="下一页"
              disabled={page === pageCount}
              onClick={() => changePage(page + 1)}
            >
              <ChevronRight aria-hidden="true" />
            </Button>
          </nav>
        )}
      </div>
      {pendingDelete && (
        <ConfirmDialog
          {...deletePrompt(pendingDelete, inTrash)}
          busy={busy}
          onCancel={() => setPendingDelete(null)}
          onConfirm={async () => {
            if (
              await (inTrash
                ? onPurgeSelected(pendingDelete.rows)
                : onMove(pendingDelete.rows, false))
            )
              setSelection(new Set());
            setPendingDelete(null);
          }}
        />
      )}
    </section>
  );
}
