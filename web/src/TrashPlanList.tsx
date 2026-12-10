import { taskDeadline } from "../../shared/planDates.mts";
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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import {
  type Board,
  type Bucket,
  type PlanPurgeTarget,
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

type TrashRow = (
  { source: "task"; plan: Task } | { source: "recurring"; plan: RecurringPlan }
) & {
  type: Exclude<PlanType, "all">;
  deadline: string;
};

function rowKey({ source, plan }: TrashRow) {
  return `${source}:${plan.id}`;
}

interface TrashPlanListProps {
  board: Board;
  busy: boolean;
  onEdit: (task: Task) => void;
  onRestore: (task: Task, bucket?: Bucket) => void;
  onPurge: (task: Task) => void;
  onPurgeSelected: (items: PlanPurgeTarget[]) => Promise<boolean>;
  onEditRecurring: (plan: RecurringPlan) => void;
  onRestoreRecurring: (plan: RecurringPlan) => void;
  onPurgeRecurring: (plan: RecurringPlan) => void;
}

export default function TrashPlanList({
  board,
  busy,
  onEdit,
  onRestore,
  onPurge,
  onPurgeSelected,
  onEditRecurring,
  onRestoreRecurring,
  onPurgeRecurring,
}: TrashPlanListProps) {
  const [search, setSearch] = useState("");
  const [type, setType] = useState<PlanType>("all");
  const [newestFirst, setNewestFirst] = useState(true);
  const [requestedPage, setPage] = useState(1);
  const [selection, setSelection] = useState<Set<string>>(() => new Set());
  const [pendingPurge, setPendingPurge] = useState<PlanPurgeTarget[] | null>(
    null,
  );
  const scrollRegion = useRef<HTMLDivElement>(null);
  const query = search.trim().toLowerCase();
  const items: TrashRow[] = [
    ...board.trash.map((plan): TrashRow => ({
      source: "task",
      plan,
      type: plan.recurringId ? "recurring" : "normal",
      deadline: taskDeadline(plan),
    })),
    ...board.endedRecurringPlans.map((plan): TrashRow => ({
      source: "recurring",
      plan,
      type: "recurring",
      deadline: plan.end,
    })),
  ];
  const results = items
    .filter(
      (item) =>
        (type === "all" || item.type === type) &&
        (item.plan.title.toLowerCase().includes(query) ||
          item.plan.notes.toLowerCase().includes(query)),
    )
    .sort((a, b) =>
      newestFirst
        ? b.deadline.localeCompare(a.deadline)
        : a.deadline.localeCompare(b.deadline),
    );
  const pageCount = Math.max(1, Math.ceil(results.length / pageSize));
  const page = Math.min(requestedPage, pageCount);
  const firstRow = (page - 1) * pageSize;
  const rows = results.slice(firstRow, firstRow + pageSize);
  const selectedRows = rows.filter((row) => selection.has(rowKey(row)));
  const pageSelected = rows.length > 0 && selectedRows.length === rows.length;

  function changePage(next: number) {
    setPage(next);
    setSelection(new Set());
  }

  function selectRows(items: TrashRow[], checked: boolean) {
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
  }, [page, query, type, newestFirst]);

  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-3"
      aria-label="回收站计划"
    >
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <InputGroup className="max-w-xs flex-1 basis-36">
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
        <Select
          items={planTypes}
          value={type}
          onValueChange={(value) => {
            if (value === null) return;
            setType(value);
            changePage(1);
          }}
        >
          <SelectTrigger aria-label="按计划类型筛选" className="min-w-26">
            <SelectValue />
          </SelectTrigger>
          <SelectContent
            align="start"
            alignItemWithTrigger={false}
            className="min-w-0"
          >
            <SelectGroup>
              {planTypes.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        {selectedRows.length > 0 && (
          <Button
            type="button"
            variant="destructive"
            className="ml-auto"
            disabled={busy}
            onClick={() => setPendingPurge(selectedRows)}
          >
            <Trash2 data-icon="inline-start" aria-hidden="true" />
            批量删除（{selectedRows.length}）
          </Button>
        )}
      </div>

      <div ref={scrollRegion} className="trash-table-region min-h-0 flex-1">
        <Table className="table-fixed" aria-label="回收站计划列表">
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
              <TableHead scope="col" className="w-18 sm:w-32">
                类型
              </TableHead>
              <TableHead
                scope="col"
                className="w-24 px-0 sm:w-36"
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
                  截止日期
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
                  </TableHead>
                  <TableCell>
                    {item.type === "recurring" ? (
                      <Badge>持久计划</Badge>
                    ) : (
                      <Badge variant="outline">普通计划</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground tabular-nums">
                    <time dateTime={item.deadline}>{item.deadline}</time>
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
                            onClick={() =>
                              item.source === "task"
                                ? onPurge(item.plan)
                                : onPurgeRecurring(item.plan)
                            }
                          >
                            <Trash2 aria-hidden="true" />
                            永久删除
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
                <TableCell colSpan={5} className="whitespace-normal">
                  <Empty>
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        {items.length ? <Search /> : <Trash2 />}
                      </EmptyMedia>
                      <EmptyTitle>
                        {items.length
                          ? "没有符合筛选条件的计划"
                          : "回收站是空的"}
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
          <nav aria-label="回收站分页" className="flex items-center gap-2">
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
      {pendingPurge && (
        <ConfirmDialog
          title={`永久删除选中的 ${pendingPurge.length} 项计划？`}
          description={
            pendingPurge.some(({ source }) => source === "recurring")
              ? "持久计划的每日任务和打卡记录也会一并删除。删除后无法恢复。"
              : "删除后无法恢复。"
          }
          action="永久删除"
          busy={busy}
          onCancel={() => setPendingPurge(null)}
          onConfirm={async () => {
            if (await onPurgeSelected(pendingPurge)) setSelection(new Set());
            setPendingPurge(null);
          }}
        />
      )}
    </section>
  );
}
